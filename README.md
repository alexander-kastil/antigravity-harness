# Antigravity Harness

**See what your agent loads, then change it. Bring your Claude Code setup along.**

Antigravity Harness is a local-first VS Code extension for **Google Antigravity** and the **`agy` CLI**. It shows instructions (`GEMINI.md`, `AGENTS.md`), rules, skills, agents, plugins, hooks, MCP servers, and settings, globally and per workspace, in one tree and one panel. It reads only the files and session transcripts already on your disk: no background telemetry, no proxy, and no external server.

Evaluating Google Antigravity as a **Claude Code alternative** or running both side by side? Antigravity Harness connects your existing **Claude Code plugin marketplaces** live in Dual-Use mode, or copies and converts your skills, plugins, MCP servers, rules, and agents without modifying your Claude files.

When you have found what you need, open `agy` in the editor area right beside your open files, and keep an eye on your remaining 5-hour and weekly subscription grant in the status bar.

![Antigravity Harness: the harness tree in the side bar and the panel with every scope](docs/images/main-window.png)

## Quick start

Install Antigravity Harness: it opens on the `~/.gemini` folder you already have.

1. Open the Extensions view (`Ctrl+Shift+X`), search for **Antigravity Harness**, and click **Install**. You can also run `code --install-extension integrations-at.antigravity-harness` in a terminal.
2. Click **Antigravity Harness** in the status bar (`Ctrl+Alt+G`) or its icon in the activity bar. The tree lists the eight kinds of harness items; the **Open Antigravity Harness** button opens the panel.
3. Click the Antigravity icon in the editor title bar (`Ctrl+Shift+F1`) to open an `agy` terminal in the editor area beside your open files.
4. Coming from Claude Code? Press `F1` and run **Antigravity Harness: Connect Claude Marketplace...** (Dual-Use or Convert & Sync) or **Antigravity Harness: Import from Claude** to reuse your skills, plugins, rules, and MCP servers.

> Note: Antigravity Harness needs VS Code 1.100 or newer. The terminal commands need the `agy` command, on your PATH or in `~/.gemini/bin`.

## Switching from Claude Code to Google Antigravity

Moving an established coding workflow should not mean rebuilding your **Claude Code skills**, **plugins**, **marketplaces**, **rules**, **hooks**, and **MCP servers** from scratch. Antigravity Harness connects **Claude Code** and **Google Antigravity** locally on your machine:

- **Connect Claude Marketplace (`F1` -> `Antigravity Harness: Connect Claude Marketplace...`):** Pick a local Claude Code marketplace (auto-discovered from `~/.claude/plugins/known_marketplaces.json` or via folder picker) and choose one of two modes:
  - **Dual-Use in Place:** Adds non-conflicting Antigravity sidecar files (`.antigravity-plugin/plugin.json`, `mcp_config.json`, and mirrored command skills) alongside your Claude files and registers the marketplace in `plugins.json` (Global or Workspace). Both Claude Code and Google Antigravity load the same repository live.
  - **Convert & Sync:** Copies and converts selected plugins into `~/.gemini/config/plugins/` (or `.agents/plugins/`), including mapping Claude `agents/*.md` tools to native Antigravity tools, while leaving the Claude marketplace repo untouched.
- **Sync Claude Marketplaces (`F1` -> `Antigravity Harness: Sync Claude Marketplaces`):** Incrementally refreshes all connected Dual-Use and Convert & Sync marketplaces after plugin updates.
- **Import from Claude (`F1` -> `Antigravity Harness: Import from Claude`):** Analyzes your open workspace (`CLAUDE.md`, `.claude/`, `.mcp.json`, repo plugins), global user config (`~/.claude`, `~/.claude.json`), and installed marketplace plugins (`~/.claude/plugins`), previews every target path, and converts selected items into Antigravity's native layout without modifying any Claude files.
- **Convert Harness to AGENTS.md (`F1` -> `Antigravity Harness: Convert Harness to AGENTS.md`):** Exports your workspace `GEMINI.md`, `.agents/rules/*.md`, and optional global skills into the open `AGENTS.md` + `.agents/skills/` convention (emitting nested `<dir>/AGENTS.md` for single-directory glob rules) without modifying your existing Antigravity files.
- **Local-only and transparent:** Everything runs locally against files on disk. Nothing phones home, nothing scans your device, and nothing joins your agent sessions.

![Mapping of Claude Code rules, skills, commands, marketplaces, MCP servers, agents, and hooks to Google Antigravity](docs/images/claude-to-antigravity.png)

