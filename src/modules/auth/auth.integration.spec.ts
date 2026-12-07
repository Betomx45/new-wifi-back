import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../../app.module';
import { db } from '../../common/database';
import { hashPassword } from './auth.service';
import { InMemoryCustomerRepository } from '../../common/repositories/in-memory-customer.repository';
import { createHash } from 'node:crypto';
import { OmadaService, type OmadaAccessControlConfiguration } from '../../integrations/omada/omada.service';
import { UispNetworkService, type UispSubscriberIp } from '../../integrations/uisp-network/uisp-network.service';

describe('Portal authentication', () => {
  let app: INestApplication;
  const origin = 'http://localhost:4200';
  const adminPassword = 'test-admin-password';
  const customerPassword = 'test-customer-password';
  let adminCookie: string;
  let customerCookie: string;
  let customerId: string;
  let otherCustomerId: string;

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    await app.init();
    db.prepare('INSERT INTO users VALUES (?, ?, ?, ?, NULL, ?, ?)')
      .run('test-admin', 'admin-test', hashPassword(adminPassword), 'admin', 'Admin Test', 'admin@example.test');
  });
  afterAll(async () => { await app.close(); db.close(); });

  it('protects data, creates a customer login, and restricts it to the correct account', async () => {
    await request(app.getHttpServer()).get('/api/customers').expect(401);
    await request(app.getHttpServer()).post('/api/auth/login')
      .send({ username: 'admin-test', password: adminPassword }).expect(403);
    const admin = await request(app.getHttpServer()).post('/api/auth/login').set('Origin', origin)
      .send({ username: 'admin-test', password: adminPassword, remember: true }).expect(201);
    adminCookie = admin.headers['set-cookie'][0];
    expect(adminCookie).toContain('HttpOnly');
    expect(adminCookie).toContain('Expires=');
    const empty = await request(app.getHttpServer()).get('/api/customers').set('Cookie', adminCookie).expect(200);
    expect(empty.body).toEqual([]);
    await request(app.getHttpServer()).post('/api/customers').set('Origin', origin).set('Cookie', adminCookie)
      .send({ name: '', email: 'invalid' }).expect(400);
    await request(app.getHttpServer()).post('/api/customers').set('Origin', origin).set('Cookie', adminCookie)
      .send({ name: 'Invalid IP', email: 'invalid-ip@example.test', phone: '', address: '', staticIp: '999.1.1.1' }).expect(400);
    const created = await request(app.getHttpServer()).post('/api/customers').set('Origin', origin).set('Cookie', adminCookie)
      .send({ name: 'Test User', email: 'user@example.test', phone: '', address: '', staticIp: '192.0.2.15' }).expect(201);
    customerId = created.body.id;
    expect(created.body.staticIp).toBe('192.0.2.15');
    expect(created.body.serviceStatus).toBe('unknown');
    const other = await request(app.getHttpServer()).post('/api/customers').set('Origin', origin).set('Cookie', adminCookie)
      .send({ name: 'Other User', email: 'other@example.test', phone: '', address: '' }).expect(201);
    otherCustomerId = other.body.id;
    db.prepare('UPDATE customers SET serviceStatus = ? WHERE id = ?').run('active', customerId);
    const stored = await request(app.getHttpServer()).get(`/api/customers/${customerId}`).set('Cookie', adminCookie).expect(200);
    expect(stored.body.serviceStatus).toBe('unknown');
    expect(new InMemoryCustomerRepository().findById(customerId)?.serviceStatus).toBe('active');
    await request(app.getHttpServer()).put(`/api/customers/${customerId}`).set('Origin', origin).set('Cookie', adminCookie)
      .send({ serviceStatus: 'suspended', staticIp: '203.0.113.8' }).expect(200);
    expect(new InMemoryCustomerRepository().findById(customerId)?.serviceStatus).toBe('active');
    expect(new InMemoryCustomerRepository().findById(customerId)?.staticIp).toBe('203.0.113.8');
    await request(app.getHttpServer()).put(`/api/customers/${customerId}`).set('Origin', origin).set('Cookie', adminCookie)
      .send({ staticIp: 'not-an-ip' }).expect(400);
    await request(app.getHttpServer()).put(`/api/customers/${customerId}`).set('Origin', origin).set('Cookie', adminCookie)
      .send({ staticIp: '' }).expect(200);
    expect(new InMemoryCustomerRepository().findById(customerId)?.staticIp).toBeNull();
    await request(app.getHttpServer()).post('/api/auth/users').set('Origin', origin).set('Cookie', adminCookie)
      .send({ username: 'client-test', password: customerPassword, customerId }).expect(201);
    const customer = await request(app.getHttpServer()).post('/api/auth/login').set('Origin', origin)
      .send({ username: 'client-test', password: customerPassword, remember: false }).expect(201);
    customerCookie = customer.headers['set-cookie'][0];
    expect(customerCookie).not.toContain('Expires=');
    await request(app.getHttpServer()).get(`/api/customers/${customerId}`).set('Cookie', customerCookie).expect(200);
    await request(app.getHttpServer()).get(`/api/customers/${otherCustomerId}`).set('Cookie', customerCookie).expect(403);
    await request(app.getHttpServer()).get('/api/customers').set('Cookie', customerCookie).expect(403);
    await request(app.getHttpServer()).get('/api/consumption/subscription/sub-002').set('Cookie', customerCookie).expect(503);
    await request(app.getHttpServer()).get('/api/auth/users').set('Cookie', customerCookie).expect(403);
    await request(app.getHttpServer()).put(`/api/customers/${customerId}/service-status`).set('Origin', origin).set('Cookie', customerCookie)
      .send({ status: 'active' }).expect(403);
    await request(app.getHttpServer()).post('/api/payments').set('Origin', origin).set('Cookie', customerCookie)
      .send({ customerId: otherCustomerId, subscriptionId: 'sub-002' }).expect(503);
    await request(app.getHttpServer()).post('/api/payments/test/process').set('Origin', origin).set('Cookie', adminCookie).expect(503);
    await request(app.getHttpServer()).put(`/api/customers/${customerId}/service-status`).set('Origin', origin).set('Cookie', adminCookie)
      .send({ status: 'active' }).expect(503);
    await request(app.getHttpServer()).post('/api/auth/users').set('Origin', origin).set('Cookie', customerCookie)
      .send({ username: 'another', password: customerPassword, customerId: otherCustomerId }).expect(403);
  });

  it('persists profile changes and revokes sessions on password change and logout', async () => {
    const otherLogin = await request(app.getHttpServer()).post('/api/auth/login').set('Origin', origin)
      .send({ username: 'client-test', password: customerPassword }).expect(201);
    const otherCookie = otherLogin.headers['set-cookie'][0];
    await request(app.getHttpServer()).put('/api/auth/profile').set('Origin', origin).set('Cookie', customerCookie)
      .send({ name: 'Updated User', email: 'updated@example.test', phone: '123', address: 'Example' }).expect(200);
    expect(new InMemoryCustomerRepository().findById(customerId)?.name).toBe('Updated User');
    await request(app.getHttpServer()).put('/api/auth/password').set('Origin', origin).set('Cookie', customerCookie)
      .send({ current: 'incorrect-password', next: 'new-test-password' }).expect(401);
    await request(app.getHttpServer()).put('/api/auth/password').set('Origin', origin).set('Cookie', customerCookie)
      .send({ current: customerPassword, next: 'new-test-password' }).expect(200);
    await request(app.getHttpServer()).get('/api/auth/me').set('Cookie', otherCookie).expect(401);
    await request(app.getHttpServer()).get('/api/auth/me').set('Cookie', customerCookie).expect(200);
    await request(app.getHttpServer()).post('/api/auth/logout').set('Origin', origin).set('Cookie', customerCookie).expect(201);
    await request(app.getHttpServer()).get('/api/auth/me').set('Cookie', customerCookie).expect(401);
    await request(app.getHttpServer()).post('/api/auth/login').set('Origin', origin)
      .send({ username: 'client-test', password: customerPassword }).expect(401);
    const login = await request(app.getHttpServer()).post('/api/auth/login').set('Origin', origin)
      .send({ username: 'client-test', password: 'new-test-password' }).expect(201);
    expect(login.body.name).toBe('Updated User');
  });

  it('manages customer and administrator accounts without impersonation or cascading deletions', async () => {
    const client = (await request(app.getHttpServer()).get('/api/auth/users').set('Cookie', adminCookie).expect(200))
      .body.find((user: { username: string }) => user.username === 'client-test');
    const clientLogin = await request(app.getHttpServer()).post('/api/auth/login').set('Origin', origin)
      .send({ username: 'client-test', password: 'new-test-password' }).expect(201);
    const clientSession = clientLogin.headers['set-cookie'][0];
    await request(app.getHttpServer()).put(`/api/auth/users/${client.id}`).set('Origin', origin).set('Cookie', clientSession)
      .send({ username: 'changed' }).expect(403);
    await request(app.getHttpServer()).delete(`/api/auth/users/${client.id}`).set('Origin', origin).set('Cookie', clientSession).expect(403);
    await request(app.getHttpServer()).delete(`/api/customers/${customerId}`).set('Origin', origin).set('Cookie', adminCookie).expect(409);
    await request(app.getHttpServer()).put(`/api/customers/${customerId}`).set('Origin', origin).set('Cookie', adminCookie)
      .send({ name: 'Nuevo nombre', email: 'nuevo@example.test' }).expect(200);
    const me = await request(app.getHttpServer()).get('/api/auth/me').set('Cookie', clientSession).expect(200);
    expect(me.body.name).toBe('Nuevo nombre');
    expect(me.body.email).toBe('nuevo@example.test');
    await request(app.getHttpServer()).put(`/api/auth/users/${client.id}`).set('Origin', origin).set('Cookie', adminCookie)
      .send({ username: 'changed-client', role: 'admin', name: 'X', email: 'x@example.test' }).expect(400);
    await request(app.getHttpServer()).put(`/api/auth/users/${client.id}`).set('Origin', origin).set('Cookie', adminCookie)
      .send({ username: 'changed-client', password: 'replacement-password' }).expect(200);
    await request(app.getHttpServer()).get('/api/auth/me').set('Cookie', clientSession).expect(401);
    const relogin = await request(app.getHttpServer()).post('/api/auth/login').set('Origin', origin)
      .send({ username: 'changed-client', password: 'replacement-password' }).expect(201);
    await request(app.getHttpServer()).delete(`/api/auth/users/${client.id}`).set('Origin', origin).set('Cookie', adminCookie).expect(200);
    await request(app.getHttpServer()).get('/api/auth/me').set('Cookie', relogin.headers['set-cookie'][0]).expect(401);
    await request(app.getHttpServer()).delete(`/api/customers/${customerId}`).set('Origin', origin).set('Cookie', adminCookie).expect(200);
    await request(app.getHttpServer()).delete(`/api/customers/${customerId}`).set('Origin', origin).set('Cookie', adminCookie).expect(404);

    const created = await request(app.getHttpServer()).post('/api/auth/users').set('Origin', origin).set('Cookie', adminCookie)
      .send({ username: 'another-admin', password: 'another-admin-password', role: 'admin', name: 'Otro admin', email: 'admin2@example.test' }).expect(201);
    await request(app.getHttpServer()).put(`/api/auth/users/${created.body.id}`).set('Origin', origin).set('Cookie', adminCookie)
      .send({ username: 'updated-admin', name: 'Admin editado', email: 'edited@example.test' }).expect(200);
    await request(app.getHttpServer()).delete('/api/auth/users/test-admin').set('Origin', origin).set('Cookie', adminCookie).expect(409);
    await request(app.getHttpServer()).delete(`/api/auth/users/${created.body.id}`).set('Origin', origin).set('Cookie', adminCookie).expect(200);
    await request(app.getHttpServer()).delete(`/api/auth/users/${created.body.id}`).set('Origin', origin).set('Cookie', adminCookie).expect(404);
  });

  it('suspends and reactivates an IP through Omada, verifies both changes, and audits them', async () => {
    const ip = '198.51.100.250';
    await request(app.getHttpServer()).put(`/api/customers/${otherCustomerId}`).set('Origin', origin).set('Cookie', adminCookie)
      .send({ staticIp: ip }).expect(200);
    const omada = app.get(OmadaService);
    const original: OmadaAccessControlConfiguration = {
      preAuthAccessEnable: true,
      preAuthAccessPolicies: [{ type: 1, url: 'https://portal.example.test' }],
      freeAuthClientEnable: true,
      freeAuthClientPolicies: [
        { type: 3, clientIp: ip, description: 'test customer' },
        { type: 3, clientIp: '198.51.100.10', description: 'unrelated customer' },
        { type: 4, clientMac: '00:11:22:33:44:55', description: 'unrelated MAC policy' },
      ],
    };
    let configuration = structuredClone(original);
    const getConfiguration = jest.spyOn(omada, 'getAccessControl').mockImplementation(async () => configuration);
    const updateConfiguration = jest.spyOn(omada, 'updateAccessControl').mockImplementation(async settings => {
      configuration = structuredClone(settings);
      return { errorCode: 0, msg: 'Updated' };
    });
    const findClient = jest.spyOn(omada, 'findConnectedClientMacByIp').mockResolvedValue(null);

    db.prepare('INSERT INTO access_control_operation_locks (customerId, staticIp, lockToken, acquiredAt) VALUES (?, ?, ?, ?)')
      .run(otherCustomerId, ip, 'test-operation-lock', Date.now());
    await request(app.getHttpServer()).get(`/api/access-control/customers/${otherCustomerId}/status`)
      .set('Cookie', adminCookie).expect(409);
    db.prepare('DELETE FROM access_control_operation_locks WHERE customerId = ?').run(otherCustomerId);
    const before = await request(app.getHttpServer()).get(`/api/access-control/customers/${otherCustomerId}/status`)
      .set('Cookie', adminCookie).expect(200);
    expect(before.body).toMatchObject({ desiredStatus: 'ACTIVE', actualStatus: 'ACTIVE', ip });
    const allStatuses = await request(app.getHttpServer()).get('/api/access-control/customers/status')
      .set('Cookie', adminCookie).expect(200);
    expect(allStatuses.body).toEqual([
      expect.objectContaining({ customerId: otherCustomerId, actualStatus: 'ACTIVE', ip }),
    ]);

    const suspended = await request(app.getHttpServer()).post(`/api/access-control/customers/${otherCustomerId}/suspend`)
      .set('Origin', origin).set('Cookie', adminCookie).send({}).expect(201);
    expect(suspended.body).toMatchObject({ desiredStatus: 'SUSPENDED', actualStatus: 'SUSPENDED', operationSource: 'MANUAL' });
    expect(configuration.freeAuthClientPolicies).toEqual(original.freeAuthClientPolicies.slice(1));
    expect(configuration.preAuthAccessEnable).toBe(original.preAuthAccessEnable);
    expect(configuration.preAuthAccessPolicies).toEqual(original.preAuthAccessPolicies);
    expect(updateConfiguration).toHaveBeenCalledTimes(1);
    expect(findClient).toHaveBeenCalledWith(ip);

    const reactivated = await request(app.getHttpServer()).post(`/api/access-control/customers/${otherCustomerId}/reactivate`)
      .set('Origin', origin).set('Cookie', adminCookie).send({}).expect(201);
    expect(reactivated.body).toMatchObject({ desiredStatus: 'ACTIVE', actualStatus: 'ACTIVE' });
    expect(configuration.freeAuthClientPolicies).toContainEqual(expect.objectContaining({ type: 3, clientIp: ip }));
    expect(updateConfiguration).toHaveBeenCalledTimes(2);
    await request(app.getHttpServer()).post(`/api/access-control/customers/${otherCustomerId}/reactivate`)
      .set('Origin', origin).set('Cookie', adminCookie).send({}).expect(201);
    expect(updateConfiguration).toHaveBeenCalledTimes(2);
    expect(db.prepare('SELECT COUNT(*) AS count FROM access_control_audit WHERE customerId = ?').get(otherCustomerId))
      .toEqual({ count: 3 });
    const audit = db.prepare('SELECT customerIp, administratorId, action, previousStatus, actualStatus FROM access_control_audit WHERE customerId = ? ORDER BY rowid LIMIT 1')
      .get(otherCustomerId);
    expect(audit).toMatchObject({ customerIp: ip, administratorId: 'test-admin', action: 'SUSPEND', previousStatus: 'ACTIVE', actualStatus: 'SUSPENDED' });
    getConfiguration.mockRestore();
    updateConfiguration.mockRestore();
    findClient.mockRestore();
  });

  it('does not report success when Omada does not confirm the requested list change', async () => {
    const ip = '198.51.100.250';
    const omada = app.get(OmadaService);
    const configuration: OmadaAccessControlConfiguration = {
      preAuthAccessEnable: false,
      preAuthAccessPolicies: [],
      freeAuthClientEnable: true,
      freeAuthClientPolicies: [{ type: 3, clientIp: ip }],
    };
    jest.spyOn(omada, 'getAccessControl').mockResolvedValue(configuration);
    const updateConfiguration = jest.spyOn(omada, 'updateAccessControl').mockResolvedValue({ errorCode: 0, msg: 'Updated' });
    await request(app.getHttpServer()).post(`/api/access-control/customers/${otherCustomerId}/suspend`)
      .set('Origin', origin).set('Cookie', adminCookie).send({}).expect(502);
    expect(updateConfiguration).toHaveBeenCalledTimes(1);
    expect(db.prepare('SELECT desiredStatus, actualStatus, error FROM access_control_states WHERE customerId = ?').get(otherCustomerId))
      .toMatchObject({ desiredStatus: 'SUSPENDED', actualStatus: 'ACTIVE' });
    jest.restoreAllMocks();
  });

  it('serves the suspension list from verified UISP subscriber-to-IP mappings', async () => {
    const ip = '203.0.113.12';
    const subscriber: UispSubscriberIp = {
      subscriberId: 'uisp-client-1',
      subscriberName: 'Subscriber Test',
      siteId: 'uisp-site-1',
      siteName: 'Residential site',
      serviceName: 'Residential internet',
      ip,
    };
    const network = app.get(UispNetworkService);
    const omada = app.get(OmadaService);
    const networkLookup = jest.spyOn(network, 'subscriberIps').mockResolvedValue([subscriber]);
    const omadaLookup = jest.spyOn(omada, 'getAccessControl').mockResolvedValue({
      preAuthAccessEnable: true,
      preAuthAccessPolicies: [],
      freeAuthClientEnable: true,
      freeAuthClientPolicies: [{ type: 3, clientIp: ip }],
    });

    const response = await request(app.getHttpServer()).get('/api/access-control/customers/subscribers')
      .set('Cookie', adminCookie).expect(200);
    expect(response.body).toEqual([
      expect.objectContaining({
        subscriberId: 'uisp-client-1',
        customerName: 'Subscriber Test',
        ip,
        actualStatus: 'ACTIVE',
      }),
    ]);

    networkLookup.mockRestore();
    omadaLookup.mockRestore();
  });

  it('keeps remembered sessions for 30 days and revokes them on logout', async () => {
    for (const remember of [false, true]) {
      const before = Date.now();
      const login = await request(app.getHttpServer()).post('/api/auth/login').set('Origin', origin)
        .send({ username: 'admin-test', password: adminPassword, remember }).expect(201);
      const after = Date.now();
      const cookie: string = login.headers['set-cookie'][0];
      const token = /^new_wifi_session=([a-f0-9]+)/.exec(cookie)?.[1];
      expect(token).toBeDefined();
      const hash = createHash('sha256').update(token!).digest('hex');
      const session = db.prepare('SELECT expiresAt FROM sessions WHERE tokenHash = ?').get(hash) as { expiresAt: number };
      const duration = (remember ? 30 * 24 : 12) * 60 * 60_000;
      expect(session.expiresAt).toBeGreaterThanOrEqual(before + duration);
      expect(session.expiresAt).toBeLessThanOrEqual(after + duration);
      expect(cookie).toContain('HttpOnly');
      expect(cookie).toContain('SameSite=Strict');
      if (remember) expect(cookie).toContain('Max-Age=2592000');
      else expect(cookie).not.toContain('Max-Age=');
      await request(app.getHttpServer()).get('/api/auth/me').set('Cookie', cookie).expect(200);
      await request(app.getHttpServer()).post('/api/auth/logout').set('Origin', origin).set('Cookie', cookie).expect(201);
      await request(app.getHttpServer()).get('/api/auth/me').set('Cookie', cookie).expect(401);
    }
  });

  it('restricts integration endpoints to administrators and reports disabled integrations', async () => {
    await request(app.getHttpServer()).get('/api/integrations/status').expect(401);
    const clientId = otherCustomerId;
    await request(app.getHttpServer()).post('/api/auth/users').set('Origin', origin).set('Cookie', adminCookie)
      .send({ username: 'integration-client', password: customerPassword, customerId: clientId }).expect(201);
    const login = await request(app.getHttpServer()).post('/api/auth/login').set('Origin', origin)
      .send({ username: 'integration-client', password: customerPassword }).expect(201);
    await request(app.getHttpServer()).get('/api/integrations/status').set('Cookie', login.headers['set-cookie'][0]).expect(403);
    await request(app.getHttpServer()).get(`/api/access-control/customers/${clientId}/status`)
      .set('Cookie', login.headers['set-cookie'][0]).expect(403);
    await request(app.getHttpServer()).get('/api/access-control/customers/status')
      .set('Cookie', login.headers['set-cookie'][0]).expect(403);
    await request(app.getHttpServer()).get('/api/access-control/customers/subscribers')
      .set('Cookie', login.headers['set-cookie'][0]).expect(403);
    await request(app.getHttpServer()).post(`/api/access-control/customers/${clientId}/suspend`)
      .set('Origin', origin).set('Cookie', login.headers['set-cookie'][0]).send({}).expect(403);
    await request(app.getHttpServer()).post('/api/access-control/customers/subscribers/client-1/ips/192.0.2.10/suspend')
      .set('Origin', origin).set('Cookie', login.headers['set-cookie'][0]).send({}).expect(403);
    for (const path of ['/api/integrations/uisp/network/devices', '/api/integrations/omada/devices', '/api/integrations/omada/clients']) {
      await request(app.getHttpServer()).get(path).expect(401);
      await request(app.getHttpServer()).get(path).set('Cookie', login.headers['set-cookie'][0]).expect(403);
      await request(app.getHttpServer()).get(path).set('Cookie', adminCookie).expect(503);
    }
    await request(app.getHttpServer()).get('/api/integrations/omada/devices?page=0').set('Cookie', adminCookie).expect(400);
    const status = await request(app.getHttpServer()).get('/api/integrations/status').set('Cookie', adminCookie).expect(200);
    expect(status.body.uispCrm.state).toBe('disabled');
    await request(app.getHttpServer()).get('/api/integrations/uisp/crm/clients').set('Cookie', adminCookie).expect(503);
    await request(app.getHttpServer()).get('/api/integrations/uisp/crm/clients?limit=-1').set('Cookie', adminCookie).expect(400);
    await request(app.getHttpServer()).get('/api/integrations/uisp/crm/clients/not-an-id').set('Cookie', adminCookie).expect(400);
  });
});
