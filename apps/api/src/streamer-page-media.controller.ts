import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  Controller,
  Get,
  Logger,
  NotFoundException,
  Param,
  Post,
  Res,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  NoSuchKey,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import type { Response } from 'express';
import type { DashboardSession, MediaAssetStore } from '@boss-battle/database';
import {
  CurrentSession,
  DashboardSessionGuard,
  StreamerAccessGuard,
} from './session-auth.js';
import { MediaUploadQuotaService } from './media-upload-quota.service.js';
import { DatabaseService } from './database.service.js';

const logger = new Logger('MediaUpload');

const contentTypesByExtension: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  mp3: 'audio/mpeg',
  ogg: 'audio/ogg',
  wav: 'audio/wav',
};

@Controller('api/v1/streamer-page/media')
@UseGuards(DashboardSessionGuard, StreamerAccessGuard)
export class StreamerPageMediaController {
  public constructor(
    private readonly quota: MediaUploadQuotaService,
    private readonly database: DatabaseService,
  ) {}

  @Post()
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 8_000_000 } }))
  public async upload(
    @CurrentSession() session: DashboardSession,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    return uploadMedia(
      file,
      session.streamerId,
      this.quota,
      this.database.mediaAssetStore,
    );
  }
}

@Controller('api/v1/boss-media')
@UseGuards(DashboardSessionGuard)
export class BossMediaController {
  public constructor(
    private readonly quota: MediaUploadQuotaService,
    private readonly database: DatabaseService,
  ) {}

  @Post()
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 8_000_000 } }))
  public async upload(
    @CurrentSession() session: DashboardSession,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    return uploadMedia(
      file,
      session.streamerId,
      this.quota,
      this.database.mediaAssetStore,
    );
  }
}

async function uploadMedia(
  file: Express.Multer.File | undefined,
  streamerId: string,
  quota: MediaUploadQuotaService,
  assets: MediaAssetStore,
) {
  const media =
    file === undefined ? undefined : identifyMedia(file.mimetype, file.buffer);
  if (file === undefined || media === undefined || file.size === 0) {
    throw new BadRequestException({
      statusCode: 400,
      code: 'invalid_streamer_page_asset',
      message:
        'Upload a PNG, JPEG, WebP, GIF, MP3, OGG or WAV file up to 8 MB.',
    });
  }
  const reservation = await quota.reserve(streamerId, file.size);
  try {
    const storage = objectStorage();
    await ensureBucket(storage.client, storage.bucket);
    const assetId = `${randomUUID()}.${media.extension}`;
    await storage.client.send(
      new PutObjectCommand({
        Bucket: storage.bucket,
        Key: assetId,
        Body: file.buffer,
        ContentLength: file.size,
        ContentType: media.contentType,
        CacheControl: 'public, max-age=31536000, immutable',
      }),
    );
    try {
      await assets.recordUpload({
        assetId,
        streamerId,
        contentType: media.contentType,
        sizeBytes: file.size,
      });
    } catch (error) {
      try {
        await storage.client.send(
          new DeleteObjectCommand({ Bucket: storage.bucket, Key: assetId }),
        );
      } catch (cleanupError) {
        logger.error(
          `Could not remove unregistered media ${assetId}: ${String(cleanupError)}`,
        );
      }
      throw error;
    }
    return {
      assetId,
      url: `/api/v1/public/media/${assetId}`,
      contentType: media.contentType,
      size: file.size,
    };
  } catch (error) {
    await quota.release(reservation, file.size);
    throw error;
  }
}

