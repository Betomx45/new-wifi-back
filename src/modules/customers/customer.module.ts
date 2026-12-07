import { Module } from '@nestjs/common';
import { CustomerService } from './customer.service';
import { CustomerController } from './customer.controller';
import { InMemoryCustomerRepository } from '../../common/repositories';

@Module({
  providers: [CustomerService, InMemoryCustomerRepository],
  controllers: [CustomerController],
  exports: [CustomerService],
})
export class CustomerModule {}
