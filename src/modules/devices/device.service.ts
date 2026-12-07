import { Injectable } from '@nestjs/common';
import { Device, UpdateDeviceDto } from '../../common/interfaces';
import { InMemoryDeviceRepository } from '../../common/repositories';

@Injectable()
export class DeviceService {
  constructor(private deviceRepository: InMemoryDeviceRepository) {}

  findAll(): Device[] {
    return this.deviceRepository.findAll();
  }

  findById(id: string): Device | null {
    return this.deviceRepository.findById(id);
  }

  findByCustomerId(customerId: string): Device[] {
    return this.deviceRepository.findByCustomerId(customerId);
  }

  update(id: string, updateDeviceDto: UpdateDeviceDto): Device | null {
    return this.deviceRepository.update(id, updateDeviceDto);
  }

  updateStatus(
    id: string,
    status: 'online' | 'offline',
  ): Device | null {
    return this.deviceRepository.update(id, { 
      status,
      lastSeen: new Date(),
    });
  }

  updateMetrics(
    id: string,
    uploadMbps: number,
    downloadMbps: number,
  ): Device | null {
    return this.deviceRepository.update(id, {
      uploadMbps,
      downloadMbps,
      lastSeen: new Date(),
    });
  }
}
