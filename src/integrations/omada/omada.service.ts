import { BadGatewayException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { validateHeaderValue } from 'node:http';
import { IntegrationHttpService } from '../integration-http.service';
import { httpsUrl, isRecord, scalar, timeoutValue, tlsNameValid } from '../monitoring-utils';

export interface OmadaAccessControlPolicy extends Record<string, unknown> {
  type: number;
}

export interface OmadaAccessControlConfiguration extends Record<string, unknown> {
  preAuthAccessEnable: boolean;
  preAuthAccessPolicies: OmadaAccessControlPolicy[];
  freeAuthClientEnable: boolean;
  freeAuthClientPolicies: OmadaAccessControlPolicy[];
}

export interface OmadaAccessControlUpdateResponse {
  errorCode: number;
  msg: string;
}

export interface OmadaPastSession {
  ip: string;
  mac: string | null;
  downloadBytes: number;
  uploadBytes: number;
  firstSeen: number;
  lastSeen: number;
}

export interface OmadaConnectedClient {
  ip: string;
  mac: string | null;
  active: boolean | null;
  wireless: boolean | null;
  ssid: string | null;
  connectionType: string | null;
  trafficDownBytes: number | null;
  trafficUpBytes: number | null;
  uptimeSeconds: number | null;
  lastSeen: string | null;
}

@Injectable()
export class OmadaService {
  private token: { value: string; expiresAt: number } | null = null;
  private authenticating: Promise<string> | null = null;

  constructor(private readonly http: IntegrationHttpService) {}

  private commonConfig() {
    if (process.env.OMADA_ENABLED !== 'true') return null;
    const base = httpsUrl(process.env.OMADA_BASE_URL);
    const id = process.env.OMADA_ID;
    const site = process.env.OMADA_SITE_ID;
    const timeout = timeoutValue(process.env.OMADA_TIMEOUT);
    const caFile = process.env.OMADA_CA_FILE || undefined;
    const servername = process.env.OMADA_TLS_SERVER_NAME || undefined;
    if (!base || base.pathname !== '/' || !id || !site || !timeout ||
      !/^[a-zA-Z0-9_-]+$/.test(id) || !/^[a-zA-Z0-9_-]+$/.test(site) || !tlsNameValid(servername, caFile)) return null;
    return { base, id, site, timeout, caFile, servername };
  }

  private config() {
    const common = this.commonConfig();
    const clientId = process.env.OMADA_CLIENT_ID;
    const secret = process.env.OMADA_CLIENT_SECRET;
    if (!common || !clientId || !secret) return null;
    return { ...common, clientId, secret };
  }

  status() {
    const enabled = process.env.OMADA_ENABLED;
    return { state: !enabled || enabled === 'false' ? 'disabled' : enabled === 'true' && this.config() ? 'configured' : 'misconfigured' };
  }

  private async accessToken(config: NonNullable<ReturnType<OmadaService['config']>>): Promise<string> {
    if (this.token && this.token.expiresAt > Date.now()) return this.token.value;
    if (this.authenticating) return this.authenticating;
    this.authenticating = (async () => {
      const result = await this.http.postFor(new URL('openapi/authorize/token?grant_type=client_credentials', config.base),
        { omadacId: config.id, client_id: config.clientId, client_secret: config.secret }, {}, config.timeout, 'Omada', config.caFile, config.servername);
      if (!isRecord(result) || result.errorCode !== 0 || !isRecord(result.result) || typeof result.result.accessToken !== 'string' || !result.result.accessToken) {
        throw new BadGatewayException('Omada rechazó la autenticación o devolvió una respuesta no válida.');
      }
      const value = result.result.accessToken;
      try { validateHeaderValue('Authorization', `AccessToken=${value}`); } catch {
        throw new BadGatewayException('Omada devolvió un token no válido.');
      }
      const expiresIn = result.result.expiresIn;
      if (typeof expiresIn === 'number' && Number.isFinite(expiresIn) && expiresIn > 60) {
        this.token = { value, expiresAt: Date.now() + Math.min(expiresIn - 60, 86400) * 1000 };
      }
      return value;
    })();
    try { return await this.authenticating; } finally { this.authenticating = null; }
  }

  async list(kind: 'devices' | 'clients', page: number, pageSize: number) {
    const config = this.config();
    if (!config) throw new ServiceUnavailableException('Omada está deshabilitado o su configuración es incompleta.');
    const token = await this.accessToken(config);
    const headers = { Authorization: `AccessToken=${token}` };
    const prefix = `openapi/${kind === 'clients' ? 'v2' : 'v1'}/${encodeURIComponent(config.id)}/sites/${encodeURIComponent(config.site)}/${kind}`;
    const url = new URL(prefix, config.base);
    let response: unknown;
    try {
      if (kind === 'devices') {
        url.searchParams.set('page', String(page));
        url.searchParams.set('pageSize', String(pageSize));
        response = await this.http.getFor(url, headers, config.timeout, 'Omada', config.caFile, config.servername);
      } else {
        response = await this.http.postFor(url, { page, pageSize, scope: 1 }, headers, config.timeout, 'Omada', config.caFile, config.servername);
      }
    } catch (error) {
      this.token = null;
      throw error;
    }
    if (!isRecord(response) || response.errorCode !== 0 || !isRecord(response.result) || !Array.isArray(response.result.data) || !response.result.data.every(isRecord)) {
      this.token = null;
      throw new BadGatewayException(`Omada devolvió una respuesta de ${kind === 'devices' ? 'dispositivos' : 'clientes'} no válida.`);
    }
    const fields = kind === 'devices'
      ? ['name', 'mac', 'ip', 'type', 'model', 'status', 'lastSeen', 'uptime', 'cpuUtil', 'memUtil']
      : ['name', 'mac', 'ip', 'ssid', 'connectDevType', 'deviceType', 'lastSeen', 'signalLevel', 'rssi', 'vid'];
    const data = response.result.data.map(item => Object.fromEntries(fields.map(field => [field, scalar(item[field])])));
    const total = response.result.totalRows;
    return { data, total: typeof total === 'number' && Number.isSafeInteger(total) && total >= 0 ? total : null };
  }

  async connectedClients(): Promise<OmadaConnectedClient[]> {
    const config = this.config();
    if (!config) throw new ServiceUnavailableException('Omada está deshabilitado o su configuración de cliente está incompleta.');
    const headers = await this.accessHeaders(config);
    const url = new URL(`openapi/v2/${encodeURIComponent(config.id)}/sites/${encodeURIComponent(config.site)}/clients`, config.base);
    const pageSize = 100;
    const maxPages = 50;
    const clients: OmadaConnectedClient[] = [];
    const number = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
    for (let page = 1; page <= maxPages; page++) {
      const response = await this.http.postFor(url, { page, pageSize, scope: 1 }, headers, config.timeout,
        'Omada', config.caFile, config.servername);
      if (!isRecord(response) || response.errorCode !== 0 || !isRecord(response.result) ||
        !Array.isArray(response.result.data) || !response.result.data.every(isRecord) ||
        typeof response.result.totalRows !== 'number') {
        throw this.omadaResponseError(response, 'Omada devolvió una lista de clientes no válida.');
      }
      for (const client of response.result.data) {
        if (typeof client.ip !== 'string' || !client.ip) continue;
        const lastSeen = number(client.lastSeen);
        clients.push({
          ip: client.ip,
          mac: typeof client.mac === 'string' ? client.mac : null,
          active: typeof client.active === 'boolean' ? client.active : null,
          wireless: typeof client.wireless === 'boolean' ? client.wireless : null,
          ssid: typeof client.ssid === 'string' && client.ssid ? client.ssid : null,
          connectionType: typeof client.connectDevType === 'string' ? client.connectDevType : null,
          trafficDownBytes: number(client.trafficDown),
          trafficUpBytes: number(client.trafficUp),
          uptimeSeconds: number(client.uptime),
          lastSeen: lastSeen === null ? null : new Date(lastSeen).toISOString(),
        });
      }
      if (page * pageSize >= response.result.totalRows) break;
    }
    return clients;
  }

  /** Sesiones terminadas (Insight > Past Connection); Omada conserva hasta 30 días. */
  async pastSessions(sinceMs: number): Promise<OmadaPastSession[]> {
    const config = this.config();
    if (!config) throw new ServiceUnavailableException('Omada está deshabilitado o su configuración de cliente está incompleta.');
    const headers = await this.accessHeaders(config);
    const pageSize = 1000;
    const maxPages = 30;
    const sessions: OmadaPastSession[] = [];
    const number = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
    for (let page = 1; page <= maxPages; page++) {
      const url = new URL(`openapi/v1/${encodeURIComponent(config.id)}/sites/${encodeURIComponent(config.site)}/insight/past-connection`, config.base);
      url.searchParams.set('page', String(page));
      url.searchParams.set('pageSize', String(pageSize));
      const response = await this.http.getFor(url, headers, config.timeout, 'Omada', config.caFile, config.servername);
      if (!isRecord(response) || response.errorCode !== 0 || !isRecord(response.result) ||
        !Array.isArray(response.result.data) || !response.result.data.every(isRecord) || typeof response.result.totalRows !== 'number') {
        throw this.omadaResponseError(response, 'Omada devolvió un historial de conexiones no válido.');
      }
      for (const item of response.result.data) {
        const firstSeen = number(item.firstSeen);
        const lastSeen = number(item.lastSeen);
        if (typeof item.ip !== 'string' || !item.ip || firstSeen === null || lastSeen === null || lastSeen < sinceMs) continue;
        sessions.push({
          ip: item.ip, mac: typeof item.mac === 'string' ? item.mac : null,
          downloadBytes: number(item.download) ?? 0, uploadBytes: number(item.upload) ?? 0, firstSeen, lastSeen,
        });
      }
      if (page * pageSize >= response.result.totalRows) break;
    }
    return sessions;
  }

  async getAccessControl(): Promise<OmadaAccessControlConfiguration> {
    const config = this.config();
    if (!config) throw new ServiceUnavailableException('Omada está deshabilitado o su configuración de cliente está incompleta.');
    const headers = await this.accessHeaders(config);
    const response = await this.http.getFor(this.accessControlUrl(config), headers,
      config.timeout, 'Omada', config.caFile, config.servername);
    return this.parseAccessControl(response);
  }

  async updateAccessControl(settings: OmadaAccessControlConfiguration): Promise<OmadaAccessControlUpdateResponse> {
    const config = this.config();
    if (!config) throw new ServiceUnavailableException('Omada está deshabilitado o su configuración de cliente está incompleta.');
    const headers = await this.accessHeaders(config);
    const response = await this.http.patchFor(this.accessControlUrl(config), settings, headers,
      config.timeout, 'Omada', config.caFile, config.servername);
    if (!isRecord(response) || response.errorCode !== 0) {
      throw this.omadaResponseError(response, 'Omada no confirmó la actualización de control de acceso.');
    }
    return {
      errorCode: 0,
      msg: isRecord(response) && typeof response.msg === 'string' ? response.msg : '',
    };
  }

  async findConnectedClientMacByIp(ip: string): Promise<string | null> {
    const config = this.config();
    if (!config) throw new ServiceUnavailableException('Omada está deshabilitado o su configuración de cliente está incompleta.');
    const headers = await this.accessHeaders(config);
    const url = new URL(`openapi/v2/${encodeURIComponent(config.id)}/sites/${encodeURIComponent(config.site)}/clients`, config.base);
    const pageSize = 100;
    const maxPages = 100;
    let totalRows = 0;
    let matchMac: string | null = null;
    for (let page = 1; page <= maxPages; page++) {
      const response = await this.http.postFor(url, { page, pageSize, scope: 1 }, headers, config.timeout,
        'Omada', config.caFile, config.servername);
      if (!isRecord(response) || response.errorCode !== 0 || !isRecord(response.result) ||
        !Array.isArray(response.result.data) || !response.result.data.every(isRecord) ||
        typeof response.result.totalRows !== 'number' || !Number.isSafeInteger(response.result.totalRows) ||
        response.result.totalRows < 0) {
        throw this.omadaResponseError(response, 'Omada devolvió una lista de clientes no válida.');
      }
      totalRows = response.result.totalRows;
      const matches = response.result.data.filter(client => client.ip === ip);
      if (matches.length > 1 || (matches.length && matchMac)) {
        throw new BadGatewayException('Omada devolvió más de un cliente conectado con la IP del cliente.');
      }
      if (matches.length === 1) {
        const mac = matches[0].mac;
        if (typeof mac !== 'string' || !/^[a-f\d]{2}([:-][a-f\d]{2}){5}$/i.test(mac)) {
          throw new BadGatewayException('Omada devolvió una MAC no válida para el cliente conectado.');
        }
        matchMac = mac;
      }
      if (page * pageSize >= totalRows) return matchMac;
    }
    if (totalRows > maxPages * pageSize) {
      throw new BadGatewayException('La cantidad de clientes conectados supera el límite de búsqueda segura.');
    }
    return matchMac;
  }

  accessControlSiteId(): string {
    return process.env.OMADA_SITE_ID?.trim() || 'no-configurado';
  }

  async disconnectClient(mac: string): Promise<{ errorCode: number; msg: string }> {
    const config = this.config();
    if (!config) throw new ServiceUnavailableException('Omada está deshabilitado o su configuración de cliente está incompleta.');
    if (!/^[a-f\d]{2}([:-][a-f\d]{2}){5}$/i.test(mac)) {
      throw new BadGatewayException('La MAC del cliente conectado no es válida.');
    }
    const url = new URL(`openapi/v1/${encodeURIComponent(config.id)}/sites/${encodeURIComponent(config.site)}/clients/${encodeURIComponent(mac)}/disconnect`, config.base);
    const headers = await this.accessHeaders(config);
    const response = await this.http.postEmptyFor(url, headers, config.timeout,
      'Omada', config.caFile, config.servername);
    if (!isRecord(response) || response.errorCode !== 0) throw this.omadaResponseError(response, 'Omada no confirmó la desconexión del cliente.');
    return { errorCode: 0, msg: typeof response.msg === 'string' ? response.msg : '' };
  }

  private accessControlUrl(config: NonNullable<ReturnType<OmadaService['config']>>): URL {
    return new URL(`openapi/v1/${encodeURIComponent(config.id)}/sites/${encodeURIComponent(config.site)}/setting/access-control`, config.base);
  }

  private async accessHeaders(config: NonNullable<ReturnType<OmadaService['config']>>): Promise<Record<string, string>> {
    const token = await this.accessToken(config);
    return { Authorization: `AccessToken=${token}` };
  }

  private parseAccessControl(response: unknown): OmadaAccessControlConfiguration {
    if (!isRecord(response) || response.errorCode !== 0 || !isRecord(response.result)) {
      throw this.omadaResponseError(response, 'Omada devolvió una configuración de control de acceso no válida.');
    }
    const result = response.result;
    if (typeof result.preAuthAccessEnable !== 'boolean' || !Array.isArray(result.preAuthAccessPolicies) ||
      !result.preAuthAccessPolicies.every(policy => isRecord(policy) && typeof policy.type === 'number') ||
      typeof result.freeAuthClientEnable !== 'boolean' ||
      !Array.isArray(result.freeAuthClientPolicies) ||
      !result.freeAuthClientPolicies.every(policy => isRecord(policy) && typeof policy.type === 'number')) {
      throw new BadGatewayException('Omada devolvió una configuración de control de acceso incompleta.');
    }
    return {
      preAuthAccessEnable: result.preAuthAccessEnable,
      preAuthAccessPolicies: result.preAuthAccessPolicies as OmadaAccessControlPolicy[],
      freeAuthClientEnable: result.freeAuthClientEnable,
      freeAuthClientPolicies: result.freeAuthClientPolicies as OmadaAccessControlPolicy[],
    };
  }

  private omadaResponseError(response: unknown, fallback: string): BadGatewayException {
    if (isRecord(response) && typeof response.errorCode === 'number') {
      const detail = typeof response.msg === 'string' && response.msg.trim() ? ` ${response.msg.trim()}` : '';
      return new BadGatewayException(`Omada respondió con error ${response.errorCode}.${detail}`);
    }
    return new BadGatewayException(fallback);
  }
}
