import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import { listSessions, listSessionsAsync, readSession } from '../../src/sessions/antigravity';

// The fixtures folder is a fake home: ANTIGRAVITY_HARNESS_HOME points at it. agy-paths reads it on each call.
const fixtureHome = [
  path.resolve(__dirname, '../../../test/fixtures/sessions/home'),
  path.resolve(process.cwd(), 'test/fixtures/sessions/home'),
].find(p => fs.existsSync(p))!;
process.env.ANTIGRAVITY_HARNESS_HOME = fixtureHome;

const brain = path.join(fixtureHome, '.gemini', 'antigravity', 'brain');
const ALPHA = '7a1c0000-0000-4000-8000-00000000000a';
const BETA = '7a1c0000-0000-4000-8000-00000000000b';
const GAMMA = '7a1c0000-0000-4000-8000-00000000000c';
const CHUNKS_ONLY = '7a1c0000-0000-4000-8000-00000000000d';

const at = (iso: string): number => Date.parse(iso);

describe('listSessions', () => {
  it('lists the sessions that have a transcript, newest first', () => {
    const ids = listSessions().map(s => s.id);
    assert.deepEqual(ids, [BETA, GAMMA, ALPHA]);
  });

  it('skips a session folder that holds only chunk files', () => {
    assert.equal(listSessions().some(s => s.id === CHUNKS_ONLY), false);
  });

  it('prefers the untruncated transcript_full.jsonl and reports its size and step count', () => {
    const alpha = listSessions().find(s => s.id === ALPHA)!;
    const file = path.join(brain, ALPHA, '.system_generated', 'logs', 'transcript_full.jsonl');
    assert.equal(alpha.file, file);
    assert.equal(alpha.size, fs.statSync(file).size);
    assert.equal(alpha.steps, 4);
    assert.deepEqual(alpha.children, []);
  });

  it('takes the first user prompt as the title and clips it to 80 characters', () => {
    const alpha = listSessions().find(s => s.id === ALPHA)!;
    assert.equal(alpha.title, 'Summarise the release notes for the sample project');
    const beta = listSessions().find(s => s.id === BETA)!;
    assert.equal(beta.title.length, 80);
    assert.ok(beta.title.endsWith('...'));
    assert.ok(beta.title.startsWith('Plan the next sprint for the demo team.'));
  });

  it('uses a summary field of the records as the title when one is present', () => {
    const gamma = listSessions().find(s => s.id === GAMMA)!;
    assert.equal(gamma.title, 'Sprint review notes');
  });

  it('reads start and end from the first and last record times', () => {
    const alpha = listSessions().find(s => s.id === ALPHA)!;
    assert.equal(alpha.start, at('2026-03-01T10:00:00Z'));
    assert.equal(alpha.end, at('2026-03-01T10:00:05Z'));
  });

  it('returns [] when the folder is missing', () => {
    assert.deepEqual(listSessions(path.join(fixtureHome, 'no-such-brain')), []);
  });

  it('takes an explicit folder over the default one', () => {
    const ids = listSessions(brain).map(s => s.id);
    assert.equal(ids.length, 3);
  });
});

describe('listSessionsAsync', () => {
  it('returns the same list as listSessions', async () => {
    assert.deepEqual(await listSessionsAsync(), listSessions());
  });

  it('returns [] when the folder is missing', async () => {
    assert.deepEqual(await listSessionsAsync(path.join(fixtureHome, 'no-such-brain')), []);
  });
});

describe('readSession', () => {
  it('maps each record to a step with role, text, time and tool', async () => {
    const alpha = listSessions().find(s => s.id === ALPHA)!;
    const result = await readSession(alpha);
    assert.ok(result);
    const steps = result.steps;
    assert.deepEqual(
      steps.map(s => s.role),
      ['user', 'tool', 'tool', 'assistant'],
    );
    assert.deepEqual(
      steps.map(s => s.index),
      [0, 1, 2, 3],
    );
    assert.equal(steps[0].text, 'Summarise the release notes for the sample project');
    assert.equal(steps[0].time, at('2026-03-01T10:00:00Z'));
    assert.equal(steps[0].tool, undefined);
  });

  it('names the tool of a call and of the result that follows it', async () => {
    const result = await readSession(listSessions().find(s => s.id === ALPHA)!);
    const steps = result!.steps;
    assert.equal(steps[1].tool, 'read_file');
    assert.ok(steps[1].text.startsWith('read_file('));
    assert.equal(steps[2].tool, 'read_file');
    assert.equal(steps[3].tool, undefined);
  });

  it('reads the full text from transcript_full.jsonl, not the cut one', async () => {
    const result = await readSession(listSessions().find(s => s.id === ALPHA)!);
    assert.equal(result!.steps[2].text, '# Release notes\n- Added export\n- Fixed the import of empty files\n- Dropped the legacy flag');
  });

  it('never carries the thinking text into a step', async () => {
    const result = await readSession(listSessions().find(s => s.id === ALPHA)!);
    assert.equal(JSON.stringify(result).includes('private reasoning text'), false);
  });

  it('falls back to transcript.jsonl when there is no full copy, and names an exit-code result by its call', async () => {
    const beta = listSessions().find(s => s.id === BETA)!;
    assert.ok(beta.file.endsWith('transcript.jsonl'));
    const result = await readSession(beta);
    const steps = result!.steps;
    assert.equal(steps.length, 4);
    assert.equal(steps[1].role, 'tool');
    assert.equal(steps[1].tool, 'run_command');
    assert.equal(steps[2].tool, 'run_command');
    assert.equal(steps[2].text, 'sample\n');
    assert.equal(steps[3].role, 'assistant');
    assert.equal(steps[3].text, 'Done.');
  });

  it('returns undefined when the transcript file is gone', async () => {
    const gone = { ...listSessions().find(s => s.id === ALPHA)!, file: path.join(brain, 'missing', 'transcript.jsonl') };
    assert.equal(await readSession(gone), undefined);
  });
});
