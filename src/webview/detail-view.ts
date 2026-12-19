// @ts-nocheck
// The view of one item: its fields as a table and its body as rendered Markdown.
import { el } from './dom';
import { renderMarkdown } from './markdown';
import { gridTable } from './tables';

const FIELD_COLUMNS = [
  { head: 'Field', track: 'minmax(120px, 180px)', cls: 'at-name', cell: r => r.key },
  { head: 'Value', track: 'minmax(200px, 1fr)', cell: r => r.value, title: r => r.value },
];

/** The fields and the body of an item as they read, not as they are edited. */
export function renderView(d) {
  // An item without frontmatter fields (an MCP server, a hook, a plugin) shows what the list shows and its file.
  const bare = !d.fields.length;
  const rows = bare
    ? [
        { key: 'Description', value: d.asset.description || '' },
        { key: 'File', value: d.asset.file },
      ]
    : d.fields.map(f => ({ key: f.key, value: typeof f.value === 'boolean' ? (f.value ? 'yes' : 'no') : String(f.value) }));
  const parts = [];
  if (rows.length) parts.push(gridTable(FIELD_COLUMNS, rows, 'Fields'));
  if (d.body && d.body.trim()) parts.push(el('div', { className: 'md' }, renderMarkdown(d.body).node));
  return el('div', { className: 'detail-view' }, parts);
}
