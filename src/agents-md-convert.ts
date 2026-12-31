// Converts an existing Google Antigravity workspace harness (GEMINI.md, .agents/rules/*.md, global ~/.gemini/config
// rules/skills, and workspace .agents/skills) into the open cross-agent AGENTS.md + .agents/skills convention.
// Non-destructive: source Antigravity files are never modified or deleted. Zero vscode dependency.
import * as fs from 'fs';
import * as path from 'path';
import { agyConfigDir as defaultAgyConfigDir } from './agy-paths';
import { toSkillSlug } from './claude-import';
import { parseMarkdown, readText, serializeMarkdown } from './harness';

export type AgentsMdItemKind = 'instructions' | 'rule' | 'skill';
export type AgentsMdScope = 'workspace' | 'global';
export type ExistingPolicy = 'skip' | 'overwrite' | 'append';

export interface AgentsMdSourceItem {
  id: string;
  scope: AgentsMdScope;
  scopeLabel: string;
  kind: AgentsMdItemKind;
  name: string;
  description: string;
  sourcePath: string;
  targetPath: string;
  /** Optional glob/trigger scope metadata from rule frontmatter. */
  trigger?: string;
  globs?: string;
  /** For single-directory glob rules (e.g. "src/web/**"), suggested nested <dir>/AGENTS.md path. */
  nestedTargetPath?: string;
  existsAtTarget: boolean;
}

export interface AgentsMdAnalysis {
  workspacePath: string;
  workspaceName: string;
  agyConfigDir: string;
  rootAgentsMdPath: string;
  rootAgentsMdExists: boolean;
  items: AgentsMdSourceItem[];
}

export interface ConvertToAgentsMdOptions {
  /** How to handle an existing AGENTS.md file (default: 'overwrite'). */
  existingAgentsMd?: ExistingPolicy;
  /** How to handle existing .agents/skills/<name> folders (default: 'skip'). */
  overwriteSkills?: boolean;
  /** Emit nested <dir>/AGENTS.md for rules scoped to a single concrete subdirectory (default: true). */
  emitNestedRules?: boolean;
}

export interface ConvertToAgentsMdResult {
  writtenFiles: string[];
  skippedFiles: { path: string; reason: string }[];
  failed: { path: string; reason: string }[];
}

const isFile = (file: string): boolean => {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
};

const isDir = (dir: string): boolean => {
  try {
    return fs.statSync(dir).isDirectory();
  } catch {
    return false;
  }
};

const oneLine = (value: unknown): string => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');

function firstParagraph(body: string): string {
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith('```') || line.startsWith('---')) continue;
    return line.replace(/^[-*]\s+/, '').slice(0, 200);
  }
  return '';
}

function listMarkdownFiles(dir: string, rel = ''): string[] {
  const current = rel ? path.join(dir, rel) : dir;
  if (!isDir(current)) return [];
  const out: string[] = [];
  for (const e of fs.readdirSync(current, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (e.name.startsWith('.')) continue;
    const next = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...listMarkdownFiles(dir, next));
    else if (e.isFile() && /\.md$/i.test(e.name)) out.push(next);
  }
  return out;
}

function listSkillFolders(dir: string): { folder: string; dir: string; file: string }[] {
  if (!isDir(dir)) return [];
  const out: { folder: string; dir: string; file: string }[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (e.name.startsWith('.')) continue;
    const full = path.join(dir, e.name);
    const skillFile = path.join(full, 'SKILL.md');
    if (isDir(full) && isFile(skillFile)) out.push({ folder: e.name, dir: full, file: skillFile });
  }
  return out;
}

/**
 * If a rule's glob targets a single concrete subdirectory inside the workspace (e.g. "src/webview/**" or "docs/*"),
 * returns the nested `<workspace>/<dir>/AGENTS.md` path when that directory exists on disk.
 */
