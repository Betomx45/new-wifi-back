import { BadRequestException, ConflictException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import { db } from '../../common/database';
import { CustomerService } from '../customers/customer.service';
import { isValidCustomerEmail } from '../../common/utils/customer-email';

export interface User {
  id: string;
  username: string;
  role: 'admin' | 'customer';
  customerId: string | null;
  name: string;
  email: string;
}
interface StoredUser extends User { passwordHash: string }
interface UserInput { username: string; password?: string; role?: 'admin' | 'customer'; customerId?: string; name?: string; email?: string }

function validateUsername(username: string): void {
  if (typeof username !== 'string' || !/^[a-zA-Z0-9._@-]{3,100}$/.test(username)) {
    throw new BadRequestException('El usuario debe tener entre 3 y 100 caracteres válidos.');
  }
}

function validateAdminDetails(name?: string, email?: string): void {
  if (typeof name !== 'string' || !name.trim() || name.length > 150 ||
    typeof email !== 'string' || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new BadRequestException('Comprueba el nombre y correo del administrador.');
  }
}

export function hashPassword(password: string): string {
  if (typeof password !== 'string' || password.length < 12 || password.length > 256) {
    throw new BadRequestException('La contraseña debe tener entre 12 y 256 caracteres.');
  }
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${scryptSync(password, salt, 64).toString('hex')}`;
}

function verifyPassword(password: string, hash: string): boolean {
  if (typeof password !== 'string' || password.length > 256) return false;
  const [salt, key] = hash.split(':');
  const expected = Buffer.from(key, 'hex');
  const actual = scryptSync(password, salt, 64);
  return expected.length === actual.length && timingSafeEqual(actual, expected);
}

function tokenHash(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

@Injectable()
export class AuthService {
  private attempts = new Map<string, { count: number; until: number }>();
  constructor(private customers: CustomerService) {}

  login(username: string, password: string, ip: string, remember: boolean): { token: string; user: User } {
    const now = Date.now();
    const attempt = this.attempts.get(ip);
    if (attempt && attempt.until > now && attempt.count >= 10) {
      throw new UnauthorizedException('Demasiados intentos. Espera 15 minutos.');
    }
    const row = typeof username === 'string'
      ? db.prepare('SELECT * FROM users WHERE username = ?').get(username.trim()) as StoredUser | undefined
      : undefined;
    if (!row || !verifyPassword(password, row.passwordHash)) {
      const current = attempt && attempt.until > now ? attempt : { count: 0, until: now + 15 * 60_000 };
      current.count++;
      this.attempts.set(ip, current);
      throw new UnauthorizedException('Usuario o contraseña incorrectos.');
    }
    this.attempts.delete(ip);
    const token = randomBytes(32).toString('hex');
    db.prepare('DELETE FROM sessions WHERE expiresAt <= ?').run(now);
    db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(tokenHash(token), row.id, now + (remember ? 30 * 24 : 12) * 60 * 60_000);
    return { token, user: this.publicUser(row) };
  }

  authenticate(token: string | undefined): User {
    if (!token || !/^[a-f0-9]{64}$/.test(token)) throw new UnauthorizedException();
    const row = db.prepare(`SELECT users.* FROM users JOIN sessions ON sessions.userId = users.id
      WHERE sessions.tokenHash = ? AND sessions.expiresAt > ?`).get(tokenHash(token), Date.now()) as StoredUser | undefined;
    if (!row) throw new UnauthorizedException();
    return this.publicUser(row);
  }

  logout(token: string): void {
    db.prepare('DELETE FROM sessions WHERE tokenHash = ?').run(tokenHash(token));
  }

  createUser(input: UserInput): User {
    if (!input) throw new BadRequestException('Comprueba los datos del usuario.');
    const { username, password, customerId } = input;
    const role = input.role ?? 'customer';
    validateUsername(username);
    if (typeof password !== 'string') throw new BadRequestException('La contraseña es obligatoria.');
    if (role !== 'admin' && role !== 'customer') throw new BadRequestException('Rol no válido.');
    const customer = role === 'customer' && typeof customerId === 'string' ? this.customers.findById(customerId) : null;
    if (role === 'customer' && !customer) throw new BadRequestException('El cliente no existe.');
    if (role === 'admin') validateAdminDetails(input.name, input.email);
    if (db.prepare('SELECT 1 FROM users WHERE username = ? OR customerId = ?').get(username, customer?.id ?? null)) {
      throw new ConflictException('El usuario o el cliente ya tiene una cuenta.');
    }
    const user: User = { id: randomUUID(), username, role, customerId: customer?.id ?? null,
      name: customer?.name ?? input.name!.trim(), email: customer?.email ?? input.email!.trim() };
    db.prepare('INSERT INTO users VALUES (@id, @username, @passwordHash, @role, @customerId, @name, @email)')
      .run({ ...user, passwordHash: hashPassword(password) });
    return user;
  }

  updateUser(id: string, input: UserInput, actor: User): User {
    const row = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as StoredUser | undefined;
    if (!row) throw new NotFoundException('El usuario no existe.');
    if (!input) throw new BadRequestException('Comprueba los datos del usuario.');
    validateUsername(input.username);
    if (input.password !== undefined && typeof input.password !== 'string') throw new BadRequestException('Contraseña no válida.');
    if ((input.role !== undefined && input.role !== row.role) ||
      (input.customerId !== undefined && input.customerId !== (row.customerId ?? ''))) {
      throw new BadRequestException('No se puede cambiar el rol o el cliente de una cuenta.');
    }
    if (db.prepare('SELECT 1 FROM users WHERE username = ? AND id != ?').get(input.username, id)) {
      throw new ConflictException('El usuario ya existe.');
    }
    if (row.role === 'admin') validateAdminDetails(input.name, input.email);
    if (input.password && actor.id === id) throw new BadRequestException('Cambia tu contraseña desde Mi perfil.');
    const passwordHash = input.password ? hashPassword(input.password) : row.passwordHash;
    const name = row.role === 'admin' ? input.name!.trim() : row.name;
    const email = row.role === 'admin' ? input.email!.trim() : row.email;
    db.transaction(() => {
      db.prepare('UPDATE users SET username = ?, passwordHash = ?, name = ?, email = ? WHERE id = ?')
        .run(input.username, passwordHash, name, email, id);
      if (input.password) db.prepare('DELETE FROM sessions WHERE userId = ?').run(id);
    })();
    return { ...this.publicUser(row), username: input.username, name, email };
  }

  deleteUser(id: string, actor: User): void {
    const row = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as StoredUser | undefined;
    if (!row) throw new NotFoundException('El usuario no existe.');
    if (id === actor.id) throw new ConflictException('No puedes eliminar tu propia cuenta.');
    if (row.role === 'admin' && (db.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'admin'").get() as { count: number }).count <= 1) {
      throw new ConflictException('Debe existir al menos un administrador.');
    }
    db.prepare('DELETE FROM users WHERE id = ?').run(id);
  }

  listUsers(): User[] {
    return (db.prepare('SELECT * FROM users ORDER BY username').all() as StoredUser[]).map((u) => this.publicUser(u));
  }

  getCustomer(id: string) {
    return this.customers.findById(id);
  }

  updateProfile(user: User, body: { name: string; email: string; phone?: string; address?: string }): User {
    if (typeof body?.name !== 'string' || !body.name.trim() || body.name.length > 150 ||
      !isValidCustomerEmail(body.email) || (user.role === 'admin' && !body.email) ||
      (user.role === 'customer' && (typeof body.phone !== 'string' || body.phone.length > 80 || typeof body.address !== 'string' || body.address.length > 300))) {
      throw new BadRequestException('Comprueba los datos del perfil.');
    }
    db.transaction(() => {
      db.prepare('UPDATE users SET name = ?, email = ? WHERE id = ?').run(body.name.trim(), body.email.trim(), user.id);
      if (user.customerId) this.customers.update(user.customerId, {
        name: body.name.trim(), email: body.email.trim(), phone: body.phone, address: body.address,
      });
    })();
    return { ...user, name: body.name.trim(), email: body.email.trim() };
  }

  changePassword(user: User, current: string, next: string, token: string): void {
    const row = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as StoredUser;
    if (!verifyPassword(current, row.passwordHash)) throw new UnauthorizedException('La contraseña actual es incorrecta.');
    const passwordHash = hashPassword(next);
    db.transaction(() => {
      db.prepare('UPDATE users SET passwordHash = ? WHERE id = ?').run(passwordHash, user.id);
      db.prepare('DELETE FROM sessions WHERE userId = ? AND tokenHash != ?').run(user.id, tokenHash(token));
    })();
  }

  private publicUser(row: StoredUser): User {
    const { id, username, role, customerId, name, email } = row;
    return { id, username, role, customerId, name, email };
  }
}
