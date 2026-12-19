# Main window

<table width="100%" border="1" cellpadding="10" cellspacing="0">
<tr>
<td align="left"></td>
<td align="center"></td>
<td align="right"><a href="harness-kinds.md">→ Next: Harness kinds</a></td>
</tr>
</table>

Antigravity Harness shows your harness in two places that stay in step: a tree in the side bar and a panel in the editor area. Both read the same folders, and a change on disk refreshes both.

| Section | Description |
| --- | --- |
| [The tree](#the-tree) | The side bar view with one node per kind |
| [The panel](#the-panel) | The window with a section per scope |
| [Scopes](#scopes) | Global, Workspace, Built-in and plugins |

## The tree

Click the Antigravity Harness icon in the activity bar to open the tree. It has one node per kind, in this order: Instructions, Rules, Skills, Agents, Plugins, Hooks, MCP Servers and Settings, each with the number of items of every scope together. Open a node to list its items, and a skill to list its files. Click an item to open it in the panel.

The title of the view has **Refresh** and **Open Antigravity Harness**. **Open Antigravity Harness** opens the panel.

![The harness tree with Rules and Skills opened](images/harness-tree.png)

## The panel

The panel opens as one editor tab. Its left column has a section for each scope, with a row per kind and the number of items, then **Sessions** and **Browse skills**. Click a kind to open its page, a table of that kind's items in every scope with the columns Name, Scope and Description. Click a row to open the item.

The panel opens on the side bar view you had open, and keeps it.

![The panel with the scopes on the left and the Skills page](images/main-window.png)

## Scopes

| Scope | Folder | Writable |
| --- | --- | --- |
| Global | `~/.gemini/config` | Yes |
| Workspace | `.agents` in each open folder | Yes |
| Built-in | `~/.gemini/antigravity/builtin` | No |
| Plugin | One per plugin folder, under the built-in folder, the config folder or a workspace's `.agents` | No for built-in plugins, yes for the others |

A workspace section carries the name of the folder. An item of a read-only scope opens for reading, and **Rename**, **Duplicate** and **Delete** are not offered for it.

See [Harness kinds](harness-kinds.md) for what each kind reads.

---

<table width="100%" border="1" cellpadding="10" cellspacing="0">
<tr>
<td align="left"></td>
<td align="center"><a href="#main-window">↑ Back to top</a></td>
<td align="right"><a href="harness-kinds.md">→ Next: Harness kinds</a></td>
</tr>
</table>
