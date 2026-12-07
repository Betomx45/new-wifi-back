import { Module } from '@nestjs/common';
import { IntegrationsModule } from '../../integrations/integrations.module';
import { UsageService } from './usage.service';

@Module({
  imports: [IntegrationsModule],
  providers: [UsageService],
  exports: [UsageService],
})
export class UsageModule {}