@Controller('api/v1/public/media')
export class PublicMediaController {
  @Get(':assetId')
  public async get(
    @Param('assetId') assetId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    if (!/^[0-9a-f-]{36}\.(?:png|jpg|webp|gif|mp3|ogg|wav)$/.test(assetId)) {
      throw new NotFoundException();
    }
    const storage = objectStorage();
    try {
      const object = await storage.client.send(
        new GetObjectCommand({ Bucket: storage.bucket, Key: assetId }),
      );
      if (object.Body === undefined) throw new NotFoundException();
      const extension = assetId.slice(assetId.lastIndexOf('.') + 1);
      response.setHeader(
        'Content-Type',
        contentTypesByExtension[extension] ?? 'application/octet-stream',
      );
      response.setHeader('X-Content-Type-Options', 'nosniff');
      response.setHeader(
        'Cache-Control',
        object.CacheControl ?? 'public, max-age=31536000, immutable',
      );
      return new StreamableFile(await object.Body.transformToByteArray());
    } catch (error) {
      if (error instanceof NoSuchKey || isMissingObject(error)) {
        throw new NotFoundException();
      }
      throw error;
    }
  }
}

export function identifyMedia(
  mimetype: string,
  bytes: Buffer,
): { extension: string; contentType: string } | undefined {
  if (!bytes || bytes.length === 0) return undefined;
  const starts = (...signature: number[]) =>
    signature.every((byte, index) => bytes[index] === byte);
  const ascii = (offset: number, value: string) =>
    bytes.toString('ascii', offset, offset + value.length) === value;

  let extension: string | undefined;
  if (mimetype === 'image/png' && starts(137, 80, 78, 71, 13, 10, 26, 10)) {
    extension = 'png';
  } else if (mimetype === 'image/jpeg' && starts(255, 216, 255)) {
    extension = 'jpg';
  } else if (
    mimetype === 'image/webp' &&
    ascii(0, 'RIFF') &&
    ascii(8, 'WEBP')
  ) {
    extension = 'webp';
  } else if (
    mimetype === 'image/gif' &&
    (ascii(0, 'GIF87a') || ascii(0, 'GIF89a'))
  ) {
    extension = 'gif';
  } else if (
    mimetype === 'audio/mpeg' &&
    (ascii(0, 'ID3') ||
      (bytes[0] === 255 && bytes[1] !== undefined && (bytes[1] & 224) === 224))
  ) {
    extension = 'mp3';
  } else if (mimetype === 'audio/ogg' && ascii(0, 'OggS')) {
    extension = 'ogg';
  } else if (
    (mimetype === 'audio/wav' || mimetype === 'audio/x-wav') &&
    ascii(0, 'RIFF') &&
    ascii(8, 'WAVE')
  ) {
    extension = 'wav';
  }

  return extension === undefined
    ? undefined
    : { extension, contentType: contentTypesByExtension[extension] };
}

function objectStorage() {
  const endpoint = process.env.S3_ENDPOINT ?? 'http://localhost:9000';
  const region = process.env.S3_REGION ?? 'us-east-1';
  const accessKeyId = process.env.S3_ACCESS_KEY ?? 'boss_battle';
  const secretAccessKey = process.env.S3_SECRET_KEY ?? 'boss_battle_dev_secret';
  return {
    bucket: process.env.S3_BUCKET ?? 'boss-battle-dev',
    client: new S3Client({
      endpoint,
      region,
      credentials: { accessKeyId, secretAccessKey },
      forcePathStyle: process.env.S3_FORCE_PATH_STYLE !== 'false',
    }),
  };
}

async function ensureBucket(client: S3Client, bucket: string): Promise<void> {
  try {
    await client.send(new HeadBucketCommand({ Bucket: bucket }));
  } catch (error) {
    if (!isMissingBucket(error)) throw error;
    await client.send(new CreateBucketCommand({ Bucket: bucket }));
  }
}

function isMissingBucket(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const candidate = error as {
    name?: string;
    $metadata?: { httpStatusCode?: number };
  };
  return (
    candidate.name === 'NotFound' || candidate.$metadata?.httpStatusCode === 404
  );
}

function isMissingObject(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const candidate = error as {
    name?: string;
    $metadata?: { httpStatusCode?: number };
  };
  return (
    candidate.name === 'NoSuchKey' ||
    candidate.$metadata?.httpStatusCode === 404
  );
}
