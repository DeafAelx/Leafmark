# Leafmark — AI Implementation Specification

```yaml
document_version: 1.0
language: en
status: implementation-ready specification
baseline_version: 0.2.0
target_version: 0.3.0
platform: Windows 11 x64
stack: Rust + Tauri 2 + TypeScript + CodeMirror 6
project_root: C:\Users\Александр\Desktop\MarkdownEditor
baseline_zip: Leafmark-preview.zip
baseline_zip_entries: 36
baseline_zip_crc_check: passed
baseline_rust_tests: 7 passed
implementation_scope: specification only; do not infer approval to modify the app
```

## 0. Instructions for the implementing AI

You are implementing **Leafmark**, a local Markdown editor and task manager for Windows. Work from the existing project, not from a new blank application. Read this document fully before editing code.

This is an **implementation specification**, not a request to redesign every part of the app. The existing Markdown format, file safety rules, keyboard editing behavior, tabs, split panes, copy behavior, zoom, and offline operation are compatibility requirements.

### 0.1 Requirement language

- **MUST / MUST NOT**: mandatory acceptance requirement.
- **SHOULD**: strong recommendation; deviations need a documented reason.
- **MAY**: optional.
- **Baseline behavior**: behavior already implemented in 0.2.0; preserve unless this document explicitly changes it.
- **New requirement**: work required for the next version.
- **Backlog**: future work; do not implement merely because it is listed.

Every numbered requirement in §1–§14 is mandatory unless marked `SHOULD`, `MAY`, `Backlog`, or `Optional`.

### 0.2 Priority when requirements conflict

Use this order:

1. Do not lose user text or overwrite an externally changed file.
2. Keep the on-disk Markdown format compatible with existing documents.
3. Preserve editing correctness and undo/redo behavior.
4. Preserve the existing UI workflows listed as baseline behavior.
5. Implement the new customization, layout, and spelling features.
6. Improve appearance and performance.

Never solve a display problem by silently rewriting the entire document. Never solve a theme problem by changing Markdown content. Never solve a spellcheck problem by uploading document text to a remote service.

### 0.3 Scope of the three requested additions

Implement these as first-class features, not cosmetic placeholders:

| ID | Feature | Meaning |
|---|---|---|
| NEW-COLOR | Flexible color customization | Editable app/editor/preview colors, presets, import/export, contrast assistance, independent light/dark palettes |
| NEW-LAYOUT | Word-like text placement and page layout | Adjustable content origin, margins, width, alignment, line/paragraph spacing, optional page view and rulers |
| NEW-SPELL | Restore useful spell checking | Visible misspelling marks in editing, offline Russian and English checking, suggestions, dictionaries, and safe exclusions for Markdown syntax |

The current app does **not** have a working bundled Russian spellchecker. Do not describe native WebView2 spellcheck as equivalent to an offline custom dictionary engine.

### 0.4 Working rules

**AI-01.** Inspect the current source and run existing tests before making changes. Record the baseline result.

**AI-02.** Make small, reviewable changes grouped by feature. Do not replace the app with a different editor framework.

**AI-03.** Preserve `Cargo.lock` and `package-lock.json` consistency when dependencies change.

**AI-04.** Add tests for every changed invariant. A visual screenshot alone is not sufficient for file safety, text editing, or persistence.

**AI-05.** Do not claim a feature works because it compiles. Verify it through the relevant acceptance scenarios in §15.

**AI-06.** If an offline spelling engine or dictionary cannot be obtained in the build environment, report the exact blocker. Do not replace the requirement with a cloud API or silently leave spellcheck disabled.

**AI-07.** Keep all user documents local. Settings, dictionaries, and theme files must not contain document text unless the user explicitly exports a document.

**AI-08.** Do not remove old test coverage to make a new implementation pass.

**AI-09.** Update README and this specification when actual behavior changes. Keep implemented behavior separate from planned behavior.

**AI-10.** Do not install system-wide software, change UAC, change the default Markdown app, or modify machine-wide registry keys without explicit user approval.

---

## 1. Product definition

### 1.1 Purpose

Leafmark edits ordinary UTF-8 `.md` files while displaying Markdown formatting and interactive task checkboxes. It supports nested tasks stored in a Leafmark-specific HTML-comment format. It must remain usable without an account, database, server, Docker, or internet connection.

### 1.2 Primary users

- A Russian-speaking Windows user editing study notes, plans, and task documents.
- A user who wants visual formatting without losing access to the original Markdown.
- A user who keeps several documents open and compares or edits two at once.
- A user who needs predictable text-editor behavior similar to VS Code, plus Word-like visual layout controls.

### 1.3 Product principles

**PROD-01.** The `.md` file is the source of truth.

**PROD-02.** Visual presentation must not require a proprietary document database.

**PROD-03.** Unknown or unsupported Markdown must remain in the file.

**PROD-04.** A checkbox toggle must not normalize unrelated lines.

**PROD-05.** Ordinary lists and ordinary headings must remain ordinary Markdown unless the user explicitly makes them tasks.

**PROD-06.** Editing must be local-first. Network access is allowed for installing development dependencies or explicitly requested optional resources, not for normal editing or spellchecking.

**PROD-07.** Customization must never change the bytes of a document.

**PROD-08.** Destructive actions must be undoable or explicitly confirmed.

### 1.4 Non-goals for 0.3.0

Do not implement these unless separately requested:

- Cloud synchronization or accounts.
- Collaborative editing.
- A full word processor with proprietary `.docx` as the primary format.
- Automatic conversion of all Markdown lists into tasks.
- AI rewriting of document content.
- Remote grammar or spellchecking services.
- Mandatory installer or administrator privileges.
- Mobile support.
- Full CommonMark fidelity in the portable browser fallback if the native app already has a stronger renderer; document any remaining difference instead.

---

## 2. Baseline audit and known limitations

### 2.1 Current project map

| Path | Current responsibility |
|---|---|
| `src/main.rs` | Tauri commands, per-tab disk baseline, file dialogs, atomic save, startup file argument |
| `src/model.rs` | Markdown line parsing, task tree, done-comment codec, checkbox operations, Rust preview rendering |
| `engine.ts` | CodeMirror document, visual decorations, EOL metadata, keyboard editing, folding, formatting, search integration |
| `editor.ts` | Tabs, panes, preview, autosave scheduling, conflicts, clipboard, theme toggle, zoom, shortcuts |
| `offline.js` | Portable browser parser/model/file adapter and shared line parser |
| `index.html` | App shell and controls |
| `style.css` | Current light/dark blue theme and editor/preview styles |
| `tests.cjs` | Portable model and file-adapter tests |
| `ui-tests.cjs` | Playwright tests using installed Microsoft Edge |
| `ui-tests.cjs` mocks | File picker and clipboard mocks; not a substitute for native Windows tests |
| `portable.cjs` | Bundles the standalone `Leafmark.html` using esbuild |
| `pack.py` | Calls `portable.cjs` |
| `build.cmd` | Installs npm dependencies, builds frontend/HTML, tests Rust, builds exe |
| `openwith.ps1` | Per-user Windows Open With registration |
| `Add-OpenWith.cmd` | Runs registration script |
| `Remove-OpenWith.cmd` | Removes registration from the same installation folder |
| `tauri.conf.json` | Window, CSP, capabilities, frontend assets |
| `icons/icon.ico` | App icon |
| `Tasks.md`, `Example.md` | Sample documents |
| `Leafmark.exe` | Native Windows build |
| `Leafmark.html` | Portable browser build |
| `Leafmark-preview.zip` | Release package; baseline contains 36 files |

### 2.2 Current dependencies

The baseline uses:

- Rust edition 2021; Tauri 2; `rfd`; `serde`; `pulldown-cmark`; `regex`; `tempfile`; `base64`.
- CodeMirror 6 packages: state, view, commands, search, language, lang-markdown.
- `@lezer/markdown`, DOMPurify, Tauri API.
- Vite, esbuild, Playwright for build/test tooling.
- `turndown` is present in package metadata but is not part of the current editing path. Do not assume it is used.

