import { desc, eq } from 'drizzle-orm';
import type { Database } from './client.js';
import { mediaAssets } from './schema.js';

export type MediaAsset = Readonly<{
  assetId: string;
  streamerId: string;
  contentType: string;
  sizeBytes: string;
  createdAt: string;
}>;

export class MediaAssetStore {
  public constructor(private readonly db: Database) {}

  public async recordUpload(input: {
    assetId: string;
    streamerId: string;
    contentType: string;
    sizeBytes: number;
  }): Promise<void> {
    await this.db.insert(mediaAssets).values({
      assetId: input.assetId,
      streamerId: input.streamerId,
      contentType: input.contentType,
      sizeBytes: BigInt(input.sizeBytes),
    });
  }

  public async listOwned(streamerId: string): Promise<readonly MediaAsset[]> {
    const rows = await this.db
      .select()
      .from(mediaAssets)
      .where(eq(mediaAssets.streamerId, streamerId))
      .orderBy(desc(mediaAssets.createdAt));
    return rows.map((row) => ({
      assetId: row.assetId,
      streamerId: row.streamerId,
      contentType: row.contentType,
      sizeBytes: row.sizeBytes.toString(),
      createdAt: row.createdAt,
    }));
  }
}
