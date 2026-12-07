import { Controller, Get, Post, Body, Param, Put, Delete, NotFoundException } from '@nestjs/common';
import { CustomerService } from './customer.service';
import type {
  Customer,
  CreateCustomerDto,
  UpdateCustomerDto,
} from '../../common/interfaces';

@Controller('api/customers')
export class CustomerController {
  constructor(private customerService: CustomerService) {}

  @Post()
  create(@Body() createCustomerDto: CreateCustomerDto): Customer {
    return this.customerService.create(createCustomerDto);
  }

  @Get()
  findAll(): Customer[] {
    return this.customerService.findAll();
  }

  @Get(':id')
  findById(@Param('id') id: string): Customer {
    const customer = this.customerService.findById(id);
    if (!customer) throw new NotFoundException('El cliente no existe.');
    return customer;
  }

  @Put(':id')
  update(
    @Param('id') id: string,
    @Body() updateCustomerDto: UpdateCustomerDto,
  ): Customer | null {
    return this.customerService.update(id, updateCustomerDto);
  }

  @Delete(':id')
  delete(@Param('id') id: string): { success: boolean } {
    const result = this.customerService.delete(id);
    return { success: result };
  }

  @Put(':id/service-status')
  updateServiceStatus(
    @Param('id') id: string,
    @Body() { status }: { status: 'active' | 'suspended' | 'inactive' },
  ): Customer | null {
    return this.customerService.updateServiceStatus(id, status);
  }
}
