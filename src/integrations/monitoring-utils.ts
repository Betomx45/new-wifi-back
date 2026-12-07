export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function httpsUrl(value: string | undefined): URL | null {
  if (!value) return null;
  try {
    const url = new URL(value.endsWith('/') ? value : `${value}/`);
    return url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash ? url : null;
  } catch {
    return null;
  }
}

export function tlsNameValid(name: string | undefined, caFile: string | undefined): boolean {
  return !name || !!caFile && name.length <= 253 && /^(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/.test(name);
}

export function scalar(value: unknown): string | number | boolean | null {
  return typeof value === 'string' || typeof value === 'number' && Number.isFinite(value) || typeof value === 'boolean' ? value : null;
}

export function timeoutValue(value: string | undefined): number | null {
  const timeout = Number(value || '15000');
  return Number.isInteger(timeout) && timeout >= 1000 && timeout <= 120000 ? timeout : null;
}
