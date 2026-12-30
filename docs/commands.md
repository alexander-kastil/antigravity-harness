# Commands

<table width="100%" border="1" cellpadding="10" cellspacing="0">
<tr>
<td align="left"><a href="agy-terminals.md">← Back to agy terminals</a></td>
<td align="center"></td>
<td align="right"></td>
</tr>
</table>

Every command is under the **Antigravity Harness** category. The ones marked Palette are in the command palette (Ctrl+Shift+P); the others work on an item, so you find them on the tree and the item's page.

| Command | Does | Where |
| --- | --- | --- |
| Open Antigravity Harness | Opens the panel, on an item when one is given | Status bar, `Ctrl+Alt+G`, Title of the tree, Palette |
| Refresh | Reads the folders again | Title of the tree |
| New... | Creates a rule or a skill in Global | Plus on the Rules and Skills nodes, **New** on their pages |
| Rename... | Renames an item | Context menu of an item, its page |
| Duplicate... | Copies an item under a new name | Context menu of an item, its page |
| Compare with Copy... | Diffs an item with its copy in another scope | Context menu of an item |
| Delete | Removes an item after a card | Context menu of an item, its page |
| Reveal in File Explorer | Shows an item's file in the file manager | Context menu of an item, its page |
| Add Skill from URL... | Installs the skills at a skills.sh or GitHub address | Palette, **Install** on Browse skills |
| Import Skill from Public Marketplace... | Pastes a public marketplace URL, runs a security review, and installs into Repo, User Global or a specific Private Marketplace | Palette |
| Update Skills | Updates the skills that came from a source | Palette |
| Import from Claude | Analyzes the workspace, Global and Marketplace Claude harness and imports selected items into Antigravity | Palette |
| Connect Claude Marketplace... | Connects a local Claude Code marketplace in **Dual-Use** mode (in-place sidecars + `plugins.json`) or **Convert & Sync** mode (copies & converts plugins into Antigravity without modifying the Claude repo) | Palette |
| Sync Claude Marketplaces | Incrementally refreshes all connected Dual-Use and Convert & Sync Claude marketplaces | Palette |
| Convert Harness to AGENTS.md | Exports workspace `GEMINI.md`, `.agents/rules/*.md`, and optional global skills into the open `AGENTS.md` + `.agents/skills/` convention without modifying existing files | Palette |
| Open agy Here | Opens an `agy` terminal in the editor area (beside open files) for the workspace folder | Tree title bar, Palette |
| New agy Terminal | Opens another `agy` terminal in the editor area beside open files (`agy`, `agy (2)`, ...) | Editor title bar, `Ctrl+Shift+F1`, Palette |
| Move Terminal to Editor Area | Moves the active panel terminal into the editor area, beside open files | Panel terminal tab menu, Palette |
| Add to agy Context | Inserts `@path` mentions for selected files into the active terminal | Explorer context menu |

See [Main window](main-window.md), [Editing](editing.md), [Skill sources](skill-sources.md) and [agy terminals](agy-terminals.md).

---

<table width="100%" border="1" cellpadding="10" cellspacing="0">
<tr>
<td align="left"><a href="agy-terminals.md">← Back to agy terminals</a></td>
<td align="center"><a href="#commands">↑ Back to top</a></td>
<td align="right"></td>
</tr>
</table>
