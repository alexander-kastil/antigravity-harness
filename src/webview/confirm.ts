// @ts-nocheck
// The house confirmation card: a popover under the button that asked, in place of a system dialog. It says what will
// happen, offers a switch that remembers the answer for good, confirms on its primary button and cancels with Esc, the
// Cancel button or a click outside. The host asks for it (`confirm`) and gets the answer back as an `answer` message.
import { vscode } from './core';
import { el, icon } from './dom';
import { hideHover } from './hover';

// What the card says, from the facts the host sent; `send` posts the answer with the typed text, picks and values.
const CARD = {
  panel: ask => {
    const picked = new Set();
    let field;
    const typed = () => (field ? field.value.trim() : '');
    // Named inputs (a key is masked): the primary button waits until each holds something.
    const inputs = new Map();
    const ready = () => (!ask.input || !!typed()) && (!ask.choices || picked.size > 0) && [...inputs.values()].every(i => !!i.value);
    return {
      mark: icon(ask.glyph || 'question'),
      title: ask.title,
      sub: ask.sub,
      facts: (ask.scroll ? ask.facts : ask.facts.slice(0, 10)).map(f => ['circle-small-filled', f]).concat(!ask.scroll && ask.facts.length > 10 ? [['ellipsis', `and ${ask.facts.length - 10} more lines`]] : []),
      action: ask.action,
      alt: ask.alt,
      danger: ask.danger,
      plain: true,
      mount: ({ card, go, relayout }) => {
        if (ask.scroll) card.querySelector('.cf-facts').classList.add('cf-scroll');
        if (!ask.input && !ask.choices && !ask.fields) return relayout();
        const sync = () => (go.disabled = !ready());
        const wrap = el('div', { className: 'cf-field' });
        for (const f of ask.fields || []) {
          const input = el('input', { type: f.secret ? 'password' : 'text', className: 'cf-input', 'aria-label': f.label, autocomplete: 'off', spellcheck: false });
          input.addEventListener('input', sync);
          input.addEventListener('keydown', e => {
            if (e.key === 'Enter' && ready()) {
              e.preventDefault();
              go.click();
            }
          });
          inputs.set(f.name, input);
          wrap.append(el('label', { className: 'cf-label' }, f.label), input);
        }
        if (ask.fieldsError) wrap.append(el('div', { className: 'cf-error', role: 'alert' }, icon('error'), el('span', {}, ask.fieldsError)));
        if (ask.input) {
          field = el('input', { type: 'text', className: 'cf-input', placeholder: ask.input.placeholder || '', value: ask.input.value || '', 'aria-label': ask.input.label, spellcheck: false });
          field.addEventListener('input', sync);
          field.addEventListener('keydown', e => {
            if (e.key === 'Enter' && ready()) {
              e.preventDefault();
              go.click();
            }
          });
          wrap.append(el('label', { className: 'cf-label' }, ask.input.label), field, ask.input.error ? el('div', { className: 'cf-error', role: 'alert' }, icon('error'), el('span', {}, ask.input.error)) : null);
        }
        if (ask.choices) {
          const rows = ask.choices.map(c => {
            const row = el(
              'button',
              {
                type: 'button',
                className: 'cf-choice',
                disabled: !!c.disabled,
                'aria-pressed': 'false',
                onclick: () => {
                  if (!ask.multi) {
                    picked.clear();
                    rows.forEach(r => r.setAttribute('aria-pressed', 'false'));
                  }
                  if (picked.has(c.id)) picked.delete(c.id);
                  else picked.add(c.id);
                  row.setAttribute('aria-pressed', picked.has(c.id) ? 'true' : 'false');
                  sync();
                },
              },
              el('span', { className: 'cf-tick' }, icon('check')),
              el('span', { className: 'cf-choice-label' }, c.label),
              c.note ? el('span', { className: 'cf-choice-note' }, c.note) : null
            );
            return row;
          });
          wrap.append(el('div', { className: 'cf-choices', role: ask.multi ? 'group' : 'radiogroup', 'aria-label': ask.title }, rows));
        }
        card.querySelector('.cf-foot').before(wrap);
        sync();
        relayout();
        if (field) field.focus();
        else if (inputs.size) [...inputs.values()][0].focus();
      },
      send: () =>
        vscode.postMessage({
          type: 'answer',
          token: ask.token,
          choice: 'ok',
          text: typed() || undefined,
          picked: ask.choices ? [...picked] : undefined,
          values: inputs.size ? Object.fromEntries([...inputs].map(([k, i]) => [k, i.value])) : undefined,
        }),
      sendAlt: () => vscode.postMessage({ type: 'answer', token: ask.token, choice: 'alt' }),
    };
  },
};