| Claude Code concept | How Antigravity Harness handles it |
| --- | --- |
| `CLAUDE.md` & `.claude/rules/` | Maps to `GEMINI.md` / `.agents/rules/` with glob triggers preserved |
| `skills/*/SKILL.md` | Shared 1:1 live in Dual-Use mode, or copied cleanly on import and convert |
| `commands/*.md` | Converted into Antigravity skills (`skills/<slug>/SKILL.md`) |
| `.claude-plugin/plugin.json` & marketplaces | Dual-Use via sidecar `.antigravity-plugin/plugin.json` + `plugins.json`, or converted into `~/.gemini/config/plugins/` |
| `.mcp.json` / MCP servers | Converted to `mcp_config.json` (Stdio & Streamable HTTP with variable prompts) |
| `agents/*.md` | Converted to Antigravity subagents with Claude tools mapped to native Antigravity tools in Convert & Sync / Import (left untouched in Dual-Use so Claude keeps working) |
| Command `hooks` | Converted to Antigravity `hooks.json` (Claude-only JS hook modules are safely skipped and reported) |

## Why Antigravity Harness

A harness grows one rule, skill, plugin, and hook at a time across `~/.gemini/config`, each repo's `.agents` folder, `plugins.json` entries, the built-in folder, and individual plugin folders. After a few months, it is hard to tell which copy of a skill wins, which rule applies where, or what a session did.

Antigravity Harness reads those local folders and your session transcripts side by side. Nothing joins your sessions: no hook, proxy, telemetry, or external server.

