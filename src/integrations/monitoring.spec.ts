import { BadGatewayException, ServiceUnavailableException } from '@nestjs/common';
import { IntegrationHttpService } from './integration-http.service';
import { OmadaService } from './omada/omada.service';
import { UispNetworkService } from './uisp-network/uisp-network.service';

describe('Read-only monitoring integrations', () => {
  const saved = { ...process.env };
  let http: IntegrationHttpService;

  beforeEach(() => {
    process.env = {
      ...saved,
      UISP_NETWORK_ENABLED: 'true', UISP_NETWORK_BASE_URL: 'https://192.0.2.1/nms/api/v2.1',
      UISP_NETWORK_API_TOKEN: 'network-token', UISP_NETWORK_TIMEOUT: '15000',
      UISP_CRM_BASE_URL: 'https://192.0.2.1/crm/api/v1.0', UISP_CRM_CA_FILE: '/cert/uisp.pem', UISP_CRM_TLS_SERVER_NAME: 'localhost',
      OMADA_ENABLED: 'true', OMADA_BASE_URL: 'https://omada.example.test',
      OMADA_ID: 'controller1', OMADA_SITE_ID: 'site1', OMADA_CLIENT_ID: 'client', OMADA_CLIENT_SECRET: 'secret',
      OMADA_TIMEOUT: '15000', OMADA_CA_FILE: '/cert/omada.pem', OMADA_TLS_SERVER_NAME: 'Omada',
    };
    http = new IntegrationHttpService();
  });
  afterEach(() => { process.env = saved; });

  it('reads Network devices securely and exposes only monitoring fields', async () => {
    const get = jest.spyOn(http, 'getFor').mockResolvedValue([{ identification: { id: 'one', name: 'Radio', modelName: 'Model' }, overview: { status: 'active', signal: -60 }, configuration: { secret: 'private' } }]);
    const network = new UispNetworkService(http);
    const result = await network.devices();
    expect(get).toHaveBeenCalledWith(new URL('https://192.0.2.1/nms/api/v2.1/devices'), { 'X-Auth-Token': 'network-token' }, 15000, 'UISP Network', '/cert/uisp.pem', 'localhost');
    expect(result[0]).toMatchObject({ id: 'one', name: 'Radio', signal: -60, status: 'active' });
    expect(result[0]).not.toHaveProperty('configuration');
    get.mockResolvedValue([{ identification: {} }]);
    await expect(network.devices()).rejects.toBeInstanceOf(BadGatewayException);
  });

  it('maps assigned site IPs only to unambiguous active UISP subscribers', async () => {
    const get = jest.spyOn(http, 'getFor').mockResolvedValue([
      {
        id: 'site-1',
        identification: { name: 'Residential site' },
        ucrm: { client: { id: 'client-1', name: 'Subscriber One', isArchived: false, isLead: false }, service: { name: 'Residential service' } },
        description: { ipAddresses: ['192.0.2.10', '192.0.2.10', '192.0.2.11/32', 'not-an-ip', '192.0.2.16'] },
      },
      {
        id: 'site-2',
        identification: { name: 'Second site' },
        ucrm: { client: { id: 'client-2', name: 'Subscriber Two', isArchived: false, isLead: false } },
        description: { ipAddresses: ['192.0.2.10'] },
      },
      {
        id: 'site-3',
        identification: { name: 'Repeater link' },
        ucrm: { client: { id: 'client-3', name: 'Repeater', isArchived: false, isLead: false } },
        description: { ipAddresses: ['192.0.2.12'] },
      },
      {
        id: 'site-4',
        identification: { name: 'Archived site' },
        ucrm: { client: { id: 'client-4', name: 'Archived', isArchived: true, isLead: false } },
        description: { ipAddresses: ['192.0.2.13'] },
      },
      {
        id: 'site-5',
        identification: { name: 'Prospect site' },
        ucrm: { client: { id: 'client-5', name: 'Prospect', isArchived: false, isLead: true } },
        description: { ipAddresses: ['192.0.2.14'] },
      },
      {
        id: 'site-6',
        identification: { name: 'Starlink uplink' },
        ucrm: { client: { id: 'client-6', name: 'Subscriber Six', isArchived: false, isLead: false } },
        description: { ipAddresses: ['192.0.2.15'] },
      },
    ]);
    const subscribers = await new UispNetworkService(http).subscriberIps();
    expect(get).toHaveBeenCalledWith(
      new URL('https://192.0.2.1/nms/api/v2.1/sites'),
      { 'X-Auth-Token': 'network-token' },
      15000,
      'UISP Network',
      '/cert/uisp.pem',
      'localhost',
    );
    expect(subscribers).toEqual([{
      subscriberId: 'client-1',
      subscriberName: 'Subscriber One',
      siteId: 'site-1',
      siteName: 'Residential site',
      serviceName: 'Residential service',
      ip: '192.0.2.16',
    }]);
  });

  it('does not reuse the CRM certificate for a different Network host', async () => {
    process.env.UISP_NETWORK_BASE_URL = 'https://network.example.test/nms/api/v2.1';
    const get = jest.spyOn(http, 'getFor').mockResolvedValue([]);
    await new UispNetworkService(http).devices();
    expect(get).toHaveBeenCalledWith(expect.any(URL), expect.any(Object), 15000, 'UISP Network', undefined, undefined);
  });

  it('authenticates Omada and uses distinct read-only device and client operations', async () => {
    const post = jest.spyOn(http, 'postFor')
      .mockResolvedValueOnce({ errorCode: 0, result: { accessToken: 'access-token', expiresIn: 3600 } })
      .mockResolvedValueOnce({ errorCode: 0, result: { data: [{ name: 'Client', mac: 'mac', password: 'private' }], totalRows: 1 } });
    const get = jest.spyOn(http, 'getFor').mockResolvedValue({ errorCode: 0, result: { data: [{ name: 'AP', mac: 'mac', status: 1, secret: 'private' }], totalRows: 1 } });
    const service = new OmadaService(http);
    const devices = await service.list('devices', 2, 25);
    const clients = await service.list('clients', 1, 25);
    expect(post).toHaveBeenNthCalledWith(1, new URL('https://omada.example.test/openapi/authorize/token?grant_type=client_credentials'),
      { omadacId: 'controller1', client_id: 'client', client_secret: 'secret' }, {}, 15000, 'Omada', '/cert/omada.pem', 'Omada');
    expect(get).toHaveBeenCalledWith(new URL('https://omada.example.test/openapi/v1/controller1/sites/site1/devices?page=2&pageSize=25'),
      { Authorization: 'AccessToken=access-token' }, 15000, 'Omada', '/cert/omada.pem', 'Omada');
    expect(post).toHaveBeenNthCalledWith(2, new URL('https://omada.example.test/openapi/v2/controller1/sites/site1/clients'),
      { page: 1, pageSize: 25, scope: 1 }, { Authorization: 'AccessToken=access-token' }, 15000, 'Omada', '/cert/omada.pem', 'Omada');
    expect(devices.data[0]).not.toHaveProperty('secret');
    expect(clients.data[0]).not.toHaveProperty('password');
    expect(clients.total).toBe(1);
  });

  it('rejects invalid configuration and Omada error envelopes', async () => {
    const service = new OmadaService(http);
    process.env.OMADA_TLS_SERVER_NAME = 'Omada';
    delete process.env.OMADA_CA_FILE;
    expect(service.status().state).toBe('misconfigured');
    await expect(service.list('devices', 1, 25)).rejects.toBeInstanceOf(ServiceUnavailableException);
    process.env.OMADA_CA_FILE = '/cert/omada.pem';
    jest.spyOn(http, 'postFor').mockResolvedValue({ errorCode: 1, result: null });
    await expect(service.list('devices', 1, 25)).rejects.toBeInstanceOf(BadGatewayException);
  });
});
