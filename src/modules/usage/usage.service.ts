import { Injectable } from '@nestjs/common';
import { OmadaConnectedClient, OmadaPastSession, OmadaService } from '../../integrations/omada/omada.service';
import { UispNetworkService } from '../../integrations/uisp-network/uisp-network.service';

const CACHE_MS = 5 * 60_000;
const SAME_SESSION_TOLERANCE_MS = 5 * 60_000;

export interface PeriodUsage {
  available: boolean;
  usedBytes: number;
  downBytes: number;
  upBytes: number;
  periodStart: string;
  approximate: boolean;
  lastSample: string | null;
}

/** Inicio del periodo de facturación vigente: el último día de facturación que ya ocurrió. */
export function billingPeriodStart(billingDay: number | null, now = new Date()): Date {
  const day = billingDay && billingDay >= 1 && billingDay <= 31 ? billingDay : 1;
  const candidate = (year: number, month: number) => {
    const lastDay = new Date(year, month + 1, 0).getDate();
    return new Date(year, month, Math.min(day, lastDay));
  };
  const current = candidate(now.getFullYear(), now.getMonth());
  return current <= now ? current : candidate(now.getFullYear(), now.getMonth() - 1);
}

/** Fracción de una sesión que cae después del corte; las sesiones que lo cruzan se prorratean por tiempo. */
function shareAfter(firstSeen: number, lastSeen: number, cutoff: number): number {
  if (firstSeen >= cutoff) return 1;
  if (lastSeen <= cutoff) return 0;
  return (lastSeen - cutoff) / Math.max(1, lastSeen - firstSeen);
}

@Injectable()
export class UsageService {
  private cache?: { at: number; since: number; sessions: OmadaPastSession[]; clients: OmadaConnectedClient[] };

  constructor(private readonly omada: OmadaService, private readonly uispNetwork: UispNetworkService) {}

  private async omadaData(since: number) {
    if (this.cache && Date.now() - this.cache.at < CACHE_MS && this.cache.since <= since) return this.cache;
    const [sessions, clients] = await Promise.all([this.omada.pastSessions(since), this.omada.connectedClients()]);
    this.cache = { at: Date.now(), since, sessions, clients };
    return this.cache;
  }

  /** Consumo desde la fecha de corte: sesiones terminadas del historial de Omada más la sesión activa. */
  async usageForSubscriber(subscriberId: number, billingDay: number | null): Promise<PeriodUsage> {
    const periodStart = billingPeriodStart(billingDay);
    const cutoff = periodStart.getTime();
    const empty: PeriodUsage = { available: false, usedBytes: 0, downBytes: 0, upBytes: 0, periodStart: periodStart.toISOString(), approximate: false, lastSample: null };
    try {
      const ips = new Set((await this.uispNetwork.subscriberIps()).filter(item => item.subscriberId === String(subscriberId)).map(item => item.ip));
      if (!ips.size) return empty;
      const data = await this.omadaData(cutoff);
      let down = 0;
      let up = 0;
      let approximate = false;
      const add = (downBytes: number, upBytes: number, share: number) => {
        down += downBytes * share;
        up += upBytes * share;
        if (share < 1) approximate = true;
      };
      const now = Date.now();
      const activeStarts = new Map<string, number>();
      for (const client of data.clients) {
        if (!ips.has(client.ip) || client.trafficDownBytes === null || client.trafficUpBytes === null) continue;
        const start = now - (client.uptimeSeconds ?? 0) * 1000;
        activeStarts.set(client.ip, start);
        add(client.trafficDownBytes, client.trafficUpBytes, shareAfter(start, now, cutoff));
      }
      for (const session of data.sessions) {
        if (!ips.has(session.ip)) continue;
        const active = activeStarts.get(session.ip);
        if (active !== undefined && session.firstSeen >= active - SAME_SESSION_TOLERANCE_MS) continue;
        add(session.downloadBytes, session.uploadBytes, shareAfter(session.firstSeen, session.lastSeen, cutoff));
      }
      return {
        available: true, usedBytes: Math.round(down + up), downBytes: Math.round(down), upBytes: Math.round(up),
        periodStart: empty.periodStart, approximate, lastSample: new Date(data.at).toISOString(),
      };
    } catch {
      return empty;
    }
  }
}
