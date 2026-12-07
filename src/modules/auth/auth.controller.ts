import { Body, Controller, Delete, Get, Param, Post, Put, Req, Res, ForbiddenException } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AuthService } from './auth.service';
import type { AuthRequest } from './auth.guard';
import { CrmAccountsService } from './crm-accounts.service';
import { CustomerAccountService } from './customer-account.service';

@Controller('api/auth')
export class AuthController {
  constructor(private auth: AuthService, private crmAccounts: CrmAccountsService, private account: CustomerAccountService) {}

  @Get('my-service')
  myService(@Req() req: AuthRequest, @Res({ passthrough: true }) res: Response) {
    if (!req.user.customerId) throw new ForbiddenException();
    res.setHeader('Cache-Control', 'no-store');
    return this.account.summary(req.user.customerId);
  }

  @Get('crm-accounts/preview')
  crmAccountsPreview(@Req() req: AuthRequest, @Res({ passthrough: true }) res: Response) {
    if (req.user.role !== 'admin') throw new ForbiddenException();
    res.setHeader('Cache-Control', 'no-store');
    return this.crmAccounts.preview();
  }

  @Post('crm-accounts')
  createCrmAccounts(@Req() req: AuthRequest, @Body() body: { fingerprint: string }, @Res({ passthrough: true }) res: Response) {
    if (req.user.role !== 'admin') throw new ForbiddenException();
    res.setHeader('Cache-Control', 'no-store');
    return this.crmAccounts.create(body?.fingerprint);
  }

  @Post('login')
  login(@Body() body: { username: string; password: string; remember: boolean }, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const remember = body?.remember === true;
    const result = this.auth.login(body?.username, body?.password, req.ip || 'unknown', remember);
    res.cookie('new_wifi_session', result.token, {
      httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production', path: '/',
      ...(remember ? { maxAge: 30 * 24 * 60 * 60_000 } : {}),
    });
    return result.user;
  }

  @Post('logout')
  logout(@Req() req: AuthRequest, @Res({ passthrough: true }) res: Response) {
    this.auth.logout(req.sessionToken);
    res.clearCookie('new_wifi_session', { httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production', path: '/' });
    return { success: true };
  }

  @Get('me')
  me(@Req() req: AuthRequest) {
    return { ...req.user, customer: req.user.customerId ? this.authCustomer(req.user.customerId) : null };
  }

  private authCustomer(id: string) {
    return this.auth.getCustomer(id);
  }

  @Put('profile')
  profile(@Req() req: AuthRequest, @Body() body: { name: string; email: string; phone?: string; address?: string }) {
    return this.auth.updateProfile(req.user, body);
  }

  @Put('password')
  password(@Req() req: AuthRequest, @Body() body: { current: string; next: string }) {
    this.auth.changePassword(req.user, body?.current, body?.next, req.sessionToken);
    return { success: true };
  }

  @Get('users')
  users(@Req() req: AuthRequest) {
    if (req.user.role !== 'admin') throw new ForbiddenException();
    return this.auth.listUsers();
  }

  @Post('users')
  createUser(@Req() req: AuthRequest, @Body() body: { username: string; password: string; customerId?: string; role?: 'admin' | 'customer'; name?: string; email?: string }) {
    if (req.user.role !== 'admin') throw new ForbiddenException();
    return this.auth.createUser(body);
  }

  @Put('users/:id')
  updateUser(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: { username: string; password?: string; name?: string; email?: string }) {
    if (req.user.role !== 'admin') throw new ForbiddenException();
    return this.auth.updateUser(id, body, req.user);
  }

  @Delete('users/:id')
  deleteUser(@Req() req: AuthRequest, @Param('id') id: string) {
    if (req.user.role !== 'admin') throw new ForbiddenException();
    this.auth.deleteUser(id, req.user);
    return { success: true };
  }
}
