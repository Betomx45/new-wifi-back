import { BadGatewayException, GatewayTimeoutException, HttpException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { readFileSync } from 'node:fs';
import { request } from 'node:https';
import { rootCertificates } from 'node:tls';

@Injectable()
export class IntegrationHttpService {
  get(url: URL, headers: Record<string, string>, timeout: number, caFile?: string, servername?: string): Promise<unknown> {
    return this.request(url, 'GET', headers, timeout, caFile, servername, 'UISP CRM');
  }

  getFor(url: URL, headers: Record<string, string>, timeout: number, source: string, caFile?: string, servername?: string): Promise<unknown> {
    return this.request(url, 'GET', headers, timeout, caFile, servername, source);
  }

  postFor(url: URL, body: Record<string, unknown>, headers: Record<string, string>, timeout: number, source: string, caFile?: string, servername?: string): Promise<unknown> {
    return this.request(url, 'POST', headers, timeout, caFile, servername, source, body);
  }

  postEmptyFor(url: URL, headers: Record<string, string>, timeout: number, source: string, caFile?: string, servername?: string): Promise<unknown> {
    return this.request(url, 'POST', headers, timeout, caFile, servername, source);
  }

  patchFor(url: URL, body: Record<string, unknown>, headers: Record<string, string>, timeout: number, source: string, caFile?: string, servername?: string): Promise<unknown> {
    return this.request(url, 'PATCH', headers, timeout, caFile, servername, source, body);
  }

  private request(url: URL, method: 'GET' | 'POST' | 'PATCH', headers: Record<string, string>, timeout: number, caFile: string | undefined, servername: string | undefined, source: string, body?: Record<string, unknown>): Promise<unknown> {
    let ca: string[] | undefined;
    if (caFile) {
      try {
        const configuredCa = readFileSync(caFile, 'utf8');
        ca = servername ? [configuredCa] : [...rootCertificates, configuredCa];
      } catch {
        throw new ServiceUnavailableException('No se pudo leer la CA configurada para la integración.');
      }
    }

    return new Promise((resolve, reject) => {
      const payload = body === undefined ? undefined : JSON.stringify(body);
      const req = request(url, { method, headers: { Accept: 'application/json', ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}), ...headers }, ca, servername }, response => {
        const status = response.statusCode || 0;
        if (status < 200 || status >= 300) {
          response.resume();
          if (status === 404) reject(new NotFoundException(`El recurso no existe en ${source}.`));
          else if (status === 429) reject(new HttpException(`${source} ha limitado las solicitudes.`, 429));
          else reject(new BadGatewayException(`${source} respondió con HTTP ${status}.`));
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        response.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > 4 * 1024 * 1024) {
            response.destroy();
            reject(new BadGatewayException(`La respuesta de ${source} excede el límite permitido.`));
          } else chunks.push(chunk);
        });
        response.on('error', () => reject(new BadGatewayException(`Se interrumpió la respuesta de ${source}.`)));
        response.on('end', () => {
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown);
          } catch {
            reject(new BadGatewayException(`${source} devolvió JSON no válido.`));
          }
        });
      });
      const timer = setTimeout(() => {
        req.destroy();
        reject(new GatewayTimeoutException(`La conexión con ${source} agotó el tiempo de espera.`));
      }, timeout);
      req.on('close', () => clearTimeout(timer));
      req.on('error', (error: NodeJS.ErrnoException) => {
        const certificateErrors = [
          'DEPTH_ZERO_SELF_SIGNED_CERT', 'SELF_SIGNED_CERT_IN_CHAIN',
          'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
          'CERT_HAS_EXPIRED', 'CERT_NOT_YET_VALID', 'ERR_TLS_CERT_ALTNAME_INVALID',
        ];
        if (error.code && certificateErrors.includes(error.code)) {
          reject(new BadGatewayException(`El certificado HTTPS de ${source === 'UISP CRM' ? 'UISP' : source} no es confiable o no corresponde a la dirección configurada.`));
        } else {
          reject(new BadGatewayException(`No se pudo conectar con ${source}.`));
        }
      });
      req.end(payload);
    });
  }
}
