## 0.3.18

- Read optional `dockLabel` metadata directly from each Highlight regex rule, with colour/hex labels as the fallback.
- Display named colours in a full-width list; retain the configured colour in the tooltip and accessible label.
- Keep colour-based grouping and selection unchanged, including multiple rules with the same colour; display distinct labels together and use the labels in Find Results.
- Read-only integration: no separate label settings or modification of Highlight configuration.
- Add tests for label discovery, shared colours, malformed labels, manual refresh and generated webview rendering.

## 0.3.17

- Keep ordinary and colour-filtered List Lines snapshots clickable after source edits, including already corrected lines.
- Navigate to the saved line and column; clamp to the current document bounds if lines or characters were removed.
- Indicate a changed source without fading or disabling result rows. Refresh remains manual.
- Retain existing replacement and selected-text refresh safety checks; add regression tests for navigation after edits.

## 0.3.16

- Add a collapsible **List Lines by Highlight Colour** section to the Find and Replace tabs without changing the tab strip.
- Discover applicable static colours from Highlight settings, including document-specific overrides, regex flags, capture groups and language/file/theme filters.
- Allow multiple colours and reuse the existing search scopes, cancellation, Find Results snapshots, navigation, Refresh and Clear.
- Preserve Find/Replace fields, selected colours and disclosure state; no document edits, settings changes or duplicate regex library required.
- Report unsupported rules and capture limits; add regression tests for colour matching, selected-text scope, multi-file results and generated webview interaction.

## 0.3.15

- Show a file-discovery indicator, then file-based progress, a running match count and elapsed time in the Dock during Find in Files and replacement preview.
- Add Cancel Search, with cooperative cancellation during discovery and scanning; do not publish partial results or apply replacements on cancellation.
- Keep progress visible across Dock tabs and restore it when the Dock is reopened. Preserve editor focus when displaying completed results.
- Report skipped files and discovery/result limits; discard a file's incomplete snapshot if it changes during scanning.
- Restore normal search controls on completion, cancellation or error. Add host and generated-webview regression tests.
- Correct the existing No matches status colour check in the generated webview.

## 0.3.14

- Clear stale saved-pattern selection when expressions or stored matching options change, including history recall.
- Allow immediate re-selection of the same saved pattern without clearing the current fields.

## 0.3.13

- Share Next, Previous, Count All and List Lines between Find and Replace.
- Separate replacement actions and give Replace All a full-width row.
- Leave multi-file tabs and search/replacement engines unchanged.

## 0.3.12

- Interpret replacement escapes and capture references consistently across editor and multi-file replacements.
- Use original match captures, including lookarounds and multiline anchors.
- Preserve document line endings and add replacement regression tests.


## 0.3.11

- Prefer the active editor; validate remembered editor fallback.
- Reject stale selected-text ranges after document edits; preserve range after Dock single replacement.
- Clear obsolete highlights and mark result snapshots stale after edits.
- Prevent overlapping Dock actions and check document versions before navigation and single replacement.
- Show searched filename or open-file scope in count and no-match status.
- Clear stored snapshot on Clear.

## 0.3.10

- Fix **All open files** in the Find tab to search background text tabs, not only visible editors.
- Keep Count All, List Lines, Next/Previous and replacement actions aligned with the selected open-file scope.
- Preserve full-line results and refresh for background documents.
- Add regression tests for background tabs, duplicate tabs and non-text tabs.

## 0.3.9

- Display zero-match search messages in #700000 in Find & Replace Dock and the Find Results summary.
- Preserve other status colours and existing search behaviour.

## 0.3.8

- Preserve search options when the dock webview is recreated; avoid saving default checkbox values during initialisation.
- Use consistent neutral styling for Next and Replace Once.
- Shorten the checkbox label to Regular expressions; document JavaScript syntax in its tooltip.
- Clarify that loading a saved pattern restores its search options.

## 0.3.7
- Display the filename once in the Find Results status line for a single file.
- Group multi-file results by filename, with aligned line numbers and full-line scrolling.
- No changes to search, snapshot or navigation logic.

## 0.3.6

- Open the Find Results view container using its registered workbench command, rather than a nonexistent view focus command.
- Reveal and republish the snapshot when the results view is available.

## 0.3.3 — Maintenance, Documentation And Security

- Shared regex rules for single-file and multi-file searches.
- Added source documentation and regex regression tests.
- Strengthened webview CSP nonces and message validation.
- Limited imported pattern libraries to 1 MB and 1,000 entries.
- Prevented applying a successful multi-file replacement preview twice.
- Rewrote README with usage, accessibility, privacy and limitations.
- No intentional user-interface or keyboard shortcut changes.

## 0.3.2

- Fixed line-start (`^`) and line-end (`$`) regex matching across document lines in Find, Replace and multi-file searches.
- Added regression checks for multiline anchors, case sensitivity and literal searches.

## 0.3.1

- Fixed tab switching so the selected tab displays its corresponding controls.
- Retained the fully renamed extension ID and existing functionality.

## 0.3.0

- Renamed to Find & Replace Dock; retained extension identifier and saved data.
- Improved theme colours, compact layout, keyboard focus and accessible tab semantics.
- Added 10–40 px font-size spinner in 1 px increments.
- Preserved VS Code Ctrl+F and Ctrl+H shortcuts.

## 0.2.1

- Added 26, 28 and 30 px Find/Replace font sizes.
- Added Saved Patterns with optional replacement pairs, management and JSON import/export.
- Kept search and replacement execution unchanged.

# Changelog

## 0.2.0 — Multi-File Search and Replacement

- Add Find in Files and Replace in Files tabs.
- Default multi-file scope to all open files; offer workspace and folder scopes.
- Add file filters, clickable results and selective replacement previews.
- Remove third-party editor references from documentation.

## 0.1.4 — Documentation and Packaging

- Include README and MIT licence inside the installed VSIX.
- Add release history and a custom extension icon.
- Preserve the working v0.1.3 Find/Replace implementation without code changes.

## 0.1.3 — Font Size

- Add a persistent font-size selector for the Find and Replace text boxes.

## 0.1.2 — Webview Fix

- Fix a webview JavaScript syntax error introduced in 0.1.1.

## 0.1.1 — History

- Add in-panel history dropdowns and persistent search and replacement history.

## 0.1.0 — Initial Release

- Find and Replace tabs, individual and bulk replacements, scopes, regex options and highlighting.

## 0.3.4
- Added Find Results panel with full-line snapshot listings, clickable navigation, Refresh and Clear.
- Replaced redundant Highlight All button with List Lines; retained Highlight All Matches checkbox.
- Detects stale document versions before navigation.

## 0.3.5
- Fixed List Lines failing with an unknown VS Code panel focus command.
