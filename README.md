# Find & Replace Dock

Find & Replace Dock provides a dockable search and replace interface for Visual Studio Code. Designed for reviewing and editing large or complex documents, it combines regular expression searches, saved regex patterns and clickable search results. The font size of the Find and Replace fields can be adjusted independently of the editor, improving readability when working with complex regex.

## Features

- **Find**: Next, Previous, Count All and List Lines.
- **Replace**: All Find actions, plus Replace Once (stay), Replace & Next and Replace All.
- **List Lines by Highlight Colour**: list lines matching selected colours from the Highlight extension’s configured regex rules.
- **Find in Files**: search open files (default), a workspace or a selected folder, with visible progress and cancellation.
- **Replace in Files**: review a selectable list of proposed changes before applying them.
- **Saved Patterns**: save Find-only patterns or Find/Replace pairs; rename, duplicate, update, delete, import and export them.
- **History**: recall previous search and replacement text independently.
- **Accessibility**: change Find/Replace text size from 10 to 40 px in 1 px steps without changing the editor font.
- Case-sensitive, whole-word and JavaScript regular-expression matching.

## Install And Open

In VS Code, open **Extensions** (`Ctrl+Shift+X`), choose **Install from VSIX…**, select the release package and reload if prompted. Open **Find & Replace Dock** from the Activity Bar or the Command Palette. Move the view to the Secondary Side Bar using its view title's context menu.

The extension leaves VS Code's normal `Ctrl+F` and `Ctrl+H` shortcuts unchanged.

## Everyday Editing

1. Open a text document and choose **Find** or **Replace**.
2. Enter a Find expression. In Replace, enter optional replacement text.
3. Choose Current file, Selected text or All open files.
4. Use **Next** or **Previous** to inspect matches. **Count All** reports the number found.
5. **Replace Once** replaces one match and leaves the cursor at that location. **Replace & Next** also advances. **Replace All** applies every match in the chosen scope.

**Selected text:** first select a range in the editor. Switch to Current file and back to reset the stored selection.

**Note:** *All open files* includes text files in background editor tabs as well as visible editors.

## Regular Expressions

Enable **Regular expressions** to use JavaScript regex syntax, including capture groups, lookarounds and Unicode property escapes. This is **not** the Perl engine. `^` and `$` work at each line boundary (multiline mode); case-insensitive searches add the `i` flag.

| Find | Replace | Result |
| --- | --- | --- |
| `^([a-z])` | (none) | Find lowercase letters at the start of lines |
| `(foo)(bar)` | `$2$1` | Change `foobar` to `barfoo` |
| `\b([0-9]+) miles\b` | `$1 mi` | Change `12 miles` to `12 mi` |

### Replacement Syntax

With Regular expressions enabled:

| Replace | Result |
| --- | --- |
| `\n` / `\n\n` | Newline / blank line between paragraphs |
| `\t` | Tab |
| `\\` / `\\n` | Literal backslash / literal backslash followed by n |
| `$0` or `$&` | Entire match |
| `$1`, `$2` | Numbered capture groups |
| `$$` | Literal dollar sign |
| `$<name>` | Named capture group |
| `\u$1`, `\l$1` | Uppercase or lowercase first character of capture |
| `\U$1`, `\L$1` | Uppercase or lowercase entire capture |

With Regular expressions disabled, replacement text is literal. Actual line breaks are normalised to the document's LF or CRLF convention. Existing saved regex replacements containing literal backslashes may need escaping again. These conventions cover common VS Code replacement syntax; full parity with native Find and Replace is not claimed.

Check replacements carefully when using lookarounds, zero-length matches or complex patterns. Some JavaScript regexes can take a long time to evaluate. Match-count limits are not time limits.

## Searching And Replacing In Files

Select **Find in Files** or **Replace in Files**. The default scope is **All open files**; choose **Current workspace** or **Selected folder** if needed. Enter a file filter such as `**/*.md` and start the search.

While the search is running, the Dock displays **Discovering files…**, then a progress bar, percentage, files processed, matches found and elapsed time. The percentage measures files processed, not time remaining. It includes skipped files and may stop below 100% when the result limit is reached. You can switch Dock tabs and continue using the editor while the scan proceeds. Other Dock search actions are disabled until it finishes.

