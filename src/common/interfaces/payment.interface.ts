export type PaymentMethod = 'credit_card' | 'in_person';
export type PaymentStatus = 'pending' | 'approved' | 'rejected';
export type PaymentType = 'subscription' | 'recharge';

export interface Payment {
  id: string;
  customerId: string;
  subscriptionId: string;
  amount: number;
  currency: string;
  method: PaymentMethod;
  status: PaymentStatus;
  type: PaymentType;
  reference: string;
  description: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreatePaymentDto {
  customerId: string;
  subscriptionId: string;
  amount: number;
  method: PaymentMethod;
  type: PaymentType;
  description?: string;
}

export interface PaymentResultDto {
  id: string;
  status: PaymentStatus;
  reference: string;
  message: string;
  timestamp: Date;
}
