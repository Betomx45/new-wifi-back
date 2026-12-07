import { Injectable } from '@nestjs/common';
import { IInfrastructureProvider } from './infrastructure-provider.interface';

@Injectable()
export class MockOmadaProvider implements IInfrastructureProvider {
  async getDeviceStatus(
    deviceId: string,
  ): Promise<{ status: 'online' | 'offline'; signalStrength: number }> {
    console.log(
      `[MOCK OMADA] Getting device status for device ${deviceId}`,
    );
    return {
      status: 'online',
      signalStrength: Math.floor(Math.random() * 100),
    };
  }

  async suspendService(
    customerId: string,
  ): Promise<{ success: boolean }> {
    console.log(
      `[MOCK OMADA] Suspending service for customer ${customerId}`,
    );
    return { success: true };
  }

  async reactivateService(
    customerId: string,
  ): Promise<{ success: boolean }> {
    console.log(
      `[MOCK OMADA] Reactivating service for customer ${customerId}`,
    );
    return { success: true };
  }
}
