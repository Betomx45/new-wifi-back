import { Controller, Get, Param, Put, Body } from '@nestjs/common';
import { DeviceService } from './device.service';
import type { Device, UpdateDeviceDto } from '../../common/interfaces';

@Controller('api/devices')
export class DeviceController {
  constructor(private deviceService: DeviceService) {}

  @Get()
  findAll(): Device[] {
    return this.deviceService.findAll();
  }

  @Get(':id')
  findById(@Param('id') id: string): Device | null {
    return this.deviceService.findById(id);
  }

  @Get('customer/:customerId')
  findByCustomerId(@Param('customerId') customerId: string): Device[] {
    return this.deviceService.findByCustomerId(customerId);
  }

  @Put(':id')
  update(
    @Param('id') id: string,
    @Body() updateDeviceDto: UpdateDeviceDto,
  ): Device | null {
    return this.deviceService.update(id, updateDeviceDto);
  }

  @Put(':id/status')
  updateStatus(
    @Param('id') id: string,
    @Body() { status }: { status: 'online' | 'offline' },
  ): Device | null {
    return this.deviceService.updateStatus(id, status);
  }

  @Put(':id/metrics')
  updateMetrics(
    @Param('id') id: string,
    @Body() { uploadMbps, downloadMbps }: { uploadMbps: number; downloadMbps: number },
  ): Device | null {
    return this.deviceService.updateMetrics(id, uploadMbps, downloadMbps);
  }
}
