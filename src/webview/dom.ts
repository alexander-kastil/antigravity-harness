// @ts-nocheck
// DOM builders and formatters with no state of their own.

export const el = (tag, attrs, ...children) => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k === 'className') node.className = v;
    else if (k === 'value') node.value = v;
    else if (k === 'checked') node.checked = v;
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c !== undefined && c !== null && c !== false) node.append(c.nodeType ? c : String(c));
  return node;
};

// A dollar bill in the codicon style (no codicon has one): an outlined note with a round centre and a dot at each end, following currentColor.
const dollarBill = () =>
  svg('svg', { class: 'codicon bill-icon', width: 16, height: 16, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.2, 'aria-hidden': 'true' }, svg('rect', { x: 1.5, y: 3.5, width: 13, height: 9, rx: 1.2 }), svg('circle', { cx: 8, cy: 8, r: 2.2 }), svg('circle', { cx: 4, cy: 8, r: 0.5, fill: 'currentColor', stroke: 'none' }), svg('circle', { cx: 12, cy: 8, r: 0.5, fill: 'currentColor', stroke: 'none' }));

export const icon = name => (name === 'dollar-bill' ? dollarBill() : el('span', { className: `codicon codicon-${name}` }));


// A source, origin or scope value (global, a repo, a plugin, Code, Cowork): a plain tag.
export const tag = (word, title) => (word ? el('span', { className: 'tag', title }, word) : '');

// The tone of a status word, for the dot of its tag: ok (green), fail (red), warn (amber) or none (no dot).
export const toneOf = word => {
  const w = String(word || '').toLowerCase();
  if (/fail|error|denied|gone|invalid|cancel/.test(w)) return 'fail';
  if (/auth|sign-?in|unconfigured|expired|wait|pending|update|differs|stale/.test(w)) return 'warn';
  if (/archiv|^off|disabled|paused|idle|headless|none|never|uninstalled|inactive|unchecked|not /.test(w)) return 'none';
  return 'ok';
};

// A status or state value: a tag with a dot coloured by its tone. The word stays, so colour is never the only signal.
export const stateTag = (word, tone, title) => (word ? el('span', { className: `tag state${(tone || toneOf(word)) === 'ok' ? '' : ` ${tone || toneOf(word)}`}`, title }, word) : '');

export const logo = size => (document.body.dataset.logo ? el('img', { className: `logo ${size}`, src: document.body.dataset.logo, alt: '' }) : icon('hubot'));

// `glyph` is a codicon name, or a node (the Claude mark) drawn as it is.
export const glyphOf = glyph => (typeof glyph === 'string' ? icon(glyph) : glyph);

export const iconBtn = (name, title, onclick, disabled) => el('button', { className: 'icon-btn', title, 'aria-label': title, onclick, disabled }, glyphOf(name));

// A command in the header bar's markup (`.view-tab.dg-mode`, the same chip as every tab): the glyph (a codicon name or the Claude
// mark), the label, and the hover card from `title`. `on` marks the choice a toggle stands at.
export const cmd = (glyph, label, tip, onclick, { on, disabled, cls } = {}) =>
  el(
    'button',
    { type: 'button', className: `view-tab dg-mode${on ? ' active' : ''}${cls ? ` ${cls}` : ''}`, title: tip, 'aria-label': label, 'aria-pressed': on === undefined ? undefined : String(on), disabled, onclick },
    glyphOf(glyph),
    el('span', {}, label)
  );

// One box of commands; a box without a command is not drawn.
export const cmdBox = (label, cls, ...items) => {
  const live = items.flat().filter(Boolean);
  return live.length ? el('div', { className: `dg-modes${cls ? ` ${cls}` : ''}`, role: 'group', 'aria-label': label }, live) : null;
};

// The header command bar of every page: non-AI boxes on the left, the AI group at the right end.
export const cmdBar = (...boxes) => el('div', { className: 'cmd-bar' }, ...boxes);

// A div that acts as a button: clickable, focusable, and opened with Enter or Space.
export const pressable = fn => ({
  role: 'button',
  tabindex: '0',
  onclick: fn,
  onkeydown: e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    fn();
  },
});

export const fmtAgo = t => {
  if (!t) return '-';
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  if (m < 1440) return `${Math.round(m / 60)} h ago`;
  if (m < 30 * 1440) return `${Math.round(m / 1440)} d ago`;
  return new Date(t).toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' });
};

export function pageHead(glyph, title, sub, ...tools) {
  return el('header', { className: 'main-head' }, el('span', { className: 'big' }, icon(glyph)), el('div', { className: 'title' }, el('h1', {}, title), el('div', { className: 'path' }, sub)), el('div', { className: 'toolbar' }, ...tools));
}

// A page head whose second line is a count line, not a path: it reads in the interface font.
export function countHead(glyph, title, sub, ...tools) {
  const head = pageHead(glyph, title, sub, ...tools);
  head.querySelector('.path').classList.add('meta');
  return head;
}

export const fmtTime = t => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

export const fmtDate = t => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

export const fmtDur = ms => {
  const minutes = Math.round(ms / 60000);
  if (ms < 60000) return `${Math.max(0, Math.round(ms / 1000))} s`;
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ''}`;
};

export const fmtNum = n => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} M` : n >= 1e3 ? `${Math.round(n / 1e3)} k` : String(n));

export const shortType = t => String(t || '').split(':').pop();

export const shortModel = m => (m ? String(m).replace(/^claude-/, '') : '');

// The last folders of a path as one token (`repos/shop-api`); the full path belongs in a hover.
export const tailPath = (p, n = 2) => String(p || '').split(/[\\/]/).filter(Boolean).slice(-n).join('/');

export const highlight = (text, q) => {
  const i = q ? text.toLowerCase().indexOf(q) : -1;
  return i < 0 ? text : [text.slice(0, i), el('mark', {}, text.slice(i, i + q.length)), text.slice(i + q.length)];
};

export const SVG_NS = 'http://www.w3.org/2000/svg';

export const svg = (tag, attrs, ...children) => {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, String(v));
  }
  for (const c of children.flat()) if (c !== undefined && c !== null && c !== false) node.append(c.nodeType ? c : document.createTextNode(String(c)));
  return node;
};

export const clip = (text, chars) => (text.length > chars ? `${text.slice(0, Math.max(1, chars - 3))}...` : text);

export const plural = (n, word) => `${n} ${n === 1 ? word : /[^aeiou]y$/.test(word) ? `${word.slice(0, -1)}ies` : `${word}${/(s|x|z|ch|sh)$/.test(word) ? 'es' : 's'}`}`;
