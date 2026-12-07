import { NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { db } from '../../common/database';
import type { User } from '../auth/auth.service';
import { CustomerService } from '../customers/customer.service';
import {
  OmadaService,
  type OmadaAccessControlConfiguration,
} from '../../integrations/omada/omada.service';
import {
  UispNetworkService,
  type UispSubscriberIp,
} from '../../integrations/uisp-network/uisp-network.service';
import { AccessControlService } from './access-control.service';

describe('AccessControlService UISP subscriber controls', () => {
  const admin: User = {
    id: 'test-admin',
    username: 'admin',
    role: 'admin',
    customerId: null,
    name: 'Test Admin',
    email: 'admin@example.test',
  };
  const subscriber: UispSubscriberIp = {
    subscriberId: 'client-1',
    subscriberName: 'Subscriber One',
    siteId: 'site-1',
    siteName: 'Residential site',
    serviceName: 'Residential service',
    serviceActiveFrom: '2025-09-10T00:00:00.000Z',
    linkStatus: 'active',
    ip: '192.0.2.10',
  };
  let service: AccessControlService;
  let network: { subscriberIps: jest.Mock };
  let omada: {
    getAccessControl: jest.Mock;
    updateAccessControl: jest.Mock;
    findConnectedClientMacByIp: jest.Mock;
    disconnectClient: jest.Mock;
    connectedClients: jest.Mock;
    accessControlSiteId: jest.Mock;
  };

  const configuration = (ips: string[]): OmadaAccessControlConfiguration => ({
    preAuthAccessEnable: true,
    preAuthAccessPolicies: [],
    freeAuthClientEnable: true,
    freeAuthClientPolicies: ips.map((clientIp) => ({ type: 3, clientIp })),
  });

  beforeEach(async () => {
    db.prepare(
      'DELETE FROM access_control_subscriber_states WHERE customerId LIKE ?',
    ).run('uisp:%');
    db.prepare(
      'DELETE FROM access_control_subscriber_operation_locks WHERE customerId LIKE ?',
    ).run('uisp:%');
    db.prepare('DELETE FROM access_control_audit WHERE customerId LIKE ?').run(
      'uisp:%',
    );

    network = { subscriberIps: jest.fn().mockResolvedValue([subscriber]) };
    let current = configuration(['192.0.2.10']);
    omada = {
      getAccessControl: jest
        .fn()
        .mockImplementation(() => Promise.resolve(current)),
      updateAccessControl: jest
        .fn()
        .mockImplementation((next: OmadaAccessControlConfiguration) => {
          current = next;
          return Promise.resolve({ errorCode: 0, msg: 'Updated' });
        }),
      findConnectedClientMacByIp: jest.fn().mockResolvedValue(null),
      disconnectClient: jest.fn(),
      connectedClients: jest.fn().mockResolvedValue([]),
      accessControlSiteId: jest.fn().mockReturnValue('site-omada'),
    };

    const moduleRef = await Test.createTestingModule({
      providers: [
        AccessControlService,
        {
          provide: CustomerService,
          useValue: { findAll: () => [], findById: () => null },
        },
        { provide: OmadaService, useValue: omada },
        { provide: UispNetworkService, useValue: network },
      ],
    }).compile();
    service = moduleRef.get(AccessControlService);
  });

  it('derives service status from exact UISP subscriber IPs and Omada whitelist membership', async () => {
    network.subscriberIps.mockResolvedValue([
      subscriber,
      {
        ...subscriber,
        subscriberId: 'client-2',
        subscriberName: 'Subscriber Two',
        ip: '192.0.2.11',
      },
    ]);
    const statuses = await service.subscriberStatuses();
    expect(statuses).toEqual([
      expect.objectContaining({
        subscriberId: 'client-1',
        ip: '192.0.2.10',
        actualStatus: 'ACTIVE',
      }),
      expect.objectContaining({
        subscriberId: 'client-2',
        ip: '192.0.2.11',
        actualStatus: 'SUSPENDED',
      }),
    ]);
    expect(omada.getAccessControl).toHaveBeenCalledTimes(1);
  });

  it('adds the Omada connection and real traffic to each subscriber, and tolerates the lookup failing', async () => {
    const connection = {
      ip: '192.0.2.10', mac: 'AA-BB-CC-DD-EE-FF', active: true, wireless: false, ssid: null, connectionType: 'gateway',
      trafficDownBytes: 1000, trafficUpBytes: 200, uptimeSeconds: 60, lastSeen: '2026-12-07T08:00:00.000Z',
    };
    omada.connectedClients.mockResolvedValue([connection]);
    const [withConnection] = await service.subscriberStatuses();
    expect(withConnection).toMatchObject({ linkStatus: 'active', connection });
    omada.connectedClients.mockRejectedValue(new Error('Omada unavailable'));
    const [withoutConnection] = await service.subscriberStatuses();
    expect(withoutConnection).toMatchObject({ actualStatus: 'ACTIVE', connection: null });
  });

  it('does not modify Omada if UISP no longer confirms the subscriber-to-IP association', async () => {
    network.subscriberIps.mockResolvedValue([]);
    await expect(
      service.suspendSubscriberIp('client-1', '192.0.2.10', admin),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(omada.updateAccessControl).not.toHaveBeenCalled();
  });

  it('surfaces Omada read failures as ERROR rather than inferring a service state', async () => {
    omada.getAccessControl.mockRejectedValue(new Error('Omada unavailable'));
    const [status] = await service.subscriberStatuses();
    expect(status).toMatchObject({
      actualStatus: 'ERROR',
      error: 'Omada unavailable',
    });
  });

  it('suspends and verifies an associated subscriber IP and records an audit event', async () => {
    const result = await service.suspendSubscriberIp(
      'client-1',
      '192.0.2.10',
      admin,
    );
    expect(result).toMatchObject({
      customerName: 'Subscriber One',
      ip: '192.0.2.10',
      actualStatus: 'SUSPENDED',
      sessionDisconnect: { status: 'not_connected' },
    });
    expect(omada.updateAccessControl).toHaveBeenCalledWith(
      expect.objectContaining({
        freeAuthClientPolicies: [],
        freeAuthClientEnable: true,
        preAuthAccessEnable: true,
        preAuthAccessPolicies: [],
      }),
    );
    expect(
      db
        .prepare(
          'SELECT desiredStatus, actualStatus FROM access_control_subscriber_states WHERE customerId = ? AND staticIp = ?',
        )
        .get('uisp:client-1', '192.0.2.10'),
    ).toEqual({ desiredStatus: 'SUSPENDED', actualStatus: 'SUSPENDED' });
    expect(
      db
        .prepare(
          'SELECT action, customerName, customerIp FROM access_control_audit WHERE customerId = ?',
        )
        .get('uisp:client-1'),
    ).toEqual({
      action: 'SUSPEND',
      customerName: 'Subscriber One',
      customerIp: '192.0.2.10',
    });
  });
});
