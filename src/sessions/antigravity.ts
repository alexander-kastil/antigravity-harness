import * as fs from 'fs';
import * as path from 'path';
import { agyHomeDir } from '../agy-paths';

/** The Antigravity session data source: the list and one session's steps, read from the agy conversations folder. */

/** One row of the session list. */
export interface SessionSummary {
  id: string;
  file: string;
  title: string;
  start?: number;
  end: number;
  size: number;
  /** Number of steps (turns of the conversation) in the session. */
  steps: number;
  /** Label and config folder of the account the session ran under; set only when more than one account is configured. */
  account?: string;
  accountRoot?: string;
  children: SessionSummary[];
}

/** One step of a session: a user prompt, an assistant reply, a tool call or a tool result. */
export interface SessionStep {
  id: string;
  index: number;
  role: 'user' | 'assistant' | 'tool' | 'system';
  text: string;
  time?: number;
  /** The tool name for a tool call or result. */
  tool?: string;
}

/** One session with all its steps. */
export interface SessionSteps {
  summary: SessionSummary;
  steps: SessionStep[];
}

/** One line of a transcript.jsonl. Only the fields the reader uses are typed. */
interface TranscriptRecord {
  step_index?: number;
  type?: string;
  created_at?: string;
  content?: string;
  summary?: unknown;
  tool_calls?: { name?: string; args?: unknown }[];
}

const TRANSCRIPT = 'transcript.jsonl';
/** The untruncated copy of the same records; transcript.jsonl cuts long content. */
const TRANSCRIPT_FULL = 'transcript_full.jsonl';
const TITLE_MAX = 80;
const ARGS_MAX = 2000;

const defaultDir = (): string => path.join(agyHomeDir(), 'brain');

/** The step log of one session folder: the full copy when present, else the truncated one. */
const candidates = (root: string, id: string): string[] => {
  const logs = path.join(root, id, '.system_generated', 'logs');
  return [path.join(logs, TRANSCRIPT_FULL), path.join(logs, TRANSCRIPT)];
};

const transcriptSync = (root: string, id: string): string | undefined =>
  candidates(root, id).find(file => {
    try {
      return fs.statSync(file).isFile();
    } catch {
      return false;
    }
  });

const transcriptAsync = async (root: string, id: string): Promise<string | undefined> => {
  for (const file of candidates(root, id)) {
    const isFile = await fs.promises.stat(file).then(s => s.isFile(), () => false);
    if (isFile) return file;
  }
  return undefined;
};

const parseRecords = (text: string): TranscriptRecord[] => {
  const records: TranscriptRecord[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const value: unknown = JSON.parse(line);
      if (value && typeof value === 'object') records.push(value as TranscriptRecord);
    } catch {
      // A line still being written at the end of a live session.
    }
  }
  return records;
};

const parseTime = (iso: string | undefined): number | undefined => {
  if (!iso) return undefined;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? undefined : ms;
};

