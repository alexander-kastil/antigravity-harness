# Harness kinds

<table width="100%" border="1" cellpadding="10" cellspacing="0">
<tr>
<td align="left"><a href="main-window.md">← Back to Main window</a></td>
<td align="center"></td>
<td align="right"><a href="editing.md">→ Next: Editing</a></td>
</tr>
</table>

Antigravity Harness shows eight kinds of items. A kind is read from a fixed place in each scope, and a kind that a scope does not have shows as empty.

| Kind | Where it is read |
| --- | --- |
| [Instructions](#instructions) | `GEMINI.md` and `AGENTS.md` |
| [Rules](#rules) | `rules/*.md` |
| [Skills](#skills) | `skills/<name>/SKILL.md` |
| [Agents](#agents) | `agents/*.md` of a plugin |
| [Plugins](#plugins) | A folder with a `plugin.json` |
| [Hooks](#hooks) | `hooks.json` |
| [MCP Servers](#mcp-servers) | `mcp_config.json` |
| [Settings](#settings) | `config.json` and the `agy` CLI settings |

Each path is relative to the scope's folder. See [Main window](main-window.md#scopes) for the folders.

## Instructions

The `GEMINI.md` and `AGENTS.md` of a workspace folder, and the `GEMINI.md` and `AGENTS.md` in a plugin's `rules` folder. They open as Markdown. You cannot create one with **New**.

## Rules

Each Markdown file of the `rules` folder. A rule has three frontmatter fields: `description`, `trigger` and `globs`. **New** creates a rule with those three fields empty.

## Skills

Each folder of the `skills` folder that holds a `SKILL.md`. The item is named by the `name` of its frontmatter, or by its folder. In the tree a skill with more files opens into them; click a file to open it in the editor. **New** creates a skill with a `name`, a `description` and a heading.

A skill whose frontmatter does not follow the Agent Skills format lists what is wrong with it. A skill that came from skills.sh or GitHub records its source; see [Skill sources](skill-sources.md).

## Agents

The Markdown files of a plugin's `agents` folder, named by their frontmatter `name` or by the file.

## Plugins

Each folder with a `plugin.json` (also in `.antigravity-plugin` or `.gemini-plugin`), under the built-in folder, the config folder or a workspace's `.agents/plugins`. A plugin's scope lists its own rules, skills, agents, hooks and MCP servers. A plugin is shown as enabled unless its manifest or the `plugins` map of `config.json` says otherwise.

## Hooks

One item per handler of a `hooks.json`, named by its hook and event, with the matcher and command as its description. A hook opens as read-only JSON.

## MCP Servers

One item per server of the `mcpServers` object of an `mcp_config.json`, with its command or address as its description. A server opens as its configuration.

## Settings

The global `config/config.json` and `antigravity-cli/settings.json`, when they exist. They open as read-only JSON.

---

<table width="100%" border="1" cellpadding="10" cellspacing="0">
<tr>
<td align="left"><a href="main-window.md">← Back to Main window</a></td>
<td align="center"><a href="#harness-kinds">↑ Back to top</a></td>
<td align="right"><a href="editing.md">→ Next: Editing</a></td>
</tr>
</table>
