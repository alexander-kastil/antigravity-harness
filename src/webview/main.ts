// @ts-nocheck
// Entry: draws the sidebar and the page for the current state, and handles the host's messages.
import './hover';
import { onMessage } from './bridge';
import { showConfirm } from './confirm';
import { app, isDirty, state, vscode } from './core';
import { clone, renderDetail } from './detail';
import { renderKindPage } from './kind-page';
import { renderSession } from './session-page';
import { renderSessionsPage } from './sessions';
import { renderSidebar } from './sidebar';
import { renderSkillsCatalog } from './skills-catalog';

/** Draws the page for the current state into the app, in place of the page that was there. */
export function renderMain() {
  const main = state.detail
    ? renderDetail()
    : state.page === 'sessions'
      ? renderSessionsPage()
      : state.page === 'session' && state.session
        ? renderSession()
        : state.page === 'skills-catalog'
          ? renderSkillsCatalog()
          : renderKindPage();
  main.setAttribute('role', 'main');
  const current = app.querySelector('.main');
  current ? current.replaceWith(main) : app.append(main);
}

/** Draws the sidebar and the page. */
export function render() {
  const side = renderSidebar();
  const current = app.querySelector('.sidebar');
  current ? current.replaceWith(side) : app.prepend(side);
  renderMain();
}

onMessage(m => {
  if (m.type === 'state') {
    state.views = m.views || [];
    if (m.lists) state.lists = m.lists;
    render();
  } else if (m.type === 'detail') {
    // A fresh read of the open item replaces the draft unless the owner is editing that same item.
    const same = state.detail && m.detail && state.detail.asset.id === m.detail.asset.id;
    state.detail = m.detail;
    if (!m.detail) state.draft = undefined;
    else if (!same || !m.external || !isDirty()) state.draft = clone(m.detail);
    render();
  } else if (m.type === 'sessions') {
    state.sessionsPage = { scope: m.scope, list: m.list };
    if (state.page === 'sessions') renderMain();
  } else if (m.type === 'session') {
    state.session = { scope: m.scope, id: m.id, data: m.data };
    if (state.page === 'session') renderMain();
  } else if (m.type === 'confirm') {
    showConfirm(m.ask);
  } else if (m.type === 'skillsCatalog') {
    state.skillsCatalogResult = m.result;
    state.skillsCatalogBusy = false;
    if (state.page === 'skills-catalog') renderMain();
  }
});

vscode.postMessage({ type: 'ready' });
