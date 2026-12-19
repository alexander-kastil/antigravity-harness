// @ts-nocheck
// The page of one session: its steps in order, role and tool, as the host read them from the transcript.
import { state } from './core';
import { iconBtn, el, pageHead } from './dom';
import { emptyLine } from './pages';
import { showSessions } from './sessions';
import { gridTable } from './tables';

const COLUMNS = [
  { head: '#', track: 'minmax(40px, 56px)', num: true, cell: s => String(s.index + 1) },
  { head: 'Role', track: 'minmax(96px, 130px)', muted: true, cell: s => (s.tool ? `${s.role} · ${s.tool}` : s.role) },
  { head: 'Text', track: 'minmax(200px, 1fr)', wide: true, cell: s => s.text.slice(0, 400), title: s => s.text.slice(0, 2000) },
];

export function renderSession() {
  const { id, data } = state.session;
  const title = data ? data.summary.title : id;
  const head = pageHead('comment-discussion', title, id, iconBtn('arrow-left', 'Back to sessions', showSessions));
  const body = !data ? emptyLine('Reading the session...') : data.steps.length ? gridTable(COLUMNS, data.steps, 'Steps') : emptyLine('No steps in this session.');
  return el('section', { className: 'main' }, head, el('div', { className: 'main-body' }, body));
}
