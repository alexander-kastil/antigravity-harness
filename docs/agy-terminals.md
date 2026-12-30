# agy terminals

<table width="100%" border="1" cellpadding="10" cellspacing="0">
<tr>
<td align="left"><a href="sessions.md">← Back to Sessions</a></td>
<td align="center"></td>
<td align="right"><a href="commands.md">→ Next: Commands</a></td>
</tr>
</table>

Antigravity Harness opens the `agy` CLI in the VS Code editor area by default — beside your open files or alongside multiple visible terminals. Run **`Antigravity Harness: New agy Terminal`** (`Ctrl+Shift+F1`) to start one beside your active editor.

![Antigravity CLI running in an editor-area terminal side by side with README.md and a PowerShell terminal in the bottom panel](images/agy-side-by-side.png)

| Command | Does | Where |
| --- | --- | --- |
| New agy Terminal | Opens a new `agy` terminal in the editor area (beside open files when any are open), in the active editor's workspace folder | Editor title bar button, `Ctrl+Shift+F1`, Palette |
| Open agy Here | Opens an `agy` terminal in a workspace folder (asks which one when several are open) or your home folder | Tree title bar, Palette |
| Move Terminal to Editor Area | Moves an already-running terminal from the bottom panel into the editor area, beside open files | Right-click a panel terminal tab, Palette |
| Add to agy Context | Types selected files or folders as `@path` mentions into the active terminal without pressing Enter | Right-click in Explorer |

## Settings

Find these under **Antigravity Harness > Terminals** in VS Code Settings:

| Setting | What it does | Default |
| --- | --- | --- |
| `antigravityHarness.terminal.location` | Where terminals open: `editor` for the editor area, `panel` for the bottom panel | `editor` |
| `antigravityHarness.terminal.openToSide` | Opens a terminal beside open files instead of in their group (when location is `editor`) | `true` |
| `antigravityHarness.terminal.command` | The command or full path that starts `agy`. Empty or `agy` uses `agy` on PATH, or `~/.gemini/bin/agy.exe` on Windows | `agy` |
| `antigravityHarness.terminal.args` | Extra arguments added right after the command when starting an interactive `agy` session | Empty |

![The two agy commands in the command palette](images/agy-commands.png)

---

<table width="100%" border="1" cellpadding="10" cellspacing="0">
<tr>
<td align="left"><a href="sessions.md">← Back to Sessions</a></td>
<td align="center"><a href="#agy-terminals">↑ Back to top</a></td>
<td align="right"><a href="commands.md">→ Next: Commands</a></td>
</tr>
</table>
