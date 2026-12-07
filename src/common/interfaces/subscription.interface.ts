export interface Subscription {
  id: string;
  customerId: string;
  planName: string;
  baseMonthlyCost: number;
  quotaGB: number;
  status: 'active' | 'suspended' | 'cancelled';
  startDate: Date;
  renewalDate: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateSubscriptionDto {
  customerId: string;
  planName: string;
  baseMonthlyCost: number;
  quotaGB: number;
}

export interface UpdateSubscriptionDto {
  planName?: string;
  baseMonthlyCost?: number;
  quotaGB?: number;
  status?: 'active' | 'suspended' | 'cancelled';
}
