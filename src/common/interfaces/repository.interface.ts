export interface Repository<T> {
  create(item: T): T;
  findAll(): T[];
  findById(id: string): T | null;
  update(id: string, item: Partial<T>): T | null;
  delete(id: string): boolean;
}