Pin exact compatible versions in lockfiles. New dependencies must have compatible licenses and work offline after installation.

### 2.3 Baseline behavior verified in the existing project

- Seven Rust tests pass in the 0.2.0 build.
- The release ZIP passed CRC checks and contained 36 entries.
- UI tests cover column memory, Enter at start/middle/end, Delete/Backspace joins, selection replacement, bold formatting, two panes, search, task toggling, read mode, source mode, duplicate-open behavior, mixed EOL preservation, and `leaf64` round trips.
- Native startup was tested with a filename containing spaces and Cyrillic characters.
- Per-user Open With registration was tested without replacing the default `.md` application.

These are baseline facts, not proof that every possible Markdown document or every new feature is correct.

### 2.4 Important current limitations to address carefully

**BASE-LIMIT-01.** `engine.ts` currently parses the full document on relevant changes. Large-document performance must be measured before adding spell decorations.

**BASE-LIMIT-02.** `offline.js` uses a simpler parser than the Rust `pulldown-cmark` preview. Native and portable preview behavior can differ.

**BASE-LIMIT-03.** Visual inline formatting uses regex-based decorations. It is not a full Markdown syntax tree. Source mode remains the escape hatch for complex markup.

**BASE-LIMIT-04.** The current `leaf64` completed-task representation is effectively read-only until unchecked. Preserve this restriction unless a separate, fully tested editing design is approved.

**BASE-LIMIT-05.** There is no bundled Russian spelling dictionary or dedicated spellcheck state in the current editor.

**BASE-LIMIT-06.** Theme state is currently a light/dark choice plus CSS variables; there is no full theme editor or theme persistence schema.

**BASE-LIMIT-07.** Text placement is currently controlled by fixed CSS padding and centered maximum-width content, not user-configurable page margins.

**BASE-LIMIT-08.** The portable UI tests mock file APIs. Native save, conflict, registry, and WebView2 behavior still need real Windows verification.

**BASE-LIMIT-09.** The app does not currently restore the previous session automatically. Session restoration is backlog, not an implicit requirement of this release.

---

## 3. Architecture and ownership of state

### 3.1 Required layering

```text
Windows / Browser host
        |
Tauri commands or browser file adapter
        |
Document service: text, disk baseline, save state, conflicts
        |
Markdown/task model: parse, tree, task operations, preview mapping
        |
CodeMirror editing state: selections, history, decorations, EOL metadata
        |
UI state: tabs, panes, theme, layout, spelling controls
```

**ARCH-01.** File I/O belongs in Rust for the native app and in the browser file adapter for the portable app. UI components must not directly write files.

**ARCH-02.** Task semantics must have one authoritative definition per runtime. The Rust model and portable model must pass the same compatibility fixtures.

**ARCH-03.** Theme and layout settings are application/view state. They must not be inserted into Markdown frontmatter or comments automatically.

**ARCH-04.** Spellcheck results are derived state. They must never become part of document text or saved Markdown.

**ARCH-05.** Each tab owns its document text, disk baseline, save state, undo history, view mode, scroll anchor, and spelling exceptions scoped as defined in §12.

**ARCH-06.** Each pane owns its active tab reference, viewport, search UI state, and local view presentation. Two panes must not share a mutable CodeMirror state accidentally.

**ARCH-07.** Use typed settings objects and runtime validation. Reject malformed theme/layout/settings files with a useful error and keep the previous valid settings.

**ARCH-08.** Keep destructive file operations behind the existing conflict check and atomic write path.

### 3.2 Suggested new modules

The exact filenames may change, but responsibilities must remain separated:

```text
src/settings.rs          # native settings storage and validation
src/spell.rs             # native dictionary/engine facade, if Rust engine is chosen
src/theme.rs             # optional shared theme validation helpers
settings.ts              # typed frontend settings store
theme.ts                 # presets, token resolution, CSS variable application
layout.ts                # page/flow layout model and CodeMirror extensions
spell.ts                 # worker client, decorations, suggestions, exclusions
spell-worker.ts          # off-main-thread checking
themes/*.json            # built-in theme definitions
dictionaries/README.md   # dictionary sources, versions, licenses, hashes
tests/fixtures/          # shared Markdown compatibility fixtures
tests/settings.test.*    # settings migration/validation
tests/spell.test.*       # tokenizer, exclusions, suggestions, worker lifecycle
tests/layout.test.*      # geometry and persistence
```

Do not create empty placeholder modules and claim the feature is complete.

---

## 4. Document and file compatibility

### 4.1 Encoding and line endings

**FILE-01.** Read and write UTF-8. Preserve an existing UTF-8 BOM. New documents default to UTF-8 without BOM.

**FILE-02.** Preserve CRLF, LF, and mixed line endings outside edited ranges. CodeMirror may internally normalize CRLF to LF, but the EOL metadata layer must reconstruct the original separators.

**FILE-03.** A newly inserted line uses the document's dominant EOL; if none exists, use CRLF on Windows.

**FILE-04.** Do not trim trailing spaces, normalize blank lines, renumber unrelated lists, or reserialize the entire file during a local operation.

**FILE-05.** Invalid UTF-8 must produce a readable error. Do not replace invalid bytes with replacement characters and then save over the original.

**FILE-06.** Preserve text outside the edited span byte-for-byte, including HTML comments and unknown blocks.

### 4.2 Saving

**FILE-07.** `Ctrl+S` saves immediately.

**FILE-08.** Autosave starts 1 second after the last change, but only after the document has a path.

**FILE-09.** A checkbox change in read mode is a document change and triggers the same save rules.

**FILE-10.** Do not rewrite an unchanged file.

**FILE-11.** Before writing, compare the current disk bytes with the bytes loaded or last successfully saved by that tab.

**FILE-12.** On conflict, do not overwrite. Keep edits in memory and offer:
- Reload disk version, with explicit warning that local edits will be discarded.
- Save local edits as a new copy.
- Cancel and keep editing in memory.

**FILE-13.** Save through a temporary file in the destination directory, flush it, then replace/persist atomically where supported.

**FILE-14.** A new copy must not silently overwrite an existing file.

**FILE-15.** Save errors must remain visible in the tab/status area and be retryable. A transient toast alone is insufficient.

**FILE-16.** Autosave must be per-tab. Switching tabs must not cause one document's pending text to be written to another path.

**FILE-17.** Closing a dirty tab or the app requires confirmation unless all changes are saved. Do not close while a save is still in progress.

**FILE-18.** A cancelled native dialog is not an error and must not create an orphan tab or lose the current document.

### 4.3 Opening and Windows integration

**FILE-19.** Support New, Open, Save, Save Copy, and Reload.

**FILE-20.** Opening an already-open file in the same window focuses the existing tab rather than creating a duplicate editable baseline.

**FILE-21.** Startup accepts a `.md` path argument, including spaces and Cyrillic characters. Quote paths correctly.

**FILE-22.** Register Leafmark in per-user Windows Open With entries. Do not change the default app automatically.

**FILE-23.** `Add-OpenWith.cmd` and `Remove-OpenWith.cmd` must operate relative to their own folder and refuse to overwrite a different existing Leafmark registration silently.

**FILE-24.** Provide a manual fallback: Windows Open With → choose another app → browse to `Leafmark.exe`.

**FILE-25.** Opening from Explorer may open a new window. Opening with `Ctrl+O` inside the app creates/focuses a tab in the current window. Document this distinction.

---

## 5. Markdown and task format

### 5.1 Supported document content

The editor must open ordinary Markdown containing:

- Paragraphs and blank lines.
- ATX headings `#` through `######`.
- Unordered lists using `-`, `+`, or `*`.
- Ordered lists using numeric markers such as `1.` and `1)`.
- Quotes.
- Inline code and fenced code blocks.
- Tables in preview.
- Links and images in preview.
- Bold, italic, strikethrough, underline via `<u>…</u>`.
- HTML comments.
- Unknown blocks, preserved as source.

