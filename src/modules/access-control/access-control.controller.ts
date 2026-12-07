import { Controller, Get, Param, Post, Req } from '@nestjs/common';
import type { AuthRequest } from '../auth/auth.guard';
import { AccessControlService } from './access-control.service';

@Controller('api/access-control/customers')
export class AccessControlController {
  constructor(private readonly accessControl: AccessControlService) {}

  @Get('status')
  statuses() {
    return this.accessControl.statuses();
  }

  @Get('subscribers')
  subscriberStatuses() {
    return this.accessControl.subscriberStatuses();
  }

  @Get(':customerId/status')
  status(@Param('customerId') customerId: string) {
    return this.accessControl.status(customerId);
  }

  @Post('subscribers/:subscriberId/ips/:ip/suspend')
  suspendSubscriberIp(
    @Param('subscriberId') subscriberId: string,
    @Param('ip') ip: string,
    @Req() request: AuthRequest,
  ) {
    return this.accessControl.suspendSubscriberIp(
      subscriberId,
      ip,
      request.user,
    );
  }

  @Post('subscribers/:subscriberId/ips/:ip/reactivate')
  reactivateSubscriberIp(
    @Param('subscriberId') subscriberId: string,
    @Param('ip') ip: string,
    @Req() request: AuthRequest,
  ) {
    return this.accessControl.reactivateSubscriberIp(
      subscriberId,
      ip,
      request.user,
    );
  }

  @Post(':customerId/suspend')
  suspend(@Param('customerId') customerId: string, @Req() request: AuthRequest) {
    return this.accessControl.suspend(customerId, request.user);
  }

  @Post(':customerId/reactivate')
  reactivate(@Param('customerId') customerId: string, @Req() request: AuthRequest) {
    return this.accessControl.reactivate(customerId, request.user);
  }
}
