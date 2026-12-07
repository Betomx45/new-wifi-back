import { BadRequestException, ConflictException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { createHash, randomBytes, randomUUID, scrypt } from 'node:crypto';
import { db } from '../../common/database';
import { UispCrmService } from '../../integrations/uisp-crm/uisp-crm.service';
import { CustomerService } from '../customers/customer.service';
import { isValidCustomerEmail } from '../../common/utils/customer-email';

export interface Candidate {
  id: number;
  name: string;
  email: string;
  phone: string;
  address: string;
  username: string;
  reason: string | null;
}

@Injectable()
export class CrmAccountsService {
  constructor(private readonly crm: UispCrmService, private readonly customers: CustomerService) {}

  async preview() {
    const records: Record<string, unknown>[] = [];
    const ids = new Set<number>();
    const pageSize = 100;
    for (let offset = 0; ; offset += pageSize) {
      const page = await this.crm.clients(pageSize, offset);
      if (page.length > pageSize) throw new ServiceUnavailableException('UISP CRM devolvió una página no válida.');
      for (const record of page) {
        const id = record.id;
        if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 1 || ids.has(id)) {
          throw new ServiceUnavailableException('UISP CRM devolvió identificadores inválidos o repetidos. No se crearon cuentas.');
        }
        ids.add(id);
        records.push(record);
      }
      if (page.length < pageSize) break;
      if (offset >= 10000000 - pageSize) throw new ServiceUnavailableException('Se excedió el límite de paginación de UISP CRM.');
    }

    const linked = new Set((db.prepare('SELECT crmId FROM crm_customer_links').all() as { crmId: number }[]).map(row => row.crmId));
    const emails = new Set((db.prepare('SELECT email FROM customers').all() as { email: string }[]).map(row => row.email.trim().toLowerCase()));
    const usernames = new Set((db.prepare('SELECT username FROM users').all() as { username: string }[]).map(row => row.username.toLowerCase()));
    const candidates = records.map(record => this.candidate(record));
    const emailCounts = new Map<string, number>();
    for (const candidate of candidates) {
      if (candidate.email) {
        const key = candidate.email.toLowerCase();
        emailCounts.set(key, (emailCounts.get(key) || 0) + 1);
      }
    }
    for (const candidate of candidates) {
      if (candidate.reason) continue;
      if (linked.has(candidate.id)) candidate.reason = 'Ya existe una cuenta local vinculada a este cliente.';
      else if (usernames.has(candidate.username.toLowerCase())) candidate.reason = 'El nombre de usuario ya existe.';
      else if (candidate.email && emails.has(candidate.email.toLowerCase())) candidate.reason = 'El correo ya existe en una cuenta local; revisa la coincidencia.';
      else if (candidate.email && (emailCounts.get(candidate.email.toLowerCase()) || 0) > 1) candidate.reason = 'El correo se repite en CRM; revisa la coincidencia.';
    }
    candidates.sort((a, b) => a.id - b.id);
    return { candidates, fingerprint: this.fingerprint(candidates) };
  }

  async create(fingerprint: string) {
    if (typeof fingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(fingerprint)) throw new BadRequestException('Vista previa no válida.');
    const preview = await this.preview();
    if (preview.fingerprint !== fingerprint) throw new ConflictException('Los datos cambiaron. Actualiza la vista previa antes de crear cuentas.');
    const eligible = preview.candidates.filter(candidate => !candidate.reason);
    if (!eligible.length) throw new BadRequestException('No hay clientes elegibles para crear cuentas.');
    const prepared: { candidate: Candidate; password: string; passwordHash: string }[] = [];
    for (let index = 0; index < eligible.length; index += 4) {
      const batch = await Promise.all(eligible.slice(index, index + 4).map(async candidate => {
        const password = randomBytes(18).toString('base64url');
        const salt = randomBytes(16).toString('hex');
        const hash = await new Promise<Buffer>((resolve, reject) => {
          scrypt(password, salt, 64, (error, key) => error ? reject(error) : resolve(key));
        });
        return { candidate, password, passwordHash: `${salt}:${hash.toString('hex')}` };
      }));
      prepared.push(...batch);
    }
    return db.transaction(() => {
      for (const { candidate } of prepared) {
        if (db.prepare('SELECT 1 FROM crm_customer_links WHERE crmId = ?').get(candidate.id) ||
            db.prepare('SELECT 1 FROM users WHERE username = ?').get(candidate.username) ||
            (candidate.email && db.prepare('SELECT 1 FROM customers WHERE lower(trim(email)) = ?').get(candidate.email.toLowerCase()))) {
          throw new ConflictException('Los datos locales cambiaron. Actualiza la vista previa antes de crear cuentas.');
        }
      }
      return prepared.map(({ candidate, password, passwordHash }) => {
        const customer = this.customers.create({ name: candidate.name, email: candidate.email, phone: candidate.phone, address: candidate.address });
        db.prepare('INSERT INTO users VALUES (?, ?, ?, ?, ?, ?, ?)').run(randomUUID(), candidate.username, passwordHash, 'customer', customer.id, customer.name, customer.email);
        db.prepare('INSERT INTO crm_customer_links VALUES (?, ?)').run(candidate.id, customer.id);
        return { id: candidate.id, name: candidate.name, username: candidate.username, password };
      });
    }).immediate();
  }

  private fingerprint(candidates: Candidate[]): string {
    return createHash('sha256').update(JSON.stringify(candidates)).digest('hex');
  }

  private candidate(record: Record<string, unknown>): Candidate {
    const id = record.id as number;
    const text = (value: unknown) => typeof value === 'string' ? value.trim() : '';
    const name = text(record.companyName) || [text(record.firstName), text(record.lastName)].filter(Boolean).join(' ');
    const contacts = Array.isArray(record.contacts) ? record.contacts.filter((item): item is Record<string, unknown> => !!item && typeof item === 'object' && !Array.isArray(item)) : [];
    const contact = contacts.find(item => text(item.email));
    const email = text(contact?.email);
    const phone = text(contacts.find(item => text(item.phone))?.phone);
    const address = text(record.fullAddress);
    let reason: string | null = null;
    if (record.isArchived === true) reason = 'Cliente archivado.';
    else if (record.isArchived !== false) reason = 'Estado de archivo no confirmado.';
    else if (!name || name.length > 150) reason = 'Nombre incompleto o demasiado largo.';
    else if (!isValidCustomerEmail(email)) reason = 'Correo inválido.';
    else if (phone.length > 80 || address.length > 300) reason = 'Teléfono o dirección demasiado largos.';
    return { id, name, email, phone, address, username: `uisp-${id}`, reason };
  }
}
