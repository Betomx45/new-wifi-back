import { Injectable } from '@nestjs/common';
import { IPaymentProvider } from './payment-provider.interface';

@Injectable()
export class MockPaymentProvider implements IPaymentProvider {
  async processPayment(
    amount: number,
    reference: string,
  ): Promise<{ status: 'approved' | 'rejected' | 'pending'; message: string }> {
    console.log(
      `[MOCK PAYMENT] Processing payment of $${amount} with reference ${reference}`,
    );

    // Simulación: 80% de probabilidad de aprobación
    const random = Math.random();
    if (random < 0.8) {
      return {
        status: 'approved',
        message: `Pago simulado aprobado por $${amount} MXN. Referencia: ${reference}`,
      };
    } else if (random < 0.95) {
      return {
        status: 'rejected',
        message: 'Pago simulado rechazado. Fondos insuficientes.',
      };
    } else {
      return {
        status: 'pending',
        message: 'Pago simulado pendiente de confirmación.',
      };
    }
  }

  async getPaymentStatus(reference: string): Promise<{ status: string }> {
    console.log(`[MOCK PAYMENT] Checking payment status for reference ${reference}`);
    return {
      status: 'approved',
    };
  }
}