const oneLine = (text: string): string => {
  // Prompts carry wrapper tags such as <USER_REQUEST>; a title shows the words only.
  const flat = text.replace(/<\/?[A-Za-z_][^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  return flat.length > TITLE_MAX ? `${flat.slice(0, TITLE_MAX - 3)}...` : flat;
};

const argsText = (args: unknown): string => {
  if (args === undefined) return '';
  const json = typeof args === 'string' ? args : (JSON.stringify(args) ?? '');
  return json.length > ARGS_MAX ? `${json.slice(0, ARGS_MAX)}...` : json;
};

const roleOf = (type: string | undefined): SessionStep['role'] => {
  if (type === 'USER_INPUT') return 'user';
  if (type === 'PLANNER_RESPONSE') return 'assistant';
  if (type === 'GENERIC') return 'tool';
  return 'system';
};

/** One step per record. A record that calls tools gets their names; a tool result takes the name of the latest call. */
const toSteps = (sessionId: string, records: TranscriptRecord[]): SessionStep[] => {
  let lastTool: string | undefined;
  return records.map((rec, index) => {
    const calls = Array.isArray(rec.tool_calls) ? rec.tool_calls : [];
    const names = calls.map(c => c.name).filter((n): n is string => typeof n === 'string' && n.length > 0);
    const content = typeof rec.content === 'string' ? rec.content : '';

    let tool: string | undefined;
    let text = content;
    if (rec.type === 'GENERIC') {
      tool = lastTool;
    } else if (names.length) {
      tool = names.join(', ');
      if (!content) text = calls.map(c => `${c.name ?? 'tool'}(${argsText(c.args)})`).join('\n');
    }
    if (rec.type === 'PLANNER_RESPONSE') lastTool = names.length ? names[names.length - 1] : undefined;

    const role: SessionStep['role'] = rec.type === 'PLANNER_RESPONSE' && !content && names.length ? 'tool' : roleOf(rec.type);
    const step: SessionStep = { id: `${sessionId}:${index}`, index, role, text };
    const time = parseTime(rec.created_at);
    if (time !== undefined) step.time = time;
    if (tool) step.tool = tool;
    return step;
  });
};

const titleFrom = (id: string, records: TranscriptRecord[]): string => {
  for (const rec of records) {
    if (typeof rec.summary === 'string' && rec.summary.trim()) return oneLine(rec.summary);
  }
  const first = records.find(r => r.type === 'USER_INPUT' && typeof r.content === 'string' && r.content.trim());
  return first?.content ? oneLine(first.content) : id;
};

const summaryFrom = (
  id: string,
  file: string,
  size: number,
  mtimeMs: number,
  records: TranscriptRecord[],
): SessionSummary => {
  const times = records.map(r => parseTime(r.created_at)).filter((t): t is number => t !== undefined);
  const summary: SessionSummary = {
    id,
    file,
    title: titleFrom(id, records),
    end: times.length ? times[times.length - 1] : mtimeMs,
    size,
    steps: records.length,
    children: [],
  };
  if (times.length) summary.start = times[0];
  return summary;
};

const newestFirst = (list: SessionSummary[]): SessionSummary[] => list.sort((a, b) => b.end - a.end);

/** The session list of a conversations folder, newest first. Returns [] when the folder is missing. */
export function listSessions(dir?: string): SessionSummary[] {
  const root = dir ?? defaultDir();
  let ids: string[];
  try {
    ids = fs.readdirSync(root, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name);
  } catch {
    return [];
  }
  const out: SessionSummary[] = [];
  for (const id of ids) {
    const file = transcriptSync(root, id);
    if (!file) continue;
    try {
      const stat = fs.statSync(file);
      const records = parseRecords(fs.readFileSync(file, 'utf8'));
      out.push(summaryFrom(id, file, stat.size, stat.mtimeMs, records));
    } catch {
      // A session deleted or still being created while the list is read.
    }
  }
  return newestFirst(out);
}

/** The session list read off the disk without blocking. Returns [] when the folder is missing. */
export async function listSessionsAsync(dir?: string): Promise<SessionSummary[]> {
  const root = dir ?? defaultDir();
  let entries: fs.Dirent[];
  try {
    entries = await fs.promises.readdir(root, { withFileTypes: true });
  } catch {
    return [];
  }
  const ids = entries.filter(e => e.isDirectory()).map(e => e.name);
  const rows = await Promise.all(
    ids.map(async id => {
      const file = await transcriptAsync(root, id);
      if (!file) return undefined;
      try {
        const stat = await fs.promises.stat(file);
        const records = parseRecords(await fs.promises.readFile(file, 'utf8'));
        return summaryFrom(id, file, stat.size, stat.mtimeMs, records);
      } catch {
        return undefined;
      }
    }),
  );
  return newestFirst(rows.filter((r): r is SessionSummary => r !== undefined));
}

/** One session's steps, read from the transcript file the summary points at. Returns undefined when it cannot be read. */
export async function readSession(summary: SessionSummary): Promise<SessionSteps | undefined> {
  try {
    const records = parseRecords(await fs.promises.readFile(summary.file, 'utf8'));
    return { summary, steps: toSteps(summary.id, records) };
  } catch {
    return undefined;
  }
}
