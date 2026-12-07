export interface Device {
  id: string;
  customerId: string;
  name: string;
  macAddress: string;
  ipAddress: string;
  status: 'online' | 'offline';
  signalStrength: number;
  uploadMbps: number;
  downloadMbps: number;
  lastSeen: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface UpdateDeviceDto {
  name?: string;
  status?: 'online' | 'offline';
  uploadMbps?: number;
  downloadMbps?: number;
}
