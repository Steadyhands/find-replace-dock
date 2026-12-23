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

## File Search Progress And Cancellation (0.3.15)

Use a disposable workspace with enough text files for progress to remain visible.

- [ ] Find in Files: Discovering files… appears, then determinate progress with actual processed/total files, running matches and elapsed time.
- [ ] Repeat with replacement preview; no text changes until Apply Selected Replacements.
- [ ] Verify open files, workspace and selected folder scopes and a filter returning no candidates.
- [ ] Switch Dock tabs, hide/reopen the Dock and continue editing during processing; progress and cancellation remain available. Results do not take editor focus.
- [ ] Cancel during discovery and while scanning. No new results panel or replacement preview opens; no edits are applied.
- [ ] Cancel using the keyboard (Tab to Cancel Search, then Enter or Space). Cancel is disabled during cancellation, normal search actions return afterwards.
- [ ] With a query producing no matches, confirm a final status and #700000 text; with skipped/unreadable documents or a result limit, confirm the incomplete-search warning.
- [ ] Trigger an invalid regex or missing-folder error, then immediately run a valid search; verify normal controls return.
- [ ] Verify progress display in light, dark and high contrast, at narrow Dock widths and 200% scaling. Verify reduced-motion and screen-reader behaviour.
- [ ] Exercise a complex regex cautiously; cancellation is cooperative and cannot interrupt a single synchronous regex evaluation.

## List Lines By Highlight Colour (0.3.16)

- [ ] Configure static background and foreground colours using Highlight; verify dynamic swatches and text labels match the settings without restarting VS Code.
- [ ] Check the collapsed section below Find and Replace options; tab labels and original List Lines action are unchanged. Section is absent from the two In Files tabs.
- [ ] Select several colours and leave Find empty; list results, one complete line per match line, in source order. Confirm Find/Replace text, search flags, histories and Highlight settings remain unchanged.
- [ ] Configure two capture groups with distinct colours, one optional; select the second colour and confirm only the participating capture group produces a result.
- [ ] Check current file, selected text and all open files incl. background tabs and scope-specific settings. Verify file/language/theme filters and disabled rules.
- [ ] Confirm Refresh uses the captured colours and updated text/settings; navigation to saved coordinates remains available for stale rows, and Clear removes the snapshot.
- [ ] Verify invalid rules, dynamic colour substitutions and capture limits report warnings while valid matches are listed.
- [ ] Cancel an All open files colour scan; old results remain intact, and normal controls return.
- [ ] Reopen Dock/restart VS Code; disclosure and selected applicable colours are restored. Check keyboard use and swatch readability in light/dark/high contrast themes.


## Snapshot Navigation After Edits (0.3.17)

- [ ] Run List Lines by Highlight Colour; navigate to and correct a suspect line. Without refreshing, click the corrected row and another listed row. Both jump to their saved coordinates without warning dialogs.
- [ ] Repeat with ordinary List Lines. The original snapshot remains readable and clickable, with a source-changed indication; no automatic refresh occurs.
- [ ] Shorten a line below the saved column, then delete lines below the saved row. Clicking a saved result clamps to valid coordinates without an error.
- [ ] Refresh manually: corrected matches disappear and positions are recalculated. Clear removes the snapshot.
- [ ] Verify stale replacement previews still block Apply, and refreshed Selected text scopes still reject changed selections.

## Descriptive Highlight Labels (0.3.18)

- [ ] Add `dockLabel` to an existing Highlight rule; confirm Highlight itself continues colouring text and VS Code reports no settings warning.
- [ ] Verify the Dock immediately shows the descriptive label with full-width wrapping and the original swatch. Hover for the hex value.
- [ ] Verify unlabelled colours retain their original colour/hex labels; no duplicate label settings are required.
- [ ] Rename the label in settings; verify its checkbox remains selected and Find Results uses the updated name after Refresh.
- [ ] Verify rules sharing one colour still produce one checkbox, with distinct labels shown together, and all those rules still match.
- [ ] Verify existing Find/Replace, snapshot navigation and replacement safeguards remain unchanged.
