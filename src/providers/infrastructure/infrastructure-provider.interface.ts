export interface IInfrastructureProvider {
  getDeviceStatus(deviceId: string): Promise<{
    status: 'online' | 'offline';
    signalStrength: number;
  }>;
  suspendService(customerId: string): Promise<{ success: boolean }>;
  reactivateService(customerId: string): Promise<{ success: boolean }>;
}
