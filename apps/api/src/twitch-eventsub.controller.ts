import {
  Body,
  Controller,
  Headers,
  HttpCode,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request, Response } from 'express';
import { TwitchEventSubService } from './twitch-eventsub.service.js';

@Controller('webhooks/twitch/eventsub')
export class TwitchEventSubController {
  public constructor(private readonly eventSub: TwitchEventSubService) {}

  @Post()
  @HttpCode(204)
  public async receive(
    @Req() request: RawBodyRequest<Request>,
    @Res() response: Response,
    @Body() body: unknown,
    @Headers('twitch-eventsub-message-id') messageId?: string,
    @Headers('twitch-eventsub-message-timestamp') messageTimestamp?: string,
    @Headers('twitch-eventsub-message-signature') messageSignature?: string,
    @Headers('twitch-eventsub-message-type') messageType?: string,
  ): Promise<void> {
    const result = await this.eventSub.handle({
      messageId,
      messageTimestamp,
      messageSignature,
      messageType,
      rawBody: request.rawBody,
      body,
    });
    if (result.kind === 'challenge') {
      response.status(200).type('text/plain').send(result.challenge);
      return;
    }
    response.status(204).send();
  }
}
