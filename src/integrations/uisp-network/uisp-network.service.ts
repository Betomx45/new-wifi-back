import { BadGatewayException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { isIPv4 } from 'node:net';
import { validateHeaderValue } from 'node:http';
import { IntegrationHttpService } from '../integration-http.service';
import { httpsUrl, isRecord, scalar, timeoutValue, tlsNameValid } from '../monitoring-utils';

export interface UispSubscriberIp {
  subscriberId: string;
  subscriberName: string;
  siteId: string;
  siteName: string | null;
  serviceName: string | null;
  serviceActiveFrom: string | null;
  linkStatus: string | null;
  ip: string;
}

@Injectable()
export class UispNetworkService {
  constructor(private readonly http: IntegrationHttpService) {}

  private config() {
    if (process.env.UISP_NETWORK_ENABLED !== 'true') return null;
    const base = httpsUrl(process.env.UISP_NETWORK_BASE_URL);
    const crmBase = httpsUrl(process.env.UISP_CRM_BASE_URL);
    const token = process.env.UISP_NETWORK_API_TOKEN;
    const timeout = timeoutValue(process.env.UISP_NETWORK_TIMEOUT);
    const sameOrigin = !!base && !!crmBase && base.origin === crmBase.origin;
    const caFile = process.env.UISP_NETWORK_CA_FILE || (sameOrigin ? process.env.UISP_CRM_CA_FILE : undefined) || undefined;
    const servername = process.env.UISP_NETWORK_TLS_SERVER_NAME || (sameOrigin ? process.env.UISP_CRM_TLS_SERVER_NAME : undefined) || undefined;
    if (!base || !token || !timeout || !tlsNameValid(servername, caFile)) return null;
    try { validateHeaderValue('X-Auth-Token', token); } catch { return null; }
    return { base, token, timeout, caFile, servername };
  }

  status() {
    const enabled = process.env.UISP_NETWORK_ENABLED;
    return { state: !enabled || enabled === 'false' ? 'disabled' : enabled === 'true' && this.config() ? 'configured' : 'misconfigured' };
  }

  async devices() {
    const config = this.config();
    if (!config) throw new ServiceUnavailableException('UISP Network está deshabilitado o su configuración es incompleta.');
    const result = await this.http.getFor(new URL('devices', config.base), { 'X-Auth-Token': config.token }, config.timeout, 'UISP Network', config.caFile, config.servername);
    if (!Array.isArray(result) || !result.every(device => isRecord(device) && isRecord(device.identification) && typeof device.identification.id === 'string')) {
      throw new BadGatewayException('UISP Network devolvió una lista de dispositivos no válida.');
    }
    return result.map(device => {
      const identification = device.identification as Record<string, unknown>;
      const overview = isRecord(device.overview) ? device.overview : {};
      return {
        id: identification.id,
        name: scalar(identification.displayName) || scalar(identification.name),
        model: scalar(identification.modelName),
        type: scalar(identification.type),
        ipAddress: scalar(device.ipAddress),
        status: scalar(overview.status),
        cpu: scalar(overview.cpu),
        ram: scalar(overview.ram),
        signal: scalar(overview.signal),
        uptime: scalar(overview.uptime),
        lastSeen: scalar(overview.lastSeen),
        stationsCount: scalar(overview.stationsCount),
        downlinkCapacity: scalar(overview.downlinkCapacity),
        uplinkCapacity: scalar(overview.uplinkCapacity),
        downlinkUtilization: scalar(overview.downlinkUtilization),
        uplinkUtilization: scalar(overview.uplinkUtilization),
      };
    });
  }

  async subscriberIps(): Promise<UispSubscriberIp[]> {
    const config = this.config();
    if (!config) {
      throw new ServiceUnavailableException('UISP Network está deshabilitado o su configuración es incompleta.');
    }
    const result = await this.http.getFor(
      new URL('sites', config.base),
      { 'X-Auth-Token': config.token },
      config.timeout,
      'UISP Network',
      config.caFile,
      config.servername,
    );
    if (!Array.isArray(result) || !result.every(isRecord)) {
      throw new BadGatewayException('UISP Network devolvió una lista de sitios no válida.');
    }

    const byIp = new Map<string, Map<string, UispSubscriberIp>>();
    for (const site of result) {
      const identification = isRecord(site.identification)
        ? site.identification
        : null;
      const ucrm = isRecord(site.ucrm) ? site.ucrm : null;
      const client = ucrm && isRecord(ucrm.client) ? ucrm.client : null;
      const service = ucrm && isRecord(ucrm.service) ? ucrm.service : null;
      const description = isRecord(site.description) ? site.description : null;
      const siteId = scalar(site.id);
      const subscriberId = scalar(client?.id);
      const subscriberName = scalar(client?.name);
      if (
        typeof siteId !== 'string' ||
        typeof subscriberId !== 'string' ||
        typeof subscriberName !== 'string' ||
        !subscriberName.trim() ||
        client?.isArchived !== false ||
        client?.isLead !== false
      ) {
        continue;
      }

      const siteName = scalar(identification?.name);
      const serviceName = scalar(service?.name);
      const serviceActiveFrom = scalar(service?.activeFrom);
      const linkStatus = scalar(identification?.status);
      if (
        [subscriberName, siteName, serviceName].some(
          (value) => typeof value === 'string' && /repetidor|repeater|starlink/i.test(value),
        )
      ) {
        continue;
      }

      const addresses = description?.ipAddresses;
      if (!Array.isArray(addresses)) continue;
      const validAddresses = addresses.filter(
        (address): address is string => typeof address === 'string' && isIPv4(address),
      );
      for (const ip of new Set(validAddresses)) {
        const owners = byIp.get(ip) ?? new Map<string, UispSubscriberIp>();
        if (!owners.has(subscriberId)) {
          owners.set(subscriberId, {
            subscriberId,
            subscriberName: subscriberName.trim(),
            siteId,
            siteName: typeof siteName === 'string' ? siteName : null,
            serviceName: typeof serviceName === 'string' ? serviceName : null,
            serviceActiveFrom: typeof serviceActiveFrom === 'string' ? serviceActiveFrom : null,
            linkStatus: typeof linkStatus === 'string' ? linkStatus : null,
            ip,
          });
        }
        byIp.set(ip, owners);
      }
    }

    const subscribers: UispSubscriberIp[] = [];
    for (const owners of byIp.values()) {
      if (owners.size !== 1) continue;
      const subscriber = [...owners.values()][0];
      if (subscriber) subscribers.push(subscriber);
    }
    return subscribers;
  }
}
