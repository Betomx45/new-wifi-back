import { All, Controller, ServiceUnavailableException } from '@nestjs/common';

@Controller('api')
export class UnavailableController {
  @All([
    'subscriptions', 'subscriptions/*path', 'payments', 'payments/*path',
    'consumption', 'consumption/*path', 'devices', 'devices/*path',
  ])
  unavailable(): never {
    throw new ServiceUnavailableException('La integración aún no está disponible.');
  }
}
