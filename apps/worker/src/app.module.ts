import { Module } from '@nestjs/common';
import { OutboxPublisherService } from './outbox-publisher.service.js';
import { InboundEventProcessorService } from './inbound-event-processor.service.js';
import { TwitchEventSubReconcilerService } from './twitch-eventsub-reconciler.service.js';
import { ChannelPointRewardReconcilerService } from './channel-point-reward-reconciler.service.js';
import { BattleQueueReconcilerService } from './battle-queue-reconciler.service.js';

@Module({
  providers: [
    OutboxPublisherService,
    InboundEventProcessorService,
    TwitchEventSubReconcilerService,
    ChannelPointRewardReconcilerService,
    BattleQueueReconcilerService,
  ],
})
export class AppModule {}