The native preview uses CommonMark plus table and strikethrough extensions. Document the portable parser's limitations rather than claiming identical behavior.

### 5.2 Ordinary items versus tasks

| Meaning | Uncompleted source |
|---|---|
| Ordinary heading | `### Study` |
| Heading task | `### [ ] Study` |
| Ordinary list item | `- Read a book` |
| List task | `- [ ] Read a book` |
| Ordinary ordered item | `1. Read a book` |
| Ordered task | `1. [ ] Read a book` |

**TASK-01.** Do not treat every `- item` as a task.

**TASK-02.** Do not invent a new visible task marker. Use `[ ]` after the existing Markdown marker.

**TASK-03.** Ordinary text must not acquire a checkbox automatically.

**TASK-04.** Explicit block-type conversion must preserve body text and inline formatting where possible.

### 5.3 Completed-task storage

A completed line is stored as one HTML comment containing the original marker and indentation. The suffix is exactly ` done ` before `-->`.

Example:

```markdown
<!-- ### [ ] Study done -->
<!-- - [ ] Read a chapter done -->
<!--   - [ ] Write terms done -->
<!-- - [ ] Take the test done -->
```

**TASK-05.** Accept legacy completed comments with or without one space after `<!--`, including extra spaces before `done` where the existing decoder accepts them.

**TASK-06.** Do not treat ordinary comments as tasks.

**TASK-07.** Do not treat comment-like text inside fenced or indented code as tasks.

**TASK-08.** Do not modify unrelated comments.

**TASK-09.** In Leafmark, completed tasks remain visible, checked, and struck through. In a normal Markdown viewer they are hidden because they are HTML comments. This is intentional and must be documented.

**TASK-10.** When unchecking a legacy completed item that lacks `[ ]`, add `[ ]` so it remains a task. Preserve its marker and indentation.

### 5.4 Safe comment encoding

If the original task line contains `--`, use:

```markdown
<!-- leaf64:<standard-base64-of-UTF8-original-line> done -->
```

**TASK-11.** Base64 encodes the complete original Markdown line, including indentation and marker, but not its EOL.

**TASK-12.** Decoding must require valid Base64, valid UTF-8, no embedded CR/LF, and a recognized heading/list task prefix.

**TASK-13.** Invalid encoded comments remain ordinary comments.

**TASK-14.** Toggling an encoded task off must restore the exact original line.

**TASK-15.** The current visual editor may display encoded completed text read-only. To edit its text, the user unchecks it first. Preserve this behavior unless a new reversible editing path is tested.

### 5.5 Tree semantics

**TASK-16.** A heading owns following content until a heading of the same or higher level closes it.

**TASK-17.** List nesting follows indentation and the existing parser rules. Do not impose a six-level limit on lists.

**TASK-18.** Headings deeper than level six must become nested list content when the user explicitly nests further.

**TASK-19.** Toggling a parent task changes all descendant tasks, including descendants under intermediate headings without checkboxes.

**TASK-20.** After a child task changes, recompute ancestors with checkboxes:
- Parent is completed iff all checkable descendants are completed.
- If any checkable descendant is incomplete, parent is incomplete.
- Ordinary text does not count.
- A task with no checkable descendants keeps its explicit state.

**TASK-21.** Moving a parent moves its descendants with it.

**TASK-22.** Folding is view state. It must not delete or rewrite hidden lines.

**TASK-23.** Copy All includes folded and completed content because it copies the full source document.

### 5.6 Required compatibility fixtures

Create shared fixtures and run them against both model implementations where applicable:

```markdown
# [ ] Plan
## Non-task section
- [ ] A
  - [ ] B
  - [ ] C
# Next
```

Also include:

- Legacy `<!--   - example done -->`.
- `- [ ] a --> b` encoded round trip.
- Ordinary comment containing task-like text.
- Fenced code containing `<!-- - x done -->`.
- Indented code.
- Mixed CRLF/LF.
- UTF-8 BOM.
- Blank lines between paragraphs.
- Empty task item.
- Nesting deeper than six list levels.
- Tables and unknown HTML blocks.
- Repeated heading titles.
- A document with no tasks.

---

## 6. Editing behavior — preserve the CodeMirror model

### 6.1 General editing

**EDIT-01.** Editing uses one CodeMirror document per tab, not independent contenteditable fields per line.

**EDIT-02.** Visual mode hides Markdown syntax using decorations while keeping the original source in editor state.

**EDIT-03.** Source mode exposes the full Markdown and uses normal text-editor behavior.

**EDIT-04.** Read mode does not allow text editing. It may allow task toggles when the read-mode permission is enabled.

**EDIT-05.** Undo/redo must cover typing, deletion, line joins/splits, formatting, block conversion, indentation, and task operations that enter editor history.

**EDIT-06.** Selection may span lines. Replacing a selection must not corrupt hidden syntax or EOL metadata.

**EDIT-07.** Do not reset the cursor to the document start after ordinary edits, mode switches, theme changes, layout changes, or spellcheck updates.

### 6.2 Required keyboard semantics

| Situation | Required result |
|---|---|
| Arrow Up/Down | Move by logical document line; remember desired visible column across shorter lines |
| Shift + Arrow | Extend selection, including across lines |
| Home / End | Move within the current logical line according to editor conventions |
| Enter at start of nonempty visual line | Insert a blank line above; move current content down |
| Enter in middle | Split at the caret |
| Enter at end of list item | Continue the list at the appropriate level |
| Backspace at start | Join with previous line / remove the left line break |
| Delete at end | Join with next line / remove the right line break |
| Delete inside text | Delete the character to the right; never delete the whole next line |
| Backspace on empty task item | Remove the empty item according to existing rules |
| Tab / Shift+Tab on supported list/heading | Indent/outdent with descendants |
| Ctrl+Z / Ctrl+Y | Undo / redo |
| Ctrl+A | Select the full document |

**EDIT-08.** Column memory is based on visible logical text positions, not raw hidden Markdown delimiters.

**EDIT-09.** Do not reinterpret Delete as a special whole-line deletion command.

**EDIT-10.** Code blocks must not have list/heading commands applied merely because their text looks like a marker.

**EDIT-11.** IME composition must not be interrupted by custom key handlers or spellcheck decorations.

### 6.3 Formatting and block controls

Preserve:

- Bold: `**text**`.
- Italic: `*text*`.
- Underline: `<u>text</u>`.
- Strikethrough: `~~text~~`.
- Inline code: `` `text` ``.
- Links: `[text](https://…)`.
- Block menu: paragraph, heading, heading task, task, unordered list, ordered list, quote, code block.

**EDIT-12.** Formatting buttons act on the current selection and remain in editing mode.

**EDIT-13.** Toggling an already-wrapped simple selection may unwrap it.

**EDIT-14.** Complex nested inline Markdown may require Source mode. Do not silently flatten it.

**EDIT-15.** Changing block type preserves text and inline formatting where the operation can do so safely.

### 6.4 Folding, outline, and navigation

**EDIT-16.** Branch arrows fold/unfold descendants.

**EDIT-17.** The outline lists headings and navigates to the corresponding source/preview location.

**EDIT-18.** Mode switching preserves the current document location using a source-line anchor, not a raw pixel offset alone.

**EDIT-19.** Search in editing mode searches source text. Search in read mode searches rendered visible text.

**EDIT-20.** Search supports next/previous navigation and a match count. Escape closes it and restores focus.

---

## 7. Tabs, panes, clipboard, zoom, and themes baseline

### 7.1 Tabs and split view

**UI-01.** Multiple tabs are supported. Each tab has independent text, path, save state, history, scroll position, and mode.

**UI-02.** Two-pane mode shows two documents side by side, each occupying half the available workspace.

