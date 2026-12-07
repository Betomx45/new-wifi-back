import { Injectable } from '@nestjs/common';
import { db } from '../../common/database';
import { UispCrmService } from '../../integrations/uisp-crm/uisp-crm.service';
import { UsageService } from '../usage/usage.service';

const SERVICE_STATUS: Record<number, string> = { 0: 'Preparado', 1: 'Activo', 2: 'Finalizado', 3: 'Suspendido', 4: 'Preparado bloqueado', 5: 'Obsoleto', 6: 'Diferido', 7: 'Cotizado', 8: 'Cancelado' };
const INVOICE_STATUS: Record<number, string> = { 0: 'Borrador', 1: 'Sin pagar', 2: 'Pago parcial', 3: 'Pagada', 4: 'Anulada', 5: 'Proforma', 6: 'Proforma procesada' };

const text = (value: unknown) => (typeof value === 'string' && value ? value : null);
const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null);

@Injectable()
export class CustomerAccountService {
  constructor(private readonly crm: UispCrmService, private readonly usage: UsageService) {}

  async summary(customerId: string) {
    const link = db.prepare('SELECT crmId FROM crm_customer_links WHERE customerId = ?').get(customerId) as { crmId: number } | undefined;
    if (!link) return { linked: false, services: [], invoices: [], invoicesAvailable: false };
    const [services, invoices] = await Promise.all([
      this.crm.services(link.crmId),
      this.crm.invoices(link.crmId).then(list => ({ list }), () => null),
    ]);
    const current = services.find(service => num(service.status) === 1) ?? services[0];
    const usage = current ? await this.usage.usageForSubscriber(link.crmId, num(current.invoicingPeriodStartDay)) : null;
    return {
      linked: true,
      usage: usage && { ...usage, limitBytes: fairUseBytes() },
      services: services.map(service => {
        const status = num(service.status);
        return {
          id: num(service.id),
          name: text(service.name),
          plan: text(service.servicePlanName),
          status: status === null ? null : SERVICE_STATUS[status] ?? 'Desconocido',
          active: status === 1,
          price: num(service.totalPrice),
          currency: text(service.currencyCode),
          downloadMbps: num(service.downloadSpeedOverride) ?? num(service.downloadSpeed),
          uploadMbps: num(service.uploadSpeedOverride) ?? num(service.uploadSpeed),
          billingDay: num(service.invoicingPeriodStartDay),
          periodMonths: num(service.servicePlanPeriod),
          activeFrom: text(service.activeFrom),
          hasOutage: service.hasOutage === true,
        };
      }),
      invoicesAvailable: invoices !== null,
      invoices: (invoices?.list ?? []).map(invoice => {
        const status = num(invoice.status);
        return {
          id: num(invoice.id),
          number: text(invoice.number),
          createdDate: text(invoice.createdDate),
          dueDate: text(invoice.dueDate),
          total: num(invoice.total),
          amountPaid: num(invoice.amountPaid),
          currency: text(invoice.currencyCode),
          status: status === null ? null : INVOICE_STATUS[status] ?? 'Desconocido',
          paid: status === 3,
        };
      }),
    };
  }
}

function fairUseBytes(): number {
  const gb = Number(process.env.FAIR_USE_GB);
  return (Number.isFinite(gb) && gb > 0 ? gb : 50) * 1_000_000_000;
}
