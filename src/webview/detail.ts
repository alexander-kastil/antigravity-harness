// @ts-nocheck
// The page of one item: its head with the file actions, and either its view or, for a markdown item in a writable scope, its editor.
import { command, isDirty, openAt, save, state } from './core';
import { renderView } from './detail-view';
import { el, cmd, iconBtn, pageHead } from './dom';
import { hideHover } from './hover';
import { render } from './main';

/** A copy of the fields and body of an item, the draft an editor changes. */
export const clone = d => ({ fields: d.fields.map(f => ({ ...f })), body: d.body });

/** Leaves the item's page: an unsaved edit is saved first. */
const back = () => {
  hideHover();
  if (isDirty()) save();
  state.detail = undefined;
  state.draft = undefined;
  render();
};

/** Edits to the draft; the save button writes them through the host. */
const editor = d => {
  const draft = state.draft ?? clone(d);
  state.draft = draft;
  const fields = draft.fields.map((f, i) =>
    el(
      'label',
      { className: 'field' },
      el('span', { className: 'field-key' }, f.key),
      f.type === 'boolean'
        ? el('input', { type: 'checkbox', role: 'switch', checked: f.value === true, onchange: e => (draft.fields[i] = { ...f, value: e.target.checked }) })
        : f.type === 'text'
          ? el('textarea', { value: String(f.value), oninput: e => (draft.fields[i] = { ...f, value: e.target.value }) })
          : el('input', { type: 'text', value: String(f.value), oninput: e => (draft.fields[i] = { ...f, value: e.target.value }) })
    )
  );
  const body = el('textarea', { className: 'body-edit', 'aria-label': 'Body', value: draft.body, oninput: e => (draft.body = e.target.value) });
  return el('div', { className: 'detail-edit' }, fields, body);
};

export function renderDetail() {
  const d = state.detail;
  const a = d.asset;
  // The built-in scope is read-only; so is every item whose kind has no markdown body.
  const writable = d.mode === 'markdown' && a.scope !== 'builtin';
  const tools = [
    iconBtn('arrow-left', 'Back', back),
    iconBtn('go-to-file', 'Open in editor', () => openAt(a.file)),
    writable ? cmd('save', 'Save', 'Write the edits to the file', save, { disabled: !isDirty() }) : null,
    writable ? iconBtn('edit', 'Rename', () => command('rename', { id: a.id })) : null,
    writable ? iconBtn('copy', 'Duplicate', () => command('duplicate', { id: a.id })) : null,
    writable ? iconBtn('trash', 'Delete', () => command('delete', { id: a.id })) : null,
    iconBtn('folder-opened', 'Reveal in File Explorer', () => command('reveal', { id: a.id })),
  ];
  const head = pageHead('file', a.name, a.file, ...tools.filter(Boolean));
  const body = writable ? editor(d) : renderView(d);
  return el('section', { className: 'main' }, head, el('div', { className: 'main-body' }, body));
}
