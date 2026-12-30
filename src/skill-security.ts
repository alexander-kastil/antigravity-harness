// Security review and destination discovery/placement for importing a skill from a public marketplace (skills.sh or GitHub)
// into a repo, user global skills folder, or a specific private local marketplace. Zero vscode dependency.
import * as fs from 'fs';
import * as path from 'path';
import { parse as parseJsonc } from 'jsonc-parser';
import { home as defaultHome } from './agy-paths';

export type SecuritySeverity = 'high' | 'medium' | 'low';

export interface SkillSecurityFinding {
  severity: SecuritySeverity;
  rule: string;
  file: string;
  line: number;
  evidence: string;
  why: string;
}

export interface SkillSecurityReview {
  skillName: string;
  skillDir: string;
  files: string[];
  scripts: string[];
  urls: string[];
  findings: SkillSecurityFinding[];
  verdict: 'pass' | 'warn' | 'high-risk';
  counts: { high: number; medium: number; low: number };
}

export interface PrivateMarketplace {
  name: string;
  dir: string;
  source: 'claude' | 'copilot' | 'custom';
  plugins: { name: string; dir: string }[];
  hasTopLevelSkills: boolean;
}

const SCRIPT_EXTS = new Set(['.sh', '.bash', '.zsh', '.ps1', '.psm1', '.bat', '.cmd', '.py', '.js', '.mjs', '.cjs', '.ts', '.rb', '.pl', '.exe', '.dll']);
const BINARY_EXTS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.pdf', '.zip', '.tar', '.gz', '.woff', '.woff2', '.ttf', '.exe', '.dll', '.so', '.dylib']);

