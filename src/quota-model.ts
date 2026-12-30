export type QuotaWindowKind = '5h' | 'weekly';

export interface QuotaBucket {
  id: string;
  group: string;
  groupDescription?: string;
  label: string;
  window: QuotaWindowKind;
  /** Percentage of subscription grant remaining (0..100). */
  remaining: number;
  /** Epoch milliseconds when this bucket resets, if active/known. */
  resetsAt?: number;
  description?: string;
}

export interface QuotaThresholds {
  /** Remaining % at or below which status turns amber/warning. */
  warn: number;
  /** Remaining % at or below which status turns red/critical. */
  crit: number;
}

export type QuotaLevel = 'ok' | 'low' | 'critical';

export interface QuotaPalette {
  track: string;
  trackLine: string;
  ok: string;
  low: string;
  critical: string;
  marker: string;
  markerLine: string;
}

export const DARK_PALETTE: QuotaPalette = {
  track: '#2b2d31',
  trackLine: '#5c6068',
  ok: '#4cc38a',
  low: '#e5b02e',
  critical: '#f26d6d',
  marker: '#f2f2f2',
  markerLine: '#1b1b1d',
};

export const LIGHT_PALETTE: QuotaPalette = {
  track: '#e9eaee',
  trackLine: '#9aa0aa',
  ok: '#1f8a57',
  low: '#a86e00',
  critical: '#c62f2f',
  marker: '#1f2328',
  markerLine: '#ffffff',
};

const SESSION_MS = 5 * 3600_000;
const WEEK_MS = 7 * 24 * 3600_000;

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

const parseIso = (iso?: unknown): number | undefined => {
  if (typeof iso !== 'string' || !iso.trim()) return undefined;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : undefined;
};

/** Time until a quota reset: hh:mm for the 5-hour window, dd:hh:mm for weekly windows, zero-padded. */
export function countdown(ms: number, isShortWindow: boolean): string {
  const m = Math.max(0, Math.round(ms / 60_000));
  const two = (n: number) => String(n).padStart(2, '0');
  if (isShortWindow) return `${two(Math.floor(m / 60))}:${two(m % 60)}`;
  return `${two(Math.floor(m / 1440))}:${two(Math.floor(m / 60) % 24)}:${two(m % 60)}`;
}

interface RawBucket {
  id?: string;
  name?: string;
  description?: string;
  window?: string;
  remaining_fraction?: unknown;
  reset_time?: string;
}

interface RawGroup {
  name?: string;
  description?: string;
  buckets?: RawBucket[];
}

interface RawUsageOutput {
  status?: string;
  response?: string;
  command?: {
    name?: string;
    data?: {
      description?: string;
      groups?: RawGroup[];
    };
  };
}

const windowOf = (raw: string | undefined, name: string | undefined): QuotaWindowKind | undefined => {
  const v = (raw || '').toLowerCase();
  if (v === '5h' || v === 'session') return '5h';
  if (v === 'weekly' || v === '7d') return 'weekly';
  const n = (name || '').toLowerCase();
  if (n.includes('five hour') || n.includes('5-hour') || n.includes('5h')) return '5h';
  if (n.includes('weekly') || n.includes('week')) return 'weekly';
  return undefined;
};

const labelOf = (win: QuotaWindowKind, fallback?: string): string =>
  win === '5h' ? '5-hour remaining' : win === 'weekly' ? 'Weekly remaining' : fallback || 'Remaining';

/** Extracts the JSON object from `agy usage --json` stdout (ignoring any leading non-JSON lines). */
function parseJsonPayload(stdout: string): RawUsageOutput | undefined {
  const trimmed = stdout.trim();
  if (!trimmed) return undefined;
  try {
    return JSON.parse(trimmed) as RawUsageOutput;
  } catch {
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start < 0 || end <= start) return undefined;
    try {
      return JSON.parse(trimmed.slice(start, end + 1)) as RawUsageOutput;
    } catch {
      return undefined;
    }
  }
}

