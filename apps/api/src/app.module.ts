import { Module } from '@nestjs/common';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import {
  BattlesController,
  DevelopmentBattlesController,
} from './battles.controller.js';
import { BattlesService } from './battles.service.js';
import { DatabaseService } from './database.service.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { BossesController } from './bosses.controller.js';
import {
  DashboardSessionGuard,
  OperatorAccessGuard,
  StreamerAccessGuard,
  ServiceStaffGuard,
} from './session-auth.js';
import { AccountAccessController } from './account-access.controller.js';
import { ServiceStaffController } from './service-staff.controller.js';
import { ServiceReportsController } from './service-reports.controller.js';
import { ServiceCommunityBossesController } from './service-community-bosses.controller.js';
import { AccountController } from './account.controller.js';
import {
  OverlayController,
  OverlayKeysController,
} from './overlay.controller.js';
import { OverlayService } from './overlay.service.js';
import { AlertReplayService } from './alert-replay.service.js';
import { AlertSpeechService } from './alert-speech.service.js';
import { RealtimeTokenService } from './realtime-token.service.js';
import { RealtimeGateway } from './realtime.gateway.js';
import { RealtimeSubscriberService } from './realtime-subscriber.service.js';
import { OverlayPresenceService } from './overlay-presence.service.js';
import { BossBarTemplatesController } from './boss-bar-templates.controller.js';
import { TwitchEventSubController } from './twitch-eventsub.controller.js';
import { TwitchEventSubService } from './twitch-eventsub.service.js';
import { DonationQuotesController } from './donation-quotes.controller.js';
import {
  PaymentAccountsController,
  PaymentIntegrationsController,
} from './payment-accounts.controller.js';
import {
  PublicDonationCheckoutsController,
  TransactionsController,
} from './transactions.controller.js';
import { TwitchIntegrationsController } from './twitch-integrations.controller.js';
import {
  BossMediaController,
  PublicMediaController,
  StreamerPageMediaController,
} from './streamer-page-media.controller.js';
import { MediaUploadQuotaService } from './media-upload-quota.service.js';
import {
  CommunityBossesController,
  CommunityBossModerationController,
} from './community-bosses.controller.js';
import { ChannelDamageProfileController } from './channel-damage-profile.controller.js';
import {
  PublicStreamerPagesController,
  StreamerPageSettingsController,
} from './streamer-pages.controller.js';
import { AlertWidgetController } from './alert-widget.controller.js';
import { LeaderboardWidgetController } from './leaderboard-widget.controller.js';
import { ModerationController } from './moderation.controller.js';
import {
  ModeratorManagementController,
  ModeratorConsoleController,
} from './moderator-access.controller.js';

@Module({
  imports: [],
  controllers: [
    AppController,
    ModerationController,
    ModeratorManagementController,
    ModeratorConsoleController,
    AuthController,
    BossesController,
    BossBarTemplatesController,
    BattlesController,
    DevelopmentBattlesController,
    OverlayController,
    OverlayKeysController,
    TwitchEventSubController,
    DonationQuotesController,
    PaymentAccountsController,
    PaymentIntegrationsController,
    TransactionsController,
    PublicDonationCheckoutsController,
    TwitchIntegrationsController,
    StreamerPageMediaController,
    BossMediaController,
    PublicMediaController,
    AccountAccessController,
    ServiceStaffController,
    ServiceReportsController,
    ServiceCommunityBossesController,
    AccountController,
    CommunityBossesController,
    CommunityBossModerationController,
    ChannelDamageProfileController,
    StreamerPageSettingsController,
    PublicStreamerPagesController,
    AlertWidgetController,
    LeaderboardWidgetController,
  ],
  providers: [
    AppService,
    DatabaseService,
    BattlesService,
    AuthService,
    DashboardSessionGuard,
    StreamerAccessGuard,
    OperatorAccessGuard,
    ServiceStaffGuard,
    OverlayService,
    AlertReplayService,
    AlertSpeechService,
    OverlayPresenceService,
    MediaUploadQuotaService,
    RealtimeTokenService,
    RealtimeGateway,
    RealtimeSubscriberService,
    TwitchEventSubService,
  ],
})
export class AppModule {}