| Feature | What it does |
| --- | --- |
| [Switching from Claude Code](#switching-from-claude-code-to-google-antigravity) | Connects Claude Code marketplaces (Dual-Use or Convert & Sync) and imports skills, rules, agents, hooks, and MCP servers |
| [Harness tree and panel](#harness-tree-and-panel) | Lists eight kinds of items across Global, Workspace, Built-in, `plugins.json`, and plugin scopes, in the side bar and in one panel |
| [Edit and manage files](#edit-and-manage-files) | Creates, renames, duplicates, deletes, and compares items, and edits their frontmatter and text |
| [Skill sources](#skill-sources) | Adds or imports a skill from a public marketplace URL (with security review and destination choice) and updates tracked skills |
| [Browse skills](#browse-skills) | Searches the public skills on skills.sh and installs one |
| [Sessions](#sessions) | Lists your Antigravity sessions and shows the steps of each, read from its transcript |
| [agy terminals](#agy-terminals) | Opens `agy` in the editor area beside open files, moves panel terminals up, and adds files to context |
| [Status bar & remaining grant](#status-bar-and-remaining-grant) | Opens Antigravity Harness from the left status bar and visualizes your remaining 5-hour and weekly grant on the right |

## Harness tree and panel

The tree in the side bar and the panel show the same items, in eight kinds:

| Kind | What it holds |
| --- | --- |
| Instructions | `GEMINI.md` and `AGENTS.md` |
| Rules | Rule files with a trigger and globs |
| Skills | Skill folders with a `SKILL.md` and their files |
| Agents | Agent files |
| Plugins | Plugin folders with a manifest |
| Hooks | The handlers of a `hooks.json` |
| MCP Servers | The servers of an `mcp_config.json` |
| Settings | The `config.json` and the `agy` CLI settings |

The panel groups them by scope: **Global** (`~/.gemini/config`), **Workspace** (the `.agents` folder of each open folder), **Built-in** (Antigravity's own, read-only), and one scope per plugin (including plugins registered via `plugins.json`). A kind opens as a table of its items in every scope, and an item opens on its own page.

![The harness tree with Rules and Skills opened](docs/images/harness-tree.png)

See [Main window](docs/main-window.md) and [Harness kinds](docs/harness-kinds.md).

## Edit and manage files

An item of a writable scope opens with its frontmatter as fields and its text below. **Save** writes the file and keeps its line endings.

- **New:** creates a rule or a skill in the Global scope, after a name check, and opens it.
- **Rename** and **Duplicate:** ask for a name and refuse one that exists.
- **Delete:** asks on a card under the button, then removes the file or the skill folder.
- **Compare with Copy:** opens a side-by-side diff of an item and its copy in another scope.

![A rule open in the editor with its trigger, description and globs as fields](docs/images/rule-editor.png)

![A rule of the Global scope next to the rule of the same name in the workspace, in a side-by-side diff](docs/images/compare-diff.png)

![The card that asks before a rule is deleted](docs/images/delete-card.png)

See [Editing](docs/editing.md).

## Skill sources

- **Import Skill from Public Marketplace:** run **Antigravity Harness: Import Skill from Public Marketplace...** (`F1`), paste a skills.sh or GitHub URL, inspect the automated security review of every file in the skill, and choose whether to install it into the **repo** (`.agents/skills`), **user global** (`~/.gemini/config/skills`), or a **specific private marketplace** plugin.
- **Add Skill from URL:** asks for a skills.sh or GitHub address, then for the folder, Global or a workspace, and copies the skills there. A skill that is already there is left as it is.
- **Update Skills:** installs each skill that has a recorded source again, and replaces a copy only when it differs.

See [Skill sources](docs/skill-sources.md).

## Browse skills

**Browse skills** in the panel searches the public skills on skills.sh. The network is used only when you search. **Install** goes through Add Skill from URL.

![The Browse skills page with the results for a search](docs/images/skills-catalog.png)

See [Browse skills](docs/skills-catalog.md).

## Sessions

The **Sessions** page of the panel lists the Antigravity sessions on this PC, newest first, with the steps of each and the time of the last step. A session opens as its steps in order: your prompts, the replies, and each tool call with its result.

![The Sessions page with one row per session](docs/images/sessions.png)

![A session opened as its steps: prompts, replies and tool calls](docs/images/session-steps.png)

See [Sessions](docs/sessions.md).

## agy terminals

Run the `agy` CLI in the VS Code editor area side by side with your open files, or alongside multiple visible terminals in the editor area and bottom panel:

![Antigravity CLI running in an editor-area terminal side by side with README.md and a PowerShell terminal in the bottom panel](docs/images/agy-side-by-side.png)

- **New agy Terminal (`Ctrl+Shift+F1`):** run **`Antigravity Harness: New agy Terminal`** (or click the Antigravity icon in the editor title bar) to open an `agy` terminal in the editor area beside your open files. Run it again to open additional visible `agy` terminals side by side (`agy (2)`, ...).
- **Open agy Here:** run **`Antigravity Harness: Open agy Here`** from the tree title bar or Command Palette (`F1`) to open an `agy` terminal in the workspace folder (or pick one when several folders are open).
- **Move Terminal to Editor Area:** run **`Antigravity Harness: Move Terminal to Editor Area`** to move an already-running terminal from the bottom panel up into the editor area beside your open files.
- **Add to agy Context:** right-click files or folders in Explorer to insert `@path` mentions into the active terminal.

The placement, side-by-side split, executable, and extra CLI arguments are configurable under `antigravityHarness.terminal.*`.

![The two agy commands in the command palette](docs/images/agy-commands.png)

See [agy terminals](docs/agy-terminals.md).

## Status bar and remaining grant

- **Antigravity Harness opener (`Ctrl+Alt+G`):** sits on the left of the status bar and opens the Antigravity Harness panel.
- **Remaining grant indicator:** sits on the right of the status bar (`5h 95% · wk 94%`), polling `agy usage --json` in the background. Hovering shows bullet bars for each model group's remaining 5-hour and weekly grant, threshold markers, a time-remaining tick, and the reset countdown. Turns amber at or below `antigravityHarness.quota.warnRemainingPercent` (default `25%`) and red at or below `antigravityHarness.quota.criticalRemainingPercent` (default `10%`). Click to open Antigravity Harness.

## Documentation

- [Main window](docs/main-window.md) and [Harness kinds](docs/harness-kinds.md)
- [Editing](docs/editing.md)
- [Skill sources](docs/skill-sources.md) and [Browse skills](docs/skills-catalog.md)
- [Sessions](docs/sessions.md)
- [agy terminals](docs/agy-terminals.md)
- [Commands](docs/commands.md)

## Other extensions in the Harness family

Using more than one coding agent? The same local-first harness workflow is available for GitHub Copilot and Claude Code:

| Extension | Agent | What it does | Install |
| --- | --- | --- | --- |
| **[Copilot Harness](https://marketplace.visualstudio.com/items?itemName=integrations-at.copilot-harness)** | GitHub Copilot | Inspects your GitHub Copilot harness, tracks session costs, adds bring-your-own-model (BYOK) support, connects Claude Code marketplaces, and exports to `AGENTS.md` | [Marketplace](https://marketplace.visualstudio.com/items?itemName=integrations-at.copilot-harness) · [GitHub](https://github.com/alexander-kastil/copilot-harness) |
| **[Claude Harness](https://marketplace.visualstudio.com/items?itemName=integrations-at.claude-harness)** | Claude Code | Visual harness engineering for Claude Code: inspect agents, skills, hooks, and rules per session, and export your setup to open `AGENTS.md` conventions | [Marketplace](https://marketplace.visualstudio.com/items?itemName=integrations-at.claude-harness) · [GitHub](https://github.com/alexander-kastil/claude-harness) |

## Contributing

Contributions come as pull requests from a fork of [the repository on GitHub](https://github.com/alexander-kastil/antigravity-harness).

## License

Free for internal use, no redistribution or derived works. (c) 2026 Alexander Kastil, [integrations.at](https://integrations.at). See [LICENSE](LICENSE).
