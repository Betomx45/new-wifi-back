import { Module } from '@nestjs/common';
import { IntegrationsController } from './integrations.controller';
import { UispCrmService } from './uisp-crm/uisp-crm.service';
import { IntegrationHttpService } from './integration-http.service';
import { UispNetworkService } from './uisp-network/uisp-network.service';
import { OmadaService } from './omada/omada.service';

@Module({
  controllers: [IntegrationsController],
  providers: [UispCrmService, UispNetworkService, OmadaService, IntegrationHttpService],
  exports: [UispCrmService, UispNetworkService, OmadaService],
})
export class IntegrationsModule {}