Select **Cancel Search** to stop the current search or preview. No partial results or new replacement preview are displayed on cancellation, and no edits are applied. Cancellation is cooperative: an outstanding document read or synchronous JavaScript regular-expression evaluation must return before the search can stop. Progress is restored when the Dock is hidden and reopened.

The results open in a separate editor tab without taking focus from the editor. In Replace in Files, inspect the original and proposed text, uncheck unwanted results, then select **Apply Selected Replacements**. A changed document version blocks stale preview application; successful previews cannot be applied twice. You should still review changes and retain backups for important files.

Workspace and folder search exclude `.git` and `node_modules` and are capped at 10,000 candidate files per folder. All multi-file searches are capped at 20,000 matches; single-document searches are capped at 50,000 matches. The final status reports skipped files (unreadable, closed or changed during scanning) and any limit reached. A limit or skipped files means the result set may be incomplete.

## List Lines By Highlight Colour

This optional feature works with the settings of [Highlight](https://marketplace.visualstudio.com/items?itemName=fabiospampinato.vscode-highlight) (Fabio Spampinato). Your configured regex rules remain unchanged.

1. Open a text file and select **Find** or **Replace**.
2. Choose **Current file**, **Selected text** or **All open files** using the existing scope controls.
3. Expand **List Lines by Highlight Colour**, below the regular search options.
4. Select one or more colours and click **List Selected Colours**. A line is included if it contains at least one selected colour's matching capture group (OR matching).
5. Inspect the full lines in **Find Results**. Click a line to navigate to its saved location, including after correcting text. Use **Refresh** to rerun the captured colour selection and scope, or **Clear** to remove results. The snapshot is not automatically refreshed; inserting or deleting lines can shift the saved positions.

The palette is derived from the effective `highlight.regexes` and `highlight.decorations` settings, refreshing when applicable configuration, theme, or open documents change. Background colour takes precedence; text colour is used for rules without a background. Each swatch has a descriptive label when a rule supplies one, otherwise its colour name and configured value. The exact colour is always available in the tooltip. HEX shorthand and case are normalised; other equivalent colour spellings may appear separately. The panel starts collapsed and remembers its expansion and selected colours. No Find expression or change to Find/Replace text, flags, histories or Highlight settings is required.

### Descriptive Highlight Labels

Optionally add a `dockLabel` string to an existing object-form rule in `highlight.regexes` in VS Code's `settings.json`:

```json
{
  "\\b(wliere|tliere|tlien|wlien|tlie)\\b": {
    "dockLabel": "Common OCR character substitutions",
    "regexFlags": "gi",
    "filterLanguageRegex": "^(markdown|plaintext)$",
    "decorations": [
      { "backgroundColor": "#800000", "color": "#FFFFFF" }
    ]
  }
}
```

The Dock reads the label from the rule itself; no separate label mapping is required. Named colours occupy full-width rows, and the exact configured value is in the tooltip and accessible name. Missing, blank or non-string labels use the ordinary colour name/hex. Labels are treated as plain text, with whitespace collapsed and a maximum of 200 characters. Multiple rules with the same colour still share one checkbox; identical labels are deduplicated and distinct labels are joined. Renaming a label does not change selection or matching. The Find Results heading also uses the labels, updating on a manual refresh.

`dockLabel` is metadata understood by Find & Replace Dock; it is not an officially documented Highlight option. The Dock does not write to Highlight settings.

The colour search respects the configured regex flags (global iteration and capture indices are added for scanning), capture group decorations, enabled settings and rule-level file, language and theme filters. It recognises configured static HEX, named, RGB/HSL and theme colour values, as well as light/dark decoration overrides. Rules using dynamically substituted colours (such as `$1`) are outside this feature's scope. Invalid or unsupported rules are skipped and reported. The palette indicates applicable configured rules, not a live count of matching text. For All open files, it is populated from loaded text documents; the scan includes background text tabs.

**Limitations:** The Dock re-evaluates configured regex rules; it cannot inspect actual decorations produced by another extension, identify the final rendered colour under overlapping decorations, or filter syntax highlighting, spellchecking or Code EOL colours. Rules are limited to 1,000 per document configuration and colour matches to 50,000 capture ranges per file; limits are reported. Cancellation is cooperative and cannot interrupt a single expensive regex evaluation. If the source document changes during a scan, the search asks you to run it again. Refresh re-reads the current rules for the previously selected colour keys, and selected-text results still require a valid captured selection.

## Saved Patterns And History

**Save Current** stores the current Find expression, optional Replace text and matching options. Selecting a saved pattern only fills the controls: **it never runs a search or replacement automatically**. Use **Manage…** to edit, duplicate, rename or delete entries. **Import…** and **Export…** exchange a versioned JSON library.

Editing a loaded pattern’s expressions or matching options clears its dropdown selection without changing the saved entry, allowing the same pattern to be selected again.

Imported libraries must contain version 1 and no more than 1,000 entries; imports are limited to 1 MB. The library and history persist in VS Code extension storage. The extension does not transmit document contents or patterns to a remote service and has no telemetry feature.

## Keyboard And Accessibility

- `Tab` / `Shift+Tab`: navigate controls.
- Arrow keys while focused on the tab strip: switch tabs.
- `Enter` / `Shift+Enter` in Find/Replace fields: Next / Previous.
- `Escape` in a search field: return focus to the editor.
- Use the compact **− / +** control or type a number to set font size (10–40 px).

The fields accept multiline content, but pressing Enter triggers Find Next; use pasted line breaks when entering multiline patterns.

## Troubleshooting

- **No matches for `^` or `$`:** confirm regex is enabled; this was fixed in v0.3.2.
- **No results in Selected text:** select text in the editor, then reset the scope if needed.
- **Unexpected regex error:** verify JavaScript syntax, not Perl-only features.
- **No matching files:** check the scope, file filter and open workspace.
- **Stale replacement preview:** rerun the search after editing a source file.
- **Interface appears stuck:** reload the VS Code window and check the installed version.

## Privacy And Security

The extension works locally through VS Code's document and filesystem APIs. It does not execute imported patterns as JavaScript, download remote scripts or send telemetry. The webviews have restrictive Content Security Policies. Multi-file replacement requires an explicit preview and Apply action.

**Limitations:** JavaScript regex evaluation can block the extension host for expensive expressions; it has no guaranteed execution timeout. Be cautious with untrusted patterns. Previewing does not replace a file backup, and a VS Code undo operation may be needed to revert changes.

## Source, Maintenance And Licence

The VSIX includes the extension's JavaScript source (`extension.js`, `multi.js`, `regex.js`) and documentation. The repository contains tests and rebuilding instructions. You do not need Git to maintain local versioned releases.

MIT licence. See `LICENSE` and `CHANGELOG.md`. The publisher identity is currently a local development placeholder and must be confirmed before publication.

## List Lines (Find Results)

On the **Find** or **Replace** tab, select **List Lines** to capture one result for each matching line. Results appear in a separate **Find Results** panel, initially in the bottom panel area. Each result displays its original file, line number and complete line text; the panel supports horizontal scrolling for long lines. Select a result to navigate to its source. **Refresh** repeats the captured search; **Clear** empties the list. New List Lines searches replace the previous snapshot. Results are not live: the original lines remain listed and clickable even after editing. A source-changed indicator and tooltip remind you that saved locations may have shifted. Navigation uses the saved line and column, clamped to the current document bounds if lines or characters were deleted. Use **Refresh** whenever you want updated positions or to remove corrected matches. No automatic refresh is performed. This applies equally to colour-filtered results; replacement operations and selected-text refresh retain their version checks. The existing **Highlight all matches** checkbox controls highlighting independently.

## Support And Feedback

Report reproducible bugs using [GitHub Issues](https://github.com/Steadyhands/find-replace-dock/issues). Include the VS Code version, extension version, search scope, anonymised sample text, expected result and actual result. Do not submit confidential document contents.

## Development And Testing

Run `npm test` to execute regression tests for matching, open tabs, search state, saved patterns, file-search progress and cancellation, Highlight colour filtering, and webview interaction. Run `npm run check` for JavaScript syntax checks. See `README-BUILD.md` for packaging instructions and `docs/ACCEPTANCE-TESTS.md` for manual testing.
