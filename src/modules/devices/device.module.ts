import { Module } from '@nestjs/common';
import { DeviceService } from './device.service';
import { DeviceController } from './device.controller';
import { InMemoryDeviceRepository } from '../../common/repositories';

@Module({
  providers: [DeviceService, InMemoryDeviceRepository],
  controllers: [DeviceController],
  exports: [DeviceService],
})
export class DeviceModule {}