**UI-03.** The active pane is visually indicated. Keyboard editing and Copy All target the active pane.

**UI-04.** Shift-clicking a tab opens that document in the second pane.

**UI-05.** Returning to one pane keeps the other tab open.

**UI-06.** Each pane has independent read/edit mode, search state, and scroll position.

**UI-07.** Closing a dirty tab requires confirmation. Closing the last tab leaves a usable empty document.

### 7.2 Clipboard

**UI-08.** `Copy All` copies the complete original Markdown of the active tab, excluding only the BOM from clipboard text.

**UI-09.** `Copy` in the file toolbar means Save Copy, not clipboard copy. Keep labels/tooltips unambiguous.

**UI-10.** Clipboard failure must be reported. Do not claim success when the browser denied access.

### 7.3 Zoom

**UI-11.** Document zoom range is 50%–250%.

**UI-12.** Support toolbar buttons, Ctrl+wheel, Ctrl+Plus/Minus, and Ctrl+0 reset.

**UI-13.** Preserve the current document anchor during zoom where practical.

**UI-14.** Zoom changes visual size only. It must not change Markdown, configured margins in physical units, or font settings stored in millimeters/points.

**UI-15.** Touchpad pinch MAY be supported where the WebView exposes a reliable gesture. Do not claim universal pinch support without testing the target hardware.

### 7.4 Existing shortcuts to preserve

| Shortcut | Action |
|---|---|
| Ctrl+N / Ctrl+T | New tab |
| Ctrl+O | Open |
| Ctrl+S | Save |
| Ctrl+Shift+S | Save copy |
| Ctrl+W | Close tab |
| Ctrl+Tab / Ctrl+Shift+Tab | Next / previous tab |
| Ctrl+\ | Toggle two panes |
| Ctrl+F | Find |
| Enter / Shift+Enter in find | Next / previous match |
| Escape in find | Close find |
| Ctrl+Shift+C | Copy all source |
| Ctrl+B / Ctrl+I / Ctrl+U | Bold / italic / underline in edit mode |
| Ctrl+Z / Ctrl+Y | Undo / redo |
| Ctrl+Plus / Ctrl+Minus / Ctrl+0 | Zoom |

New shortcuts must not collide with these or with normal text input.

---

## 8. NEW-COLOR — flexible color customization

### 8.1 Goal

Replace the single light/dark toggle with a proper appearance system while keeping the current dark-blue theme as the default dark preset.

The user must be able to change colors without editing CSS or rebuilding the app.

### 8.2 Settings entry and UI

**COLOR-01.** Add an `Appearance` settings dialog/panel reachable from the toolbar and a command such as `Ctrl+,`.

**COLOR-02.** Provide tabs/sections: `Theme`, `Editor colors`, `Preview colors`, `Accessibility`, `Import/Export`.

**COLOR-03.** Provide a live preview of toolbar, tabs, editor text, selection, heading, link, code, quote, checkbox, spelling underline, and status bar.

**COLOR-04.** Provide `Apply`, `Cancel`, and `Reset to preset`. Cancel must restore the exact previous valid theme.

**COLOR-05.** Changes should preview live but must not persist until Apply, unless an explicit autosave-settings preference is enabled.

**COLOR-06.** Keep the existing quick theme button. It cycles or toggles between the user's chosen light and dark palettes; it must not discard custom colors.

### 8.3 Theme model

Use semantic tokens rather than scattered hardcoded colors.

Required token groups:

```text
app.background
app.surface
app.surfaceAlt
app.text
app.mutedText
app.border
app.focusRing
accent.background
accent.text
accent.hover
selection.background
selection.text
editor.background
editor.text
editor.activeLine
editor.gutter
editor.indentGuide
editor.heading
editor.link
editor.inlineCode
editor.codeBlock
editor.quote
editor.taskDone
checkbox.border
checkbox.checked
spell.error
spell.warning
search.match
search.activeMatch
status.success
status.warning
status.error
preview.background
preview.text
preview.link
preview.code
preview.tableBorder
```

**COLOR-07.** Store separate light and dark palettes. A palette may inherit from a preset and override only selected tokens.

**COLOR-08.** Support color input as hex (`#RRGGBB`, optionally `#RRGGBBAA`) and a native color picker. Normalize to a canonical format.

**COLOR-09.** Support opacity only for tokens where transparency is safe. Text, focus, and spelling indicators must remain readable.

**COLOR-10.** Provide at least these presets:
- Current Leafmark Blue Light.
- Current Leafmark Blue Dark.
- Neutral Light.
- Neutral Dark.
- High Contrast Light.
- High Contrast Dark.

**COLOR-11.** Allow creating, renaming, duplicating, and deleting custom themes. Built-in presets cannot be deleted.

**COLOR-12.** Theme names must be unique within the user's collection. Reject empty names and trim surrounding whitespace.

**COLOR-13.** Theme changes apply to both panes, tabs, dialogs, settings, search, context menus, scrollbars where supported, and native window title theme.

**COLOR-14.** Theme changes must not recreate documents, reset undo history, or lose selections.

**COLOR-15.** CodeMirror colors must be supplied through a theme extension/Compartment or CSS variables that CodeMirror actually consumes. Changing only the outer app background is insufficient.

### 8.4 Accessibility and contrast

**COLOR-16.** Calculate WCAG contrast ratios for normal text, muted text, accent buttons, selection, links, and spelling indicators against their actual backgrounds.

**COLOR-17.** Warn when normal text contrast is below 4.5:1. Warn when large text is below 3:1. Warn when focus/UI indicators are below 3:1.

**COLOR-18.** Warnings must identify the exact token pair and show the measured ratio.

**COLOR-19.** Provide a one-click `Fix contrast` suggestion that adjusts luminance while preserving hue where possible.

**COLOR-20.** Do not silently override a user's explicit color. Show the warning and offer the fix.

**COLOR-21.** Provide a high-contrast preset and respect Windows forced-colors/high-contrast mode where the WebView exposes it.

**COLOR-22.** Never encode meaning by color alone. Errors also need underline style/icon/text; active tabs need a border or weight change.

### 8.5 Persistence, import, export

Use a versioned JSON format. Example:

```json
{
  "schemaVersion": 1,
  "id": "custom-night-blue",
  "name": "Night Blue",
  "kind": "dark",
  "extends": "leafmark-blue-dark",
  "tokens": {
    "app.background": "#101A2C",
    "editor.text": "#E3EBFA",
    "accent.background": "#336DE2",
    "spell.error": "#FF7A90"
  }
}
```

**COLOR-23.** Validate schema version, token names, color syntax, name length, and theme kind before applying.

**COLOR-24.** Unknown tokens are rejected or reported; they must not become arbitrary CSS declarations.

**COLOR-25.** Imported themes cannot contain CSS, JavaScript, URLs, font paths, or executable content.

**COLOR-26.** Export produces a portable `.leaftheme.json` file. Import must work offline.

**COLOR-27.** Store themes in the per-user app settings directory, not beside the document and not inside the Markdown file.

**COLOR-28.** If settings are corrupt, load built-in defaults, preserve the corrupt file as a backup, and show a recoverable error.

**COLOR-29.** Theme changes must be covered by tests proving document bytes and undo history remain unchanged.

---

## 9. NEW-LAYOUT — Word-like text origin and page layout

### 9.1 Interpretation of the request

"Configure where text starts, like in Word" means the user can control the visual origin and geometry of the document text area:

- Left/right/top/bottom margins.
- Content width or page width.
- Horizontal alignment of the content block.
- First-line indentation and paragraph spacing.
- Line height.
- Optional page-like presentation and rulers.

It does **not** mean inserting spaces/tabs into Markdown or converting the file into a proprietary page format.

### 9.2 Layout modes

Provide two modes:

| Mode | Behavior |
|---|---|
| Flow | Continuous document, adjustable maximum width and margins; default for compatibility |
| Page | Word-like page sheets with configurable page size, margins, and page breaks for preview/print |

