import { Controller, Get, Post, Body, Param, Put, Delete } from '@nestjs/common';
import { SubscriptionService } from './subscription.service';
import type {
  Subscription,
  CreateSubscriptionDto,
  UpdateSubscriptionDto,
} from '../../common/interfaces';

@Controller('api/subscriptions')
export class SubscriptionController {
  constructor(private subscriptionService: SubscriptionService) {}

  @Post()
  create(@Body() createSubscriptionDto: CreateSubscriptionDto): Subscription {
    return this.subscriptionService.create(createSubscriptionDto);
  }

  @Get()
  findAll(): Subscription[] {
    return this.subscriptionService.findAll();
  }

  @Get(':id')
  findById(@Param('id') id: string): Subscription | null {
    return this.subscriptionService.findById(id);
  }

  @Get('customer/:customerId')
  findByCustomerId(@Param('customerId') customerId: string): Subscription | null {
    return this.subscriptionService.findByCustomerId(customerId);
  }

  @Put(':id')
  update(
    @Param('id') id: string,
    @Body() updateSubscriptionDto: UpdateSubscriptionDto,
  ): Subscription | null {
    return this.subscriptionService.update(id, updateSubscriptionDto);
  }

  @Delete(':id')
  delete(@Param('id') id: string): { success: boolean } {
    const result = this.subscriptionService.delete(id);
    return { success: result };
  }

  @Put(':id/suspend')
  suspend(@Param('id') id: string): Subscription | null {
    return this.subscriptionService.suspend(id);
  }

  @Put(':id/activate')
  activate(@Param('id') id: string): Subscription | null {
    return this.subscriptionService.activate(id);
  }
}
