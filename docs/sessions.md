# Sessions

<table width="100%" border="1" cellpadding="10" cellspacing="0">
<tr>
<td align="left"><a href="skills-catalog.md">← Back to Browse skills</a></td>
<td align="center"></td>
<td align="right"><a href="agy-terminals.md">→ Next: agy terminals</a></td>
</tr>
</table>

Antigravity writes a transcript for every session it runs. Antigravity Harness reads those files and lists the sessions, so you can look back at what a session did. The transcripts are only read, never changed.

| Section | Description |
| --- | --- |
| [Sessions page](#sessions-page) | The list of sessions |
| [Session page](#session-page) | The steps of one session |

## Sessions page

Click **Sessions** in the panel's left column. The page lists the sessions in `~/.gemini/antigravity/brain`, newest first, with these columns:

| Column | Shows |
| --- | --- |
| Title | The first words of your first prompt |
| Steps | How many steps the session has |
| Last step | When the last step happened |

The refresh button reads the folder again. Click a row to open the session.

![The Sessions page with one row per session](images/sessions.png)

## Session page

A session opens as a table of its steps in order:

| Column | Shows |
| --- | --- |
| # | The step number |
| Role | `user`, `assistant`, `tool` or `system`, and the tool's name for a tool call or its result |
| Text | The step's text, cut at 400 characters; the hover shows more |

The page uses the full copy of the transcript when Antigravity wrote one, and the shortened copy otherwise. The assistant's private reasoning is not shown. The back button returns to the list.

![A session opened as its steps: prompts, replies and tool calls](images/session-steps.png)

---

<table width="100%" border="1" cellpadding="10" cellspacing="0">
<tr>
<td align="left"><a href="skills-catalog.md">← Back to Browse skills</a></td>
<td align="center"><a href="#sessions">↑ Back to top</a></td>
<td align="right"><a href="agy-terminals.md">→ Next: agy terminals</a></td>
</tr>
</table>
