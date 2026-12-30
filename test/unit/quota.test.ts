import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { test } from 'node:test';
import {
  barSvg,
  countdown,
  DARK_PALETTE,
  hoverMarkdownText,
  parseAgyUsage,
  quotaLevel,
  statusSummary,
  timeRemainingPercent,
} from '../../src/quota-model';

const SAMPLE_USAGE = JSON.stringify({
  conversation_id: '',
  status: 'SUCCESS',
  response:
    'Gemini Models\tWeekly Limit Remaining\t94%\t2027-01-05T20:02:13Z\n' +
    'Gemini Models\tFive Hour Limit Remaining\t95%\t2026-12-30T15:20:18Z\n' +
    'Claude and GPT models\tWeekly Limit Remaining\t100%\t\n' +
    'Claude and GPT models\tFive Hour Limit Remaining\t100%\t\n',
  command: {
    name: 'usage',
    data: {
      groups: [
        {
          name: 'Claude and GPT models',
          description: 'Claude Opus, Claude Sonnet',
          buckets: [
            { id: '3p-weekly', name: 'Weekly Limit Remaining', window: 'weekly', remaining_fraction: 1 },
            { id: '3p-5h', name: 'Five Hour Limit Remaining', window: '5h', remaining_fraction: 1 },
          ],
        },
        {
          name: 'Gemini Models',
          description: 'Gemini Neon, Gemini Carbon',
          buckets: [
            {
              id: 'gemini-weekly',
              name: 'Weekly Limit Remaining',
              window: 'weekly',
              remaining_fraction: 0.94099945,
              reset_time: '2027-01-05T20:02:13Z',
            },
            {
              id: 'gemini-5h',
              name: 'Five Hour Limit Remaining',
              window: '5h',
              remaining_fraction: 0.94826573,
              reset_time: '2026-12-30T15:20:18Z',
            },
          ],
        },
      ],
    },
  },
});

test('parseAgyUsage reads groups, orders Gemini first and 5h before weekly', () => {
  const buckets = parseAgyUsage(SAMPLE_USAGE);
  assert.deepEqual(
    buckets.map(b => [b.group, b.window, Math.round(b.remaining), b.resetsAt !== undefined]),
    [
      ['Gemini Models', '5h', 95, true],
      ['Gemini Models', 'weekly', 94, true],
      ['Claude and GPT models', '5h', 100, false],
      ['Claude and GPT models', 'weekly', 100, false],
    ]
  );
});

test('parseAgyUsage ignores leading diagnostic lines and falls back to TSV response', () => {
  const withLogs = `I1230 11:24:00 starting server\n${SAMPLE_USAGE}`;
  assert.equal(parseAgyUsage(withLogs).length, 4);

  const tsvOnly = JSON.stringify({
    status: 'SUCCESS',
    response: 'Gemini Models\tWeekly Limit Remaining\t42%\t2027-01-05T20:02:13Z\n',
  });
  const parsed = parseAgyUsage(tsvOnly);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].window, 'weekly');
  assert.equal(parsed[0].remaining, 42);
  assert.equal(parsed[0].resetsAt, Date.parse('2027-01-05T20:02:13Z'));
});

test('countdown formats 5h as hh:mm and weekly as dd:hh:mm', () => {
  assert.equal(countdown(4 * 3600_000 + 55 * 60_000, true), '04:55');
  assert.equal(countdown(6 * 86_400_000 + 9 * 3600_000 + 7 * 60_000, false), '06:09:07');
  assert.equal(countdown(-1000, true), '00:00');
});

test('quotaLevel classifies remaining percentages with lower values more urgent', () => {
  const t = { warn: 25, crit: 10 };
  assert.equal(quotaLevel(94, t), 'ok');
  assert.equal(quotaLevel(26, t), 'ok');
  assert.equal(quotaLevel(25, t), 'low');
  assert.equal(quotaLevel(11, t), 'low');
  assert.equal(quotaLevel(10, t), 'critical');
  assert.equal(quotaLevel(0, t), 'critical');
});

test('timeRemainingPercent computes remaining share of the 5h and weekly windows', () => {
  const now = Date.parse('2026-12-30T10:20:18Z');
  assert.equal(timeRemainingPercent('5h', Date.parse('2026-12-30T12:50:18Z'), now), 50);
  assert.equal(timeRemainingPercent('weekly', now + 3.5 * 86_400_000, now), 50);
  assert.equal(timeRemainingPercent('5h', undefined, now), undefined);
});

test('statusSummary surfaces the lowest remaining 5h and weekly percentages across groups', () => {
  const buckets = parseAgyUsage(SAMPLE_USAGE);
  const summary = statusSummary(buckets);
  assert.ok(summary);
  assert.equal(summary.text, '$(sparkle) 5h 95% · wk 94%');
  assert.equal(Math.round(summary.lowestRemaining), 94);

  // When a secondary group drops lower than Gemini, the status bar alerts on the lower remaining grant.
  buckets[2].remaining = 18;
  assert.deepEqual(statusSummary(buckets), { text: '$(sparkle) 5h 18% · wk 94%', lowestRemaining: 18 });
  assert.equal(statusSummary([]), undefined);
});

test('barSvg and hoverMarkdownText render SVG bullet bars and remaining grant details', () => {
  const buckets = parseAgyUsage(SAMPLE_USAGE);
  const now = Date.parse('2026-12-30T11:20:18Z');
  const svg = barSvg(buckets[0], 80, DARK_PALETTE, { warn: 25, crit: 10 }, '04:00');
  assert.match(svg, /^<svg /);
  assert.match(svg, /04:00/);
  assert.match(svg, new RegExp(DARK_PALETTE.ok));

  const md = hoverMarkdownText(buckets, now, false, { warn: 25, crit: 10 }, now, false);
  assert.match(md, /Antigravity remaining grant/);
  assert.match(md, /Gemini Models/);
  assert.match(md, /Claude and GPT models/);
  assert.match(md, /data:image\/svg\+xml;base64,/);
  assert.match(md, /Click to open Antigravity Harness/);
});

test('quota registration persists the last reading in globalState', () => {
  const root = path.resolve(process.cwd());
  const quotaSrc = fs.readFileSync(path.join(root, 'src/quota.ts'), 'utf8');
  const extSrc = fs.readFileSync(path.join(root, 'src/extension.ts'), 'utf8');
  assert.match(quotaSrc, /deps\.state\?\.get/);
  assert.match(quotaSrc, /deps\.state\?\.update/);
  assert.match(extSrc, /registerQuota\(\{[^}]*state: context\.globalState/);
});
