# Antigravity Harness

**See what your agent loads, then change it.**

Antigravity Harness is a VS Code extension for the harness of Google Antigravity and its `agy` CLI: instructions, rules, skills, agents, plugins, hooks, MCP servers and settings, globally and per workspace, in one tree and one panel. It also reads the session transcripts Antigravity already writes, so you can look back at what a session did.

When you have found what you need, open `agy` in a terminal of the same window, in the folder you are looking at.

![Antigravity Harness: the harness tree in the side bar and the panel with every scope](docs/images/main-window.png)

## Quick start

Install Antigravity Harness: it opens on the `~/.gemini` folder you already have.

1. Open the Extensions view (Ctrl+Shift+X), search for **Antigravity Harness**, and click **Install**. You can also run `code --install-extension integrations-at.antigravity-harness` in a terminal.
2. Click the **Antigravity Harness** icon in the activity bar. The tree lists the eight kinds of harness items; the **Open Antigravity Harness** button in its title opens the panel.
3. Pick an item in the tree or the panel to view and edit it.

> Note: Antigravity Harness needs VS Code 1.100 or newer. The terminal commands need the `agy` command, on your PATH or in `~/.gemini/bin`.

## Why Antigravity Harness

A harness grows one rule, skill and hook at a time, and it is spread over folders: `~/.gemini/config` for you, `.agents` in each repo, a built-in folder you do not own, and a folder per plugin. A few months in, nobody can say which copy of a skill wins, which rule applies where, or what a session did.

Antigravity Harness reads those folders and the transcripts of your sessions and puts them side by side. Nothing joins your sessions: no hook, proxy or server.

| Feature | What it does |
| --- | --- |
| [Harness tree and panel](#harness-tree-and-panel) | Lists eight kinds of items across the Global, Workspace, Built-in and plugin scopes, in the side bar and in one panel |
| [Edit and manage files](#edit-and-manage-files) | Creates, renames, duplicates, deletes and compares items, and edits their frontmatter and text |
| [Skill sources](#skill-sources) | Adds a skill from a skills.sh or GitHub address and updates the ones that came from a source |
| [Browse skills](#browse-skills) | Searches the public skills on skills.sh and installs one |
| [Sessions](#sessions) | Lists your Antigravity sessions and shows the steps of each, read from its transcript |
| [agy terminals](#agy-terminals) | Opens `agy` in a terminal in the folder you pick, or in a new one |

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

- **Open agy Here:** opens a terminal named `agy` in the folder of the workspace and starts `agy` in it.
- **New agy Terminal:** opens one more.

Both are in the command palette.

![The two agy commands in the command palette](docs/images/agy-commands.png)

See [agy terminals](docs/agy-terminals.md).

## Features

| Feature | Summary |
| --- | --- |
| [Main window](docs/main-window.md) | The side bar tree and the panel, with the Global, Workspace, Built-in and plugin scopes |
| [Harness kinds](docs/harness-kinds.md) | The eight kinds of items, where each is stored and which ones you can change |
| [Editing](docs/editing.md) | Edits frontmatter and text, and creates, renames, duplicates, deletes and compares items |
| [Skill sources](docs/skill-sources.md) | Adds skills from skills.sh or GitHub, and updates the ones that came from a source |
| [Browse skills](docs/skills-catalog.md) | Searches the public skills on skills.sh and installs one |
| [Sessions](docs/sessions.md) | Lists your Antigravity sessions and shows the steps of each |
| [agy terminals](docs/agy-terminals.md) | Opens `agy` in a terminal in the folder you pick, or in a new one |
| [Commands](docs/commands.md) | Every Antigravity Harness command, what it does and where to find it |

## Contributing

Contributions come as pull requests from a fork of [the repository on GitHub](https://github.com/alexander-kastil/antigravity-harness).

## License

Free for internal use, no redistribution or derived works. (c) 2026 Alexander Kastil, [integrations.at](https://integrations.at). See [LICENSE](LICENSE).
