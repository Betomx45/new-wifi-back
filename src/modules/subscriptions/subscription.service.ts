import { Injectable } from '@nestjs/common';
import {
  Subscription,
  CreateSubscriptionDto,
  UpdateSubscriptionDto,
} from '../../common/interfaces';
import { InMemorySubscriptionRepository } from '../../common/repositories';

@Injectable()
export class SubscriptionService {
  constructor(private subscriptionRepository: InMemorySubscriptionRepository) {}

  create(createSubscriptionDto: CreateSubscriptionDto): Subscription {
    const subscription: Subscription = {
      id: '',
      ...createSubscriptionDto,
      status: 'active',
      startDate: new Date(),
      renewalDate: new Date(new Date().getFullYear() + 1, new Date().getMonth(), new Date().getDate()),
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    return this.subscriptionRepository.create(subscription);
  }

  findAll(): Subscription[] {
    return this.subscriptionRepository.findAll();
  }

  findById(id: string): Subscription | null {
    return this.subscriptionRepository.findById(id);
  }

  findByCustomerId(customerId: string): Subscription | null {
    return this.subscriptionRepository.findByCustomerId(customerId);
  }

  update(
    id: string,
    updateSubscriptionDto: UpdateSubscriptionDto,
  ): Subscription | null {
    return this.subscriptionRepository.update(id, updateSubscriptionDto);
  }

  delete(id: string): boolean {
    return this.subscriptionRepository.delete(id);
  }

  suspend(id: string): Subscription | null {
    return this.subscriptionRepository.update(id, { status: 'suspended' });
  }

  activate(id: string): Subscription | null {
    return this.subscriptionRepository.update(id, { status: 'active' });
  }
}
