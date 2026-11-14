import { randomUUID } from 'node:crypto';
import { hostname } from 'node:os';
import {
  Injectable,
  Logger,
  OnApplicationShutdown,
  OnModuleInit,
} from '@nestjs/common';
import { BattleStore, createDatabase } from '@boss-battle/database';

@Injectable()
export class BattleQueueReconcilerService
  implements OnModuleInit, OnApplicationShutdown
{
  private readonly logger = new Logger(BattleQueueReconcilerService.name);
  private readonly workerId = `${hostname()}:${process.pid}:queue:${randomUUID()}`;
  private readonly database = createDatabase(
    process.env.DATABASE_URL ??
      'postgresql://boss_battle:boss_battle_dev@localhost:55432/boss_battle',
  );
  private readonly battles = new BattleStore(this.database.db);
  private running = false;
  private loopPromise?: Promise<void>;
  private recoveryCursor?: string;

  public onModuleInit(): void {
    if (process.env.NODE_ENV === 'test') return;
    this.running = true;
    this.loopPromise = this.runLoop();
    this.logger.log(`Battle queue reconciler started as ${this.workerId}`);
  }

  public async onApplicationShutdown(): Promise<void> {
    this.running = false;
    await this.loopPromise;
    await this.database.client.end();
  }

  private async runLoop(): Promise<void> {
    while (this.running) {
      try {
        const recovered = await this.processBatch();
        if (recovered === 0) await delay(5_000);
      } catch (error) {
        this.logger.error('Battle queue recovery failed', error);
        await delay(5_000);
      }
    }
  }

  private async processBatch(): Promise<number> {
    const battleIds = await this.battles.listUnadvancedDefeatedBattleIds(
      50,
      this.recoveryCursor,
    );
    let recovered = 0;
    for (const battleId of battleIds) {
      try {
        if (await this.battles.recoverDefeatedBattle(battleId)) recovered += 1;
      } catch (error) {
        this.logger.error(
          `Failed to advance defeated battle ${battleId}`,
          error,
        );
      }
    }
    this.recoveryCursor = battleIds.length < 50 ? undefined : battleIds.at(-1);
    return recovered;
  }
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}
