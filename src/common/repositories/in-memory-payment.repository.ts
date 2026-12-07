import { Injectable } from '@nestjs/common';
import { Repository, Payment } from '../interfaces';
import { generateId } from '../utils/id-generator';

@Injectable()
export class InMemoryPaymentRepository implements Repository<Payment> {
  private payments: Map<string, Payment> = new Map();

  constructor() {
    this.initializeMockData();
  }

  private initializeMockData() {
    const mockPayments: Payment[] = [
      {
        id: 'pay-001',
        customerId: 'cust-001',
        subscriptionId: 'sub-001',
        amount: 299,
        currency: 'MXN',
        method: 'in_person',
        status: 'approved',
        type: 'subscription',
        reference: 'REF-20241101-001',
        description: 'Pago presencial - Noviembre 2024',
        createdAt: new Date('2024-11-01'),
        updatedAt: new Date('2024-11-01'),
      },
      {
        id: 'pay-002',
        customerId: 'cust-001',
        subscriptionId: 'sub-001',
        amount: 299,
        currency: 'MXN',
        method: 'in_person',
        status: 'pending',
        type: 'subscription',
        reference: 'REF-20241201-001',
        description: 'Pago presencial - Diciembre 2024',
        createdAt: new Date('2024-12-02'),
        updatedAt: new Date('2024-12-02'),
      },
    ];

    mockPayments.forEach((payment) => {
      this.payments.set(payment.id, { ...payment });
    });
  }

  create(payment: Payment): Payment {
    const id = generateId();
    const newPayment: Payment = {
      ...payment,
      id,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    this.payments.set(id, newPayment);
    return newPayment;
  }

  findAll(): Payment[] {
    return Array.from(this.payments.values());
  }

  findById(id: string): Payment | null {
    return this.payments.get(id) || null;
  }

  update(id: string, updates: Partial<Payment>): Payment | null {
    const payment = this.payments.get(id);
    if (!payment) return null;

    const updated: Payment = {
      ...payment,
      ...updates,
      id: payment.id,
      createdAt: payment.createdAt,
      updatedAt: new Date(),
    };

    this.payments.set(id, updated);
    return updated;
  }

  delete(id: string): boolean {
    return this.payments.delete(id);
  }

  findByCustomerId(customerId: string): Payment[] {
    return Array.from(this.payments.values()).filter(
      (p) => p.customerId === customerId,
    );
  }

  findBySubscriptionId(subscriptionId: string): Payment[] {
    return Array.from(this.payments.values()).filter(
      (p) => p.subscriptionId === subscriptionId,
    );
  }
}
