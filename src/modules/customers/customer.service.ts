import { BadRequestException, ConflictException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { isIP } from 'node:net';
import { db } from '../../common/database';
import {
  Customer,
  CreateCustomerDto,
  UpdateCustomerDto,
} from '../../common/interfaces';
import { InMemoryCustomerRepository } from '../../common/repositories';
import { isValidCustomerEmail } from '../../common/utils/customer-email';

@Injectable()
export class CustomerService {
  constructor(private customerRepository: InMemoryCustomerRepository) {}

  private ensureStaticIpAvailable(staticIp: string | null, customerId?: string): void {
    if (!staticIp) return;
    const duplicate = customerId
      ? db.prepare('SELECT 1 FROM customers WHERE staticIp = ? AND id != ?').get(staticIp, customerId)
      : db.prepare('SELECT 1 FROM customers WHERE staticIp = ?').get(staticIp);
    if (duplicate) throw new ConflictException('La IP estática ya está asignada a otro cliente.');
  }

  private staticIp(value: unknown): string | null {
    if (value === undefined || value === null) return null;
    if (typeof value !== 'string') {
      throw new BadRequestException('La IP estática debe ser una dirección IPv4 válida.');
    }
    const ip = value.trim();
    if (!ip) return null;
    if (isIP(ip) !== 4) throw new BadRequestException('La IP estática debe ser una dirección IPv4 válida.');
    return ip;
  }

  create(createCustomerDto: CreateCustomerDto): Customer {
    if (!createCustomerDto || typeof createCustomerDto.name !== 'string' || !createCustomerDto.name.trim() || createCustomerDto.name.length > 150 ||
      !isValidCustomerEmail(createCustomerDto.email) ||
      typeof createCustomerDto.phone !== 'string' || createCustomerDto.phone.length > 80 ||
      typeof createCustomerDto.address !== 'string' || createCustomerDto.address.length > 300) {
      throw new BadRequestException('Comprueba los datos del cliente.');
    }
    const staticIp = this.staticIp(createCustomerDto.staticIp);
    const customer: Customer = {
      id: '',
      name: createCustomerDto.name.trim(),
      email: createCustomerDto.email.trim(),
      phone: createCustomerDto.phone,
      address: createCustomerDto.address,
      staticIp,
      serviceStatus: 'unknown',
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    return db.transaction(() => {
      this.ensureStaticIpAvailable(staticIp);
      return this.customerRepository.create(customer);
    })();
  }

  findAll(): Customer[] {
    return this.customerRepository.findAll().map(customer => ({ ...customer, serviceStatus: 'unknown' }));
  }

  findById(id: string): Customer | null {
    const customer = this.customerRepository.findById(id);
    return customer ? { ...customer, serviceStatus: 'unknown' } : null;
  }

  update(id: string, updateCustomerDto: UpdateCustomerDto): Customer | null {
    if (!updateCustomerDto ||
      (updateCustomerDto.name !== undefined && (typeof updateCustomerDto.name !== 'string' || !updateCustomerDto.name.trim() || updateCustomerDto.name.length > 150)) ||
      (updateCustomerDto.email !== undefined && !isValidCustomerEmail(updateCustomerDto.email)) ||
      (updateCustomerDto.phone !== undefined && (typeof updateCustomerDto.phone !== 'string' || updateCustomerDto.phone.length > 80)) ||
      (updateCustomerDto.address !== undefined && (typeof updateCustomerDto.address !== 'string' || updateCustomerDto.address.length > 300))) {
      throw new BadRequestException('Comprueba los datos del cliente.');
    }
    const staticIp = updateCustomerDto.staticIp === undefined ? undefined : this.staticIp(updateCustomerDto.staticIp);
    const { name, email, phone, address } = updateCustomerDto;
    return db.transaction(() => {
      if (staticIp !== undefined) {
        if (db.prepare('SELECT 1 FROM access_control_operation_locks WHERE customerId = ?').get(id)) {
          throw new ConflictException('No se puede cambiar la IP mientras se ejecuta una operación de control de acceso.');
        }
        this.ensureStaticIpAvailable(staticIp, id);
      }
      const customer = this.customerRepository.update(id, {
        ...(name !== undefined && { name: name.trim() }),
        ...(email !== undefined && { email: email.trim() }),
        ...(phone !== undefined && { phone }),
        ...(address !== undefined && { address }),
        ...(staticIp !== undefined && { staticIp }),
      });
      if (!customer) throw new NotFoundException('El cliente no existe.');
      db.prepare('UPDATE users SET name = ?, email = ? WHERE customerId = ?').run(customer.name, customer.email, id);
      return { ...customer, serviceStatus: 'unknown' as const };
    })();
  }

  delete(id: string): boolean {
    return db.transaction(() => {
      if (db.prepare('SELECT 1 FROM access_control_operation_locks WHERE customerId = ?').get(id)) {
        throw new ConflictException('No se puede eliminar el cliente mientras se ejecuta una operación de control de acceso.');
      }
      if (db.prepare('SELECT 1 FROM users WHERE customerId = ?').get(id)) {
        throw new ConflictException('Elimina primero el usuario de acceso asociado al cliente.');
      }
      if (!this.customerRepository.delete(id)) throw new NotFoundException('El cliente no existe.');
      return true;
    })();
  }

  updateServiceStatus(
    id: string,
    status: 'active' | 'suspended' | 'inactive',
  ): Customer | null {
    throw new ServiceUnavailableException('El control de servicio aún no está integrado.');
  }
}
