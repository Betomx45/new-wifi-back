import { BadRequestException, Controller, Get, Param, Query } from '@nestjs/common';
import { UispCrmService } from './uisp-crm/uisp-crm.service';
import { UispNetworkService } from './uisp-network/uisp-network.service';
import { OmadaService } from './omada/omada.service';

@Controller('api/integrations')
export class IntegrationsController {
  constructor(private readonly crm: UispCrmService, private readonly network: UispNetworkService, private readonly omada: OmadaService) {}

  @Get('status')
  status() {
    return {
      uispCrm: this.crm.status(),
      omada: this.omada.status(),
      uispNetwork: this.network.status(),
      synchronization: { state: 'not_implemented' },
    };
  }

  @Get('uisp/network/devices')
  networkDevices() {
    return this.network.devices();
  }

  @Get('omada/devices')
  omadaDevices(@Query('page') page?: string, @Query('pageSize') pageSize?: string) {
    return this.omada.list('devices', this.pageNumber(page, 1, 100000), this.pageNumber(pageSize, 25, 100));
  }

  @Get('omada/clients')
  omadaClients(@Query('page') page?: string, @Query('pageSize') pageSize?: string) {
    return this.omada.list('clients', this.pageNumber(page, 1, 100000), this.pageNumber(pageSize, 25, 100));
  }

  private pageNumber(value: string | undefined, fallback: number, max: number): number {
    if (value === undefined) return fallback;
    if (!/^[1-9]\d*$/.test(value)) throw new BadRequestException('Paginación no válida.');
    const number = Number(value);
    if (!Number.isSafeInteger(number) || number > max) throw new BadRequestException('Paginación no válida.');
    return number;
  }

  @Get('uisp/crm/clients')
  clients(@Query('limit') limit?: string, @Query('offset') offset?: string) {
    const parse = (value: string | undefined, fallback: number, max: number) => {
      if (value === undefined) return fallback;
      if (!/^(0|[1-9]\d*)$/.test(value)) throw new BadRequestException('Paginación no válida.');
      const number = Number(value);
      if (!Number.isSafeInteger(number) || number > max) throw new BadRequestException('Paginación no válida.');
      return number;
    };
    const pageSize = parse(limit, 100, 1000);
    if (pageSize < 1) throw new BadRequestException('El límite debe ser mayor que cero.');
    return this.crm.clients(pageSize, parse(offset, 0, 10000000));
  }

  @Get('uisp/crm/clients/:id')
  client(@Param('id') id: string) {
    if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) {
      throw new BadRequestException('ID de cliente no válido.');
    }
    return this.crm.client(id);
  }
}
