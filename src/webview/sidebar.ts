// @ts-nocheck
// The sidebar: one section per scope with a row per kind and its count, then the Sessions and Browse skills pages.
import { isDirty, save, state } from './core';
import { el, icon, logo } from './dom';
import { showKind } from './kind-page';
import { showSessions } from './sessions';
import { showSkillsCatalog } from './skills-catalog';

/** A nav row: the glyph, the label and the count when there is one. An unsaved edit is saved before the page changes. */
const row = (glyph, label, count, on, go) =>
  el(
    'button',
    {
      type: 'button',
      className: `nav-menu-item${on ? ' active' : ''}`,
      'aria-current': on ? 'page' : undefined,
      onclick: () => {
        if (isDirty()) save();
        go();
      },
    },
    icon(glyph),
    el('span', { className: 'label' }, label),
    count === undefined ? null : el('span', { className: 'tab-count' }, String(count))
  );

export function renderSidebar() {
  const onKind = kind => state.page === 'kind' && state.kindPage === kind && !state.detail;
  const scopes = state.views.map(view =>
    el(
      'div',
      { className: 'nav-scope' },
      el('div', { className: 'scope-head', title: view.path }, el('span', { className: 'label' }, view.label)),
      view.categories.map(c => row(c.icon, c.label, c.items.length, onKind(c.kind), () => showKind(c.kind)))
    )
  );
  return el(
    'nav',
    { className: 'sidebar', role: 'navigation' },
    el('div', { className: 'sidebar-head' }, logo('sm'), el('span', {}, 'Antigravity Harness')),
    el(
      'div',
      { className: 'list' },
      scopes,
      el(
        'div',
        { className: 'nav-scope' },
        row('history', 'Sessions', undefined, state.page === 'sessions' && !state.detail, showSessions),
        row('search', 'Browse skills', undefined, state.page === 'skills-catalog' && !state.detail, showSkillsCatalog)
      )
    )
  );
}
