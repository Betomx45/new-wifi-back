import { BadGatewayException, BadRequestException, ConflictException, HttpException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { db } from '../../common/database';
import { CustomerService } from '../customers/customer.service';
import type { User } from '../auth/auth.service';
import { OmadaAccessControlConfiguration, OmadaConnectedClient, OmadaService } from '../../integrations/omada/omada.service';
import { UispNetworkService } from '../../integrations/uisp-network/uisp-network.service';

export type DesiredAccessStatus = 'ACTIVE' | 'SUSPENDED';
export type ActualAccessStatus = DesiredAccessStatus | 'UNKNOWN' | 'ERROR';
export type AccessOperationSource = 'MANUAL' | 'AUTOMATIC';

interface StoredAccessState {
  desiredStatus: DesiredAccessStatus;
  actualStatus: ActualAccessStatus;
  operationSource: AccessOperationSource;
  updatedAt: string;
  error: string | null;
}

@Injectable()
export class AccessControlService {
  constructor(
    private readonly customers: CustomerService,
    private readonly omada: OmadaService,
    private readonly uispNetwork: UispNetworkService,
  ) {}

  async statuses() {
    const customers = this.customers.findAll();
    const configuration = customers.some(customer => customer.staticIp)
      ? await this.omada.getAccessControl()
      : null;
    const states = db.prepare('SELECT customerId, desiredStatus, operationSource, updatedAt, error FROM access_control_states')
      .all() as Array<Pick<StoredAccessState, 'desiredStatus' | 'operationSource' | 'updatedAt' | 'error'> & { customerId: string }>;
    const stateById = new Map(states.map(state => [state.customerId, state]));
    const lockedIds = new Set((db.prepare('SELECT customerId FROM access_control_operation_locks').all() as { customerId: string }[])
      .map(lock => lock.customerId));
    const lockedSubscriberIps = new Set((db.prepare('SELECT staticIp FROM access_control_subscriber_operation_locks').all() as { staticIp: string }[])
      .map(lock => lock.staticIp));

    return customers.map(customer => {
      const state = stateById.get(customer.id);
      const ip = customer.staticIp || null;
      const locked = lockedIds.has(customer.id) || !!ip && lockedSubscriberIps.has(ip);
      const desiredStatus = state?.desiredStatus ??
        (ip && configuration ? this.membershipStatus(configuration, ip) : 'SUSPENDED');
      const actualStatus = !ip || !configuration || locked
        ? 'UNKNOWN'
        : this.actualStatus(configuration, ip);
      const error = !ip
        ? 'El cliente no tiene una IP estática configurada.'
        : locked
          ? 'Hay una operación de control de acceso en curso.'
          : configuration && !configuration.freeAuthClientEnable
            ? 'Free Authentication Client está deshabilitado en Omada; la configuración global no se modificará.'
            : state?.error ?? null;

      return {
        customerId: customer.id,
        customerName: customer.name,
        ip,
        siteId: this.omada.accessControlSiteId(),
        desiredStatus,
        actualStatus,
        operationSource: state?.operationSource ?? 'MANUAL',
        updatedAt: state?.updatedAt ?? null,
        error,
      };
    });
  }

  async status(customerId: string) {
    const customer = this.customer(customerId);
    const ip = this.customerIp(customer.staticIp);
    if (db.prepare('SELECT 1 FROM access_control_operation_locks WHERE customerId = ?').get(customerId) ||
      db.prepare('SELECT 1 FROM access_control_subscriber_operation_locks WHERE staticIp = ?').get(ip)) {
      throw new ConflictException('Hay una operación de control de acceso en curso para este cliente.');
    }
    const configuration = await this.omada.getAccessControl();
    const actualStatus = this.actualStatus(configuration, ip);
    const desiredStatus = this.membershipStatus(configuration, ip);
    const state = db.prepare('SELECT desiredStatus, actualStatus, operationSource, updatedAt, error FROM access_control_states WHERE customerId = ?')
      .get(customerId) as StoredAccessState | undefined;
    return {
      customerId,
      customerName: customer.name,
      ip,
      siteId: this.omada.accessControlSiteId(),
      desiredStatus: state?.desiredStatus ?? desiredStatus,
      actualStatus,
      operationSource: state?.operationSource ?? 'MANUAL',
      updatedAt: state?.updatedAt ?? null,
      error: configuration.freeAuthClientEnable
        ? state?.error ?? null
        : 'Free Authentication Client está deshabilitado en Omada; la configuración global no se modificará.',
    };
  }

  async subscriberStatuses() {
    const subscribers = await this.uispNetwork.subscriberIps();
    if (!subscribers.length) return [];

    let configuration: OmadaAccessControlConfiguration | null = null;
    let omadaError: string | null = null;
    try {
      configuration = await this.omada.getAccessControl();
    } catch (error) {
      omadaError = this.errorMessage(error);
    }
    const connections = new Map<string, OmadaConnectedClient>();
    try {
      for (const client of await this.omada.connectedClients()) connections.set(client.ip, client);
    } catch {
      // El detalle de conexión es informativo; no debe impedir mostrar ni operar el estado de acceso.
    }

    const states = db.prepare(`SELECT customerId, staticIp, desiredStatus, operationSource, updatedAt, error
      FROM access_control_subscriber_states`).all() as Array<{
        customerId: string; staticIp: string; desiredStatus: DesiredAccessStatus;
        operationSource: AccessOperationSource; updatedAt: string; error: string | null;
      }>;
    const stateByKey = new Map(states.map(state => [`${state.customerId}:${state.staticIp}`, state]));
    const lockedKeys = new Set((db.prepare(`SELECT customerId, staticIp FROM access_control_subscriber_operation_locks`).all() as Array<{
      customerId: string; staticIp: string;
    }>).map(lock => `${lock.customerId}:${lock.staticIp}`));
    const lockedIps = new Set((db.prepare('SELECT staticIp FROM access_control_operation_locks').all() as { staticIp: string }[])
      .map(lock => lock.staticIp));

    return subscribers.map(subscriber => {
      const customerId = this.subscriberCustomerKey(subscriber.subscriberId);
      const key = `${customerId}:${subscriber.ip}`;
      const state = stateByKey.get(key);
      const locked = lockedKeys.has(key) || lockedIps.has(subscriber.ip);
      const actualStatus: ActualAccessStatus = !configuration
        ? 'ERROR'
        : !configuration.freeAuthClientEnable || locked
          ? 'UNKNOWN'
          : this.actualStatus(configuration, subscriber.ip);
      const error = locked
        ? 'Hay una operación de control de acceso en curso.'
        : omadaError
          ? omadaError
          : configuration && !configuration.freeAuthClientEnable
            ? 'Free Authentication Client está deshabilitado en Omada; la configuración global no se modificará.'
            : state?.error && state.desiredStatus !== actualStatus
              ? state.error
              : null;

      return {
        customerId,
        subscriberId: subscriber.subscriberId,
        customerName: subscriber.subscriberName,
        siteName: subscriber.siteName,
        serviceName: subscriber.serviceName,
        serviceActiveFrom: subscriber.serviceActiveFrom,
        linkStatus: subscriber.linkStatus,
        connection: connections.get(subscriber.ip) ?? null,
        ip: subscriber.ip,
        siteId: this.omada.accessControlSiteId(),
        desiredStatus: state?.desiredStatus ?? (actualStatus === 'ACTIVE' ? 'ACTIVE' : 'SUSPENDED'),
        actualStatus,
        operationSource: state?.operationSource ?? 'MANUAL',
        updatedAt: state?.updatedAt ?? null,
        error,
      };
    });
  }

  suspend(customerId: string, administrator: User) {
    return this.execute(customerId, administrator, 'SUSPENDED');
  }

  reactivate(customerId: string, administrator: User) {
    return this.execute(customerId, administrator, 'ACTIVE');
  }

  suspendSubscriberIp(subscriberId: string, ip: string, administrator: User) {
    return this.executeSubscriberIp(subscriberId, ip, administrator, 'SUSPENDED');
  }

  reactivateSubscriberIp(subscriberId: string, ip: string, administrator: User) {
    return this.executeSubscriberIp(subscriberId, ip, administrator, 'ACTIVE');
  }

  private async executeSubscriberIp(subscriberId: string, ip: string, administrator: User, target: DesiredAccessStatus) {
    const subscriber = (await this.uispNetwork.subscriberIps())
      .find(candidate => candidate.subscriberId === subscriberId && candidate.ip === ip);
    if (!subscriber) {
      throw new NotFoundException('La IP no está asociada de forma única a un suscriptor vigente de UISP Network.');
    }
    return this.executeFor(this.subscriberCustomerKey(subscriberId), subscriber.subscriberName, ip, administrator, target, true);
  }

  private execute(customerId: string, administrator: User, target: DesiredAccessStatus) {
    const customer = this.customer(customerId);
    const ip = this.customerIp(customer.staticIp);
    return this.executeFor(customerId, customer.name, ip, administrator, target, false);
  }

  private async executeFor(
    customerId: string,
    customerName: string,
    ip: string,
    administrator: User,
    target: DesiredAccessStatus,
    subscriberOperation: boolean,
  ) {
    const siteId = this.omada.accessControlSiteId();
    const lockToken = subscriberOperation
      ? this.acquireSubscriberLock(customerId, ip)
      : this.acquireLock(customerId, ip);
    const action = target === 'SUSPENDED' ? 'SUSPEND' : 'REACTIVATE';
    const response: Record<string, unknown> = {};
    let previousStatus: ActualAccessStatus = 'UNKNOWN';
    let actualStatus: ActualAccessStatus = 'ERROR';
    let verifiedStatus = false;
    let patchAttempted = false;

    try {
      const current = await this.omada.getAccessControl();
      previousStatus = this.actualStatus(current, ip);
      actualStatus = previousStatus;

      if (!current.freeAuthClientEnable) {
        throw new ConflictException('Free Authentication Client está deshabilitado en Omada; la configuración global no se modificó.');
      }

      const hasEntry = this.membershipStatus(current, ip) === 'ACTIVE';
      const needsPatch = target === 'ACTIVE' ? !hasEntry : hasEntry;
      if (!needsPatch) verifiedStatus = true;
      if (needsPatch) {
        const policies = target === 'ACTIVE'
          ? [...current.freeAuthClientPolicies, { type: 3, clientIp: ip, description: customerName }]
          : current.freeAuthClientPolicies.filter(policy => !(policy.type === 3 && policy.clientIp === ip));
        patchAttempted = true;
        const patch = await this.omada.updateAccessControl({
          preAuthAccessEnable: current.preAuthAccessEnable,
          preAuthAccessPolicies: current.preAuthAccessPolicies,
          freeAuthClientEnable: current.freeAuthClientEnable,
          freeAuthClientPolicies: policies,
        });
        response.patch = { errorCode: patch.errorCode, msg: patch.msg };
      }

      const verified = needsPatch ? await this.omada.getAccessControl() : current;
      actualStatus = this.actualStatus(verified, ip);
      verifiedStatus = true;
      response.verification = { present: actualStatus === 'ACTIVE', confirmed: actualStatus === target };
      if (actualStatus !== target) {
        throw new BadGatewayException('Omada no confirmó el estado solicitado en Authentication-Free Client.');
      }

      let sessionDisconnect: { status: 'not_connected' | 'disconnected' | 'error'; message?: string } | null = null;
      if (target === 'SUSPENDED') {
        try {
          const mac = await this.omada.findConnectedClientMacByIp(ip);
          if (!mac) {
            sessionDisconnect = { status: 'not_connected' };
          } else {
            const result = await this.omada.disconnectClient(mac);
            sessionDisconnect = { status: 'disconnected', message: result.msg };
          }
        } catch (error) {
          const message = this.errorMessage(error);
          // -41025: Omada solo permite reconectar clientes inalámbricos; los cableados no tienen sesión que cortar.
          sessionDisconnect = message.includes('-41025')
            ? { status: 'not_connected', message: 'Cliente cableado: Omada no admite desconexión de sesión; el acceso se aplica con el portal cautivo.' }
            : { status: 'error', message };
        }
        response.sessionDisconnect = sessionDisconnect;
      }

      this.persistOperation({
        customerId, desiredStatus: target, customerName, ip, siteId, administrator,
        action, previousStatus, actualStatus, controllerResponse: response, error: null,
      }, subscriberOperation);
      return {
        customerId,
        customerName,
        ip,
        siteId,
        desiredStatus: target,
        actualStatus,
        operationSource: 'MANUAL' as const,
        sessionDisconnect,
        controllerResponse: response,
      };
    } catch (error) {
      if (patchAttempted && !verifiedStatus) actualStatus = 'ERROR';
      const message = this.errorMessage(error);
      this.persistOperation({
        customerId, desiredStatus: target, customerName, ip, siteId, administrator,
        action, previousStatus, actualStatus, controllerResponse: response, error: message,
      }, subscriberOperation);
      throw error;
    } finally {
      if (subscriberOperation) {
        db.prepare(`DELETE FROM access_control_subscriber_operation_locks
          WHERE customerId = ? AND staticIp = ? AND lockToken = ?`).run(customerId, ip, lockToken);
      } else {
        db.prepare('DELETE FROM access_control_operation_locks WHERE customerId = ? AND lockToken = ?').run(customerId, lockToken);
      }
    }
  }

  private customer(customerId: string) {
    const customer = this.customers.findById(customerId);
    if (!customer) throw new NotFoundException('El cliente no existe.');
    return customer;
  }

  private customerIp(value: string | null): string {
    if (!value) throw new BadRequestException('El cliente no tiene una IP estática configurada.');
    return value;
  }

  private actualStatus(configuration: OmadaAccessControlConfiguration, ip: string): ActualAccessStatus {
    if (!configuration.freeAuthClientEnable) return 'UNKNOWN';
    return this.membershipStatus(configuration, ip);
  }

  private membershipStatus(configuration: OmadaAccessControlConfiguration, ip: string): DesiredAccessStatus {
    return configuration.freeAuthClientPolicies.some(policy => policy.type === 3 && policy.clientIp === ip)
      ? 'ACTIVE'
      : 'SUSPENDED';
  }

  private acquireLock(customerId: string, ip: string): string {
    const lockToken = randomUUID();
    try {
      db.transaction(() => {
        db.prepare('DELETE FROM access_control_operation_locks WHERE acquiredAt < ?').run(Date.now() - 10 * 60_000);
        db.prepare('DELETE FROM access_control_subscriber_operation_locks WHERE acquiredAt < ?').run(Date.now() - 10 * 60_000);
        if (db.prepare('SELECT 1 FROM access_control_subscriber_operation_locks WHERE staticIp = ?').get(ip)) {
          throw new ConflictException('Ya hay una operación de control de acceso en curso para esta IP.');
        }
        db.prepare('INSERT INTO access_control_operation_locks (customerId, staticIp, lockToken, acquiredAt) VALUES (?, ?, ?, ?)')
          .run(customerId, ip, lockToken, Date.now());
      })();
    } catch (error) {
      if (this.isSqliteConstraint(error)) {
        throw new ConflictException('Ya hay una operación de control de acceso en curso para este cliente o esta IP.');
      }
      throw error;
    }
    return lockToken;
  }

  private acquireSubscriberLock(customerId: string, ip: string): string {
    const lockToken = randomUUID();
    try {
      db.transaction(() => {
        db.prepare('DELETE FROM access_control_subscriber_operation_locks WHERE acquiredAt < ?').run(Date.now() - 10 * 60_000);
        db.prepare('DELETE FROM access_control_operation_locks WHERE acquiredAt < ?').run(Date.now() - 10 * 60_000);
        if (db.prepare('SELECT 1 FROM access_control_operation_locks WHERE staticIp = ?').get(ip)) {
          throw new ConflictException('Ya hay una operación de control de acceso en curso para esta IP.');
        }
        db.prepare(`INSERT INTO access_control_subscriber_operation_locks
          (customerId, staticIp, lockToken, acquiredAt) VALUES (?, ?, ?, ?)`)
          .run(customerId, ip, lockToken, Date.now());
      })();
    } catch (error) {
      if (this.isSqliteConstraint(error)) {
        throw new ConflictException('Ya hay una operación de control de acceso en curso para este suscriptor o esta IP.');
      }
      throw error;
    }
    return lockToken;
  }

  private subscriberCustomerKey(subscriberId: string): string {
    return `uisp:${subscriberId}`;
  }

  private saveState(customerId: string, desiredStatus: DesiredAccessStatus, actualStatus: ActualAccessStatus, error: string | null): void {
    db.prepare(`INSERT INTO access_control_states (customerId, desiredStatus, actualStatus, operationSource, updatedAt, error)
      VALUES (?, ?, ?, 'MANUAL', ?, ?)
      ON CONFLICT(customerId) DO UPDATE SET desiredStatus=excluded.desiredStatus, actualStatus=excluded.actualStatus,
        operationSource=excluded.operationSource, updatedAt=excluded.updatedAt, error=excluded.error`)
      .run(customerId, desiredStatus, actualStatus, new Date().toISOString(), error);
  }

  private persistOperation(input: {
    customerId: string; desiredStatus: DesiredAccessStatus; customerName: string; ip: string; siteId: string;
    administrator: User; action: 'SUSPEND' | 'REACTIVATE'; previousStatus: ActualAccessStatus;
    actualStatus: ActualAccessStatus; controllerResponse: Record<string, unknown>; error: string | null;
  }, subscriberOperation = false): void {
    db.transaction(() => {
      if (subscriberOperation) {
        db.prepare(`INSERT INTO access_control_subscriber_states
          (customerId, staticIp, desiredStatus, actualStatus, operationSource, updatedAt, error)
          VALUES (?, ?, ?, ?, 'MANUAL', ?, ?)
          ON CONFLICT(customerId, staticIp) DO UPDATE SET desiredStatus=excluded.desiredStatus,
            actualStatus=excluded.actualStatus, operationSource=excluded.operationSource,
            updatedAt=excluded.updatedAt, error=excluded.error`)
          .run(input.customerId, input.ip, input.desiredStatus, input.actualStatus, new Date().toISOString(), input.error);
      } else {
        this.saveState(input.customerId, input.desiredStatus, input.actualStatus, input.error);
      }
      this.saveAudit(input);
    })();
  }

  private saveAudit(input: {
    customerId: string; customerName: string; ip: string; siteId: string; administrator: User;
    action: 'SUSPEND' | 'REACTIVATE'; previousStatus: ActualAccessStatus; actualStatus: ActualAccessStatus;
    controllerResponse: Record<string, unknown>; error: string | null;
  }): void {
    db.prepare(`INSERT INTO access_control_audit
      (id, customerId, customerName, customerIp, siteId, administratorId, administratorName, action,
       operationSource, performedAt, previousStatus, actualStatus, controllerResponse, error)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'MANUAL', ?, ?, ?, ?, ?)`)
      .run(randomUUID(), input.customerId, input.customerName, input.ip, input.siteId, input.administrator.id,
        input.administrator.name, input.action, new Date().toISOString(), input.previousStatus, input.actualStatus,
        JSON.stringify(input.controllerResponse), input.error);
  }

  private errorMessage(error: unknown): string {
    if (error instanceof HttpException) {
      const response = error.getResponse();
      if (typeof response === 'string') return response;
      if (response && typeof response === 'object' && 'message' in response) {
        const message = response.message;
        if (typeof message === 'string') return message;
        if (Array.isArray(message)) return message.filter(item => typeof item === 'string').join('; ');
      }
      return error.message;
    }
    return error instanceof Error ? error.message : 'Error desconocido durante la operación de control de acceso.';
  }

  private isSqliteConstraint(error: unknown): boolean {
    return typeof error === 'object' && error !== null && 'code' in error &&
      typeof error.code === 'string' && error.code.startsWith('SQLITE_CONSTRAINT');
  }
}
