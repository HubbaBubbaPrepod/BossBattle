import { Injectable, OnApplicationShutdown } from '@nestjs/common';
import {
  AuthStore,
  AlertWidgetStore,
  AccountAccessStore,
  ServiceReportStore,
  AccountIdentityStore,
  BattleStore,
  BossBarTemplateStore,
  BossStore,
  ChannelDamageProfileStore,
  CommunityBossStore,
  createDatabase,
  DonationQuoteStore,
  DonationAlertsStore,
  InboundEventStore,
  LeaderboardWidgetStore,
  MediaAssetStore,
  ModerationStore,
  ModeratorAccessStore,
  OverlayKeyStore,
  PaymentAccountStore,
  PaymentTransactionStore,
  StreamerPageStore,
  TwitchEventSubStore,
  TwitchIntegrationStore,
} from '@boss-battle/database';
import { sql } from 'drizzle-orm';

@Injectable()
export class DatabaseService implements OnApplicationShutdown {
  private readonly connection = createDatabase(
    process.env.DATABASE_URL ??
      'postgresql://boss_battle:boss_battle_dev@localhost:55432/boss_battle',
  );

  public readonly battleStore = new BattleStore(this.connection.db);
  public readonly moderationStore = new ModerationStore(this.connection.db);
  public readonly moderatorAccessStore = new ModeratorAccessStore(
    this.connection.db,
  );
  public readonly alertWidgetStore = new AlertWidgetStore(this.connection.db);
  public readonly leaderboardWidgetStore = new LeaderboardWidgetStore(
    this.connection.db,
  );
  public readonly bossStore = new BossStore(this.connection.db);
  public readonly communityBossStore = new CommunityBossStore(
    this.connection.db,
  );
  public readonly channelDamageProfileStore = new ChannelDamageProfileStore(
    this.connection.db,
  );
  public readonly bossBarTemplateStore = new BossBarTemplateStore(
    this.connection.db,
  );
  public readonly authStore = new AuthStore(this.connection.db);
  public readonly accountAccessStore = new AccountAccessStore(
    this.connection.db,
  );
  public readonly serviceReportStore = new ServiceReportStore(
    this.connection.db,
  );
  public readonly accountIdentityStore = new AccountIdentityStore(
    this.connection.db,
  );
  public readonly overlayKeyStore = new OverlayKeyStore(this.connection.db);
  public readonly paymentAccountStore = new PaymentAccountStore(
    this.connection.db,
  );
  public readonly paymentTransactionStore = new PaymentTransactionStore(
    this.connection.db,
  );
  public readonly inboundEventStore = new InboundEventStore(this.connection.db);
  public readonly mediaAssetStore = new MediaAssetStore(this.connection.db);
  public readonly donationQuoteStore = new DonationQuoteStore(
    this.connection.db,
  );
  public readonly donationAlertsStore = new DonationAlertsStore(
    this.connection.db,
  );
  public readonly streamerPageStore = new StreamerPageStore(this.connection.db);
  public readonly twitchEventSubStore = new TwitchEventSubStore(
    this.connection.db,
  );
  public readonly twitchIntegrationStore = new TwitchIntegrationStore(
    this.connection.db,
  );

  public async isReady(): Promise<boolean> {
    try {
      await this.connection.db.execute(sql`select 1`);
      return true;
    } catch {
      return false;
    }
  }

  public async onApplicationShutdown(): Promise<void> {
    await this.connection.client.end();
  }
}
