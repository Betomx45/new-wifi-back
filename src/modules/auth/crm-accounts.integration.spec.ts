import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../../app.module';
import { db } from '../../common/database';
import { UispCrmService } from '../../integrations/uisp-crm/uisp-crm.service';
import { CustomerService } from '../customers/customer.service';
import { hashPassword } from './auth.service';

describe('CRM account provisioning', () => {
  let app: INestApplication;
  let adminCookie: string;
  let clients: Record<string, unknown>[];
  const origin = 'http://localhost:4200';
  const crm = {
    status: () => ({ state: 'configured' }),
    clients: jest.fn(async (limit: number, offset: number) => clients.slice(offset, offset + limit)),
  };
  const client = (id: number, email: string, isArchived = false) => ({
    id, firstName: `Client ${id}`, lastName: 'Test', isArchived, isActive: false, contacts: [{ email }],
  });

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(UispCrmService).useValue(crm).compile();
    app = module.createNestApplication();
    await app.init();
    db.prepare('INSERT INTO users VALUES (?, ?, ?, ?, NULL, ?, ?)')
      .run('crm-admin', 'crm-admin', hashPassword('test-admin-password'), 'admin', 'Admin', 'admin@example.test');
    const login = await request(app.getHttpServer()).post('/api/auth/login').set('Origin', origin)
      .send({ username: 'crm-admin', password: 'test-admin-password' }).expect(201);
    adminCookie = login.headers['set-cookie'][0];
  });

  afterAll(async () => { await app.close(); db.close(); });

  it('previews all pages, excludes unsafe matches and requires an administrator', async () => {
    clients = Array.from({ length: 101 }, (_, index) => client(index + 1, `test${index + 1}@example.test`));
    clients[1] = client(2, 'test1@example.test');
    clients[2] = client(3, 'archive@example.test', true);
    await request(app.getHttpServer()).get('/api/auth/crm-accounts/preview').expect(401);
    const result = await request(app.getHttpServer()).get('/api/auth/crm-accounts/preview').set('Cookie', adminCookie).expect(200);
    expect(result.headers['cache-control']).toBe('no-store');
    expect(result.body.candidates).toHaveLength(101);
    expect(result.body.candidates[0].reason).toContain('se repite');
    expect(result.body.candidates[1].reason).toContain('se repite');
    expect(result.body.candidates[2].reason).toContain('archivado');
    expect(result.body.candidates[100].username).toBe('uisp-101');
    expect(crm.clients).toHaveBeenCalledWith(100, 100);
  });

  it('creates unique credentials transactionally and skips existing CRM links on retry', async () => {
    clients = [client(201, 'one@example.test'), client(202, 'two@example.test')];
    const preview = await request(app.getHttpServer()).get('/api/auth/crm-accounts/preview').set('Cookie', adminCookie).expect(200);
    const created = await request(app.getHttpServer()).post('/api/auth/crm-accounts').set('Origin', origin).set('Cookie', adminCookie)
      .send({ fingerprint: preview.body.fingerprint }).expect(201);
    expect(created.headers['cache-control']).toBe('no-store');
    expect(created.body).toHaveLength(2);
    expect(created.body[0].password).not.toEqual(created.body[1].password);
    expect(created.body[0].username).toBe('uisp-201');
    const login = await request(app.getHttpServer()).post('/api/auth/login').set('Origin', origin)
      .send({ username: created.body[0].username, password: created.body[0].password }).expect(201);
    const cookie = login.headers['set-cookie'][0];
    await request(app.getHttpServer()).get('/api/auth/crm-accounts/preview').set('Cookie', cookie).expect(403);
    await request(app.getHttpServer()).post('/api/auth/crm-accounts').set('Origin', origin).set('Cookie', cookie)
      .send({ fingerprint: preview.body.fingerprint }).expect(403);
    const users = await request(app.getHttpServer()).get('/api/auth/users').set('Cookie', adminCookie).expect(200);
    expect(JSON.stringify(users.body)).not.toContain(created.body[0].password);
    await request(app.getHttpServer()).post('/api/auth/crm-accounts').set('Origin', origin).set('Cookie', adminCookie)
      .send({ fingerprint: preview.body.fingerprint }).expect(409);
    const again = await request(app.getHttpServer()).get('/api/auth/crm-accounts/preview').set('Cookie', adminCookie).expect(200);
    expect(again.body.candidates.every((candidate: { reason: string }) => candidate.reason)).toBe(true);
  });

  it('creates multiple CRM accounts without an email and lets customers update it later', async () => {
    clients = [client(401, ''), client(402, '')];
    clients[0].contacts = [{ email: null, phone: '123' }];
    app.get(CustomerService).create({ name: 'Existing without email', email: '', phone: '', address: '' });
    const preview = await request(app.getHttpServer()).get('/api/auth/crm-accounts/preview').set('Cookie', adminCookie).expect(200);
    expect(preview.body.candidates.every((candidate: { reason: string | null }) => candidate.reason === null)).toBe(true);
    expect(preview.body.candidates[0].phone).toBe('123');
    const created = await request(app.getHttpServer()).post('/api/auth/crm-accounts').set('Origin', origin).set('Cookie', adminCookie)
      .send({ fingerprint: preview.body.fingerprint }).expect(201);
    expect(created.body).toHaveLength(2);
    const login = await request(app.getHttpServer()).post('/api/auth/login').set('Origin', origin)
      .send({ username: created.body[0].username, password: created.body[0].password }).expect(201);
    expect(login.body.email).toBe('');
    const cookie = login.headers['set-cookie'][0];
    const profile = { name: 'Client', email: '', phone: '123', address: '' };
    await request(app.getHttpServer()).put('/api/auth/profile').set('Origin', origin).set('Cookie', cookie).send(profile).expect(200);
    await request(app.getHttpServer()).put('/api/auth/profile').set('Origin', origin).set('Cookie', cookie)
      .send({ ...profile, email: 'invalid' }).expect(400);
    await request(app.getHttpServer()).put('/api/auth/profile').set('Origin', origin).set('Cookie', cookie)
      .send({ ...profile, email: 'new@example.test' }).expect(200);
    await request(app.getHttpServer()).put('/api/auth/profile').set('Origin', origin).set('Cookie', adminCookie)
      .send({ name: 'Admin', email: '' }).expect(400);
  });

  it('rejects stale previews and rolls back the entire batch on a write failure', async () => {
    clients = [client(301, 'three@example.test'), client(302, 'four@example.test')];
    const preview = await request(app.getHttpServer()).get('/api/auth/crm-accounts/preview').set('Cookie', adminCookie).expect(200);
    clients[0] = client(301, 'changed@example.test');
    await request(app.getHttpServer()).post('/api/auth/crm-accounts').set('Origin', origin).set('Cookie', adminCookie)
      .send({ fingerprint: preview.body.fingerprint }).expect(409);
    const fresh = await request(app.getHttpServer()).get('/api/auth/crm-accounts/preview').set('Cookie', adminCookie).expect(200);
    const service = app.get(CustomerService);
    const original = service.create.bind(service);
    const create = jest.spyOn(service, 'create').mockImplementation(input => {
      if (input.email === 'four@example.test') throw new Error('test failure');
      return original(input);
    });
    await request(app.getHttpServer()).post('/api/auth/crm-accounts').set('Origin', origin).set('Cookie', adminCookie)
      .send({ fingerprint: fresh.body.fingerprint }).expect(500);
    create.mockRestore();
    expect(db.prepare('SELECT 1 FROM users WHERE username = ?').get('uisp-301')).toBeUndefined();
    expect(db.prepare('SELECT 1 FROM crm_customer_links WHERE crmId = ?').get(301)).toBeUndefined();
  });
});