/** Parses `agy usage --json` output into normalized remaining-quota buckets, ordered with Gemini first and 5h before weekly. */
export function parseAgyUsage(stdout: string): QuotaBucket[] {
  const payload = parseJsonPayload(stdout);
  if (!payload) return [];

  const buckets: QuotaBucket[] = [];
  const groups = payload.command?.data?.groups;
  if (Array.isArray(groups)) {
    for (const g of groups) {
      const groupName = (g.name || '').trim() || 'Antigravity';
      for (const b of g.buckets ?? []) {
        const win = windowOf(b.window, b.name);
        const frac = Number(b.remaining_fraction);
        if (!win || !Number.isFinite(frac)) continue;
        buckets.push({
          id: b.id || `${groupName.toLowerCase()}-${win}`,
          group: groupName,
          groupDescription: g.description,
          label: labelOf(win, b.name),
          window: win,
          remaining: clamp(frac * 100, 0, 100),
          resetsAt: parseIso(b.reset_time),
          description: b.description,
        });
      }
    }
  }

  // Fallback to the TSV `response` string if structured groups were absent.
  if (!buckets.length && typeof payload.response === 'string') {
    for (const line of payload.response.split(/\r?\n/)) {
      const [group, name, pctRaw, resetIso] = line.split('\t');
      if (!group || !name || !pctRaw) continue;
      const win = windowOf(undefined, name);
      const pct = Number(pctRaw.replace(/%/g, '').trim());
      if (!win || !Number.isFinite(pct)) continue;
      buckets.push({
        id: `${group.trim().toLowerCase()}-${win}`,
        group: group.trim(),
        label: labelOf(win, name.trim()),
        window: win,
        remaining: clamp(pct, 0, 100),
        resetsAt: parseIso(resetIso),
      });
    }
  }

  const groupRank = (g: string) => (/gemini/i.test(g) ? 0 : 1);
  const winRank: Record<QuotaWindowKind, number> = { '5h': 0, weekly: 1 };
  return buckets
    .map((b, i) => ({ b, i }))
    .sort((a, b) => groupRank(a.b.group) - groupRank(b.b.group) || (a.b.group === b.b.group ? winRank[a.b.window] - winRank[b.b.window] : a.i - b.i))
    .map(x => x.b);
}

/** Severity level for a remaining-grant percentage: lower remaining is more urgent. */
export function quotaLevel(remaining: number, t: QuotaThresholds): QuotaLevel {
  const crit = Math.min(t.warn, t.crit);
  if (remaining <= crit) return 'critical';
  if (remaining <= t.warn) return 'low';
  return 'ok';
}

/** Share of the current quota window still remaining before reset (0..100), or undefined when no reset time is set. */
export function timeRemainingPercent(window: QuotaWindowKind, resetsAt: number | undefined, now: number): number | undefined {
  if (resetsAt === undefined) return undefined;
  const period = window === '5h' ? SESSION_MS : WEEK_MS;
  return clamp(((resetsAt - now) / period) * 100, 0, 100);
}

/** Compact status bar text showing the lowest remaining 5h and weekly percentages across groups. */
export function statusSummary(buckets: QuotaBucket[]): { text: string; lowestRemaining: number } | undefined {
  if (!buckets.length) return undefined;
  const minFor = (win: QuotaWindowKind) => {
    const matching = buckets.filter(b => b.window === win);
    if (!matching.length) return undefined;
    return Math.min(...matching.map(b => b.remaining));
  };
  const h5 = minFor('5h');
  const wk = minFor('weekly');
  const parts = [h5 !== undefined && `5h ${Math.round(h5)}%`, wk !== undefined && `wk ${Math.round(wk)}%`].filter(Boolean);
  if (!parts.length) return undefined;
  return {
    text: `$(sparkle) ${parts.join(' · ')}`,
    lowestRemaining: Math.min(...buckets.map(b => b.remaining)),
  };
}

/**
 * Bullet bar SVG visualizing remaining subscription grant (0..100%).
 * - Colored fill = remaining grant (drains left as quota is consumed).
 * - Hairlines = critical & warning remaining thresholds.
 * - Vertical marker tick = share of window time remaining until reset (bar right of tick = ahead of budget).
 * - Right-aligned monospace text = time until reset (`hh:mm` or `dd:hh:mm`).
 */
