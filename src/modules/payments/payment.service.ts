import { Injectable } from '@nestjs/common';
import {
  Payment,
  CreatePaymentDto,
  PaymentResultDto,
} from '../../common/interfaces';
import { InMemoryPaymentRepository } from '../../common/repositories';
import { MockPaymentProvider } from '../../providers';
import { generateId } from '../../common/utils/id-generator';

@Injectable()
export class PaymentService {
  constructor(
    private paymentRepository: InMemoryPaymentRepository,
    private paymentProvider: MockPaymentProvider,
  ) {}

  async createPayment(createPaymentDto: CreatePaymentDto): Promise<Payment> {
    const payment: Payment = {
      id: '',
      ...createPaymentDto,
      currency: 'MXN',
      reference: `REF-${Date.now()}-${generateId().substring(0, 8)}`,
      status: 'pending',
      description: createPaymentDto.description ?? 'Pago simulado',
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    return this.paymentRepository.create(payment);
  }

  async processPayment(
    paymentId: string,
  ): Promise<PaymentResultDto | null> {
    const payment = this.paymentRepository.findById(paymentId);
    if (!payment) {
      return null;
    }

    const result = await this.paymentProvider.processPayment(
      payment.amount,
      payment.reference,
    );

    const updatedPayment = this.paymentRepository.update(paymentId, {
      status: result.status,
    });

    if (!updatedPayment) {
      return null;
    }

    return {
      id: updatedPayment.id,
      status: updatedPayment.status,
      reference: updatedPayment.reference,
      message: result.message,
      timestamp: new Date(),
    };
  }

  findAll(): Payment[] {
    return this.paymentRepository.findAll();
  }

  findById(id: string): Payment | null {
    return this.paymentRepository.findById(id);
  }

  findByCustomerId(customerId: string): Payment[] {
    return this.paymentRepository.findByCustomerId(customerId);
  }

  findBySubscriptionId(subscriptionId: string): Payment[] {
    return this.paymentRepository.findBySubscriptionId(subscriptionId);
  }

  getPaymentsByCustomer(customerId: string): Payment[] {
    return this.paymentRepository.findByCustomerId(customerId);
  }

  getPendingPaymentsByCustomer(customerId: string): Payment[] {
    return this.getPaymentsByCustomer(customerId).filter(
      (p) => p.status === 'pending',
    );
  }
}
