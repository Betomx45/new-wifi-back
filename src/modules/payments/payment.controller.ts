import { Controller, Get, Post, Body, Param, Put } from '@nestjs/common';
import { PaymentService } from './payment.service';
import type { Payment, PaymentResultDto } from '../../common/interfaces';
import type { CreatePaymentDto } from '../../common/interfaces';

@Controller('api/payments')
export class PaymentController {
  constructor(private paymentService: PaymentService) {}

  @Post()
  async create(@Body() createPaymentDto: CreatePaymentDto): Promise<Payment> {
    return await this.paymentService.createPayment(createPaymentDto);
  }

  @Post(':id/process')
  async processPayment(
    @Param('id') id: string,
  ): Promise<PaymentResultDto | null> {
    return await this.paymentService.processPayment(id);
  }

  @Get()
  findAll(): Payment[] {
    return this.paymentService.findAll();
  }

  @Get(':id')
  findById(@Param('id') id: string): Payment | null {
    return this.paymentService.findById(id);
  }

  @Get('customer/:customerId')
  findByCustomerId(@Param('customerId') customerId: string): Payment[] {
    return this.paymentService.findByCustomerId(customerId);
  }

  @Get('subscription/:subscriptionId')
  findBySubscriptionId(
    @Param('subscriptionId') subscriptionId: string,
  ): Payment[] {
    return this.paymentService.findBySubscriptionId(subscriptionId);
  }

  @Get('customer/:customerId/pending')
  getPendingPaymentsByCustomer(
    @Param('customerId') customerId: string,
  ): Payment[] {
    return this.paymentService.getPendingPaymentsByCustomer(customerId);
  }
}