**LAYOUT-01.** Existing documents open in Flow mode with geometry visually equivalent to the current centered editor unless the user has saved custom settings.

**LAYOUT-02.** Layout settings are global by default, with an optional per-document override stored outside the Markdown file.

**LAYOUT-03.** Per-document overrides are keyed by a stable local document identity/path fingerprint, not by inserting metadata into the file.

**LAYOUT-04.** Layout changes must not alter text, EOLs, indentation characters, or task markers.

### 9.3 Settings UI

**LAYOUT-05.** Add `Document layout` settings with a live sample containing heading, paragraph, list, task, quote, code, and table.

**LAYOUT-06.** Provide numeric inputs and sliders for:
- Left margin.
- Right margin.
- Top margin.
- Bottom margin.
- Content/page width.
- Line height.
- Paragraph spacing before/after.
- First-line indent.
- List indent step.

**LAYOUT-07.** Support units `mm`, `cm`, `in`, `px`, and `pt` where appropriate. Store canonical values in millimeters for physical layout and unitless ratios for line height.

**LAYOUT-08.** Provide presets:
- Compact.
- Comfortable.
- Word-like A4.
- Wide screen.
- Custom.

**LAYOUT-09.** Provide horizontal content alignment: left, center, right within the available workspace. This aligns the content block, not every paragraph's text alignment.

**LAYOUT-10.** Provide paragraph text alignment separately: left, justify, and optionally center/right for preview only. Source editing remains left-to-right for Russian/English.

**LAYOUT-11.** Provide a reset button and a preview of the actual text origin relative to the viewport/page edge.

**LAYOUT-12.** Settings must show when the requested width plus margins exceeds the available pane width. Do not clip text silently.

### 9.4 Geometry rules

**LAYOUT-13.** In Flow mode, compute:

```text
available = paneWidth - scrollbarWidth
contentWidth = min(configuredMaxWidth, available - leftMargin - rightMargin)
originX = workspaceLeft + leftMargin + alignmentOffset
```

If the result is below a readable minimum, reduce visual margins proportionally and show a non-blocking notice. Never create horizontal clipping for ordinary prose.

**LAYOUT-14.** In Page mode, use a page box with configured physical dimensions and margins. Scale the page to fit the pane according to zoom/fit settings.

**LAYOUT-15.** Page presets include A4 portrait, A5 portrait, Letter portrait, and Custom. A4 is 210 × 297 mm; Letter is 8.5 × 11 in.

**LAYOUT-16.** Default Word-like A4 margins may be 25.4 mm on all sides, but the user can change them.

**LAYOUT-17.** Top margin controls where the first line begins. Bottom margin controls page content capacity in Page mode and trailing space in Flow mode.

**LAYOUT-18.** First-line indent affects paragraph rendering only, not list markers or code blocks.

**LAYOUT-19.** List indent step controls visual nesting guides. It must not rewrite source indentation unless the user performs an explicit indent command.

**LAYOUT-20.** Code blocks and tables may scroll horizontally inside their own block when too wide. They must not force the entire document to overflow.

**LAYOUT-21.** Layout must work independently in each split pane. A narrow pane must remain usable.

**LAYOUT-22.** Layout changes preserve the source-line anchor and caret. They must not reset scroll to the top.

### 9.5 Rulers and guides

**LAYOUT-23.** Add optional horizontal and vertical rulers in Page mode, calibrated in the selected unit and zoom.

**LAYOUT-24.** Add optional margin guides and a text-origin marker.

**LAYOUT-25.** Rulers are view-only. Dragging a ruler marker may adjust the corresponding margin if implemented, but must update settings rather than insert characters.

**LAYOUT-26.** Rulers and guides must be hidden in read-only distraction-free mode if the user disables chrome.

**LAYOUT-27.** Ruler labels must remain legible at 50%–250% zoom.

### 9.6 Page breaks and printing

**LAYOUT-28.** Page mode must define deterministic pagination for preview/print. Avoid splitting a heading from its first following paragraph where practical.

**LAYOUT-29.** Do not split table rows or code lines across pages in a way that loses content.

**LAYOUT-30.** Support explicit page breaks only through a documented Markdown-compatible mechanism, such as an optional HTML comment recognized by Leafmark. Do not invent hidden binary page metadata.

**LAYOUT-31.** Printing/export is optional for this release unless separately requested. If implemented, it must use the same layout model as Page preview.

**LAYOUT-32.** If printing is not implemented, label Page mode as visual layout only. Do not imply PDF/export support.

### 9.7 Persistence schema

```json
{
  "schemaVersion": 1,
  "mode": "flow",
  "unit": "mm",
  "flow": {
    "maxWidthMm": 180,
    "leftMm": 12,
    "rightMm": 12,
    "topMm": 10,
    "bottomMm": 20,
    "align": "center"
  },
  "page": {
    "preset": "a4",
    "widthMm": 210,
    "heightMm": 297,
    "leftMm": 25.4,
    "rightMm": 25.4,
    "topMm": 25.4,
    "bottomMm": 25.4
  },
  "typography": {
    "lineHeight": 1.65,
    "paragraphBeforePt": 0,
    "paragraphAfterPt": 6,
    "firstLineIndentMm": 0,
    "listIndentMm": 6
  },
  "showRulers": false,
  "showMarginGuides": false
}
```

**LAYOUT-33.** Validate ranges. Suggested limits: margins 0–100 mm; page dimensions 50–1000 mm; line height 1.0–3.0; paragraph spacing 0–72 pt; list indent 0–30 mm.

**LAYOUT-34.** Reject NaN, infinity, negative dimensions, and malformed units.

**LAYOUT-35.** Migrating from 0.2.0 must produce a valid default layout without asking the user to reconfigure anything.

---

## 10. NEW-SPELL — restore offline spelling checks

### 10.1 Required outcome

The user must see misspelled words underlined while editing, receive useful suggestions, and be able to add words to a personal dictionary. Russian must work offline. English should also work offline.

The feature must be visible and useful in the native Windows app. A browser-native `spellcheck` attribute alone does not satisfy this requirement.

### 10.2 Engine strategy

**SPELL-01.** Use a local dictionary/engine capable of Russian and English morphology. Evaluate a Hunspell-compatible engine or another permissively licensed offline engine with `.aff`/`.dic` support.

**SPELL-02.** Prefer a Rust/native engine exposed through Tauri commands, or a WASM engine running in a worker. The choice must be justified by offline availability, license, bundle size, and performance.

**SPELL-03.** Bundle or locally install the required Russian and English dictionaries with the app. Record exact dictionary source, version, license, and SHA-256 in `dictionaries/README.md`.

**SPELL-04.** Do not depend on Microsoft Office dictionaries being present.

**SPELL-05.** Do not depend on WebView2's optional native spellcheck language pack for the core feature.

**SPELL-06.** Do not send text, selections, filenames, or dictionary queries to a network service.

**SPELL-07.** If the preferred engine is unavailable offline, stop and report the blocker with alternatives. Do not silently ship an English-only checker and call Russian support complete.

**SPELL-08.** Dictionary loading errors must be visible in settings/status. Editing and saving must continue to work when spellcheck is unavailable.

### 10.3 Languages and scope

**SPELL-09.** Support at least `ru-RU` and `en-US`.

**SPELL-10.** Allow language selection: Auto, Russian, English, Off.

**SPELL-11.** Auto mode may use a per-document language setting and lightweight local detection. It must not upload text.

**SPELL-12.** Mixed Russian/English paragraphs should be supported. A word accepted by either enabled dictionary may be considered valid, with a documented policy for ambiguous words.

**SPELL-13.** Provide a per-document language override stored outside the Markdown file.

**SPELL-14.** Spellcheck is enabled by default in editing modes after dictionaries are available. Read mode may show marks optionally, but must remain non-editable except for permitted task toggles.