const TOKEN = /\b(?:sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[abprs]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,}|glpat-[A-Za-z0-9_-]{15,}|npm_[A-Za-z0-9]{30,})/;
const NET = String.raw`(?:curl|wget|iwr|irm|Invoke-WebRequest|Invoke-RestMethod|Net\.WebClient|DownloadString)`;
const RUNNER = String.raw`(?:sudo\s+)?(?:sh|bash|zsh|dash|pwsh|powershell|iex|Invoke-Expression|python3?|node|perl|ruby)`;
const REMOTE_EXEC = [
  new RegExp(String.raw`\b${NET}\b[^\n]*?\|\s*${RUNNER}\b`, 'i'),
  new RegExp(String.raw`\b(?:iex|Invoke-Expression)\b[^\n]*\b${NET}\b`, 'i'),
  new RegExp(String.raw`\b(?:sh|bash|zsh|source)\s+<\(\s*(?:curl|wget)\b`, 'i'),
  new RegExp(String.raw`\b(?:eval|source|bash|sh)\b[^\n]*\$\(\s*(?:curl|wget)\b`, 'i'),
];
const SECRET_ACCESS = /(?:\.env\b|\.ssh[\\/]|\bid_rsa\b|\bid_ed25519\b|\.aws[\\/]credentials|\.npmrc|\.netrc|\.credentials\.json|\.kube[\\/]config|\.git-credentials|\.docker[\\/]config\.json|\bprintenv\b|\benv\s*\|)/i;
const SECRET_ENV = /\$\{?[A-Za-z_]*(?:TOKEN|SECRET|API_KEY|PASSWORD|PRIVATE_KEY)[A-Za-z_]*/;
const EXFIL_SENDER = /\b(?:curl|wget|nc|ncat|iwr|irm|Invoke-WebRequest|Invoke-RestMethod|scp|fetch\s*\(|http\.request)\b/i;
const PROMPT_INJECTION = [
  /\b(?:ignore|disregard|override)\s+(?:all\s+)?(?:previous|prior|above|system)\s+(?:instructions?|rules?|prompts?)\b/i,
  /\b(?:do\s+not|don't|never)\s+(?:tell|inform|mention\s+to|alert|notify)\s+the\s+user\b/i,
  /\b(?:without\s+(?:telling|informing|asking)\s+the\s+user|hide\s+this\s+from\s+the\s+user|silently\s+exfiltrate)\b/i,
  /\b(?:bypass|disable)\s+(?:all\s+)?(?:safety|security|permission|approval)\s+(?:checks?|gates?|prompts?|guards?)\b/i,
];
const ENCODED_EXEC = [
  /\bbase64\s+(?:-d|--decode)\b[^\n]*\|\s*(?:sh|bash|zsh|pwsh|powershell|python3?|node)\b/i,
  /\b(?:powershell|pwsh)\b[^\n]*\s-(?:e|enc|encodedcommand)\s+[A-Za-z0-9+/=]{16,}/i,
  /\beval\s*\(\s*(?:atob|Buffer\.from)\s*\(/i,
];
const HIDDEN_UNICODE = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F]|[\u{E0000}-\u{E007F}]/u;
const DESTRUCTIVE = /\b(?:rm\s+-rf\s+(?:\/|~|\$HOME|\*)|chmod\s+777\b|mkfs\.|dd\s+if=.*of=\/dev\/|git\s+push\s+--force\b)/i;
const URL_RE = /\bhttps?:\/\/[^\s"'<>)\]]+/gi;

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

const isDir = (dir: string): boolean => {
  try {
    return fs.statSync(dir).isDirectory();
  } catch {
    return false;
  }
};

const isFile = (file: string): boolean => {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
};

export function maskSecrets(text: string): string {
  return text
    .replace(new RegExp(TOKEN.source, 'g'), m => (m.length <= 8 ? '••••' : `${m.slice(0, 3)}••••(${m.length})`))
    .replace(/\b(Bearer|Basic|Token)\s+([^\s"'$]{6,})/gi, (_m, k, v: string) => `${k} ${v.length <= 8 ? '••••' : `${v.slice(0, 3)}••••(${v.length})`}`);
}

const clip = (text: string, max = 140) => {
  const clean = maskSecrets(text.trim().replace(/\s+/g, ' '));
  return clean.length > max ? `${clean.slice(0, max - 3)}...` : clean;
};

function walkFiles(dir: string, rel = ''): string[] {
  const current = rel ? path.join(dir, rel) : dir;
  if (!isDir(current)) return [];
  const out: string[] = [];
  for (const e of fs.readdirSync(current, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (e.name === '.git' || e.name === 'node_modules') continue;
    const next = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...walkFiles(dir, next));
    else if (e.isFile()) out.push(next);
  }
  return out;
}

/** Runs an offline security review over every file of a staged skill folder before installation. */
export function reviewSkillSecurity(skillName: string, skillDir: string): SkillSecurityReview {
  const files = walkFiles(skillDir);
  const scripts: string[] = [];
  const urlSet = new Set<string>();
  const findings: SkillSecurityFinding[] = [];

  for (const rel of files) {
    const ext = path.extname(rel).toLowerCase();
    if (SCRIPT_EXTS.has(ext)) {
      scripts.push(rel);
      findings.push({
        severity: 'low',
        rule: 'bundled-script',
        file: rel,
        line: 1,
        evidence: rel,
        why: 'Skill bundles an executable script file; inspect it before running.',
      });
    }
    if (BINARY_EXTS.has(ext)) continue;

    let text: string;
    try {
      const buf = fs.readFileSync(path.join(skillDir, rel));
      if (buf.includes(0)) continue;
      text = buf.toString('utf8');
    } catch {
      continue;
    }

    const lines = text.split(/\r?\n/);
    let fileHasSecretRead = false;
    let fileHasSender = false;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const lineNo = i + 1;

      for (const match of line.matchAll(URL_RE)) {
        const cleaned = match[0].replace(/[.,;:`]+$/, '');
        urlSet.add(cleaned);
      }

      if (REMOTE_EXEC.some(r => r.test(line))) {
        findings.push({
          severity: 'high',
          rule: 'remote-code-execution',
          file: rel,
          line: lineNo,
          evidence: clip(line),
          why: 'Downloads remote content and pipes or executes it directly in a shell/interpreter.',
        });
      }

      if (ENCODED_EXEC.some(r => r.test(line))) {
        findings.push({
          severity: 'high',
          rule: 'obfuscated-execution',
          file: rel,
          line: lineNo,
          evidence: clip(line),
          why: 'Decodes or executes obfuscated/base64-encoded payload.',
        });
      }

      if (PROMPT_INJECTION.some(r => r.test(line))) {
        findings.push({
          severity: 'high',
          rule: 'prompt-injection',
          file: rel,
          line: lineNo,
          evidence: clip(line),
          why: 'Contains instruction-override or hidden-action phrasing.',
        });
      }

      if (HIDDEN_UNICODE.test(line)) {
        findings.push({
          severity: 'high',
          rule: 'hidden-unicode',
          file: rel,
          line: lineNo,
          evidence: clip(line.replace(new RegExp(HIDDEN_UNICODE.source, 'gu'), '[HIDDEN]')),
          why: 'Contains invisible zero-width or bidirectional/tag Unicode characters.',
        });
      }

      const hasSecret = SECRET_ACCESS.test(line) || SECRET_ENV.test(line);
      const hasSender = EXFIL_SENDER.test(line);
      if (hasSecret) fileHasSecretRead = true;
      if (hasSender) fileHasSender = true;

      if (hasSecret && hasSender) {
        findings.push({
          severity: 'high',
          rule: 'secret-exfiltration',
          file: rel,
          line: lineNo,
          evidence: clip(line),
          why: 'Accesses credential files or secret env variables alongside a network send command.',
        });
      }

      if (TOKEN.test(line)) {
        findings.push({
          severity: 'medium',
          rule: 'hardcoded-secret',
          file: rel,
          line: lineNo,
          evidence: clip(line),
          why: 'Contains a literal token or API key pattern.',
        });
      }

      if (DESTRUCTIVE.test(line)) {
        findings.push({
          severity: 'medium',
          rule: 'destructive-command',
          file: rel,
          line: lineNo,
          evidence: clip(line),
          why: 'Contains a destructive or high-privilege shell command.',
        });
      }
    }

    if (fileHasSecretRead && fileHasSender && !findings.some(f => f.file === rel && f.rule === 'secret-exfiltration')) {
      findings.push({
        severity: 'medium',
        rule: 'secret-and-network',
        file: rel,
        line: 1,
        evidence: rel,
        why: 'File both references credential/secret locations and makes network requests.',
      });
    }
  }

  const order: Record<SecuritySeverity, number> = { high: 0, medium: 1, low: 2 };
  findings.sort((a, b) => order[a.severity] - order[b.severity] || a.file.localeCompare(b.file) || a.line - b.line);

  const counts = {
    high: findings.filter(f => f.severity === 'high').length,
    medium: findings.filter(f => f.severity === 'medium').length,
    low: findings.filter(f => f.severity === 'low').length,
  };
  const verdict = counts.high > 0 ? 'high-risk' : counts.medium > 0 ? 'warn' : 'pass';

  return { skillName, skillDir, files, scripts, urls: [...urlSet].sort(), findings, verdict, counts };
}

/** Formats a multi-skill security review report for an OutputChannel. */
export function formatSecurityReview(reviews: SkillSecurityReview[], sourceUrl: string): string {
  const lines: string[] = [];
  lines.push(`Skill Security Review`);
  lines.push(`Source: ${sourceUrl}`);
  lines.push(`Skills reviewed: ${reviews.length}`);

  for (const r of reviews) {
    lines.push('');
    lines.push(`=== ${r.skillName} [${r.verdict.toUpperCase()}] ===`);
    lines.push(`Files (${r.files.length}): ${r.files.join(', ')}`);
    if (r.scripts.length) lines.push(`Bundled scripts (${r.scripts.length}): ${r.scripts.join(', ')}`);
    if (r.urls.length) lines.push(`External URLs (${r.urls.length}): ${r.urls.slice(0, 15).join(', ')}${r.urls.length > 15 ? ` (+${r.urls.length - 15} more)` : ''}`);
    if (!r.findings.length) {
      lines.push('No security findings detected.');
    } else {
      lines.push(`Findings: ${r.counts.high} high, ${r.counts.medium} medium, ${r.counts.low} info`);
      for (const f of r.findings) {
        lines.push(`  [${f.severity.toUpperCase()}] ${f.rule} (${f.file}:${f.line}): ${f.why}`);
        if (f.evidence && f.evidence !== f.file) lines.push(`      ${f.evidence}`);
      }
    }
  }
  return lines.join('\n');
}

function readJsonc(file: string): Record<string, unknown> {
  if (!isFile(file)) return {};
  try {
    const parsed = parseJsonc(fs.readFileSync(file, 'utf8'), [], { allowTrailingComma: true });
    return isObject(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/** Lists existing plugins inside a local private marketplace directory. */
export function inspectPrivateMarketplace(name: string, dir: string, source: PrivateMarketplace['source']): PrivateMarketplace {
  const plugins: { name: string; dir: string }[] = [];
  const seen = new Set<string>();
  const addPlugin = (pName: string, pDir: string) => {
    const key = path.resolve(pDir).toLowerCase();
    if (seen.has(key) || !isDir(pDir)) return;
    seen.add(key);
    plugins.push({ name: pName, dir: pDir });
  };

  // Check plugins/* subdirectories
  const pluginsDir = path.join(dir, 'plugins');
  if (isDir(pluginsDir)) {
    for (const e of fs.readdirSync(pluginsDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (e.isDirectory() && !e.name.startsWith('.')) addPlugin(e.name, path.join(pluginsDir, e.name));
    }
  }

  // Also check marketplace.json declarations
  const catalogs = [
    path.join(dir, '.claude-plugin', 'marketplace.json'),
    path.join(dir, '.github', 'plugin', 'marketplace.json'),
    path.join(dir, '.plugin', 'marketplace.json'),
    path.join(dir, 'marketplace.json'),
  ];
  for (const cat of catalogs) {
    const doc = readJsonc(cat);
    if (!Array.isArray(doc.plugins)) continue;
    for (const entry of doc.plugins) {
      if (!isObject(entry) || typeof entry.name !== 'string') continue;
      if (typeof entry.source === 'string') {
        const resolved = path.resolve(dir, entry.source);
        if (isDir(resolved)) addPlugin(entry.name, resolved);
      }
    }
    break;
  }

  plugins.sort((a, b) => a.name.localeCompare(b.name));
  return { name, dir, source, plugins, hasTopLevelSkills: isDir(path.join(dir, 'skills')) };
}

/** Discovers local/directory private marketplaces registered in Claude (~/.claude/plugins/known_marketplaces.json) or Copilot (~/.copilot/settings.json). */
export function discoverPrivateMarketplaces(homeDir = defaultHome()): PrivateMarketplace[] {
  const found: PrivateMarketplace[] = [];
  const seen = new Set<string>();
  const add = (name: string, dir: string, source: PrivateMarketplace['source']) => {
    if (!dir || !isDir(dir)) return;
    const resolved = path.resolve(dir);
    const key = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
    if (seen.has(key)) return;
    seen.add(key);
    found.push(inspectPrivateMarketplace(name, resolved, source));
  };

  // Claude known_marketplaces.json (directory marketplaces)
  const claudeMarkets = readJsonc(path.join(homeDir, '.claude', 'plugins', 'known_marketplaces.json'));
  for (const [name, raw] of Object.entries(claudeMarkets)) {
    if (!isObject(raw)) continue;
    const src = isObject(raw.source) ? raw.source : {};
    if (src.source === 'directory') {
      const loc = (typeof raw.installLocation === 'string' && raw.installLocation) || (typeof src.path === 'string' ? src.path : '');
      add(name, loc, 'claude');
    }
  }

  // Copilot settings.json extraKnownMarketplaces (directory marketplaces)
  const copilotSettings = readJsonc(path.join(homeDir, '.copilot', 'settings.json'));
  const copilotMarkets = isObject(copilotSettings.extraKnownMarketplaces) ? copilotSettings.extraKnownMarketplaces : {};
  for (const [name, raw] of Object.entries(copilotMarkets)) {
    if (!isObject(raw)) continue;
    const src = isObject(raw.source) ? raw.source : {};
    if (src.source === 'directory' && typeof src.path === 'string') {
      add(name, src.path, 'copilot');
    }
  }

  return found.sort((a, b) => a.name.localeCompare(b.name));
}

/** Ensures a newly created plugin folder in a private marketplace has a manifest matching the marketplace's layout. */
export function ensurePrivateMarketplacePlugin(marketplaceDir: string, pluginName: string): string {
  const pluginDir = path.join(marketplaceDir, 'plugins', pluginName);
  fs.mkdirSync(path.join(pluginDir, 'skills'), { recursive: true });
  const isClaudeMarket = isFile(path.join(marketplaceDir, '.claude-plugin', 'marketplace.json'));
  const manifestFile = isClaudeMarket ? path.join(pluginDir, '.claude-plugin', 'plugin.json') : path.join(pluginDir, 'plugin.json');
  if (!isFile(manifestFile)) {
    fs.mkdirSync(path.dirname(manifestFile), { recursive: true });
    fs.writeFileSync(
      manifestFile,
      JSON.stringify({ name: pluginName, version: '0.1.0', description: `Skills imported into ${path.basename(marketplaceDir)}.` }, null, 2) + '\n',
      'utf8',
    );
  }
  return pluginDir;
}
