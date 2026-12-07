import { Module } from '@nestjs/common';
import { ConsumptionService } from './consumption.service';
import { ConsumptionController } from './consumption.controller';
import { InMemoryConsumptionRepository } from '../../common/repositories';

@Module({
  providers: [ConsumptionService, InMemoryConsumptionRepository],
  controllers: [ConsumptionController],
  exports: [ConsumptionService],
})
export class ConsumptionModule {}
