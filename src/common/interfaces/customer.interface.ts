export interface Customer {
  id: string;
  name: string;
  email: string;
  phone: string;
  address: string;
  staticIp: string | null;
  serviceStatus: 'active' | 'suspended' | 'inactive' | 'unknown';
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateCustomerDto {
  name: string;
  email: string;
  phone: string;
  address: string;
  staticIp?: string | null;
}

export interface UpdateCustomerDto {
  name?: string;
  email?: string;
  phone?: string;
  address?: string;
  staticIp?: string | null;
}
