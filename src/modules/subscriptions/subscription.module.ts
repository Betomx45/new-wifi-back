import { Module } from '@nestjs/common';
import { SubscriptionService } from './subscription.service';
import { SubscriptionController } from './subscription.controller';
import { InMemorySubscriptionRepository } from '../../common/repositories';

@Module({
  providers: [SubscriptionService, InMemorySubscriptionRepository],
  controllers: [SubscriptionController],
  exports: [SubscriptionService],
})
export class SubscriptionModule {}
