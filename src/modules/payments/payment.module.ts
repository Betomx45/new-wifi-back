import { Module } from '@nestjs/common';
import { PaymentService } from './payment.service';
import { PaymentController } from './payment.controller';
import { InMemoryPaymentRepository } from '../../common/repositories';
import { MockPaymentProvider } from '../../providers';

@Module({
  providers: [PaymentService, InMemoryPaymentRepository, MockPaymentProvider],
  controllers: [PaymentController],
  exports: [PaymentService],
})
export class PaymentModule {}
