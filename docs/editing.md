# Editing

<table width="100%" border="1" cellpadding="10" cellspacing="0">
<tr>
<td align="left"><a href="harness-kinds.md">← Back to Harness kinds</a></td>
<td align="center"></td>
<td align="right"><a href="skill-sources.md">→ Next: Skill sources</a></td>
</tr>
</table>

Rules, skills, agents and instructions are Markdown files, and you edit them in the panel. The other kinds open for reading. Items of the Built-in scope are read-only.

| Section | Description |
| --- | --- |
| [Edit an item](#edit-an-item) | Frontmatter fields, the text and Save |
| [New](#new) | Create a rule or a skill |
| [Rename and Duplicate](#rename-and-duplicate) | Give an item a new name or a copy |
| [Delete](#delete) | Remove an item after a card |
| [Compare with Copy](#compare-with-copy) | A diff against the same item in another scope |
| [Open in the editor and reveal](#open-in-the-editor-and-reveal) | Open the file in VS Code or in the file manager |

## Edit an item

An item's page has its frontmatter as one field per key above its text. A text field is a box, a list is a comma separated line, and a true or false value is a switch. **Save** writes the file and is on only while something changed; line endings and the order of the keys stay as they were. A change made to the file elsewhere refreshes the page.

![A rule open in the editor with its trigger, description and globs as fields](images/rule-editor.png)

## New

On the page of **Rules** or **Skills**, **New** asks for a name: lowercase letters, digits, dots, dashes and underscores, starting with a letter or a digit. The item is created in the Global scope and opens on its page. In the tree, the plus on the **Rules** and **Skills** nodes does the same.

## Rename and Duplicate

**Rename** and **Duplicate** are on the item's page and in its context menu in the tree. Both ask for a name, with the same check, and refuse one that already exists. A skill is renamed or copied as a folder, with all its files.

## Delete

**Delete** is on the item's page and in the tree's context menu. A card under the button names the item and its file; nothing is removed until you press **Delete** on it. A skill is removed with its folder.

![The card that asks before a rule is deleted](images/delete-card.png)

## Compare with Copy

In the context menu of an item in the tree, **Compare with Copy...** looks for an item of the same kind and name in the other scopes. With one copy it opens VS Code's side-by-side diff at once; with several you pick which. Without a copy it says so.

![A rule of the Global scope next to the rule of the same name in the workspace, in a side-by-side diff](images/compare-diff.png)

## Open in the editor and reveal

**Open in editor** on an item's page opens its file in a normal VS Code editor. **Reveal in File Explorer** shows it in the file manager of your system.

---

<table width="100%" border="1" cellpadding="10" cellspacing="0">
<tr>
<td align="left"><a href="harness-kinds.md">← Back to Harness kinds</a></td>
<td align="center"><a href="#editing">↑ Back to top</a></td>
<td align="right"><a href="skill-sources.md">→ Next: Skill sources</a></td>
</tr>
</table>
