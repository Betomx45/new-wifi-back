import { IntegrationHttpService } from '../integration-http.service';
import { OmadaAccessControlConfiguration, OmadaService } from './omada.service';

describe('Omada Access Control API', () => {
  const environmentKeys = [
    'OMADA_ENABLED', 'OMADA_BASE_URL', 'OMADA_ID', 'OMADA_SITE_ID',
    'OMADA_CLIENT_ID', 'OMADA_CLIENT_SECRET', 'OMADA_TIMEOUT',
  ] as const;
  const originalEnvironment = Object.fromEntries(environmentKeys.map(key => [key, process.env[key]]));
  let http: { getFor: jest.Mock; postFor: jest.Mock; patchFor: jest.Mock };
  let service: OmadaService;

  beforeEach(() => {
    process.env.OMADA_ENABLED = 'true';
    process.env.OMADA_BASE_URL = 'https://omada.example.test/';
    process.env.OMADA_ID = 'controller-1';
    process.env.OMADA_SITE_ID = 'site-1';
    process.env.OMADA_CLIENT_ID = 'client-id';
    process.env.OMADA_CLIENT_SECRET = 'client-secret';
    process.env.OMADA_TIMEOUT = '1000';
    http = { getFor: jest.fn(), postFor: jest.fn().mockResolvedValue({
      errorCode: 0,
      result: { accessToken: 'omada-token', expiresIn: 3600 },
    }), patchFor: jest.fn() };
    service = new OmadaService(http as unknown as IntegrationHttpService);
  });

  afterAll(() => {
    for (const [key, value] of Object.entries(originalEnvironment)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it('reads Access Control with the existing Client OAuth credentials', async () => {
    http.getFor.mockResolvedValue({
      errorCode: 0,
      result: {
        preAuthAccessEnable: true,
        preAuthAccessPolicies: [{ type: 1 }],
        freeAuthClientEnable: true,
        freeAuthClientPolicies: [{ type: 3, clientIp: '192.0.2.10' }],
      },
    });

    await expect(service.getAccessControl()).resolves.toMatchObject({
      freeAuthClientEnable: true,
      freeAuthClientPolicies: [{ type: 3, clientIp: '192.0.2.10' }],
    });
    const [url, headers] = http.getFor.mock.calls[0];
    expect(url.toString()).toBe('https://omada.example.test/openapi/v1/controller-1/sites/site-1/setting/access-control');
    expect(headers).toEqual({ Authorization: 'AccessToken=omada-token' });
    expect(http.postFor).toHaveBeenCalledWith(
      new URL('https://omada.example.test/openapi/authorize/token?grant_type=client_credentials'),
      { omadacId: 'controller-1', client_id: 'client-id', client_secret: 'client-secret' },
      {},
      1000,
      'Omada',
      undefined,
      undefined,
    );
  });

  it('PATCHes the preserved configuration using the Client OAuth token', async () => {
    const configuration: OmadaAccessControlConfiguration = {
      preAuthAccessEnable: true,
      preAuthAccessPolicies: [{ type: 1 }],
      freeAuthClientEnable: true,
      freeAuthClientPolicies: [{ type: 3, clientIp: '192.0.2.10' }],
    };
    http.patchFor.mockResolvedValue({ errorCode: 0, msg: 'Updated' });

    await expect(service.updateAccessControl(configuration)).resolves.toEqual({ errorCode: 0, msg: 'Updated' });
    const [url, body, headers] = http.patchFor.mock.calls[0];
    expect(url.toString()).toBe('https://omada.example.test/openapi/v1/controller-1/sites/site-1/setting/access-control');
    expect(body).toEqual(configuration);
    expect(headers).toEqual({ Authorization: 'AccessToken=omada-token' });
  });

  it('rejects a controller response with a nonzero error code', async () => {
    http.patchFor.mockResolvedValue({ errorCode: 1001, msg: 'Permission denied' });
    await expect(service.updateAccessControl({
      preAuthAccessEnable: false,
      preAuthAccessPolicies: [],
      freeAuthClientEnable: true,
      freeAuthClientPolicies: [],
    })).rejects.toThrow('Omada respondió con error 1001. Permission denied');
  });
});
