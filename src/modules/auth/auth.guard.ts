import { CanActivate, ExecutionContext, ForbiddenException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import type { Request } from 'express';
import { AuthService, User } from './auth.service';

export interface AuthRequest extends Request { user: User; sessionToken: string }

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private auth: AuthService) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<AuthRequest>();
    const path = req.path.replace(/\/+$/, '') || '/';
    const method = req.method;
    if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
      const allowedOrigin = process.env.FRONTEND_ORIGIN || 'http://localhost:4200';
      if (req.headers.origin !== allowedOrigin) throw new ForbiddenException('Origen no permitido.');
    }
    if ((method === 'GET' && (path === '/api' || path === '/api/status')) ||
      (method === 'POST' && path === '/api/auth/login')) return true;

    const token = req.headers.cookie?.split(';').map((part) => part.trim())
      .find((part) => part.startsWith('new_wifi_session='))?.slice('new_wifi_session='.length);
    req.user = this.auth.authenticate(token);
    req.sessionToken = token!;
    if (path.startsWith('/api/auth/')) return true;
    if (/^\/api\/(subscriptions|payments|consumption|devices)(\/|$)/.test(path)) {
      throw new ServiceUnavailableException('La integración aún no está disponible.');
    }
    if (req.user.role === 'admin') return true;
    const id = req.user.customerId;
    if (method === 'GET' && path === `/api/customers/${id}`) return true;
    throw new ForbiddenException('No tienes permiso para acceder a este recurso.');
  }
}