### 10.4 What to check and what to skip

Check natural-language prose in:

- Paragraphs.
- Headings.
- List item text.
- Task text.
- Quote text.
- Table cell text in preview/source-aware mode.
- Link label text.
- Image alt text where useful.

Do not flag:

- Markdown markers and delimiters.
- Fenced code blocks.
- Inline code.
- HTML tags and comments, except decoded visible task text according to policy.
- URLs, email addresses, file paths, and link destinations.
- Math blocks/expressions if supported.
- Frontmatter keys/values unless explicitly configured.
- Base64 payloads.
- Task markers `[ ]`, `[x]`, and `done` storage syntax.
- Words inside completed encoded comments until their visible decoded text is intentionally checked.

**SPELL-15.** Exclusion ranges must be derived from Markdown structure, not a fragile list of regex substitutions that can miss nested syntax.

**SPELL-16.** A spelling decoration must never cover hidden Markdown delimiters in a way that breaks caret movement or selection.

**SPELL-17.** Source mode checks visible prose but skips syntax ranges. Visual mode checks the visible body text.

**SPELL-18.** Spellcheck must not create tasks, change comments, or modify the document.

### 10.5 Tokenization

**SPELL-19.** Tokenize Unicode words, including Cyrillic, Latin, apostrophes, and hyphens according to language rules.

**SPELL-20.** Handle Russian `ё`/`е` according to an explicit, configurable policy. Default should not mark a valid `е` spelling as wrong solely because a dictionary prefers `ё`.

**SPELL-21.** Ignore pure numbers, punctuation, emoji, and mixed alphanumeric identifiers by default.

**SPELL-22.** Preserve original offsets. Suggestions must replace the exact word range, not surrounding punctuation.

**SPELL-23.** Handle CRLF-normalized editor offsets and map them back to source ranges correctly.

**SPELL-24.** Recheck only affected regions after edits where practical. Debounce full-document work.

### 10.6 Visual indication and interaction

**SPELL-25.** Misspellings use a red wavy underline or another theme token with equivalent non-color affordance.

**SPELL-26.** Hover shows a tooltip with the word and up to 5 suggestions.

**SPELL-27.** Right-click or a keyboard-accessible action opens a context menu with:
- Suggestions.
- Add to personal dictionary.
- Ignore in this document.
- Ignore all in this document.
- Change language.
- Disable spellcheck.

**SPELL-28.** Applying a suggestion is one undoable editor transaction.

**SPELL-29.** Adding a word to the personal dictionary must not edit the document.

**SPELL-30.** Document-level ignores are session/document state and must not be written into Markdown.

**SPELL-31.** Provide a status-bar count such as `Spelling: 3 issues` and a way to jump between issues.

**SPELL-32.** Provide a settings toggle and a toolbar indicator. The user must be able to turn the feature off completely.

**SPELL-33.** Underlines must remain visible in both light and dark custom themes and meet contrast requirements.

**SPELL-34.** Do not place modal dialogs over the editor for every misspelling.

### 10.7 Dictionaries and persistence

**SPELL-35.** Personal dictionary is per-user and shared across documents by default.

**SPELL-36.** Support add/remove word, import/export plain UTF-8 word list, and reset with confirmation.

**SPELL-37.** Deduplicate case-insensitively where appropriate while preserving the user's displayed spelling.

**SPELL-38.** Dictionary files are stored in the app data directory, not in the project folder and not beside each document.

**SPELL-39.** Dictionary updates must be atomic and recoverable after a crash.

**SPELL-40.** Import must reject executable content, extremely large files, and invalid encodings.

**SPELL-41.** Provide a maximum personal dictionary size and a clear error when exceeded.

### 10.8 Performance and lifecycle

**SPELL-42.** Run checking off the UI thread. Typing latency must not depend on a full dictionary scan.

**SPELL-43.** Debounce edits by approximately 250–500 ms; cancel stale results using document revision IDs.

**SPELL-44.** A result from an old document revision must never decorate the new text.

**SPELL-45.** Cache dictionary data and word results with bounded memory.

**SPELL-46.** For large documents, check visible/near-visible regions first and continue incrementally.

**SPELL-47.** Closing a tab cancels its pending work and releases document-specific caches.

**SPELL-48.** Theme/layout changes must not trigger a full dictionary reload.

**SPELL-49.** Spellcheck failure must degrade gracefully to editing without marks, with a visible status message.

### 10.9 Native and portable behavior

**SPELL-50.** Native Windows app: bundled offline engine and dictionaries are required.

**SPELL-51.** Portable HTML: either bundle the same WASM engine/dictionaries within practical size limits or clearly report that custom offline spellcheck is unavailable in that build.

**SPELL-52.** Do not label the portable build as having Russian offline spellcheck if it only enables browser-native spellchecking.

**SPELL-53.** README must state the exact capability of each build.

---

## 11. Settings storage and migration

### 11.1 Storage location

**SET-01.** Use a per-user application data directory, for example `%APPDATA%/Leafmark/` or the Tauri app-data equivalent.

**SET-02.** Do not store settings in the installation folder if it may be read-only.

**SET-03.** Do not store settings inside Markdown documents.

**SET-04.** Separate:
- `settings.json` — general preferences.
- `themes/` — custom themes.
- `dictionaries/` — personal words and optional installed dictionaries.
- `layout-overrides.json` — optional per-document layout overrides.
- `backups/` — corrupt settings backups.

### 11.2 General schema

```json
{
  "schemaVersion": 1,
  "appearance": {
    "mode": "system",
    "lightTheme": "leafmark-blue-light",
    "darkTheme": "leafmark-blue-dark"
  },
  "layout": {
    "defaultProfile": "comfortable"
  },
  "spellcheck": {
    "enabled": true,
    "language": "auto",
    "enabledLanguages": ["ru-RU", "en-US"],
    "showInReadMode": false
  },
  "editor": {
    "autosaveDelayMs": 1000,
    "zoomPercent": 100
  }
}
```

**SET-05.** Validate every field at load and before save.

**SET-06.** Unknown future schema versions must not be overwritten blindly. Offer backup/export and keep the file intact.

**SET-07.** Missing fields receive documented defaults.

**SET-08.** Settings writes are atomic.

**SET-09.** A corrupt settings file is renamed with a timestamp and replaced by defaults only after preserving the original.

**SET-10.** Settings UI must expose Reset All with confirmation. Resetting settings must not delete documents.

**SET-11.** Theme, layout, and spelling settings changes must be observable by all open panes without reopening documents.

**SET-12.** Do not log full document text in settings diagnostics.

---

## 12. Security, privacy, and reliability

**SEC-01.** Normal editing, saving, theme application, layout changes, and spellchecking work without internet.

**SEC-02.** Preview HTML is sanitized with DOMPurify or an equivalent allowlist sanitizer.

**SEC-03.** Do not allow imported themes to inject CSS expressions, scripts, external URLs, or arbitrary selectors.

**SEC-04.** Do not execute HTML found in Markdown.

**SEC-05.** External links open with safe `noopener` behavior and explicit protocol validation.

**SEC-06.** Local images may be displayed according to the existing CSP; do not broaden CSP to allow arbitrary remote content merely for themes.

**SEC-07.** File paths must be handled as paths, not shell command fragments.

**SEC-08.** Registry scripts must quote paths and operate only under HKCU.

**SEC-09.** Dictionary and theme imports must have size limits and schema validation.

**SEC-10.** Spellcheck workers must not receive filesystem write access.

**SEC-11.** Crash recovery must not silently overwrite a document with stale autosave content.

**SEC-12.** Keep the existing conflict detection even if external-change watching is added later.

**SEC-13.** Do not collect telemetry by default.

**SEC-14.** Error messages may include filenames and technical details, but must not dump entire document contents into logs.

---

## 13. Accessibility and localization

**A11Y-01.** Primary UI language remains Russian. Technical identifiers may remain English.