export function inferNestedAgentsMd(workspacePath: string, globsRaw: string | undefined): string | undefined {
  if (!globsRaw) return undefined;
  const parts = globsRaw
    .split(',')
    .map(p => p.trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\*\*\//, ''))
    .filter(Boolean);
  if (parts.length !== 1) return undefined;
  const pattern = parts[0];
  const m = /^([A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*)\/(?:\*\*|\*|\*\.[A-Za-z0-9]+)$/.exec(pattern);
  if (!m) return undefined;
  const candidateDir = path.resolve(workspacePath, m[1]);
  if (!candidateDir.toLowerCase().startsWith(path.resolve(workspacePath).toLowerCase())) return undefined;
  return isDir(candidateDir) ? path.join(candidateDir, 'AGENTS.md') : undefined;
}

/** Analyzes an Antigravity workspace and optional Global config for conversion to the open AGENTS.md convention. */
export function analyzeHarnessForAgentsMd(
  workspacePath: string,
  options: { workspaceName?: string; agyConfigDir?: string; includeGlobal?: boolean } = {},
): AgentsMdAnalysis {
  const ws = path.resolve(workspacePath);
  const workspaceName = options.workspaceName || path.basename(ws);
  const agyConfig = options.agyConfigDir ?? defaultAgyConfigDir();
  const rootAgentsMdPath = path.join(ws, 'AGENTS.md');
  const rootAgentsMdExists = isFile(rootAgentsMdPath);
  const items: AgentsMdSourceItem[] = [];

  // 1. Workspace GEMINI.md
  const geminiMd = path.join(ws, 'GEMINI.md');
  if (isFile(geminiMd)) {
    const text = readText(geminiMd);
    items.push({
      id: 'workspace|instructions:GEMINI.md',
      scope: 'workspace',
      scopeLabel: `Workspace (${workspaceName})`,
      kind: 'instructions',
      name: 'GEMINI.md',
      description: firstParagraph(text) || 'Workspace Antigravity instructions',
      sourcePath: geminiMd,
      targetPath: rootAgentsMdPath,
      existsAtTarget: rootAgentsMdExists,
    });
  }

  // 2. Workspace .agents/rules/*.md
  const wsRulesDir = path.join(ws, '.agents', 'rules');
  for (const rel of listMarkdownFiles(wsRulesDir)) {
    const file = path.join(wsRulesDir, rel);
    const doc = parseMarkdown(readText(file));
    const name = rel.replace(/\.md$/i, '');
    const trigger = oneLine(doc.data.trigger) || undefined;
    const globs = oneLine(doc.data.globs) || undefined;
    const nested = trigger === 'glob' ? inferNestedAgentsMd(ws, globs) : undefined;
    const targetPath = nested ?? rootAgentsMdPath;
    items.push({
      id: `workspace|rule:${name}`,
      scope: 'workspace',
      scopeLabel: `Workspace (${workspaceName})`,
      kind: 'rule',
      name,
      description: oneLine(doc.data.description) || firstParagraph(doc.body) || 'Workspace rule',
      sourcePath: file,
      targetPath,
      trigger,
      globs,
      nestedTargetPath: nested,
      existsAtTarget: isFile(targetPath),
    });
  }

  // 3. Global ~/.gemini/config/rules/*.md and ~/.gemini/config/skills/* (opt-in or listed unchecked by UI)
  if (options.includeGlobal !== false) {
    const globalRulesDir = path.join(agyConfig, 'rules');
    for (const rel of listMarkdownFiles(globalRulesDir)) {
      const file = path.join(globalRulesDir, rel);
      const doc = parseMarkdown(readText(file));
      const name = rel.replace(/\.md$/i, '');
      const trigger = oneLine(doc.data.trigger) || undefined;
      const globs = oneLine(doc.data.globs) || undefined;
      items.push({
        id: `global|rule:${name}`,
        scope: 'global',
        scopeLabel: 'Global (~/.gemini/config)',
        kind: 'rule',
        name,
        description: oneLine(doc.data.description) || firstParagraph(doc.body) || 'Global Antigravity rule',
        sourcePath: file,
        targetPath: rootAgentsMdPath,
        trigger,
        globs,
        existsAtTarget: rootAgentsMdExists,
      });
    }

    const globalSkillsDir = path.join(agyConfig, 'skills');
    for (const skill of listSkillFolders(globalSkillsDir)) {
      const doc = parseMarkdown(readText(skill.file));
      const slug = toSkillSlug(oneLine(doc.data.name) || skill.folder);
      const targetDir = path.join(ws, '.agents', 'skills', slug);
      items.push({
        id: `global|skill:${slug}`,
        scope: 'global',
        scopeLabel: 'Global (~/.gemini/config)',
        kind: 'skill',
        name: slug,
        description: oneLine(doc.data.description) || firstParagraph(doc.body) || 'Global skill',
        sourcePath: skill.dir,
        targetPath: targetDir,
        existsAtTarget: isFile(path.join(targetDir, 'SKILL.md')),
      });
    }
  }

  return {
    workspacePath: ws,
    workspaceName,
    agyConfigDir: agyConfig,
    rootAgentsMdPath,
    rootAgentsMdExists,
    items,
  };
}

function renderRuleSection(item: AgentsMdSourceItem, body: string): string {
  const cleanBody = body.trim();
  const metaParts: string[] = [];
  if (item.trigger && item.trigger !== 'always_on') metaParts.push(`trigger: ${item.trigger}`);
  if (item.globs) metaParts.push(`scope: \`${item.globs}\``);
  if (item.description) metaParts.push(item.description);

  const lines: string[] = [`## ${item.name}`];
  if (metaParts.length) lines.push('', `> ${metaParts.join(' | ')}`);
  if (cleanBody) lines.push('', cleanBody);
  return lines.join('\n');
}

function buildAgentsMdDocument(
  workspaceName: string,
  instructions: AgentsMdSourceItem[],
  rules: AgentsMdSourceItem[],
  skillsIndex: { name: string; description: string }[],
  isNested: boolean,
): string {
  const sections: string[] = [];

  if (!isNested) {
    sections.push(`# AGENTS.md (${workspaceName})`);
  }

  for (const inst of instructions) {
    const raw = readText(inst.sourcePath).trim();
    if (!raw) continue;
    // Strip duplicate top-level "# GEMINI.md" or "# AGENTS.md" header when embedding into root AGENTS.md.
    const body = raw.replace(/^#\s+(?:GEMINI\.md|AGENTS\.md)\s*\r?\n+/i, '').trim();
    if (body) sections.push(body);
  }

  for (const rule of rules) {
    const doc = parseMarkdown(readText(rule.sourcePath));
    sections.push(renderRuleSection(rule, doc.body));
  }

  if (!isNested && skillsIndex.length) {
    const rows = skillsIndex.map(s => `- \`${s.name}\` (\`.agents/skills/${s.name}/SKILL.md\`): ${s.description || 'Workspace skill'}`);
    sections.push(['## Skills', '', ...rows].join('\n'));
  }

  return sections.join('\n\n').trim() + '\n';
}

function writeAgentsMdFile(targetPath: string, content: string, policy: ExistingPolicy): { written: boolean; reason?: string } {
  const exists = isFile(targetPath);
  if (exists && policy === 'skip') return { written: false, reason: 'Already exists (skipped).' };

  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  if (exists && policy === 'append') {
    const prev = readText(targetPath).trimEnd();
    const merged = prev ? `${prev}\n\n${content}` : content;
    fs.writeFileSync(targetPath, merged, 'utf8');
    return { written: true };
  }

  fs.writeFileSync(targetPath, content, 'utf8');
  return { written: true };
}

function copyNormalizedSkill(sourceDir: string, targetDir: string, slug: string): void {
  fs.rmSync(targetDir, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(targetDir), { recursive: true });
  fs.cpSync(sourceDir, targetDir, {
    recursive: true,
    dereference: true,
    filter: src => {
      const base = path.basename(src);
      return base !== '.git' && base !== '.DS_Store';
    },
  });
  const skillFile = path.join(targetDir, 'SKILL.md');
  if (!isFile(skillFile)) return;
  const doc = parseMarkdown(readText(skillFile));
  const desc = (oneLine(doc.data.description) || firstParagraph(doc.body) || `Skill ${slug}`).slice(0, 1024);
  fs.writeFileSync(skillFile, serializeMarkdown('', { name: slug, description: desc }, doc.body), 'utf8');
}

/** True when converting the selection writes to an AGENTS.md that already exists; the root file also gets the index of the workspace's skills. */
export function touchesExistingAgentsMd(analysis: AgentsMdAnalysis, selectedItems: AgentsMdSourceItem[]): boolean {
  if (selectedItems.some(i => i.kind !== 'skill' && i.existsAtTarget)) return true;
  if (!analysis.rootAgentsMdExists) return false;
  return selectedItems.some(i => i.kind === 'skill') || listSkillFolders(path.join(analysis.workspacePath, '.agents', 'skills')).length > 0;
}

/** Converts selected Antigravity harness items into the open AGENTS.md + .agents/skills convention. */
export function convertHarnessToAgentsMd(
  analysis: AgentsMdAnalysis,
  selectedItems: AgentsMdSourceItem[],
  options: ConvertToAgentsMdOptions = {},
): ConvertToAgentsMdResult {
  const policy: ExistingPolicy = options.existingAgentsMd ?? 'overwrite';
  const overwriteSkills = options.overwriteSkills === true;
  const emitNestedRules = options.emitNestedRules !== false;

  const writtenFiles: string[] = [];
  const skippedFiles: { path: string; reason: string }[] = [];
  const failed: { path: string; reason: string }[] = [];

  // 1. Copy selected global skills into <workspace>/.agents/skills/<slug>
  for (const item of selectedItems.filter(i => i.kind === 'skill')) {
    if (isFile(path.join(item.targetPath, 'SKILL.md')) && !overwriteSkills) {
      skippedFiles.push({ path: item.targetPath, reason: 'Skill already exists in .agents/skills.' });
      continue;
    }
    try {
      copyNormalizedSkill(item.sourcePath, item.targetPath, item.name);
      writtenFiles.push(path.join(item.targetPath, 'SKILL.md'));
    } catch (err) {
      failed.push({ path: item.targetPath, reason: String((err as Error)?.message ?? err) });
    }
  }

  // Gather final workspace .agents/skills index for root AGENTS.md reference section.
  const wsSkills = listSkillFolders(path.join(analysis.workspacePath, '.agents', 'skills')).map(s => {
    const doc = parseMarkdown(readText(s.file));
    return {
      name: oneLine(doc.data.name) || s.folder,
      description: oneLine(doc.data.description) || firstParagraph(doc.body),
    };
  });

  // 2. Group instructions & rules by destination AGENTS.md file (root vs nested <dir>/AGENTS.md)
  const instructions = selectedItems.filter(i => i.kind === 'instructions');
  const rules = selectedItems.filter(i => i.kind === 'rule');

  const rootRules: AgentsMdSourceItem[] = [];
  const nestedByFile = new Map<string, AgentsMdSourceItem[]>();

  for (const rule of rules) {
    const dest = emitNestedRules && rule.nestedTargetPath ? rule.nestedTargetPath : analysis.rootAgentsMdPath;
    if (dest === analysis.rootAgentsMdPath) {
      rootRules.push(rule);
    } else {
      const list = nestedByFile.get(dest) ?? [];
      list.push(rule);
      nestedByFile.set(dest, list);
    }
  }

  if (instructions.length || rootRules.length || wsSkills.length) {
    try {
      const content = buildAgentsMdDocument(analysis.workspaceName, instructions, rootRules, wsSkills, false);
      const res = writeAgentsMdFile(analysis.rootAgentsMdPath, content, policy);
      if (res.written) writtenFiles.push(analysis.rootAgentsMdPath);
      else skippedFiles.push({ path: analysis.rootAgentsMdPath, reason: res.reason ?? 'Skipped.' });
    } catch (err) {
      failed.push({ path: analysis.rootAgentsMdPath, reason: String((err as Error)?.message ?? err) });
    }
  }

  for (const [nestedPath, group] of nestedByFile) {
    try {
      const content = buildAgentsMdDocument(path.basename(path.dirname(nestedPath)), [], group, [], true);
      const res = writeAgentsMdFile(nestedPath, content, policy);
      if (res.written) writtenFiles.push(nestedPath);
      else skippedFiles.push({ path: nestedPath, reason: res.reason ?? 'Skipped.' });
    } catch (err) {
      failed.push({ path: nestedPath, reason: String((err as Error)?.message ?? err) });
    }
  }

  return { writtenFiles, skippedFiles, failed };
}

/** Formats a conversion report for an OutputChannel. */
export function formatAgentsMdReport(analysis: AgentsMdAnalysis, result: ConvertToAgentsMdResult): string {
  const lines: string[] = [];
  lines.push(`Convert Harness to AGENTS.md: ${analysis.workspaceName}`);
  lines.push(`Workspace: ${analysis.workspacePath}`);
  lines.push(`Result: ${result.writtenFiles.length} written, ${result.skippedFiles.length} skipped, ${result.failed.length} failed`);
  if (result.writtenFiles.length) {
    lines.push('');
    lines.push('Written:');
    for (const f of result.writtenFiles) lines.push(`  + ${f}`);
  }
  if (result.skippedFiles.length) {
    lines.push('');
    lines.push('Skipped:');
    for (const s of result.skippedFiles) lines.push(`  - ${s.path}: ${s.reason}`);
  }
  if (result.failed.length) {
    lines.push('');
    lines.push('Failed:');
    for (const f of result.failed) lines.push(`  ! ${f.path}: ${f.reason}`);
  }
  return lines.join('\n');
}
