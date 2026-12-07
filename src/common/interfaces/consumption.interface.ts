export interface Consumption {
  id: string;
  customerId: string;
  subscriptionId: string;
  uploadGB: number;
  downloadGB: number;
  totalGB: number;
  quotaGB: number;
  availableGB: number;
  percentageUsed: number;
  period: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface UpdateConsumptionDto {
  uploadGB?: number;
  downloadGB?: number;
}

export interface ConsumptionAlertDto {
  customerId: string;
  subscriptionId: string;
  percentageUsed: number;
  message: string;
}
