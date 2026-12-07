import { BadGatewayException, ServiceUnavailableException } from '@nestjs/common';
import { IntegrationHttpService } from '../integration-http.service';
import { UispCrmService } from './uisp-crm.service';

describe('UISP CRM client reads', () => {
  const saved = { ...process.env };
  let http: IntegrationHttpService;
  let service: UispCrmService;

  beforeEach(() => {
    process.env = { ...saved, UISP_CRM_ENABLED: 'true', UISP_CRM_BASE_URL: 'https://uisp.example.test/crm/api/v1.0', UISP_CRM_API_KEY: 'test-key', UISP_CRM_TIMEOUT: '15000' };
    http = new IntegrationHttpService();
    service = new UispCrmService(http);
  });
  afterEach(() => { process.env = saved; });

  it('sends the app key only to the configured HTTPS host and preserves pagination', async () => {
    const get = jest.spyOn(http, 'get').mockResolvedValue([{ id: 1 }]);
    await expect(service.clients(25, 50)).resolves.toEqual([{ id: 1 }]);
    expect(get).toHaveBeenCalledWith(
      new URL('https://uisp.example.test/crm/api/v1.0/clients?limit=25&offset=50'),
      { 'X-Auth-App-Key': 'test-key' }, 15000, undefined, undefined,
    );
    get.mockResolvedValue({ id: 1 });
    await expect(service.client('1')).resolves.toEqual({ id: 1 });
  });

  it('requires a CA file and valid DNS name for a TLS server name override', async () => {
    process.env.UISP_CRM_TLS_SERVER_NAME = 'localhost';
    delete process.env.UISP_CRM_CA_FILE;
    expect(service.status().state).toBe('misconfigured');
    await expect(service.clients(1, 0)).rejects.toBeInstanceOf(ServiceUnavailableException);
    process.env.UISP_CRM_CA_FILE = '/secure/uisp-cert.pem';
    process.env.UISP_CRM_TLS_SERVER_NAME = 'localhost:443';
    expect(service.status().state).toBe('misconfigured');
    process.env.UISP_CRM_TLS_SERVER_NAME = 'localhost';
    process.env.UISP_CRM_BASE_URL = 'https://192.0.2.1/crm/api/v1.0';
    const get = jest.spyOn(http, 'get').mockResolvedValue([]);
    await service.clients(1, 0);
    expect(get).toHaveBeenCalledWith(
      new URL('https://192.0.2.1/crm/api/v1.0/clients?limit=1&offset=0'),
      { 'X-Auth-App-Key': 'test-key' }, 15000, '/secure/uisp-cert.pem', 'localhost',
    );
  });

  it('fails closed for missing credentials, non-HTTPS URLs and malformed data', async () => {
    delete process.env.UISP_CRM_API_KEY;
    expect(service.status().state).toBe('misconfigured');
    await expect(service.clients(100, 0)).rejects.toBeInstanceOf(ServiceUnavailableException);
    process.env.UISP_CRM_API_KEY = 'test-key';
    process.env.UISP_CRM_BASE_URL = 'http://uisp.example.test';
    expect(service.status().state).toBe('misconfigured');
    await expect(service.clients(100, 0)).rejects.toBeInstanceOf(ServiceUnavailableException);
    process.env.UISP_CRM_BASE_URL = 'https://uisp.example.test/crm/api/v1.0';
    jest.spyOn(http, 'get').mockResolvedValue({ unexpected: true });
    await expect(service.clients(100, 0)).rejects.toBeInstanceOf(ServiceUnavailableException);
    process.env.UISP_CRM_ENABLED = 'false';
    expect(service.status().state).toBe('disabled');
  });

  it('propagates connection failures rather than returning demo data', async () => {
    jest.spyOn(http, 'get').mockRejectedValue(new BadGatewayException('No se pudo conectar.'));
    await expect(service.clients(100, 0)).rejects.toBeInstanceOf(BadGatewayException);
  });
});
