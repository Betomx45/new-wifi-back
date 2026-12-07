import { Injectable } from '@nestjs/common';
import {
  Consumption,
  UpdateConsumptionDto,
} from '../../common/interfaces';
import { InMemoryConsumptionRepository } from '../../common/repositories';

@Injectable()
export class ConsumptionService {
  constructor(private consumptionRepository: InMemoryConsumptionRepository) {}

  findAll(): Consumption[] {
    return this.consumptionRepository.findAll();
  }

  findById(id: string): Consumption | null {
    return this.consumptionRepository.findById(id);
  }

  findByCustomerId(customerId: string): Consumption | null {
    return this.consumptionRepository.findByCustomerId(customerId);
  }

  findBySubscriptionId(subscriptionId: string): Consumption | null {
    return this.consumptionRepository.findBySubscriptionId(subscriptionId);
  }

  update(
    id: string,
    updateConsumptionDto: UpdateConsumptionDto,
  ): Consumption | null {
    const consumption = this.consumptionRepository.findById(id);
    if (!consumption) return null;

    const uploadGB = updateConsumptionDto.uploadGB ?? consumption.uploadGB;
    const downloadGB = updateConsumptionDto.downloadGB ?? consumption.downloadGB;
    const totalGB = uploadGB + downloadGB;
    const availableGB = consumption.quotaGB - totalGB;
    const percentageUsed = (totalGB / consumption.quotaGB) * 100;

    return this.consumptionRepository.update(id, {
      uploadGB,
      downloadGB,
      totalGB,
      availableGB,
      percentageUsed,
    });
  }

  addConsumption(
    id: string,
    uploadGB: number,
    downloadGB: number,
  ): Consumption | null {
    const consumption = this.consumptionRepository.findById(id);
    if (!consumption) return null;

    const newUploadGB = consumption.uploadGB + uploadGB;
    const newDownloadGB = consumption.downloadGB + downloadGB;
    const totalGB = newUploadGB + newDownloadGB;
    const availableGB = consumption.quotaGB - totalGB;
    const percentageUsed = (totalGB / consumption.quotaGB) * 100;

    return this.consumptionRepository.update(id, {
      uploadGB: newUploadGB,
      downloadGB: newDownloadGB,
      totalGB,
      availableGB,
      percentageUsed,
    });
  }

  addRecharge(id: string, addGB: number): Consumption | null {
    const consumption = this.consumptionRepository.findById(id);
    if (!consumption) return null;

    const newQuotaGB = consumption.quotaGB + addGB;
    const availableGB = newQuotaGB - consumption.totalGB;
    const percentageUsed = (consumption.totalGB / newQuotaGB) * 100;

    return this.consumptionRepository.update(id, {
      quotaGB: newQuotaGB,
      availableGB,
      percentageUsed,
    });
  }

  reset(id: string): Consumption | null {
    const consumption = this.consumptionRepository.findById(id);
    if (!consumption) return null;

    const currentDate = new Date();
    const period = `${currentDate.getFullYear()}-${String(currentDate.getMonth() + 1).padStart(2, '0')}`;

    return this.consumptionRepository.update(id, {
      uploadGB: 0,
      downloadGB: 0,
      totalGB: 0,
      availableGB: consumption.quotaGB,
      percentageUsed: 0,
      period,
    });
  }
}
