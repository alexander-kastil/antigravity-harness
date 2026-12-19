// @ts-nocheck
// Shared page pieces of the kept pages: the view tab bar and the one-line empty state.
import { el, icon } from './dom';
import { hideHover, placeCard, tabTip } from './hover';

/** The view tabs of a page: `[id, label, glyph, about, count?, heading?]` per tab, `pick(id)` when one is clicked. */
export function tabBar(tabs, current, pick, label, { cls } = {}) {
  const bar = el('div', { className: `view-tabs${cls ? ` ${cls}` : ''}`, role: 'tablist', 'aria-label': label });
  bar.append(
    ...tabs.map(([id, text, glyph, about, count, head]) => {
      const on = id === current;
      const tip = target => {
        const r = target.getBoundingClientRect();
        placeCard(`tab:${id}`, () => tabTip(head || text, glyph, about), { x: r.left - 14, y: r.bottom - 6 });
      };
      return el(
        'button',
        {
          className: `view-tab${on ? ' active' : ''}`,
          role: 'tab',
          'aria-selected': String(on),
          'aria-description': about,
          onmouseenter: e => tip(e.currentTarget),
          onmouseleave: hideHover,
          onfocus: e => tip(e.currentTarget),
          onblur: hideHover,
          onclick: () => pick(id),
        },
        icon(glyph),
        el('span', {}, text),
        count !== undefined ? el('span', { className: 'badge' }, String(count)) : null
      );
    })
  );
  return bar;
}

/** A state that needs saying: one plain muted line of a few words. */
export const emptyLine = text => el('div', { className: 'empty flush' }, text);
