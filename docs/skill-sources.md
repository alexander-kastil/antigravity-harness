# Skill sources

<table width="100%" border="1" cellpadding="10" cellspacing="0">
<tr>
<td align="left"><a href="editing.md">← Back to Editing</a></td>
<td align="center"></td>
<td align="right"><a href="skills-catalog.md">→ Next: Browse skills</a></td>
</tr>
</table>

Two commands bring skills in from outside and keep them current: **Add Skill from URL...** and **Update Skills**. Both are in the command palette (Ctrl+Shift+P), under **Antigravity Harness**. They use the skills command line tool, so `npx` must be available.

| Section | Description |
| --- | --- |
| [Add Skill from URL](#add-skill-from-url) | Install the skills at an address |
| [Update Skills](#update-skills) | Bring installed skills up to their source |
| [Where the source is recorded](#where-the-source-is-recorded) | What a skill remembers |

## Add Skill from URL

1. Enter a skills.sh or GitHub address of one skill or of a repository of skills, such as `skills.sh/owner/repo/skill`.
2. Pick the folder to install into: **Global** (`~/.gemini/config/skills`) or the `.agents/skills` folder of an open workspace folder.
3. Each skill is copied into the folder as real files, never as a link. A skill that already exists there is left as it is, and the message names it.

The message at the end names what was added and where.

## Update Skills

Pick a folder as above. Each skill of it that has a recorded source is fetched again from that source and compared with the copy on disk. A skill that differs is replaced; one that is the same is reported as current; one whose source cannot be reached is named as not updated and left untouched. Skills without a source are not looked at.

## Where the source is recorded

A skill added by **Add Skill from URL** has its source (the owner and repository, the path of its `SKILL.md` and a hash of its folder) written to a `.skill-sources.json` beside the skills folder. Skills installed with the skills tool itself are known from its own lock files, which are only read.

---

<table width="100%" border="1" cellpadding="10" cellspacing="0">
<tr>
<td align="left"><a href="editing.md">← Back to Editing</a></td>
<td align="center"><a href="#skill-sources">↑ Back to top</a></td>
<td align="right"><a href="skills-catalog.md">→ Next: Browse skills</a></td>
</tr>
</table>