let current;

// The element the owner last pressed or typed in, outside a card: where a question about that action points.
let lastTarget;
let lastRowText;
const noteTarget = e => {
  const t = e.target;
  if (t && t.closest && !t.closest('.cf')) {
    lastTarget = t.closest('button, [role=button], a, .row, .at-row') || t;
    // A page that is drawn again replaces the element: the row with the same text stands in for it.
    lastRowText = lastTarget.matches('.row, .at-row') ? lastTarget.textContent : undefined;
  }
};
document.addEventListener('mousedown', noteTarget, true);
document.addEventListener('keydown', noteTarget, true);

// The element a question points at: a question about the owner's last action points at that element; otherwise the
// button marked data-confirm="panel", and data-confirm-key picks one of several by the ask's key.
function findAnchor(ask) {
  if (ask.key === 'click') {
    if (lastTarget && lastTarget.isConnected) return lastTarget;
    return (lastRowText && [...document.querySelectorAll('.at-row, .row')].find(r => r.textContent === lastRowText)) || null;
  }
  const all = [...document.querySelectorAll('[data-confirm="panel"]')];
  const keyed = all.find(n => n.dataset.confirmKey === ask.key);
  return keyed || null;
}

export function closeConfirm(refocus) {
  if (!current) return;
  const { card, cleanup, anchor, ask, answered } = current;
  current = undefined;
  if (ask.token && !answered) vscode.postMessage({ type: 'answer', token: ask.token, choice: 'cancel' });
  cleanup();
  card.classList.add('leaving');
  setTimeout(() => card.remove(), 90);
  const a = anchor();
  if (refocus && a) a.focus();
}

