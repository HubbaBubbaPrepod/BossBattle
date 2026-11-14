import {
  Injectable,
  Logger,
  OnModuleInit,
  OnApplicationShutdown,
} from '@nestjs/common';
import { DatabaseService } from './database.service.js';
import { DonationAlertsService } from './donation-alerts.service.js';
import type { DonationAlertsSocket } from './donation-alerts-socket.js';

type Entry = {
  accountId: string;
  version: bigint;
  session?: DonationAlertsSocket;
  attempts: number;
  retryAt: number;
};

/** Every API instance discovers connections; Redis leases select the receiver. */
@Injectable()
export class DonationAlertsReceiverService
  implements OnModuleInit, OnApplicationShutdown
{
  private readonly logger = new Logger(DonationAlertsReceiverService.name);
  private readonly entries = new Map<string, Entry>();
  private timer?: ReturnType<typeof setTimeout>;
  private pass?: Promise<void>;
  private stopped = false;
  private lastAttempt?: string;
  public constructor(
    private readonly database: DatabaseService,
    private readonly integration: DonationAlertsService,
  ) {}

  public onModuleInit() {
    if (process.env.NODE_ENV === 'test') return;
    if (!this.integration.configured) {
      this.logger.warn(
        'DonationAlerts receiver is disabled: OAuth configuration is incomplete.',
      );
      return;
    }
    this.schedule(0);
  }

  public onApplicationShutdown() {
    this.stopped = true;
    clearTimeout(this.timer);
    for (const entry of this.entries.values()) entry.session?.stop();
    this.entries.clear();
    // Pending opens check stopped before keeping their session, without blocking shutdown on HTTP.
  }

  /** One serialized reconciliation pass, also usable for focused integration checks. */
  public reconcile(): Promise<void> {
    if (this.stopped) return Promise.resolve();
    this.pass ??= this.runPass().finally(() => {
      this.pass = undefined;
    });
    return this.pass;
  }

  private schedule(ms: number) {
    if (this.stopped) return;
    this.timer = setTimeout(() => {
      void this.reconcile()
        .catch(() => {
          // Never log SQL/provider errors, credentials, account IDs or payloads.
          this.logger.warn(
            'DonationAlerts receiver reconciliation failed; retrying.',
          );
        })
        .finally(() => this.schedule(5_000));
    }, ms);
    this.timer.unref?.();
  }

  private async runPass() {
    if (!this.integration.configured) {
      for (const entry of this.entries.values()) entry.session?.stop();
      this.entries.clear();
      return;
    }
    const desired = new Map<string, { accountId: string; version: bigint }>();
    let after: string | undefined;
    while (!this.stopped) {
      const page = await this.database.donationAlertsStore.connectedPage(after);
      for (const row of page) {
        if (row.accountId)
          desired.set(row.streamerId, {
            accountId: row.accountId,
            version: row.version,
          });
      }
      if (page.length < 100) break;
      after = page.at(-1)!.streamerId;
    }
    if (this.stopped) return;
    for (const [id, entry] of this.entries) {
      const current = desired.get(id);
      if (
        !current ||
        current.accountId !== entry.accountId ||
        current.version !== entry.version
      ) {
        entry.session?.stop();
        this.entries.delete(id);
      }
    }
    const opens: Promise<void>[] = [];
    const ordered = [...desired];
    // Rotate launch order so busy leases/failing early accounts cannot starve others.
    const start = this.lastAttempt
      ? ordered.findIndex(([id]) => id > this.lastAttempt!)
      : 0;
    const candidates =
      start > 0
        ? [...ordered.slice(start), ...ordered.slice(0, start)]
        : ordered;
    for (const [id, current] of candidates) {
      let entry = this.entries.get(id);
      if (!entry) {
        entry = { ...current, attempts: 0, retryAt: 0 };
        this.entries.set(id, entry);
      }
      if (
        (entry.session && !entry.session.stopped) ||
        Date.now() < entry.retryAt
      )
        continue;
      if (opens.length >= 4) break;
      entry.session = undefined;
      this.lastAttempt = id;
      opens.push(this.open(id, entry));
    }
    await Promise.all(opens);
  }

  private async open(id: string, entry: Entry) {
    const retry = () => {
      entry.attempts = Math.min(6, entry.attempts + 1);
      entry.retryAt =
        Date.now() +
        Math.min(60_000, 2_500 * 2 ** entry.attempts) +
        Math.floor(Math.random() * 1_000);
    };
    try {
      const session = await this.integration.openSocket(
        id,
        {
          ready: () => {
            entry.attempts = 0;
          },
          failed: () => retry(),
        },
        { accountId: entry.accountId, version: entry.version },
      );
      if (this.stopped || this.entries.get(id) !== entry) {
        session?.stop();
        return;
      }
      entry.session = session;
      if (!session)
        entry.retryAt = Date.now() + 5_000 + Math.floor(Math.random() * 1_000);
    } catch {
      retry();
    }
  }
}