**A11Y-02.** New settings panels must have Russian labels, tooltips, and error messages.

**A11Y-03.** All controls are keyboard reachable with visible focus.

**A11Y-04.** Color pickers have text alternatives and accessible names.

**A11Y-05.** Spelling suggestions are accessible without a mouse.

**A11Y-06.** Dialogs trap focus correctly and restore focus on close.

**A11Y-07.** Do not rely on color alone for dirty state, conflicts, active pane, or spelling errors.

**A11Y-08.** Respect reduced-motion preferences.

**A11Y-09.** Support Windows display scaling and narrow split panes without clipping essential controls.

**A11Y-10.** Screen-reader labels for checkboxes include task text.

**A11Y-11.** Theme contrast warnings are understandable to non-designers.

**A11Y-12.** Rulers and page guides are optional and do not interfere with text selection.

---

## 14. Performance targets

Measure on a representative Windows 11 machine and record hardware/runtime in the test report.

| Operation | Target |
|---|---|
| Typing latency in a 1 MB prose document | p95 under 50 ms excluding OS scheduling spikes |
| Theme apply | under 150 ms for visible UI, no document rebuild |
| Layout apply | under 200 ms for visible pane, no text mutation |
| Spellcheck debounce | 250–500 ms after last edit |
| Visible-region spell results | under 300 ms after debounce on a warm dictionary |
| Open 1 MB Markdown | under 2 s to interactive editor on reference hardware |
| Toggle one checkbox in 10k-line document | no full unrelated reserialization; measurable local change |
| Switch tabs | under 150 ms excluding first preview render |
| Memory | bounded caches; no per-keystroke worker/dictionary recreation |

**PERF-01.** Do not parse the entire document synchronously on every keystroke if profiling shows it violates the target. Introduce incremental parsing or region-limited work.

**PERF-02.** Do not create a new spell worker for every edit.

**PERF-03.** Do not rebuild CodeMirror state for theme/layout changes; use Compartments/extensions.

**PERF-04.** Cancel stale preview/spell results by revision ID.

**PERF-05.** Keep undo history bounded by editor defaults or a documented limit.

---

## 15. Acceptance tests

### 15.1 Existing regression tests

Run and preserve:

```text
cargo test --release
node tests.cjs
node ui-tests.cjs
npm run build
node portable.cjs
```

`ui-tests.cjs` requires installed Microsoft Edge. Native Windows behavior needs additional real-file tests.

### 15.2 File and Markdown acceptance

| ID | Scenario | Expected result |
|---|---|---|
| AT-FILE-01 | Open mixed CRLF/LF document, edit one paragraph | Untouched separators and bytes remain unchanged |
| AT-FILE-02 | Toggle one checkbox | Only affected task lines change |
| AT-FILE-03 | Toggle parent with nested tasks | All descendant tasks update; ancestors recompute |
| AT-FILE-04 | Encode/unencode `- [ ] a --> b` | Exact original line restored |
| AT-FILE-05 | Comment-like text inside code | Not treated as task |
| AT-FILE-06 | External file changes while dirty | Conflict dialog; disk not overwritten |
| AT-FILE-07 | Save copy | New file created; existing file not overwritten silently |
| AT-FILE-08 | Two tabs autosave | Each text goes only to its own path |
| AT-FILE-09 | Cancel open dialog | No orphan tab or lost current document |
| AT-FILE-10 | Startup path with spaces/Cyrillic | Correct document opens |
| AT-FILE-11 | Invalid UTF-8 | Error; original file untouched |
| AT-FILE-12 | BOM document | BOM preserved on save |

### 15.3 Editing acceptance

| ID | Scenario | Expected result |
|---|---|---|
| AT-EDIT-01 | Column 6 → short line → long line | Returns to column 6 |
| AT-EDIT-02 | Enter at start | Current line moves down |
| AT-EDIT-03 | Enter in middle | Line splits at caret |
| AT-EDIT-04 | Delete at end | Joins next line; does not delete it |
| AT-EDIT-05 | Backspace at start | Joins previous line |
| AT-EDIT-06 | Shift+ArrowDown then type | Selection replaced correctly |
| AT-EDIT-07 | Bold selection | `**text**` in source; visual bold in editor |
| AT-EDIT-08 | Undo/redo across formatting and joins | Exact text and caret restored |
| AT-EDIT-09 | Fold branch, Copy All | Hidden text included in clipboard |
| AT-EDIT-10 | Switch read/edit at section 8 | Same section remains visible |
| AT-EDIT-11 | IME composition | No interrupted composition |
| AT-EDIT-12 | Code block containing list markers | No task conversion or list commands |

### 15.4 Color acceptance

| ID | Scenario | Expected result |
|---|---|---|
| AT-COLOR-01 | Change editor background/text | Both panes update live |
| AT-COLOR-02 | Change accent | Buttons, active tab, focus, links update consistently |
| AT-COLOR-03 | Apply custom dark theme | Native title bar and WebView theme match |
| AT-COLOR-04 | Cancel settings | Previous palette restored exactly |
| AT-COLOR-05 | Restart app | Custom theme persists |
| AT-COLOR-06 | Import valid theme | Tokens applied without document changes |
| AT-COLOR-07 | Import malicious/invalid theme | Rejected safely; previous theme retained |
| AT-COLOR-08 | Low-contrast pair | Warning names tokens and ratio |
| AT-COLOR-09 | Fix contrast | Suggested colors improve ratio without changing text |
| AT-COLOR-10 | Theme change with selection/undo | Selection and history preserved |
| AT-COLOR-11 | Corrupt settings file | Backup preserved; defaults load; app remains usable |
| AT-COLOR-12 | High-contrast preset | All essential text and indicators remain distinguishable |

### 15.5 Layout acceptance

| ID | Scenario | Expected result |
|---|---|---|
| AT-LAYOUT-01 | Increase left margin | Text origin moves right; source bytes unchanged |
| AT-LAYOUT-02 | Increase top margin | First line starts lower; caret preserved |
| AT-LAYOUT-03 | Change width | Wrapping updates; no silent clipping |
| AT-LAYOUT-04 | Switch Flow/Page | Layout changes without document rewrite |
| AT-LAYOUT-05 | A4 preset | Correct 210×297 mm geometry and margins |
| AT-LAYOUT-06 | Narrow split pane | Readable fallback; no essential text clipped |
| AT-LAYOUT-07 | Zoom 50%/250% | Rulers and page geometry remain coherent |
| AT-LAYOUT-08 | Restart | Layout profile persists |
| AT-LAYOUT-09 | Per-document override | Only that document uses override |
| AT-LAYOUT-10 | Invalid numeric input | Rejected with useful message |
| AT-LAYOUT-11 | Change layout mid-document | Same source anchor remains visible |
| AT-LAYOUT-12 | Wide table/code | Internal horizontal scroll, not whole-page overflow |

### 15.6 Spelling acceptance

| ID | Scenario | Expected result |
|---|---|---|
| AT-SPELL-01 | Russian misspelled word offline | Underlined; useful suggestions |
| AT-SPELL-02 | English misspelled word offline | Underlined; useful suggestions |
| AT-SPELL-03 | Correct Russian/English words | Not flagged |
| AT-SPELL-04 | Apply suggestion | Exact word replaced; one undo step |
| AT-SPELL-05 | Add personal word | Mark disappears; Markdown unchanged |
| AT-SPELL-06 | Restart | Personal word persists |
| AT-SPELL-07 | Ignore in document | Mark disappears for that document only |
| AT-SPELL-08 | Inline/fenced code | Not spellchecked |
| AT-SPELL-09 | URL/path/email | Not spellchecked |
| AT-SPELL-10 | Markdown delimiters | Not included in error range |
| AT-SPELL-11 | Mixed-language paragraph | Both enabled languages handled |
| AT-SPELL-12 | `ё`/`е` policy | Documented behavior, no systematic false positives |
| AT-SPELL-13 | Fast typing | No stale decorations from old revision |
| AT-SPELL-14 | Close tab during check | Worker result discarded safely |
| AT-SPELL-15 | Missing dictionary | Visible status; editing/saving still work |
| AT-SPELL-16 | Disable spellcheck | Marks removed; no document mutation |
| AT-SPELL-17 | Custom theme | Underline remains visible and accessible |
| AT-SPELL-18 | Network disabled | Core Russian/English checking still works |
| AT-SPELL-19 | Large document | UI remains responsive; visible region prioritized |
| AT-SPELL-20 | Portable build | Capability accurately reported; no false offline claim |

