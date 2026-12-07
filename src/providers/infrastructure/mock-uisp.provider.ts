import { Injectable } from '@nestjs/common';
import { IInfrastructureProvider } from './infrastructure-provider.interface';

@Injectable()
export class MockUispProvider implements IInfrastructureProvider {
  async getDeviceStatus(
    deviceId: string,
  ): Promise<{ status: 'online' | 'offline'; signalStrength: number }> {
    console.log(
      `[MOCK UISP] Getting device status for device ${deviceId}`,
    );
    return {
      status: Math.random() > 0.3 ? 'online' : 'offline',
      signalStrength: Math.floor(Math.random() * 100),
    };
  }

  async suspendService(
    customerId: string,
  ): Promise<{ success: boolean }> {
    console.log(
      `[MOCK UISP] Suspending service for customer ${customerId}`,
    );
    return { success: true };
  }

  async reactivateService(
    customerId: string,
  ): Promise<{ success: boolean }> {
    console.log(
      `[MOCK UISP] Reactivating service for customer ${customerId}`,
    );
    return { success: true };
  }
}