export function barSvg(
  bucket: QuotaBucket,
  timeLeftPct: number | undefined,
  p: QuotaPalette,
  t: QuotaThresholds,
  left = ''
): string {
  const BAR = 300;
  const W = BAR + 72;
  const H = 18;
  const x0 = 2;
  const span = BAR - 4;
  const fillW = Math.max(bucket.remaining > 0 ? 4 : 0, (clamp(bucket.remaining, 0, 100) / 100) * span);
  const color = p[quotaLevel(bucket.remaining, t)];
  const at = (pc: number) => x0 + (clamp(pc, 0, 100) / 100) * span;
  const tick =
    timeLeftPct === undefined
      ? ''
      : `<rect x="${(at(timeLeftPct) - 2).toFixed(1)}" y="1" width="4" height="${H - 2}" rx="1.5" fill="${p.markerLine}"/><rect x="${(at(timeLeftPct) - 1).toFixed(1)}" y="2" width="2" height="${H - 4}" rx="1" fill="${p.marker}"/>`;
  const crit = Math.min(t.warn, t.crit);
  const marks = [crit, t.warn].map(m => `<rect x="${at(m).toFixed(1)}" y="5" width="1" height="8" fill="${p.trackLine}"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect x="${x0}" y="4" width="${span}" height="10" rx="5" fill="${p.track}" stroke="${p.trackLine}" stroke-width="1"/><rect x="${x0}" y="4" width="${fillW.toFixed(1)}" height="10" rx="5" fill="${color}"/>${marks}${tick}${left ? `<text x="${W - 2}" y="9" text-anchor="end" dominant-baseline="central" font-family="Consolas,'Courier New',monospace" font-size="12" fill="${p.marker}">${left}</text>` : ''}</svg>`;
}

const clock = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });

/** Rich Markdown tooltip string showing remaining subscription grant bars grouped by model family. */
export function hoverMarkdownText(
  buckets: QuotaBucket[],
  now: number,
  isLight: boolean,
  t: QuotaThresholds,
  fetchedAt: number | undefined,
  stale: boolean
): string {
  const p = isLight ? LIGHT_PALETTE : DARK_PALETTE;
  const nb = '&nbsp;';
  const sp = (n: number) => nb.repeat(n);
  const mark = (lv: QuotaLevel) => (lv === 'critical' ? '$(error)' : lv === 'low' ? '$(warning)' : '$(pass)');
  const lines: string[] = [];

  lines.push(`**$(sparkle)${sp(2)}Antigravity remaining grant**`);

  // Preserve group order from sorted buckets.
  const groupOrder: string[] = [];
  for (const b of buckets) if (!groupOrder.includes(b.group)) groupOrder.push(b.group);

  for (const group of groupOrder) {
    const items = buckets.filter(b => b.group === group);
    lines.push('', '---', '');
    lines.push(`**${group}**`);
    for (const b of items) {
      const lv = quotaLevel(b.remaining, t);
      const timeLeft = timeRemainingPercent(b.window, b.resetsAt, now);
      const left = b.resetsAt === undefined ? '' : countdown(b.resetsAt - now, b.window === '5h');
      const svg = `data:image/svg+xml;base64,${Buffer.from(barSvg(b, timeLeft, p, t, left)).toString('base64')}`;
      const alt = `${b.group} ${b.label}: ${Math.round(b.remaining)} percent remaining`;
      const pct = `${Math.round(b.remaining)}%`.padStart(4, '\u00a0');
      lines.push(
        '',
        [
          `${b.label}${sp(3)}${mark(lv)}${sp(1)}**\`${pct}\`**`,
          `![${alt}](${svg})`,
        ].join('<br>')
      );
    }
  }

  lines.push('', '---', '');
  const foot = stale
    ? `$(warning)${sp(1)}Showing the last known values, retrying`
    : fetchedAt
      ? `Updated ${clock(fetchedAt)}`
      : '';
  lines.push(`<span style="color:var(--vscode-descriptionForeground);">${foot}${foot ? `${sp(2)}·${sp(2)}` : ''}Click to open Antigravity Harness</span>`);
  return lines.filter((l, i, a) => !(l === '' && a[i - 1] === '')).join('\n');
}
