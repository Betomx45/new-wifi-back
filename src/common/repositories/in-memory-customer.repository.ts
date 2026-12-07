import { Injectable } from '@nestjs/common';
import { Repository, Customer } from '../interfaces';
import { generateId } from '../utils/id-generator';
import { db } from '../database';

@Injectable()
export class InMemoryCustomerRepository implements Repository<Customer> {
  create(customer: Customer): Customer {
    const id = generateId();
    const newCustomer: Customer = {
      ...customer,
      id,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    db.prepare(`INSERT INTO customers
      (id, name, email, phone, address, staticIp, serviceStatus, createdAt, updatedAt)
      VALUES (@id, @name, @email, @phone, @address, @staticIp, @serviceStatus, @createdAt, @updatedAt)`).run({
      ...newCustomer, createdAt: newCustomer.createdAt.toISOString(), updatedAt: newCustomer.updatedAt.toISOString(),
    });
    return newCustomer;
  }

  findAll(): Customer[] {
    return (db.prepare('SELECT * FROM customers').all() as Customer[]).map(this.toCustomer);
  }

  findById(id: string): Customer | null {
    const row = db.prepare('SELECT * FROM customers WHERE id = ?').get(id) as Customer | undefined;
    return row ? this.toCustomer(row) : null;
  }

  update(id: string, updates: Partial<Customer>): Customer | null {
    const customer = this.findById(id);
    if (!customer) return null;

    const updated: Customer = {
      ...customer,
      ...updates,
      id: customer.id,
      createdAt: customer.createdAt,
      updatedAt: new Date(),
    };

    db.prepare(`UPDATE customers SET name=@name, email=@email, phone=@phone, address=@address,
      staticIp=@staticIp, serviceStatus=@serviceStatus, updatedAt=@updatedAt WHERE id=@id`).run({
      id: updated.id, name: updated.name, email: updated.email, phone: updated.phone, address: updated.address,
      staticIp: updated.staticIp,
      serviceStatus: updated.serviceStatus, updatedAt: updated.updatedAt.toISOString(),
    });
    return updated;
  }

  delete(id: string): boolean {
    return db.prepare('DELETE FROM customers WHERE id = ?').run(id).changes > 0;
  }

  private toCustomer(row: Customer): Customer {
    return { ...row, createdAt: new Date(row.createdAt), updatedAt: new Date(row.updatedAt) };
  }
}
