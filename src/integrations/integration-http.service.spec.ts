import { BadGatewayException, GatewayTimeoutException, HttpException, NotFoundException } from '@nestjs/common';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { ClientRequest, IncomingMessage } from 'node:http';
import { request } from 'node:https';
import { Socket } from 'node:net';
import { IntegrationHttpService } from './integration-http.service';

jest.mock('node:https', () => ({ request: jest.fn() }));
jest.mock('node:fs', () => ({ ...jest.requireActual<typeof import('node:fs')>('node:fs'), readFileSync: jest.fn() }));

describe('Integration HTTPS transport', () => {
  const mockedRequest = jest.mocked(request);
  let req: ClientRequest;
  const service = new IntegrationHttpService();

  beforeEach(() => {
    mockedRequest.mockReset();
    req = Object.assign(new EventEmitter(), { end: jest.fn(), destroy: jest.fn() }) as ClientRequest;
    mockedRequest.mockReturnValue(req);
  });
  afterEach(() => { req.emit('close'); jest.useRealTimers(); });

  function respond(status: number, body: string): void {
    const response = new IncomingMessage(new Socket());
    response.statusCode = status;
    const callback = mockedRequest.mock.calls[0][2];
    if (typeof callback !== 'function') throw new Error('Missing response callback');
    callback(response);
    response.push(body);
    response.push(null);
  }

  it('uses GET and passes the app key in a header', async () => {
    const pending = service.get(new URL('https://uisp.example.test/clients'), { 'X-Auth-App-Key': 'test-key' }, 1000);
    expect(mockedRequest.mock.calls[0][1]).toMatchObject({ method: 'GET', headers: { 'X-Auth-App-Key': 'test-key' } });
    respond(200, '[]');
    await expect(pending).resolves.toEqual([]);
  });

  it('uses only the configured certificate authority when overriding the TLS server name', async () => {
    jest.mocked(readFileSync).mockReturnValueOnce('trusted certificate');
    const pending = service.get(new URL('https://192.0.2.1/clients'), {}, 1000, '/secure/uisp-cert.pem', 'localhost');
    expect(mockedRequest.mock.calls[0][1]).toMatchObject({ servername: 'localhost', ca: ['trusted certificate'] });
    respond(200, '[]');
    await expect(pending).resolves.toEqual([]);
  });

  it.each([[401, BadGatewayException], [403, BadGatewayException], [404, NotFoundException], [429, HttpException], [500, BadGatewayException]])(
    'reports upstream HTTP %i without returning its body',
    async (status, errorType) => {
      const pending = service.get(new URL('https://uisp.example.test/clients'), {}, 1000);
      respond(status, 'sensitive upstream message');
      await expect(pending).rejects.toBeInstanceOf(errorType);
    },
  );

  it('rejects invalid JSON and timed-out requests', async () => {
    const invalid = service.get(new URL('https://uisp.example.test/clients'), {}, 1000);
    respond(200, 'not json');
    await expect(invalid).rejects.toBeInstanceOf(BadGatewayException);
    req.emit('close');
    mockedRequest.mockClear();
    jest.useFakeTimers();
    const slow = service.get(new URL('https://uisp.example.test/clients'), {}, 1000);
    jest.advanceTimersByTime(1000);
    await expect(slow).rejects.toBeInstanceOf(GatewayTimeoutException);
    expect(req.destroy).toHaveBeenCalled();
  });

  it.each(['DEPTH_ZERO_SELF_SIGNED_CERT', 'ERR_TLS_CERT_ALTNAME_INVALID'])(
    'reports certificate validation failure without exposing the underlying error',
    async code => {
      const pending = service.get(new URL('https://uisp.example.test/clients'), {}, 1000);
      req.emit('error', Object.assign(new Error('sensitive details'), { code }));
      await expect(pending).rejects.toThrow('El certificado HTTPS de UISP no es confiable o no corresponde a la dirección configurada.');
    },
  );
});
