import { Controller, Get, Param, Put, Body } from '@nestjs/common';
import { ConsumptionService } from './consumption.service';
import type { Consumption, UpdateConsumptionDto } from '../../common/interfaces';

@Controller('api/consumption')
export class ConsumptionController {
  constructor(private consumptionService: ConsumptionService) {}

  @Get()
  findAll(): Consumption[] {
    return this.consumptionService.findAll();
  }

  @Get(':id')
  findById(@Param('id') id: string): Consumption | null {
    return this.consumptionService.findById(id);
  }

  @Get('customer/:customerId')
  findByCustomerId(@Param('customerId') customerId: string): Consumption | null {
    return this.consumptionService.findByCustomerId(customerId);
  }

  @Get('subscription/:subscriptionId')
  findBySubscriptionId(
    @Param('subscriptionId') subscriptionId: string,
  ): Consumption | null {
    return this.consumptionService.findBySubscriptionId(subscriptionId);
  }

  @Put(':id')
  update(
    @Param('id') id: string,
    @Body() updateConsumptionDto: UpdateConsumptionDto,
  ): Consumption | null {
    return this.consumptionService.update(id, updateConsumptionDto);
  }

  @Put(':id/add')
  addConsumption(
    @Param('id') id: string,
    @Body() { uploadGB, downloadGB }: { uploadGB: number; downloadGB: number },
  ): Consumption | null {
    return this.consumptionService.addConsumption(id, uploadGB, downloadGB);
  }

  @Put(':id/recharge')
  addRecharge(
    @Param('id') id: string,
    @Body() { addGB }: { addGB: number },
  ): Consumption | null {
    return this.consumptionService.addRecharge(id, addGB);
  }

  @Put(':id/reset')
  reset(@Param('id') id: string): Consumption | null {
    return this.consumptionService.reset(id);
  }
}
