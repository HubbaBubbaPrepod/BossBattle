import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  EventSubVerificationError,
  verifyEventSubMessage,
} from '@boss-battle/twitch';
import { DatabaseService } from './database.service.js';

export type TwitchEventSubResult =
  | Readonly<{ kind: 'challenge'; challenge: string; duplicate: boolean }>
  | Readonly<{ kind: 'accepted'; duplicate: boolean }>;

@Injectable()
export class TwitchEventSubService {
  public constructor(private readonly database: DatabaseService) {}

  public async handle(input: {
    messageId?: string;
    messageTimestamp?: string;
    messageSignature?: string;
    messageType?: string;
    rawBody?: Uint8Array;
    body: unknown;
    now?: Date;
  }): Promise<TwitchEventSubResult> {
    const messageId = requiredHeader(input.messageId, 'message id');
    const messageTimestamp = requiredHeader(
      input.messageTimestamp,
      'message timestamp',
    );
    const messageSignature = requiredHeader(
      input.messageSignature,
      'message signature',
    );
    const messageType = requiredHeader(input.messageType, 'message type');
    if (input.rawBody === undefined) {
      throw invalid('Raw EventSub request body is unavailable.');
    }
    try {
      verifyEventSubMessage({
        secret: requiredSecret(),
        messageId,
        timestamp: messageTimestamp,
        signature: messageSignature,
        rawBody: input.rawBody,
        ...(input.now === undefined ? {} : { now: input.now }),
      });
    } catch (error) {
      if (error instanceof EventSubVerificationError) {
        throw new ForbiddenException({
          statusCode: 403,
          code: error.code,
          message: 'Twitch EventSub signature or timestamp is invalid.',
        });
      }
      throw error;
    }

    const body = object(input.body, 'body');
    const subscription = object(body.subscription, 'body.subscription');
    const subscriptionId = string(subscription, 'id');
    const subscriptionType = string(subscription, 'type');
    const subscriptionVersion = string(subscription, 'version');
    const remoteStatus = string(subscription, 'status');
    const condition = stringRecord(
      subscription.condition,
      'body.subscription.condition',
    );
    const broadcasterId = optionalString(condition, 'broadcaster_user_id');
    const streamerId =
      broadcasterId === undefined
        ? undefined
        : await this.database.inboundEventStore.resolveStreamerId(
            broadcasterId,
          );
    const isChallenge = messageType === 'webhook_callback_verification';
    const isRevocation = messageType === 'revocation';
    if (!isChallenge && !isRevocation && messageType !== 'notification') {
      throw invalid('Twitch EventSub message type is not supported.');
    }
    const terminal = isChallenge || isRevocation || streamerId === undefined;
    const received = await this.database.inboundEventStore.receive({
      provider: 'twitch_eventsub',
      providerEventId: messageId,
      providerEventType: subscriptionType,
      ...(streamerId === undefined ? {} : { streamerId }),
      occurredAt: messageTimestamp,
      receivedAt: (input.now ?? new Date()).toISOString(),
      rawPayload: body,
      processingStatus: terminal ? 'processed' : 'pending',
      ...(terminal
        ? {
            processingOutcome: isChallenge
              ? 'verification_challenge'
              : isRevocation
                ? 'subscription_revoked'
                : 'unmatched_streamer',
          }
        : {}),
    });
    if (streamerId !== undefined) {
      await this.database.twitchEventSubStore.recordWebhookStatus({
        streamerId,
        type: subscriptionType,
        version: subscriptionVersion,
        condition,
        twitchSubscriptionId: subscriptionId,
        remoteStatus,
        status: isChallenge
          ? 'verification_pending'
          : isRevocation
            ? 'revoked'
            : 'enabled',
        now: (input.now ?? new Date()).toISOString(),
      });
    }

    if (isChallenge) {
      return {
        kind: 'challenge',
        challenge: string(body, 'challenge'),
        duplicate: !received.inserted,
      };
    }
    return { kind: 'accepted', duplicate: !received.inserted };
  }
}

function requiredSecret(): string {
  const value = process.env.TWITCH_EVENTSUB_SECRET;
  if (value === undefined || value.length < 10) {
    throw new ServiceUnavailableException({
      statusCode: 503,
      code: 'twitch_eventsub_not_configured',
      message: 'TWITCH_EVENTSUB_SECRET is not configured.',
    });
  }
  return value;
}

function requiredHeader(value: string | undefined, name: string): string {
  if (value === undefined || value.length === 0) {
    throw invalid(`Twitch EventSub ${name} header is required.`);
  }
  return value;
}

function object(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw invalid(`${path} must be a JSON object.`);
  }
  return value as Record<string, unknown>;
}

function stringRecord(
  value: unknown,
  path: string,
): Readonly<Record<string, string>> {
  const record = object(value, path);
  return Object.fromEntries(
    Object.entries(record).map(([key, entry]) => {
      if (typeof entry !== 'string') {
        throw invalid(`${path}.${key} must be a string.`);
      }
      return [key, entry];
    }),
  );
}

function string(input: Record<string, unknown>, key: string): string {
  const value = input[key];
  if (typeof value !== 'string' || value.length === 0) {
    throw invalid(`${key} must be a non-empty string.`);
  }
  return value;
}

function optionalString(
  input: Record<string, unknown>,
  key: string,
): string | undefined {
  const value = input[key];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function invalid(message: string): BadRequestException {
  return new BadRequestException({
    statusCode: 400,
    code: 'invalid_twitch_eventsub_request',
    message,
  });
}
