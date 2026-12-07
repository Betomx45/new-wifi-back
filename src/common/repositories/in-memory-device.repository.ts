import { Injectable } from '@nestjs/common';
import { Repository, Device } from '../interfaces';
import { generateId } from '../utils/id-generator';

@Injectable()
export class InMemoryDeviceRepository implements Repository<Device> {
  private devices: Map<string, Device> = new Map();

  constructor() {
    this.initializeMockData();
  }

  private initializeMockData() {
    const mockDevices: Device[] = [
      {
        id: 'dev-001',
        customerId: 'cust-001',
        name: 'Router TP-Link',
        macAddress: 'AA:BB:CC:DD:EE:01',
        ipAddress: '192.168.1.1',
        status: 'offline',
        signalStrength: 0,
        uploadMbps: 0,
        downloadMbps: 0,
        lastSeen: new Date('2024-12-01T18:00:00'),
        createdAt: new Date('2024-01-15'),
        updatedAt: new Date('2024-12-02'),
      },
      {
        id: 'dev-002',
        customerId: 'cust-002',
        name: 'Router Ubiquiti',
        macAddress: 'AA:BB:CC:DD:EE:02',
        ipAddress: '192.168.2.1',
        status: 'online',
        signalStrength: 95,
        uploadMbps: 50.5,
        downloadMbps: 120.3,
        lastSeen: new Date('2024-12-02T14:00:00'),
        createdAt: new Date('2024-02-10'),
        updatedAt: new Date('2024-12-02'),
      },
      {
        id: 'dev-003',
        customerId: 'cust-003',
        name: 'Router Mikrotik',
        macAddress: 'AA:BB:CC:DD:EE:03',
        ipAddress: '192.168.3.1',
        status: 'online',
        signalStrength: 88,
        uploadMbps: 35.2,
        downloadMbps: 95.8,
        lastSeen: new Date('2024-12-02T14:30:00'),
        createdAt: new Date('2024-03-05'),
        updatedAt: new Date('2024-12-02'),
      },
    ];

    mockDevices.forEach((device) => {
      this.devices.set(device.id, { ...device });
    });
  }

  create(device: Device): Device {
    const id = generateId();
    const newDevice: Device = {
      ...device,
      id,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    this.devices.set(id, newDevice);
    return newDevice;
  }

  findAll(): Device[] {
    return Array.from(this.devices.values());
  }

  findById(id: string): Device | null {
    return this.devices.get(id) || null;
  }

  update(id: string, updates: Partial<Device>): Device | null {
    const device = this.devices.get(id);
    if (!device) return null;

    const updated: Device = {
      ...device,
      ...updates,
      id: device.id,
      createdAt: device.createdAt,
      updatedAt: new Date(),
    };

    this.devices.set(id, updated);
    return updated;
  }

  delete(id: string): boolean {
    return this.devices.delete(id);
  }

  findByCustomerId(customerId: string): Device[] {
    return Array.from(this.devices.values()).filter(
      (d) => d.customerId === customerId,
    );
  }
}
