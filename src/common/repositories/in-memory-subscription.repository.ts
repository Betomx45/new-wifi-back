import { Injectable } from '@nestjs/common';
import { Repository, Subscription } from '../interfaces';
import { generateId } from '../utils/id-generator';

@Injectable()
export class InMemorySubscriptionRepository
  implements Repository<Subscription>
{
  private subscriptions: Map<string, Subscription> = new Map();

  constructor() {
    this.initializeMockData();
  }

  private initializeMockData() {
    const mockSubscriptions: Subscription[] = [
      {
        id: 'sub-001',
        customerId: 'cust-001',
        planName: 'Plan Básico',
        baseMonthlyCost: 299,
        quotaGB: 100,
        status: 'suspended',
        startDate: new Date('2024-01-15'),
        renewalDate: new Date('2024-12-15'),
        createdAt: new Date('2024-01-15'),
        updatedAt: new Date('2024-11-28'),
      },
      {
        id: 'sub-002',
        customerId: 'cust-002',
        planName: 'Plan Premium',
        baseMonthlyCost: 499,
        quotaGB: 300,
        status: 'active',
        startDate: new Date('2024-02-10'),
        renewalDate: new Date('2025-02-10'),
        createdAt: new Date('2024-02-10'),
        updatedAt: new Date('2024-02-10'),
      },
      {
        id: 'sub-003',
        customerId: 'cust-003',
        planName: 'Plan Estándar',
        baseMonthlyCost: 399,
        quotaGB: 150,
        status: 'active',
        startDate: new Date('2024-03-05'),
        renewalDate: new Date('2025-03-05'),
        createdAt: new Date('2024-03-05'),
        updatedAt: new Date('2024-03-05'),
      },
    ];

    mockSubscriptions.forEach((subscription) => {
      this.subscriptions.set(subscription.id, { ...subscription });
    });
  }

  create(subscription: Subscription): Subscription {
    const id = generateId();
    const newSubscription: Subscription = {
      ...subscription,
      id,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    this.subscriptions.set(id, newSubscription);
    return newSubscription;
  }

  findAll(): Subscription[] {
    return Array.from(this.subscriptions.values());
  }

  findById(id: string): Subscription | null {
    return this.subscriptions.get(id) || null;
  }

  update(id: string, updates: Partial<Subscription>): Subscription | null {
    const subscription = this.subscriptions.get(id);
    if (!subscription) return null;

    const updated: Subscription = {
      ...subscription,
      ...updates,
      id: subscription.id,
      createdAt: subscription.createdAt,
      updatedAt: new Date(),
    };

    this.subscriptions.set(id, updated);
    return updated;
  }

  delete(id: string): boolean {
    return this.subscriptions.delete(id);
  }

  findByCustomerId(customerId: string): Subscription | null {
    for (const sub of this.subscriptions.values()) {
      if (sub.customerId === customerId) {
        return sub;
      }
    }
    return null;
  }
}