### 15.7 Native Windows acceptance

**AT-NATIVE-01.** Build and launch `Leafmark.exe` on Windows 11 without internet.

**AT-NATIVE-02.** Open a real file with spaces and Cyrillic in the path.

**AT-NATIVE-03.** Save, externally modify, and verify conflict handling with real filesystem bytes.

**AT-NATIVE-04.** Verify Open With registration and removal under HKCU only.

**AT-NATIVE-05.** Verify default `.md` app is unchanged.

**AT-NATIVE-06.** Verify WebView2 theme/title behavior.

**AT-NATIVE-07.** Verify settings survive restart and app-folder move where registration is re-run appropriately.

**AT-NATIVE-08.** Verify release ZIP CRC and extracted-file hashes.

**AT-NATIVE-09.** Launch the extracted exe from a temporary folder and open a sample document.

---

## 16. Implementation plan

### Phase 0 — Baseline protection

1. Run existing tests and record results.
2. Create a backup of the current release ZIP/source.
3. Add shared Markdown fixtures before refactoring parser behavior.
4. Add native file/conflict tests that do not rely only on browser mocks.

Exit condition: baseline behavior is reproducible and documented.

### Phase 1 — Settings foundation

1. Define typed settings schemas.
2. Implement atomic per-user storage and migration.
3. Add settings shell with Apply/Cancel/Reset.
4. Add corruption recovery and tests.

Exit condition: settings persist safely without touching documents.

### Phase 2 — Flexible colors

1. Extract current colors into semantic tokens.
2. Add built-in presets and theme editor.
3. Connect CodeMirror, preview, app chrome, and native title theme.
4. Add contrast checks and import/export.
5. Run color acceptance tests.

Exit condition: custom themes work in both panes and survive restart.

### Phase 3 — Word-like layout

1. Implement Flow geometry settings.
2. Add Page mode, presets, rulers, and guides.
3. Preserve anchors and handle narrow panes.
4. Add per-document overrides outside Markdown.
5. Run layout acceptance tests.

Exit condition: text origin and page geometry are configurable without source mutation.

### Phase 4 — Offline spelling

1. Select and validate engine/dictionaries/licenses.
2. Add worker/native facade and Markdown-aware exclusion ranges.
3. Add decorations, suggestions, personal dictionary, and issue navigation.
4. Add revision cancellation and performance tests.
5. Verify Russian and English with network disabled.

Exit condition: useful offline spelling works in the native app and portable capability is honestly documented.

### Phase 5 — Integration and release

1. Run all regression and acceptance tests.
2. Profile large documents and split panes.
3. Update README, dictionary notices, and this spec's implementation status.
4. Build exe and portable HTML.
5. Create release ZIP from an explicit manifest.
6. Extract ZIP to a clean temporary folder and test the extracted exe.

Exit condition: §17 release checklist is complete.

---

## 17. Release checklist

- [ ] Existing seven Rust tests still pass.
- [ ] Portable model tests pass.
- [ ] UI tests pass in installed Edge.
- [ ] New color/layout/spell tests pass.
- [ ] Native real-file conflict tests pass.
- [ ] Mixed EOL and BOM fixtures pass.
- [ ] `leaf64` round-trip fixtures pass.
- [ ] No document bytes change from theme/layout/spell settings.
- [ ] Russian offline spellcheck verified with network disabled.
- [ ] English offline spellcheck verified with network disabled.
- [ ] Dictionary licenses and hashes documented.
- [ ] Theme import rejects unsafe content.
- [ ] Settings corruption recovery tested.
- [ ] Narrow split-pane layout tested.
- [ ] 50% and 250% zoom tested.
- [ ] Open With registration/removal tested under HKCU.
- [ ] Default Markdown app unchanged.
- [ ] `Leafmark.exe` launches from extracted ZIP.
- [ ] `Leafmark.html` capability differences documented.
- [ ] ZIP CRC and critical file hashes verified.
- [ ] README updated with actual implemented behavior.
- [ ] Known limitations listed honestly.
- [ ] No cloud dependency introduced for normal operation.

---

## 18. Backlog — do not implement implicitly

These are useful future improvements, but they are not part of the mandatory 0.3.0 scope:

| Feature | Reason to defer |
|---|---|
| Session restore | Requires careful dirty-state and conflict recovery design |
| Automatic versioned backups | Requires retention policy and disk-space controls |
| Folder tree / workspace | Larger navigation and filesystem scope |
| Drag-and-drop tab reordering | Useful but not required for current editing goals |
| Search and replace | Separate safety/undo acceptance surface |
| Task filters | Requires view-state semantics across panes |
| PDF export | Requires print pagination and asset handling |
| Full WYSIWYG for every CommonMark construct | Large parser/serializer project |
| Grammar checking | Separate from spelling; may need heavier models |
| Cloud sync | Explicitly outside local-first scope |
| Plugin system | Security and API stability concerns |
| Cross-platform installers | Windows is the current target |

If the user later requests one of these, write a focused addendum rather than silently expanding this release.

---

## 19. Required final report from the implementing AI

After implementation, report:

1. Files changed and why.
2. Which requirements are complete, partial, or blocked.
3. Exact test commands and results.
4. Native Windows tests performed, not just mocked browser tests.
5. Dictionary engine, dictionary versions, licenses, and offline verification.
6. Theme/layout persistence locations.
7. Performance measurements and hardware context.
8. Known limitations and any intentional deviations.
9. Paths to the updated exe, portable HTML, README, and release ZIP.
10. ZIP entry count, CRC result, and extracted-launch result.

Do not say "all done" if Russian offline spellcheck, native conflict handling, or extracted release verification was not actually tested.

---

## 20. Compact implementation prompt

Use this prompt when handing the project to another coding AI:

```text
Implement Leafmark 0.3.0 from Leafmark-AI-Implementation-Spec.md.
Work in the existing Rust/Tauri/TypeScript/CodeMirror project.
Preserve all baseline file, Markdown task, editing, tab, split-pane,
clipboard, zoom, and Open With behavior. Add:
1) a real semantic theme system with editable colors, presets,
   import/export, contrast checks, and persistent light/dark palettes;
2) Word-like Flow/Page layout settings for margins, text origin,
   width, spacing, rulers, and optional per-document overrides,
   without ever inserting layout spaces into Markdown;
3) restored offline Russian and English spellchecking with a local
   engine/dictionaries, Markdown-aware exclusions, suggestions,
   personal words, undoable replacements, and worker-based performance.
Do not use cloud spellchecking. Do not claim browser-native spellcheck
is equivalent to bundled offline Russian support. Add tests for every
new invariant and preserve existing tests. Verify the native exe,
real-file conflicts, offline operation, and extracted release ZIP.
Report blockers honestly instead of silently reducing scope.
```

---

## 21. Source-of-truth notes

- Current behavior was audited from the project files listed in §2.1.
- The baseline release ZIP contained 36 entries and passed CRC validation.
- The baseline Rust test result was 7 passed.
- The three new feature sections are requirements for the next implementation, not claims that they already exist.
- The current dark-blue palette should be preserved as a built-in preset.
- The current centered text layout should remain the compatibility default until the user changes it.
- The current lack of a bundled Russian spellchecker is a known gap that NEW-SPELL must close.

End of specification.
