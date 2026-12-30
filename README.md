# Antigravity Harness

**See what your agent loads, then change it.**

Antigravity Harness is a VS Code extension for the harness of Google Antigravity and its `agy` CLI: instructions, rules, skills, agents, plugins, hooks, MCP servers and settings, globally and per workspace, in one tree and one panel. It also reads the session transcripts Antigravity already writes, so you can look back at what a session did.

When you have found what you need, open `agy` in the editor area right beside your open files, and keep an eye on your remaining 5-hour and weekly subscription grant in the status bar.

![Antigravity Harness: the harness tree in the side bar and the panel with every scope](docs/images/main-window.png)

## Quick start

Install Antigravity Harness: it opens on the `~/.gemini` folder you already have.

1. Open the Extensions view (Ctrl+Shift+X), search for **Antigravity Harness**, and click **Install**. You can also run `code --install-extension integrations-at.antigravity-harness` in a terminal.
2. Click **Antigravity Harness** in the status bar (`Ctrl+Alt+G`) or its icon in the activity bar. The tree lists the eight kinds of harness items; the **Open Antigravity Harness** button opens the panel.
3. Click the Antigravity icon in the editor title bar (`Ctrl+Shift+F1`) to open an `agy` terminal in the editor area beside your open files.

> Note: Antigravity Harness needs VS Code 1.100 or newer. The terminal commands need the `agy` command, on your PATH or in `~/.gemini/bin`.

## Why Antigravity Harness

A harness grows one rule, skill and hook at a time, and it is spread over folders: `~/.gemini/config` for you, `.agents` in each repo, a built-in folder you do not own, and a folder per plugin. A few months in, nobody can say which copy of a skill wins, which rule applies where, or what a session did.

Antigravity Harness reads those folders and the transcripts of your sessions and puts them side by side. Nothing joins your sessions: no hook, proxy or server.

| Feature | What it does |
| --- | --- |
| [Harness tree and panel](#harness-tree-and-panel) | Lists eight kinds of items across the Global, Workspace, Built-in and plugin scopes, in the side bar and in one panel |
| [Edit and manage files](#edit-and-manage-files) | Creates, renames, duplicates, deletes and compares items, and edits their frontmatter and text |
| [Skill sources](#skill-sources) | Adds or imports a skill from a public marketplace URL (with security review and destination choice) and updates tracked skills |
| [Import from Claude](#import-from-claude) | Analyzes your Claude Code workspace, Global and Marketplace harness and imports selected items into Antigravity |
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

The panel groups them by scope: **Global** (`~/.gemini/config`), **Workspace** (the `.agents` folder of each open folder), **Built-in** (Antigravity's own, read-only) and one scope per plugin. A kind opens as a table of its items in every scope, and an item opens on its own page.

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

## Import from Claude

- **Import from Claude:** run **Antigravity Harness: Import from Claude** (`F1`) to analyze your Claude Code harness across the open workspace (`CLAUDE.md`, `.claude/`, `.mcp.json`, repo plugins), Global user config (`~/.claude`, `~/.claude.json`), and installed Marketplace plugins (`~/.claude/plugins`), select which items to bring over, and convert rules, commands, skills, agents, hooks, MCP servers and plugins into Antigravity's native layout without modifying any Claude files.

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

Run the `agy` CLI in the VS Code editor area side by side with your open files — or alongside multiple visible terminals in the editor area and bottom panel:

![Antigravity CLI running in an editor-area terminal side by side with README.md and a PowerShell terminal in the bottom panel](docs/images/agy-side-by-side.png)

- **New agy Terminal (`Ctrl+Shift+F1`):** run **`Antigravity Harness: New agy Terminal`** (or click the Antigravity icon in the editor title bar) to open an `agy` terminal in the editor area beside your open files. Run it again to open additional visible `agy` terminals side by side (`agy (2)`, ...).
- **Open agy Here:** run **`Antigravity Harness: Open agy Here`** from the tree title bar or Command Palette (`F1`) to open an `agy` terminal in the workspace folder (or pick one when several folders are open).
- **Move Terminal to Editor Area:** run **`Antigravity Harness: Move Terminal to Editor Area`** to move an already-running terminal from the bottom panel up into the editor area beside your open files.
- **Add to agy Context:** right-click files or folders in Explorer to insert `@path` mentions into the active terminal.

The placement, side-by-side split, executable and extra CLI arguments are configurable under `antigravityHarness.terminal.*`.

![The two agy commands in the command palette](docs/images/agy-commands.png)

See [agy terminals](docs/agy-terminals.md).

## Status bar and remaining grant

- **Antigravity Harness opener (`Ctrl+Alt+G`):** sits on the left of the status bar and opens the Antigravity Harness panel in one click.
- **Remaining grant indicator:** sits on the right of the status bar (`5h 95% · wk 94%`), polling `agy usage --json` in the background. Hovering shows bullet bars for each model group's remaining 5-hour and weekly grant, threshold markers, a time-remaining tick, and the reset countdown. Turns amber at or below `antigravityHarness.quota.warnRemainingPercent` (default `25%`) and red at or below `antigravityHarness.quota.criticalRemainingPercent` (default `10%`). Click to open Antigravity Harness.

## Features

| Feature | Summary |
| --- | --- |
| [Main window](docs/main-window.md) | The side bar tree and the panel, with the Global, Workspace, Built-in and plugin scopes |
| [Harness kinds](docs/harness-kinds.md) | The eight kinds of items, where each is stored and which ones you can change |
| [Editing](docs/editing.md) | Edits frontmatter and text, and creates, renames, duplicates, deletes and compares items |
| [Skill sources](docs/skill-sources.md) | Adds skills from skills.sh or GitHub, and updates the ones that came from a source |
| [Browse skills](docs/skills-catalog.md) | Searches the public skills on skills.sh and installs one |
| [Sessions](docs/sessions.md) | Lists your Antigravity sessions and shows the steps of each |
| [agy terminals](docs/agy-terminals.md) | Opens `agy` in the editor area beside open files, moves panel terminals up, and adds files to context |
| [Commands](docs/commands.md) | Every Antigravity Harness command, what it does and where to find it |

## Contributing

Contributions come as pull requests from a fork of [the repository on GitHub](https://github.com/alexander-kastil/antigravity-harness).

## License

Free for internal use, no redistribution or derived works. (c) 2026 Alexander Kastil, [integrations.at](https://integrations.at). See [LICENSE](LICENSE).