// Shows the card for a host's question under its anchor, while the page it points at is still open.
export function showConfirm(ask) {
  const make = CARD[ask.kind];
  const anchor = () => findAnchor(ask);
  if (!make || !anchor()) {
    // Nothing to point at: a waiting host action is cancelled instead of left hanging.
    if (ask.token) vscode.postMessage({ type: 'answer', token: ask.token, choice: 'cancel' });
    return;
  }
  closeConfirm();
  hideHover();
  const c = make(ask);
  let remember = false;
  const track = el('button', { className: 'cf-switch', role: 'switch', 'aria-checked': 'false', 'aria-labelledby': 'cf-remember' }, el('span', { className: 'cf-thumb' }));
  const flip = () => {
    remember = !remember;
    track.classList.toggle('on', remember);
    track.setAttribute('aria-checked', remember ? 'true' : 'false');
  };
  track.addEventListener('click', flip);
  const cancel = el('button', { className: 'secondary', onclick: () => closeConfirm(true) }, 'Cancel');
  const go = el(
    'button',
    {
      className: 'primary',
      onclick: () => {
        if (current) current.answered = true;
        closeConfirm(true);
        c.send(remember);
      },
    },
    c.action
  );
  const alt = c.alt
    ? el(
        'button',
        {
          className: 'secondary',
          onclick: () => {
            if (current) current.answered = true;
            closeConfirm(true);
            c.sendAlt();
          },
        },
        c.alt
      )
    : null;
  const card = el(
    'div',
    { className: 'cf', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'cf-title', 'aria-describedby': 'cf-facts' },
    el('div', { className: 'cf-head' }, el('span', { className: 'cf-badge' }, c.mark), el('div', { className: 'cf-titles' }, el('div', { className: 'cf-title', id: 'cf-title' }, c.title), el('div', { className: 'cf-sub' }, c.sub))),
    el('ul', { className: 'cf-facts', id: 'cf-facts' }, c.facts.map(([glyph, text]) => el('li', {}, icon(glyph), typeof text === 'string' ? el('span', {}, text) : text))),
    el(
      'div',
      { className: 'cf-foot' },
      c.plain ? el('div', { className: 'cf-remember' }) : el('div', { className: 'cf-remember' }, track, el('span', { id: 'cf-remember', onclick: flip }, "Don't ask again")),
      el('div', { className: 'cf-actions' }, cancel, alt, go)
    )
  );
  document.body.append(card);
  // Under the button, its left edge on the button's, kept inside the panel; above the button when there is no room below.
  // It follows the button every frame, through scrolling and through a repaint that replaced the button.
  let last = '';
  const place = () => {
    const a = anchor();
    if (!a) return closeConfirm();
    const r = a.getBoundingClientRect();
    const at = `${r.left},${r.top},${innerWidth},${innerHeight}`;
    if (at === last) return;
    last = at;
    // From the sidebar the card stays inside its column, so it never spills over the table beside it.
    const side = a.closest('.sidebar');
    card.style.width = side ? `${Math.max(240, Math.min(380, side.getBoundingClientRect().width - 16))}px` : '';
    const w = card.offsetWidth;
    const h = card.offsetHeight;
    const minLeft = side ? side.getBoundingClientRect().left + 8 : 16;
    const left = Math.max(minLeft, Math.min(r.left, innerWidth - w - 16));
    const below = r.bottom + 8;
    const above = r.top - 8 - h;
    card.style.left = `${left}px`;
    const fitsBelow = below + h <= innerHeight - 8;
    const fitsAbove = above >= 8;
    const top = Math.max(8, Math.min(fitsBelow || !fitsAbove ? below : above, innerHeight - h - 8));
    card.style.top = `${top}px`;
    card.style.setProperty('--cf-arrow', `${Math.max(14, Math.min(r.left + r.width / 2 - left, w - 14))}px`);
    card.classList.toggle('up', !fitsBelow && fitsAbove);
    // Neither side has room: the card goes beside the element it asks about, never over it.
    const covers = top < r.bottom && top + h > r.top;
    card.classList.toggle('beside', covers);
    if (covers) {
      const besideLeft = r.right + 8 + w <= innerWidth - 8 ? r.right + 8 : Math.max(8, r.left - 8 - w);
      card.style.left = `${besideLeft}px`;
      card.style.top = `${Math.max(8, Math.min(r.top, innerHeight - h - 8))}px`;
    }
  };
  place();
  // A card that changes with a choice on it redraws its facts and buttons, then asks for a new place.
  if (c.mount)
    c.mount({
      card,
      go,
      alt,
      relayout: () => {
        last = '';
        place();
      },
    });
  const outside = e => {
    if (!card.contains(e.target) && !(anchor() || { contains: () => false }).contains(e.target)) closeConfirm();
  };
  const keys = e => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeConfirm(true);
    } else if (e.key === 'Tab') {
      // Focus stays in the card while it is open; a button the card hid is no stop.
      const stops = [c.plain ? null : track, ...card.querySelectorAll('.cf-input, .cf-choice:not(:disabled), .cf-tile[aria-checked="true"]'), cancel, alt, go].filter(n => n && !n.hidden && !n.disabled);
      const i = stops.indexOf(document.activeElement);
      e.preventDefault();
      stops[(i + (e.shiftKey ? stops.length - 1 : 1)) % stops.length].focus();
    }
  };
  document.addEventListener('mousedown', outside, true);
  card.addEventListener('keydown', keys);
  let frame = 0;
  const follow = () => {
    place();
    if (current && current.card === card) frame = requestAnimationFrame(follow);
  };
  current = {
    card,
    anchor,
    ask,
    answered: false,
    cleanup: () => {
      document.removeEventListener('mousedown', outside, true);
      cancelAnimationFrame(frame);
    },
  };
  frame = requestAnimationFrame(follow);
  const first = card.querySelector('.cf-input');
  (first || (c.danger || go.disabled ? cancel : go)).focus();
}

// Marks a button as where a card of this kind points; `key` tells it from the others of its kind (one row among many).
export const confirmAt = (node, kind, key) => {
  node.dataset.confirm = kind;
  if (key) node.dataset.confirmKey = key;
  return node;
};
