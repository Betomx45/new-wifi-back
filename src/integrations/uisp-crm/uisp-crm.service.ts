import { Injectable, Logger, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import { validateHeaderValue } from 'node:http';
import { IntegrationHttpService } from '../integration-http.service';

interface Configuration {
  base: URL;
  key: string;
  timeout: number;
  caFile?: string;
  servername?: string;
}

@Injectable()
export class UispCrmService implements OnModuleInit {
  constructor(private readonly http: IntegrationHttpService) {}

  onModuleInit(): void {
    if (this.status().state === 'misconfigured') {
      Logger.warn('UISP CRM no está disponible: revisa la configuración.', UispCrmService.name);
    }
  }

  private config(): Configuration | null {
    if (process.env.UISP_CRM_ENABLED !== 'true') return null;
    const base = process.env.UISP_CRM_BASE_URL;
    const key = process.env.UISP_CRM_API_KEY;
    const timeout = Number(process.env.UISP_CRM_TIMEOUT || '15000');
    const caFile = process.env.UISP_CRM_CA_FILE || undefined;
    const servername = process.env.UISP_CRM_TLS_SERVER_NAME || undefined;
    if (!base || !key || !Number.isInteger(timeout) || timeout < 1000 || timeout > 120000) return null;
    if (servername && (!caFile || servername.length > 253 || !/^(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/.test(servername))) return null;
    try {
      const url = new URL(base.endsWith('/') ? base : `${base}/`);
      if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) return null;
      validateHeaderValue('X-Auth-App-Key', key);
      return { base: url, key, timeout, caFile, servername };
    } catch {
      return null;
    }
  }

  status() {
    const enabled = process.env.UISP_CRM_ENABLED;
    return { state: !enabled || enabled === 'false' ? 'disabled' : enabled === 'true' && this.config() ? 'configured' : 'misconfigured' };
  }

  async clients(limit: number, offset: number): Promise<Record<string, unknown>[]> {
    const result = await this.get(`clients?limit=${limit}&offset=${offset}`);
    if (!Array.isArray(result) || !result.every(isRecord)) {
      throw new ServiceUnavailableException('UISP CRM devolvió una respuesta de clientes no válida.');
    }
    return result;
  }

  async client(id: string): Promise<Record<string, unknown>> {
    const result = await this.get(`clients/${id}`);
    if (!isRecord(result)) throw new ServiceUnavailableException('UISP CRM devolvió un cliente no válido.');
    return result;
  }

  async services(id: number): Promise<Record<string, unknown>[]> {
    const result = await this.get(`clients/services?clientId=${id}`);
    if (!Array.isArray(result) || !result.every(isRecord)) throw new ServiceUnavailableException('UISP CRM devolvió servicios no válidos.');
    return result;
  }

  async invoices(id: number): Promise<Record<string, unknown>[]> {
    const result = await this.get(`invoices?clientId=${id}&limit=12&order=createdDate&direction=DESC`);
    if (!Array.isArray(result) || !result.every(isRecord)) throw new ServiceUnavailableException('UISP CRM devolvió facturas no válidas.');
    return result;
  }

  private get(path: string): Promise<unknown> {
    const config = this.config();
    if (!config) throw new ServiceUnavailableException('UISP CRM está deshabilitado o su configuración es incompleta.');
    return this.http.get(new URL(path, config.base), { 'X-Auth-App-Key': config.key }, config.timeout, config.caFile, config.servername);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
