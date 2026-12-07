import { Injectable } from '@nestjs/common';
import { Repository, Consumption } from '../interfaces';
import { generateId } from '../utils/id-generator';

@Injectable()
export class InMemoryConsumptionRepository implements Repository<Consumption> {
  private consumptions: Map<string, Consumption> = new Map();

  constructor() {
    this.initializeMockData();
  }

  private initializeMockData() {
    const mockConsumptions: Consumption[] = [
      {
        id: 'cons-001',
        customerId: 'cust-001',
        subscriptionId: 'sub-001',
        uploadGB: 15.5,
        downloadGB: 72.3,
        totalGB: 87.8,
        quotaGB: 100,
        availableGB: 12.2,
        percentageUsed: 87.8,
        period: '2024-12',
        createdAt: new Date('2024-12-01'),
        updatedAt: new Date('2024-12-02'),
      },
      {
        id: 'cons-002',
        customerId: 'cust-002',
        subscriptionId: 'sub-002',
        uploadGB: 25.3,
        downloadGB: 125.7,
        totalGB: 151.0,
        quotaGB: 300,
        availableGB: 149.0,
        percentageUsed: 50.3,
        period: '2024-12',
        createdAt: new Date('2024-12-01'),
        updatedAt: new Date('2024-12-02'),
      },
      {
        id: 'cons-003',
        customerId: 'cust-003',
        subscriptionId: 'sub-003',
        uploadGB: 8.2,
        downloadGB: 45.6,
        totalGB: 53.8,
        quotaGB: 150,
        availableGB: 96.2,
        percentageUsed: 35.9,
        period: '2024-12',
        createdAt: new Date('2024-12-01'),
        updatedAt: new Date('2024-12-02'),
      },
    ];

    mockConsumptions.forEach((consumption) => {
      this.consumptions.set(consumption.id, { ...consumption });
    });
  }

  create(consumption: Consumption): Consumption {
    const id = generateId();
    const newConsumption: Consumption = {
      ...consumption,
      id,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    this.consumptions.set(id, newConsumption);
    return newConsumption;
  }

  findAll(): Consumption[] {
    return Array.from(this.consumptions.values());
  }

  findById(id: string): Consumption | null {
    return this.consumptions.get(id) || null;
  }

  update(id: string, updates: Partial<Consumption>): Consumption | null {
    const consumption = this.consumptions.get(id);
    if (!consumption) return null;

    const updated: Consumption = {
      ...consumption,
      ...updates,
      id: consumption.id,
      createdAt: consumption.createdAt,
      updatedAt: new Date(),
    };

    this.consumptions.set(id, updated);
    return updated;
  }

  delete(id: string): boolean {
    return this.consumptions.delete(id);
  }

  findByCustomerId(customerId: string): Consumption | null {
    for (const cons of this.consumptions.values()) {
      if (cons.customerId === customerId) {
        return cons;
      }
    }
    return null;
  }

  findBySubscriptionId(subscriptionId: string): Consumption | null {
    for (const cons of this.consumptions.values()) {
      if (cons.subscriptionId === subscriptionId) {
        return cons;
      }
    }
    return null;
  }
}
