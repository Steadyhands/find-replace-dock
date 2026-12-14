# Manual Acceptance Tests

Use a disposable workspace and sample Markdown files. Record PASS/FAIL and VS Code version for each item.

- [ ] Install cleanly using VSIX; no activation errors in Extension Host log
- [ ] Find, Replace, Find in Files and Replace in Files tabs all switch
- [ ] Ctrl+F and Ctrl+H remain native editor shortcuts
- [ ] Keyboard-only tab navigation, Enter/Shift+Enter and Escape behave as documented
- [ ] Font spinner works 10–40 px, one-pixel increments, and persists
- [ ] Search `^([a-z])` finds lowercase initial on later lines
- [ ] Test `text$`, capture groups, lookarounds, Unicode fractions, invalid regex
- [ ] Replace Once stays at replaced text; Replace & Next advances
- [ ] Count All agrees with native Find on known sample
- [ ] List Lines opens docked results, displays full lines and correct count
- [ ] Single-file results show filename once; multi-file results grouped
- [ ] Clicking results navigates to original correct match
- [ ] Refresh replaces snapshot; Clear empties it; stale results handled safely
- [ ] Saved Patterns add, rename, duplicate, delete, import/export and persist
- [ ] Import rejects invalid and oversized JSON; does not execute imported patterns
- [ ] Find in Files scopes: open files, workspace, chosen folder; filters work
- [ ] Replace in Files preview only selected edits, detects stale documents, cannot reapply
- [ ] Undo changes after multi-file replacement; check unsaved buffer behaviour
- [ ] Light, dark and high-contrast themes; 200% display scaling
- [ ] Test large files and pathological regex without risking important documents
- [ ] Reopen VS Code and verify persisted settings and panel location

## Native Find And Replace Interaction

- Use native Replace All until no matches remain, leave its dialog open, then search for known text in the Dock. Count All and Next must use the Dock expression.
- Repeat after switching tabs, Undo/Redo and manual edits.
- Modify a selected-text scope externally; the Dock must request a scope reset rather than use stale boundaries.
- Check selected-text Replace Once with longer and shorter replacements.
- Verify Find Results marks edited documents stale and Refresh uses current text for whole-file searches.


## Replacement Escapes (0.3.12)

- [ ] Replace a known separator with `\n\n` in Replace Once, Replace All and Replace in Files; verify preview and applied text agree.
- [ ] Repeat in LF and CRLF documents, including Selected text scope.
- [ ] Verify `$1\n\n$2`, `\t`, `\\n`, `$0` and `\U$1`.
- [ ] Disable Regular expressions and verify `\n\n` remains literal.
- [ ] Verify lookaround captures and multiline anchors replace the intended text.

## Shared Search Controls (0.3.13)

- [ ] Find shows Next, Previous, Count All and List Lines in two columns.
- [ ] Replace shows the same four controls followed by Replace Once, Replace & Next and full-width Replace All.
- [ ] Count All, Previous and List Lines work directly from Replace with the current scope and expression.
- [ ] Both multi-file tabs retain their existing controls without single-file actions.

## Saved Pattern Reselection (0.3.14)

- [ ] Load a pattern, search, edit Find, search again, then select the same pattern; original fields and options return.
- [ ] Repeat with Replace edits, history recall and each stored matching option.
- [ ] Changing scope, highlighting or font size does not clear an otherwise matching selection.
