import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { CustomerModule } from './modules/customers';
import { UnavailableController } from './modules/unavailable.controller';
import { APP_GUARD } from '@nestjs/core';
import { CustomerAccountService } from './modules/auth/customer-account.service';
import { AuthGuard } from './modules/auth/auth.guard';
import { AuthService } from './modules/auth/auth.service';
import { AuthController } from './modules/auth/auth.controller';
import { IntegrationsModule } from './integrations/integrations.module';
import { CrmAccountsService } from './modules/auth/crm-accounts.service';
import { UsageModule } from './modules/usage/usage.module';
import { AccessControlModule } from './modules/access-control/access-control.module';

@Module({
  imports: [
    CustomerModule,
    IntegrationsModule,
    AccessControlModule,
    UsageModule,
  ],
  controllers: [AppController, AuthController, UnavailableController],
  providers: [AppService, AuthService, CrmAccountsService, CustomerAccountService, { provide: APP_GUARD, useClass: AuthGuard }],
})
export class AppModule {}
