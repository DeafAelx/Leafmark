# Leafmark 0.3.0 — Product, engineering & acceptance specification for coding agents

```yaml
document_version: "2.0"
language: en
status: proposed target; not an implementation report
baseline_version: 0.2.0
target_version: 0.3.0
platform: Windows 11 x64
stack: Rust + Tauri 2 + TypeScript + CodeMirror 6
project_root: "<folder with Cargo.toml, tauri.conf.json and package.json>"
baseline_zip: Leafmark-preview.zip
baseline_zip_entries: 36
baseline_zip_crc_check: passed
baseline_rust_tests: 7 passed
scope: design and acceptance contract; execute only when separately asked
```

## Start here / карта для ИИ

**Задача:** сохранить совместимость Leafmark 0.2.0 и добавить настраиваемые цвета, удобное размещение текста как в Word и локальную проверку орфографии. Приоритет — `Leafmark.exe` для Windows 11. Русский интерфейс обязателен. Этот файл является ТЗ, а не сообщением о готовности версии 0.3.0.

**Handoff:** supply this file plus the matching `Leafmark-preview.zip` or a working source tree. If the project is missing, request it before claiming a patch or regression test. The document is self-contained as a product contract; it is not a source archive. A terminal with no network can test an existing dependency cache; it cannot conjure missing dictionaries.

| Agent task | Read first | Verify with |
|---|---|---|
| Scope and priorities | §§0–3, 22 | §§16–19, 27 |
| Windows, Markdown integrity | §§4–5, 12 | §§15.2, 15.7, 26 |
| Input, split panes and navigation | §§6–7, 13 | §§15.3, 26 |
| `Оформление` | §§8, 11, 23 | §§15.4, 26 |
| `Поля и абзацы` | §§9, 11, 24 | §§15.5, 26 |
| `Орфография` | §§10–11, 25 | §§15.6, 26 |
| Shared settings, integration | §§11–14, 22–25 | §§26–27 |
| Short starting instruction | §20 | Keep this file attached for details |

[Scope](#s22) · [Baseline](#s2) · [Colors](#s8) · [Text position](#s9) · [Spelling](#s10) · [Tests](#s15) · [AI prompt](#s20) · [Numeric examples](#s24) · [Fixtures](#s26) · [Release](#s27)

**Low-token workflow:** use the section numbers to read only the relevant feature contract and its acceptance tests for one patch. Always include §§0, 4, 12 and 22. Search by stable requirement IDs, not by mutable line numbers. A code agent should return evidence and a small change summary, not quote this specification back to the user.

**Interpretation rule:** the user's last corrections take precedence. In particular: a disabled read-mode checkbox is **absent**, not a grey square; Delete at end removes a newline, never the entire following line. Layout is presentation, not a source reformatter. Spellcheck suggests; it never silently fixes.

<a id="handbook"></a>

<a id="s0"></a>

## 0. Instructions for the implementing AI

You are implementing **Leafmark**, a local Markdown editor and task manager for Windows. Work from the existing project, not from a new blank application. Read the applicable sections before editing code; read the complete contract before a full release.

This is an **implementation specification**, not a request to redesign every part of the app. The existing Markdown format, file safety rules, keyboard editing behavior, tabs, split panes, copy behavior, zoom, and offline operation are compatibility requirements.

### 0.1 Requirement language

- **MUST / MUST NOT**: mandatory acceptance requirement.
- **SHOULD**: strong recommendation; deviations need a documented reason.
- **MAY**: optional.
- **Baseline behavior**: behavior already implemented in 0.2.0; preserve unless this document explicitly changes it.
- **New requirement**: work required for the next version.
- **Backlog**: future work; do not implement merely because it is listed.

In §§1–14 and §§22–27, mandatory means MUST unless a requirement is explicitly advisory or optional. Facts about 0.2.0 are observations, not new work. §§22–27 refine the earlier sections, not extra releases. The execution tiers in §22 separate the user’s direct requests from proposed extensions.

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
| NEW-LAYOUT | Word-like text placement and page layout | Adjustable content origin, margins, width, alignment, line/paragraph spacing, user-toggleable page view and rulers |
| NEW-SPELL | Restore useful spell checking | Visible misspelling marks in editing, offline Russian and English checking, suggestions, dictionaries, and safe exclusions for Markdown syntax |

The current app does **not** have a working bundled Russian spellchecker. Do not describe native WebView2 spellcheck as equivalent to an offline custom dictionary engine.

### 0.4 Working rules

**AI-01.** Inspect the current source and run existing tests before making changes. Record the baseline result.

**AI-02.** Make small, reviewable changes grouped by feature. Do not replace the app with a different editor framework.

**AI-03.** Preserve `Cargo.lock` and `package-lock.json` consistency when dependencies change.

**AI-04.** Add tests for every changed invariant. A visual screenshot alone is not sufficient for file safety, text editing, or persistence.

**AI-05.** Do not claim a feature works because it compiles. Verify it through the relevant acceptance scenarios in §15.

**AI-06.** If an offline spelling engine or dictionary cannot be obtained in the build environment, report the exact blocker. Do not replace the requirement with a cloud API or silently leave spellcheck disabled.

**AI-07.** Keep user documents local. Settings, themes and logs must not store document text. Only words explicitly added by the user may enter the personal dictionary.

**AI-08.** Do not remove old test coverage to make a new implementation pass.

**AI-09.** Update README and this specification when actual behavior changes. Keep implemented behavior separate from planned behavior.

**AI-10.** Do not install system-wide software, change UAC, change the default Markdown app, or modify machine-wide registry keys without explicit user approval.

---

<a id="s1"></a>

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

<a id="s2"></a>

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

### 2.3 Historical baseline evidence (rerun before implementation)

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

<a id="s3"></a>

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

**ARCH-05.** Each tab owns its document text, disk baseline, save state, undo history, view mode, scroll anchor, and spelling exceptions scoped as defined in §10.7 and §25.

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

<a id="s4"></a>

## 4. Document and file compatibility

### 4.1 Encoding and line endings

**FILE-01.** Read and write UTF-8. Preserve an existing UTF-8 BOM. New documents default to UTF-8 without BOM.

**FILE-02.** Preserve CRLF, LF, and mixed line endings outside edited ranges. CodeMirror may internally normalize CRLF to LF, but the EOL metadata layer must reconstruct the original separators.

**FILE-03.** Target for a new line: use the dominant EOL, first encountered on a tie, CRLF for an empty Windows document. Existing 0.2.0 may use the local neighbor instead. Never normalize unaffected lines.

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

**FILE-22.** Provide an explicit opt-in to register Leafmark in per-user Windows Open With entries. Do not change the default app automatically.

**FILE-23.** `Add-OpenWith.cmd` and `Remove-OpenWith.cmd` must operate relative to their own folder and refuse to overwrite a different existing Leafmark registration silently.

**FILE-24.** Provide a manual fallback: Windows Open With → choose another app → browse to `Leafmark.exe`.

**FILE-25.** Opening from Explorer may open a new window. Opening with `Ctrl+O` inside the app creates/focuses a tab in the current window. Document this distinction.

---

<a id="s5"></a>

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

<a id="s6"></a>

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

<a id="s7"></a>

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

**UI-15.** Preserve Ctrl+wheel and trackpad pinch where WebView emits equivalent events. Test hardware-specific gestures when available. Do not claim universal pinch support without testing the target hardware.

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

<a id="s8"></a>

## 8. NEW-COLOR — flexible color customization

### 8.1 Goal

Replace the single light/dark toggle with a proper appearance system while keeping the current dark-blue theme as the default dark preset.

The user must be able to change colors without editing CSS or rebuilding the app.

### 8.2 Settings entry and UI

**COLOR-01.** Add an `Appearance` settings dialog/panel reachable from the toolbar and a command such as `Ctrl+,`.

**COLOR-02.** Provide tabs/sections: `Theme`, `Editor colors`, `Preview colors`, `Accessibility`, `Import/Export`.

**COLOR-03.** Provide a live preview of toolbar, tabs, editor text, selection, heading, link, code, quote, checkbox, spelling underline, and status bar.

**COLOR-04.** Provide `Apply`, `Cancel`, and `Reset to preset`. Cancel must restore the exact previous valid theme.

**COLOR-05.** Preview changes live; persist only on Apply or OK. Do not implicitly enable settings autosave.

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

**COLOR-13.** Theme both panes, tabs, in-app dialogs, settings, search, app-owned context menus, scrollbars where supported, and the native light/dark window theme. OS-owned pickers and title buttons may keep system colors.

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

<a id="s9"></a>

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

**LAYOUT-26.** Rulers and guides must be hidden when disabled. If a distraction-free mode exists, hide chrome as requested there too.

**LAYOUT-27.** Ruler labels must remain legible at 50%–250% zoom.

### 9.6 Page breaks and printing

**LAYOUT-28.** Page mode must define deterministic pagination for preview/print. Avoid splitting a heading from its first following paragraph where practical.

**LAYOUT-29.** Do not split table rows or code lines across pages in a way that loses content.

**LAYOUT-30.** Manual page-break syntax is out of scope. Never interpret an existing ordinary comment as a page break. No new Markdown marker or hidden binary page metadata.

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

<a id="s10"></a>

## 10. NEW-SPELL — restore offline spelling checks

### 10.1 Required outcome

The user must see misspelled words underlined while editing, receive useful suggestions, and be able to add words to a personal dictionary. Russian must work offline. Full 0.3.0 also requires offline English; see §22 for scope.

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

**SPELL-30.** Document-level ignores are document-session state and must not be written into Markdown.

**SPELL-31.** Provide a status-bar count such as `Spelling: 3 issues` and a way to jump between issues.

**SPELL-32.** Provide a settings toggle and a toolbar indicator. The user must be able to turn the feature off completely.

**SPELL-33.** Underlines must remain visible in both light and dark custom themes and meet contrast requirements.

**SPELL-34.** Do not place modal dialogs over the editor for every misspelling.

### 10.7 Dictionaries and persistence

**SPELL-35.** Personal dictionary is per-user and shared across documents by default.

**SPELL-36.** Support add/remove word, import/export plain UTF-8 word list, and reset with confirmation.

**SPELL-37.** Deduplicate case-insensitively where appropriate while preserving the user's displayed spelling.

**SPELL-38.** Mutable personal dictionaries live in per-user app data, never beside the document. Built-in licensed dictionaries ship as immutable application resources or embedded bytes.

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

<a id="s11"></a>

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

<a id="s12"></a>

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

<a id="s13"></a>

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

<a id="s14"></a>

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

<a id="s15"></a>

## 15. Acceptance tests

### 15.1 Existing regression tests

Run and preserve:

```text
call local.cmd
call npm.cmd ci
call npm.cmd run build
node portable.cjs
node tests.cjs
node ui-tests.cjs
cargo test --release --locked
cargo build --release --locked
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

<a id="s16"></a>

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

<a id="s17"></a>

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

<a id="s18"></a>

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

<a id="s19"></a>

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

<a id="s20"></a>

## 20. Compact implementation prompt

Use this prompt when handing the project to another coding AI:

```text
Implement Leafmark 0.3.0 from Leafmark-0.3.0-AI-Spec.md. Keep UI and progress reports in Russian.
Work in the existing Rust/Tauri/TypeScript/CodeMirror project. Read §22 first.
For one feature, load the sections in the reading map plus their tests.
For a full release, read the complete contract. Do not conflate proposals with existing behavior.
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

<a id="s21"></a>

## 21. Source-of-truth notes

- Baseline: project snapshot documented in §2.1; implementation must recheck actual source and tests on the target machine.
- The baseline release ZIP contained 36 entries and passed CRC validation.
- The baseline Rust test result was 7 passed.
- The three new feature sections are requirements for the next implementation, not claims that they already exist.
- The current dark-blue palette should be preserved as a built-in preset.
- The current text layout should remain the compatibility default until the user changes it. Measure actual geometry, not just its CSS intention.
- The current lack of a bundled Russian spellchecker is a known gap that NEW-SPELL must close.

---

<a id="s22"></a>

## 22. Decision register, scope and settings workflow

### 22.1 What was requested vs. what is recommended

The direct user requests are reproduced here to protect intent. The engineering details are explicit defaults for the next developer, **not claims that the user dictated every number, vendor or shortcut**.

| ID | User wording | Minimum useful outcome | A false positive that fails acceptance |
|---|---|---|---|
| REQ-C | «Более гибкая смена цветов» | Pick and persist independent UI, text, background, selection, accent, editor and reading colors; preview, undo draft and reset | Just replacing navy with another hardcoded palette |
| REQ-L | «Настроить, откуда начинается текст, как в Word» | Visible top and side insets, first-line indent, width, left/center/right placement, working in edit and read views | Adding spaces at the start of every source line, changing only zoom, or moving only the preview |
| REQ-S | «Верни проверку орфографических ошибок» | Offline Russian underlines, actionable suggestions, manual replacement, dictionary/ignore, and disable | Adding an unchecked box to settings, enabling a browser attribute, or silently depending on an online service |

Implementation tiers:

- **P0 / safety and compatibility:** §§4–7, no lost text, no writes caused by presentation, no network spelling, no cross-tab corruption, no broken undo. Required in any shipped increment. If blocked, preserve the old build.
- **P1 / direct requests:** the minimum outcomes above; quick user-facing milestone, not a claim of full 0.3.0 conformance. Russian is the release blocker for the spelling milestone. `Flow` is the primary way to solve text positioning. No artificial dependency between these three milestones.
- **P2 / full proposed 0.3.0:** remaining MUSTs including custom palette import/export, contrast assistance, page preview and rulers, local English, local per-document overrides, broad QA. These are detailed implementation proposals beyond the literal requests. If the user funds only P1, report P2 as deferred. Do not silently expand P1 to a Word clone.
- **Optional / later:** printing and PDF export, grammar rewriting, manual page breaks, template formats, cloud services and §18. Do not implement these as prerequisites. Page **preview** is not PDF export. No new Markdown dialect for styling or layout.

The target contract overrides accidental behavior in 0.2.0. Where the current app is less capable than a MUST, classify it as a gap, not an already-passing test. Do not blame existing files for a migration bug. Questions are needed for destructive format changes, changes of trust/privacy assumptions, paid services or new system-level installation; not for the safe defaults below.

### 22.2 Visible entry points and Russian copy

Settings must be discoverable from the main toolbar even at minimum window width. `⚙ Настройки`, accessible name `Настройки`, opens the last visited section; `Ctrl+,` does the same. Keep the theme quick-toggle separate; do not make its behavior ambiguous. If buttons wrap, put infrequent actions in `Ещё`, reachable by keyboard, rather than shrinking the editor to zero height.

```text
Настройки                                      [×]
 Оформление       | Тема: [Как в Windows ▾]   [Образец]
 Поля и абзацы    | Область: [Для всех документов ▾]
 Орфография       | …controls for the active section…
                  | Подсказка / валидация / предпросмотр
 [Сбросить раздел]          [Отмена] [Применить] [ОК]
```

- Global appearance has no accidental document selector. Geometry and spelling language may show `Для всех документов` / `Только для «<имя>»`; show the target explicitly. The active document is captured at open; background focus changes cannot redirect Apply. If that tab closes, prevent stale document writes and offer to discard or convert to a global draft **only** on confirmation.
- A modal may scroll internally. Use a two-column desktop layout, a one-column layout at narrow sizes and 200% system scaling. Keep action buttons reachable, labels visible, and focus inside the settings window. Show validation inline, announce the first error, focus it on attempted Apply. An invalid transient value (for example `1,`) must neither reset the field nor overwrite valid settings.
- `Применить` validates and commits, remains open, and becomes the new cancel baseline. `ОК` commits and closes. `Отмена`/Escape/× discards uncommitted values and restores the last committed visual state, including native title theme, anchors and focus. `Сбросить раздел` affects only this section's draft. `Сбросить всё` requires confirmation and **never** deletes personal words, source files or backup copies. Personal dictionary management is a separate, explicitly saved operation; indicate it in the UI.
- Immediate toolbar commands outside the settings dialog (theme toggle, zoom, check on/off) are intentional settings commits; disable conflicting commands while editing an unapplied draft. No preferences in undo history. `Ctrl+Z` in a settings text field affects that field, not the hidden document. `Ctrl+S` in the settings modal must not save the document behind it.
- Example errors: `Укажите число от 0 до 100 мм`, `Поля не оставляют места для текста`, `Цвет должен быть в формате #RRGGBB`, `Настройки не сохранены. Ваши документы не изменены`, `Словарь русского языка недоступен. Повторить загрузку`. User text and file names are plain text, never HTML.

### 22.3 Transactions, migration and scope resolution

Maintain separate `committed`, `draft`, `effective` and `lastKnownGood` state. `effective` is derived and never a second source of truth. Theme and layout previews may affect both visible panes. Dictionary downloads, imports and irreversible actions are not triggered by previews. Previewing spelling settings should use a local sample or isolated temporary state and no mutations of live dictionary files.

1. Read the app-data settings manifest. On first upgrade only, import `leaf-theme` (`light`/`dark`) and `leaf-zoom` (50–250, finite). Preserve a user's previous explicit choice; absent/corrupt entries fall back to system theme and 100%. Existing 0.2.0 may have saved a resolved system choice; never pretend to recover an unrecorded intention. Persist a migration marker only after a successful write. Do not keep rewriting the new store from legacy keys.
2. Resolve `built-in default → selected user profile → per-document override → uncommitted preview → transient constraints`. Constraints include forced colors, current pane dimensions and fit zoom. These must not rewrite user preferences. A saved per-document override inherits fields it does not set. `Как у всех документов` removes only that override.
3. Keep a monotonic `settingsRevision` and a separate `documentRevision`. A local display change never increments the latter. Allow OS theme changes to update `system` mode while a modal is open; Cancel must restore the committed choice resolved **against the current OS state**.
4. Serialize writes. Validate type, finite numeric values, range, theme references and collisions. For multiple files, stage related data first and publish the new manifest last; a crash must resolve to a coherent old or new generation. Do not report success until persistence succeeds. If disk is full, preserve the previous state and retain the visible draft for retry. Delete obsolete data only after successful commit. Keep corrupt originals separate; do not loop on the same broken file each launch.
5. Multiple windows may exist because of Explorer. Re-read the persisted revision before committing. Merge disjoint changed keys; on conflicting edits show `Настройки изменены в другом окне` with reload/review choices. Do not silently reset a second window's palette, overrides or personal words.
6. Native: resolve app-data paths with Tauri; do not hardcode a Windows user. Browser: use a versioned local store subject to actual `file://` permissions. If storage is denied or quota is exhausted, keep a session-only draft and display `Настройки действуют до закрытия`. Never claim persistence until tested. Without a stable browser file identity, use session-only overrides; two different `notes.md` files must not share state.
7. An untitled tab uses a session ID. First save can bind its explicit overrides to the saved path. Save Copy does not transfer persistent overrides to another path by default. If the copy becomes the active path, keep its immediate view stable for this session; ask before persisting overrides there. Renames outside the app do not cause filename-only matching. No layout fingerprints, personal vocabulary or recent file paths in theme exports.

### 22.4 Suggested service boundary, independent of chosen engine

```ts
type Version = number;
type WindowTab = { windowId: string; tabId: string; instance: string };
type RevisionKey = WindowTab & {
  docRev: Version; languageRev: Version; dictionaryRev: Version; policyRev: Version;
};
type Span = { from: number; to: number }; // [from,to), UTF-16 code units, LF snapshot
type Anchor = { line: number; offset: number; viewportY: number };
type SavePreferences = { baseRevision: number; changes: Record<string, unknown> };
type Issue = Span & { id: string; word: string; lang: 'ru-RU' | 'en-US' };
type ScanJob = { key: RevisionKey; chunk: string; segments: Array<Span & {text: string}> };
type ScanReply = { key: RevisionKey; chunk: string; issues: Issue[]; final: boolean };
type Correction = { key: RevisionKey; issueId: string; replacement: string };
```

`instance` changes even if a tab ID is reused. A shared worker or native pool may batch jobs but may not store per-tab mutable flags in global variables. Keep request sizes bounded. Suggested command names: `get_preferences`, `commit_preferences`, `spell_status`, `check_segments`, `suggest_word`, `update_personal_words`. These are **new** contracts, not commands already exported. Use narrow Tauri commands, not an unrestricted path/shell interface. Expected errors are typed: `invalidInput`, `stale`, `unavailable`, `conflict`, `quota`, `permissionDenied`, `io`. An abandoned computation is not a modal error.

<a id="s23"></a>

## 23. Color implementation details and deterministic examples

### 23.1 Preserve the current palette as a baseline

Use this exact 0.2.0 source mapping when migrating. Canonicalize short `#fff` to `#FFFFFF`. Distinct roles may initially share a value; changing one explicit override must not accidentally rewrite another. `--font` is not a color.

| Existing CSS | Primary semantic token | Light | Dark |
|---|---|---|---|
| `--bg` | `app.background` | `#FFFFFF` | `#101A2C` |
| `--panel` | `app.surface` | `#F2F6FC` | `#16243B` |
| `--ink` | `app.text` | `#1D2C47` | `#E3EBFA` |
| `--mut` | `app.mutedText` | `#62728B` | `#9EB1CC` |
| `--line` | `app.border` | `#DAE3F1` | `#2B3F5D` |
| `--accent` | link/focus seed | `#245ACA` | `#93BFFF` |
| `--hi` | `app.surfaceAlt` | `#E4EDFF` | `#233B61` |
| `--btn` | `accent.background` | `#255ED7` | `#336DE2` |
| `--sel` | `selection.background` | `#B7D3FF` | `#325785` |

- Audit `style.css`, CodeMirror's generated theme, DOMPurify output classes, inline CSS in both adapters, browser selection, tooltips, modal backgrounds, active pane line, status badges, checkbox `accent-color`, hover and focus. Existing literals such as search yellow, delete red and checkbox blue need semantic owners. CSS variables alone are not sufficient until computed styles on actual elements change.
- Suggested roles beyond §8: `editor.caret`, `editor.heading1`…`editor.heading6`, `editor.bold`, `editor.italic`, `editor.marker`, `editor.codeText`, `preview.heading`, `preview.quote`, `preview.taskDone`, `status.background`, `pane.divider`, `layout.paper`, `layout.canvas`, `layout.ruler`, `layout.guide`, `layout.origin`, `spell.active`, `search.activeText`. Each exposed control must map to a real use. Empty optional overrides inherit the parent role. Colors are not document-level `<span style>` markup.
- Provide `Интерфейс`, `Редактор`, `Чтение`, `Выделение и поиск`, `Списки и задачи`, `Орфография`, `Страница`, `Контраст`. A linked preview switch (`Как в редакторе`) inherits only unoverridden preview tokens. Unlinking copies the current resolved values. Provide per-token reset, group reset and full preset reset. Never delete a saved custom theme when resetting a draft.
- Store custom theme names in NFC, trim and limit to 1–64 visible characters; deduplicate case-insensitively, preserving display case. If import collides, offer `Сохранить под другим именем` or explicit replace of a **custom** theme. A selected theme cannot be deleted without choosing its replacement. IDs are opaque slugs, not filesystem paths. Restrict inheritance to built-ins of the same kind; reject dangling, recursive and cross-kind references.

### 23.2 Color resolution, validation and contrast

1. Start with a complete built-in role table and explicit user overrides. Resolve linked defaults in dependency order. Accents affect inherited indicators, not hand-picked overrides. Pair foreground and background values explicitly. Set `color-scheme` and request the matching supported light/dark title bar via the existing Tauri window API.
2. After trimming, accept one `#` followed by six ASCII hex digits. If alpha is offered, allow eight digits only on allowlisted overlays (e.g. active line or search background). Normalize uppercase. Reject control characters, `url()`, `var()`, function strings, numbers masquerading as colors, and keys outside the schema. Parse data only, never import arbitrary CSS. Proposed limit: 64 KiB per theme JSON. Reject oversized files before attempting an unbounded parse. Never include paths or vocabulary in a theme.
3. For foreground/background contrast use resolved displayed colors. Composite transparency against the actual surface before measuring. Convert each final 8-bit sRGB channel to `c=channel/255`, then `linear=c/12.92` if `c<=0.04045`, else `((c+0.055)/1.055)^2.4`. `L=0.2126R+0.7152G+0.0722B`. Ratio `(max(L1,L2)+0.05)/(min(L1,L2)+0.05)`. Compare **unrounded** values. If an indicator crosses different surfaces, validate the worst pair.
4. Reference pairs: `#000000` vs `#FFFFFF` = 21:1; identical colors = 1:1; `#777777` on white ≈ 4.478:1 fails 4.5 even when the rounded display reads 4.5. `#767676` on white ≈ 4.542:1 passes. Use 4.5 for ordinary text unless the rendered size really qualifies as large. Do not rely on a nominal font size when zoom changes legibility.
5. `Исправить контраст` proposes a bounded luminance change to one token, shows old/new swatches and resulting ratios, and requires acceptance. If a single color cannot satisfy all backgrounds, offer role-specific choices or high contrast. Do not modify the user's committed colors automatically. Escape from the color picker closes the picker before dismissing the entire settings dialog.
6. Test active/inactive windows, selected misspellings, dark mode with a light paper, dark toolbar with a custom accent, read-only tasks, conflict dialog and disabled controls. A disappearing selection or invisible caret is a failure even if a standalone swatch passes. In forced colors, prefer system roles and text/shape indicators. Leaving forced colors restores the actual stored selection.

### 23.3 Acceptance path a non-developer can reproduce

Open two files, select Russian text on the left, put the other pane in reading mode, then open `Настройки → Оформление`. Duplicate `Синяя тёмная` as `Для конспектов`. Change only paper, text and link color; inspect selected text, heading, code, quote, checkbox and misspelling examples. Cancel: no file, palette, history or focus changes. Repeat and Apply. Switch light → dark → restart. The named palette returns with exactly those overrides. Export; import in a clean profile; compare effective colors and names. No source or personal state should accompany the export.

<a id="s24"></a>

## 24. Geometry contract: where text starts

### 24.1 Distinguish controls that appear similar

| Russian label | Meaning | Does not change |
|---|---|---|
| `Режим: Поток / Страница` | Continuous column vs. page-shaped content | File type, manual breaks |
| `Поля: слева / справа / сверху / снизу` | Empty space inside the available pane or page | Actual spaces, tabs, list nesting |
| `Ширина текста` | Maximum width of the continuous text column | Font size |
| `Расположение области текста` | Position of the whole column inside unused room | In-paragraph alignment |
| `Выравнивание абзаца` | How prose fills its content box | Position of page or editor gutter |
| `Первая строка` | Horizontal displacement of the paragraph's first visual line only | Other wrapped lines, blank lines |
| `Межстрочный интервал` | Unitless line box height multiplier | Number of Markdown newlines |
| `Интервал до / после` | Paragraph block spacing | Blank-line count |
| `Шаг вложенности` | Rendered list and guide spacing per level | Stored Markdown indent tokens |
| `Линейка`, `Границы полей`, `Начало текста` | Non-interactive reference overlays by default | Cursor, selection, clipboard |
| `Как в 0.2` | Restore compatibility geometry | Other settings sections |

**Key workflow:** open `Настройки → Поля и абзацы`, choose `Слева`, enter left and top distances and immediately see a sample caret at the new origin. No need to understand page sizes. Display actual applied values and distinguish maximum width from actual width. Explain `По центру` may leave additional space. Show whether a document override is active.

```text
Flow pane at scrollTop = 0
+-------------------- available workspace --------------------+
|                      top margin                             |
| gutter | left | slack |<------ text width ------>| slack | R |
|        |      |       |     Первый абзац…        |       |   |
|        |      |       |продолжение той же строки |       |   |
|        |      |       |     Второй абзац…        |       |   |
+-------------------------------------------------------------+
R = right margin. Gutter is reserved separately. First-line
indent is inside the text box and is not another page margin.
```

### 24.2 Canonical quantities and reference algorithm

All examples use CSS pixels at 100% app zoom unless noted. Logical page sizes do not guarantee a physical match to an uncalibrated screen. Use `px = mm * 96/25.4`, `mm = cm * 10`, `mm = inches * 25.4`, `px = pt * 96/72`. Windows DPI scaling and `devicePixelRatio` are not extra multipliers for CSS layout. Use device pixels only when rasterizing a canvas ruler. Keep full precision internally and display two or three decimals. Unit switching without editing must not accumulate drift. Accept `1,25` and `1.25` in Russian UI, reject ambiguous thousands separators, non-finite values and unrecognized units. Persist typed numbers, not locale strings.

**Flow:** pane = one panel, not the whole window. Measure after toolbar, search, outline, split divider and optional rulers have taken their space. `clientWidth` already excludes classic scrollbars; never subtract them twice. Gutter = fold strip + active line-number strip and gap, measured once, or 0. For equal visual/read placement reserve the same leading strip when feasible. Heading/task indentation is downstream of the base origin.

```text
W = max(0, paneClientWidth - gutter - reservedTrailingUI)
minText = min(W, 160)                              # suggested minimum, CSS px
L, R, T, B = nonnegative converted margins
k = 1 if L+R == 0 else min(1, max(0, W-minText)/(L+R))
Le = L*k; Re = R*k
usable = max(0, W-Le-Re)
width = min(usable, max(minText, maxWidthPx))     # fill uses usable
slack = max(0, usable-width)
alpha = 0 for left; 0.5 for center; 1 for right
x0 = workspaceLeft + gutter + Le + alpha*slack
y0 = workspaceTop + T - scrollTop
p0 = x0 + effectiveFirstLineIndent                # first prose line only
```

`workspaceLeft` excludes outer chrome but not the explicitly listed gutter. `y0` is the top of the content box, not a font baseline. `paragraphBefore` and line metrics may offset glyphs. `B` is trailing space once at document end; keep optional scroll-past-end separate. Text, selection layer, search and spelling marks, caret, composition rectangle, checkbox hits and wrapping must share geometry. In Flow keep insets independent of text zoom; scale text and line box once. Never apply both CSS zoom and font-size multiplication. Reserve a sensible minimum text region if an indent is too large. If `k<1`, report effective insets without changing the stored ones. Never create a ResizeObserver loop. Recompute both panes when outline or split changes.

Numerical tests: origin `(0,0)`, zero gutter, paragraph spacing 0, no scroll:

| Inputs | Expected CSS geometry |
|---|---|
| W=1200, L=80, R=40, T=32, maxWidth=800, align=left | width=800, x0=80, y0=32 |
| Same, center | slack=280, x0=220 |
| Same, right | x0=360, right edge=1160 |
| Same, left, first-line indent=12.5 mm | first x≈127.244; continuation x=80 |
| W=240, L=90, R=70, maxWidth=800 | k=0.5, effective 45/35, width=160; saved 90/70 intact |
| W=140, L=R=80, maxWidth=800 | k=0, width=140; non-blocking notice |
| Fit again at W=1200 | Original margins restored, not narrow-pane fallback values |

Tolerance ±1 CSS px for text box edges and ruler guides at fixed font, ±2 px for a restored anchor after fonts settle. If near EOF clamp to the last valid scroll while keeping the reference visible. Test hidden panes, long unbroken strings, emoji and high zoom. Never persist a zero-width measurement from a hidden panel.

### 24.3 Profiles and validation

These are suggested starting values. The illustrative JSON in §9.7 is a custom example, not the upgrade default. Retain legacy side padding and per-pane behavior until an explicit profile is applied. The `comfortable` ID in §11.2 is for a fresh install; use a dedicated `legacy-02` ID for migrations if geometry differs.

| Profile | Mode / size | Left, right, top, bottom | Width / placement | Typography |
|---|---|---|---|---|
| Как в 0.2 | Flow | Measure original CSS with gutter and preview | ≈790 CSS px column, centered | 16 px, 1.65, no first indent |
| Компактный | Flow | 6, 6, 5, 5 mm | fill, left | 1.35, after 3 pt, first 0 |
| Удобный | Flow | 12, 12, 10, 20 mm | 180 mm, center | 1.65, after 6 pt, first 0 |
| Широкий | Flow | 10, 10, 8, 8 mm | fill, left | 1.5, after 4 pt, first 0 |
| Как в Word | A4 portrait | 25.4 mm each | page centered | 1.5, after 6 pt, first 12.5 mm |
| Свой | Either | User values | User values | No rewrite on selecting another unit |

A5 `148 × 210 mm`, A4 `210 × 297 mm`, Letter `215.9 × 279.4 mm`. Portrait and custom dimensions required for full scope. Landscape by swapping width/height optional. Suggested limits: first-line indent 0–50 mm, maximum Flow width 40–1000 mm or explicit `fill`, physical page inner dimensions at least 20 mm in both directions. Validate combinations after conversion. If margins consume page width/height, reject Apply and show the conflicting fields. If a valid page simply does not fit the screen, scale **the view**, not the model.

### 24.4 Page and paragraph semantics

- Let `S` equal selected page zoom as a fraction for actual-size mode. For `По ширине`, derive `S = availableCanvasWidth / pageWidthPx` after page surrounds. Show effective percentage; keep stored text zoom intact. If fit would be unreadable, offer Flow or allow scrolling the page canvas. A4 at 100% with 25.4 mm insets has width ≈793.701 px, height ≈1122.520 px, each inset 96 px, content ≈601.701 × 930.520 px. At half scale, divide all displayed page distances by two exactly once.
- Source remains continuous and left aligned; apply base column and margins but no first-line indent, prose justification or synthetic page breaks. Visual editing remains continuous with the same text width and optional guides. Full page sheets and pagination belong to the **reading preview**, not replicated editable boxes. Make this distinction visible. No duplicate accessible text or extra cursors.
- A paragraph starts at a Markdown paragraph block, not every soft wrap or physical line. First-line indentation applies once. Respect explicit hard breaks without restarting indent. Do not indent code, task markers, headings, table rows, blank lines or quotes as ordinary paragraphs. Proposed space between adjacent paragraphs = `after(previous) + before(next)`; no extra `before` at top of page. Retain blank lines in the editor. Never manufacture Markdown bytes for spacing.
- List indents follow tree depth × step inside the column. Use hanging indents to align continuation lines with text. For deep lists compress guides or scroll that block, never truncate hierarchy. Keep Tab/Shift+Tab as explicit source changes. Ruler zero is the page/column reference edge. Margins, first-line markers and caret positions have distinct labels. Dragging optional; keyboard input required.
- Measure pagination after fonts and available images settle. Lay out at fixed logical width, then scale. Place blocks in source order. Keep a heading with the first two following lines when practical. Move a fitting row/short code block intact; if a block exceeds one page, split at visual lines with a continuation label, never drop, duplicate or loop on items. Links, checkboxes and outline target original source ranges. Page count must not change for color-only edits.
- Before reflow capture one source-line/UTF-16 offset and its viewport distance per pane. Apply CSS variables and CodeMirror configuration, request measurement, restore after layout, then compensate late font changes only if the user has not scrolled. Sliders must not steal editor state, mark dirty, move the goal column or add history. No cross-pane jumps.

<a id="s25"></a>

## 25. Spelling: interoperable offline behavior

### 25.1 Explicit UX contract

A useful return of spellcheck means a Russian writer can type after extracting the native ZIP, with networking disabled, and fix `превет` using a suggestion such as `привет`. Grammar, punctuation rewriting, style grading and AI completion are not requested. Never auto-replace on space, Enter, paste, open, save, tab switch or exit.

- Toolbar/settings: `Орфография`, `Проверять при вводе`, `Язык: Авто / Русский / Английский / Выкл.`, `Проверять в режиме чтения`, `Учитывать ё`, `Личный словарь`, `Для текущего документа`. Show availability (`Русский · локально`, `Словарь не загружен`) separately from the enable switch. `Проверено` is not equivalent to `Не проверялось`.
- Status states: `Выключено`, `Загрузка словаря…`, `Проверка…`, `Ошибок не найдено`, `Орфография: N`, `Проверена часть текста`, `Словарь недоступен`. Do not show zero as final while unscanned regions remain. Count occurrences, not unique words. Include folded matches in total; explain skipped regions. Click a count to move to next issue, reveal necessary ancestors and leave unrelated folds unchanged.
- Proposed shortcuts: F7/Shift+F7 next/previous; Shift+F10 or Menu key opens suggestions; arrows select, Enter accepts, Escape dismisses and restores caret. Intercept a binding only when relevant. At end wrap once with `С начала документа`. In read mode allow explanations only; offer `Перейти к редактированию` before a correction, never mutate via preview DOM. Respect existing checkbox permission.
- Context menu: up to five distinct suggestions, `Нет вариантов`, `Пропустить один раз`, `Пропустить все в документе`, `Добавить в словарь`, `Язык`, `Отключить проверку`. Preserve Cut/Copy/Paste outside this menu. Right-click must not mark a task or replace a multiword selection. Avoid two competing browser/app menus or duplicate underlines. Control CodeMirror content `spellcheck` explicitly when the dedicated engine is active.
- Ignore once = one anchored occurrence while that token is unchanged; map across unrelated edits, expire on word edits or tab close. Ignore all = normalized key + language for this document session, including later equal words; not shared with another tab. Add to dictionary = explicit, durable, per-user choice. Remove via manager and re-evaluate matches in all open documents. None makes the document dirty.

### 25.2 Engine, data and lifecycle

1. Pin engine and dictionaries independently. Prove Russian affix and encoding support, not just `.dic` file reads. Evaluate inflections, suggestions, startup, memory, license conditions, Windows x64 compatibility and redistribution. Keep source URL, version/revision, retrieval date, encoding, changes, authors, hash, license text and notices for **each** dependency. Do not invent hashes or assume engine license covers linguistic data. If files are unavailable, report blocker and local import plan; not a pass for bundled build.
2. Resolve immutable assets independently of current working directory: embed at compile time or package a documented `resources/dictionaries/` next to the executable and locate it reliably for portable Windows deployment. Test from a new read-only installation path with non-ASCII characters and from Explorer. User dictionaries go elsewhere. Do not require elevation or silently install OS language packs.
3. Suggested state machine: `disabled → loading → ready → scanning → ready`; `partial` for one failed language, `unavailable` if none loads, retry from settings. Disabled cancels work, clears issues and removes timers. A damaged English dictionary must not disable working Russian. No repeated notification loops. Never report Auto working for two languages when only one is loaded.
4. Queue visible ranges for both panes immediately after debounce. Then adjacent blocks, remainder of active document, inactive visible document, background tabs if within budget. Do not starve the right pane. Recheck when syntax context changes (e.g. an unclosed code fence), not just edited characters. Use one-token boundary overlap and assign ownership by token start; no duplicate diagnostics at boundaries. Defer composing text until `compositionend`. An open suggestion popup must invalidate if word, tab, dictionary or language changes.
5. Suggested budgets: 300 ms debounce, 8–32 KiB prose chunks split at safe boundaries, up to two active checks per window, bounded per-language cache of 20k entries, suggestions on demand. Bound worker replies and reject unknown job IDs. Profile rather than hardcoding hardware-dependent concurrency. Never block UI while opening or unloading a dictionary.
6. Personal word import: UTF-8 with optional BOM, LF or CRLF, one word per line, trim outer whitespace, reject control characters, path fragments, multi-word sentences and invalid Unicode, skip blank lines, NFC normalize, deduplicate. Suggested limits: 2 MiB, 50,000 unique entries, 128 Unicode scalars per word. Reject invalid input before changing the previous dictionary. Preview added, duplicate and rejected counts. Confirmation commits one atomic dictionary transaction. Export deterministically without source context or paths. Document language handling for homographs.

### 25.3 Source ranges and replacement safety

`CodeMirror doc offsets = UTF-16 code units of a BOM-free LF-normalized snapshot`. Rust string slicing and `pulldown-cmark` offsets use UTF-8 **bytes**. Neither equals visible columns, scalar indexes, grapheme counts, CSS pixels or CRLF offsets. Document this next to both sides of the IPC boundary. Every range is half-open `[from,to)`. Use tested conversion tables per snapshot or send **only** eligible lookup tokens with opaque IDs echoed back. Never apply a Rust byte offset directly in CodeMirror. Never compute corrections by finding the first matching substring.

```text
Snapshot used for scanning: "😀 Превет!\nA"
UTF-16: emoji [0,2), space [2,3), Превет [3,9), ! [9,10), LF [10,11), A [11,12)
UTF-8 byte range for Превет in the same snapshot: [5,17)
Expected replacement: [3,9) → Привет. Keep emoji, space, punctuation and line separator.
Disk BOM/EOL are reconstructed separately, not part of this issue range.
```

- Extract prose spans from a Markdown syntax tree plus Leafmark's validated task mapping. `@codemirror/lang-markdown` in dependencies does not prove an active syntax tree. If incomplete, defer uncertain checks. Treat links, HTML, escaped delimiters, frontmatter and nested fences structurally. If a visible word crosses hidden markup, do not replace a non-contiguous span blindly. Skip automatic replacement or require Source mode with an explanation. Untrusted filenames, link labels and dictionary entries cannot inject HTML into popups.
- A plain `<!-- - [ ] Превет done -->` has checkable body text only if the codec can map the exact literal body; preserve wrapper, indentation and suffix. Default skip `leaf64` in all modes. Never scan encoded payloads, rewrite them silently or alter task state while correcting ordinary text. A `done` word **inside prose** is not a storage suffix. Do not expose ordinary comments to heuristic reclassification.
- Normalize lookup keys (Unicode NFC with appropriate case handling) but not document text. In Auto use local script and dictionary data. Default skip single letters, numeric IDs, `snake_case`, obvious code symbols, `camelCase`, mixed-script identifiers and ALL-CAPS acronyms. Check normal hyphenated words whole first, then components if policy permits. Keep apostrophes internal. `книга`, `книгами`, `проект`, `ёлка` must not all need personal entries. Tolerant `е/ё` must not rewrite spelling or blanket-accept unrelated unknown words.
- Immediately before applying a correction: resolve original tab and instance, require it active and editable, check all revision keys, verify current slice === issue.word, require range still eligible and not composing, reject control/newline characters in replacement. If stale, close and rescan. Dispatch one isolated CodeMirror transaction with `changes:{from,to,insert}`. Put caret after inserted word; restore focus without moving the other pane. Preserve punctuation and markup. Normal history, revision tracking, EOL reconstruction, conflict detection and autosave apply. Never bypass the existing save path.
- A spelling scan, decoration refresh, settings preview or undo of **a draft setting** is not an edit. Manual suggestion replacement is a real edit. Do not suppress one-second autosave for it. Adding words or ignores should invalidate only relevant caches; drop in-flight results computed before that action.

### 25.4 Spelling fixture with explicit exclusions

````markdown
# Превет, мир!

В **тексте** есть ашибка. This is a misspelled wurd.
- [ ] Исправить [ашибку](https://example.invalid/ашибка?q=превет)
> Превет из цитаты.

| Поле | Описание |
| --- | --- |
| Имя | Превет |

`ашибка`  C:\Notes\ашибка.md  demo@example.invalid  task_id42
<!-- Превет из обычного комментария -->
```txt
- [ ] Превет в коде
<!-- - [ ] ашибка done -->
```
````

Run with pinned dictionaries and record exact versions. Verify prose examples including the link **label**. The destination, code, path, address, identifier, ordinary comment and fenced block must have zero issue decorations. Real rankings vary. Use a fake provider for exact ranges, counts, delayed replies and failures, plus a real pinned engine for the end-to-end offline release. If a dictionary accepts one fixture typo as a genuine word, replace it with a documented unambiguous fixture; do not weaken exclusions or correction assertions.

<a id="s26"></a>

## 26. Integration fixtures and failure-focused acceptance

### 26.1 Test harness rules

Use **throwaway copies**, never the user's documents, settings or Windows defaults. Run portable UI tests in an isolated profile and native tests from a clean per-user test environment with the same release payload. For each destructive case keep an immutable input and capture bytes before/after, not screenshots alone. Keep the process offline for the actual offline test without changing the user's system firewall or network configuration. An isolated environment with no egress is valid. Do not bundle any real personal notes or word lists in QA output.

`0.2.0` has known test gaps. `tests.cjs` and `ui-tests.cjs` are useful regression gates, not proof of a real Tauri write, native window focus, OS association or offline dictionary deployment. The browser tests mock clipboard/file APIs. A prior test named `remove_next_only` currently tests a **join**, not deletion of a whole lower line. Name new cases by observable outcomes. The visual input path actually runs in CodeMirror; testing only a Rust method cannot establish caret behavior.

Recommended layers:

1. Pure tests: schema/migrations, color normalizer, contrast, theme resolution, geometry, unit conversions, lexical eligibility, UTF-8/16 boundaries, EOL metadata and tree invariants. Deterministic fixtures and fake timers.
2. Integration: state transactions with mock worker, delayed and reversed completions, per-tab autosave and copied paths, settings write failures, async Tauri responses. Capture exact changes and history depth.
3. UI: Playwright with real keyboard/mouse events in Edge. Assert visible positions, computed style, focus, button enabled state, accessibility names, editor text, viewport rectangles and clipboard contents. Test the generated standalone HTML, not only hot-reload mode.
4. Windows: extract the final ZIP, launch its executable with a real path argument, edit and save real files, run dialogs, compare disk bytes. Test standard account, read-only application folder and a profile without Office or optional spell language downloads. Check `Открыть с помощью` in an isolated profile, not by changing production defaults.

### 26.2 Byte-exact cases

The following examples are data, not commands. JSON escapes define bytes after UTF-8 encoding. `\ufeff` is an actual BOM, `\r\n` and `\n` are exact separators, and trailing blanks are significant. Number lines from 1 in test descriptions, convert once for zero-based commands.

```json
[
  {
    "id": "B01",
    "input": "\ufeff# План\r\n\r\nПревет!  \n<!-- заметка -->\r\n- [ ] Чтение",
    "action": "Accept Привет at the only typo on line 3",
    "expected": "\ufeff# План\r\n\r\nПривет!  \n<!-- заметка -->\r\n- [ ] Чтение"
  },
  {
    "id": "B02",
    "input": "# [ ] План\r\n## Учёба\n- [ ] Тема\r\n  - [ ] A\n  - [ ] Б\n# Архив\n- Пункт\n",
    "action": "Check heading on line 1",
    "expected": "<!-- # [ ] План done -->\r\n## Учёба\n<!-- - [ ] Тема done -->\r\n<!--   - [ ] A done -->\n<!--   - [ ] Б done -->\n# Архив\n- Пункт\n"
  },
  {
    "id": "B03",
    "input": "- [ ] Root\n  - [ ] A --> Б\r\n  - [ ] Other",
    "action": "Check only line 2, keep root incomplete",
    "expected": "- [ ] Root\n<!-- leaf64:ICAtIFsgXSBBIC0tPiDQkQ== done -->\r\n  - [ ] Other"
  },
  {
    "id": "B04",
    "input": "Абзац 1\r\n\r\nАбзац 2\n",
    "action": "Delete at end of line 1; remove just the first CRLF",
    "expected": "Абзац 1\r\nАбзац 2\n"
  },
  {
    "id": "B05",
    "input": "😀 Превет!\r\n`Превет`\nПревет",
    "action": "Fix only the last occurrence",
    "expected": "😀 Превет!\r\n`Превет`\nПривет"
  },
  {
    "id": "B06",
    "input": "АБ\nВГ\r\nДЕ",
    "action": "Delete after Б, or Backspace before В; caret stays between Б and В",
    "expected": "АБВГ\r\nДЕ"
  }
]
```

Repeat on clean and dirty tabs, with and without a final EOL, then Undo and Redo. In B03 Base64 is UTF-8 of exactly `  - [ ] A --> Б`. Toggle off to compare original bytes. B02: after checking the root, uncheck A only; the root and `Тема` must reopen, `Б` remains complete, `Учёба` stays ordinary. No other branch changes. Insert a real fenced block containing the same strings; it must remain inert. Legacy comment whitespace is ambiguous: consume at most one separator after `<!--`; retain remaining indent and all original payload whitespace. Already stored `[x]` is not the writer's checked marker: do not globally convert it. If unrecognized, preserve untouched.

### 26.3 Cross-feature acceptance matrix

Each test begins from a known baseline profile. Mark `PASS`, `FAIL`, `BLOCKED`, or `NOT RUN`. A missing device, unavailable engine or missing license is not `PASS`.

| ID | Procedure | Acceptance oracle |
|---|---|---|
| AT-X-01 | Open B01, wait for scan, edit theme and margins, toggle zoom, Apply, restart | Same bytes, no dirty state or save call, unchanged file modification time; UI persisted |
| AT-X-02 | Dirty A, clean B, dual pane; drag layout slider for 3 s during A autosave | A saves its own latest snapshot once due; B untouched; settings do not continually reset the document timer |
| AT-X-03 | Select a backward range, fold a branch, open settings and Cancel after 30 preview changes | Same selection anchor/head, goal column, folds and scroll in each pane; no undo event |
| AT-X-04 | Correct B01, then change colors, then Undo | Restores original typo and bytes; color remains; Redo reapplies only the correction |
| AT-X-05 | Same name `notes.md` in different folders, set A-only language and geometry | No collision across documents; show full paths on hover; defaults on B |
| AT-X-06 | Open tab A revision 3, delay spelling; edit to 4 and return reply 4 then 3 | Only 4 is visible; count matches current text |
| AT-X-07 | Close A then open B with same name, same length and revision | A's reply cannot decorate B or change its count |
| AT-X-08 | Open correction popup then change its target by typing, undo, reload or dictionary update | Stale accept does nothing destructive; request fresh results |
| AT-X-09 | Ignore one of three identical typos, then ignore all, then open a second file | 2 then 0 issues in A; B unaffected; personal addition affects both |
| AT-X-10 | Put a typo inside a list link label adjacent to bold text, with matching typo in URL | Only eligible label is corrected; exact Markdown delimiters, URL, indentation and checkbox unchanged |
| AT-X-11 | Type opening code fence above marked prose, close it below; undo | Decorations adapt to context, not stale lines; no matches inside code |
| AT-X-12 | Trigger real disk conflict while accepting a correction | Keep unsaved correction, preserve external bytes, Save Copy or confirmed Reload still works |
| AT-X-13 | Simulate a missing or truncated built-in dictionary | Clear actionable state, unrelated language if available still usable, no crash or network fallback |
| AT-X-14 | Test HTML with persistent storage denied and spell assets absent | Usable session-only UI; honest limitation; normal file access if browser grants it |
| AT-X-15 | Change left inset in narrow right pane only, then return to one pane | No clipping and no permanent change to intended margin; other tab's view stays stable |
| AT-X-16 | Open heading 8 of 12, switch Flow → Page → Edit → Read; repeat after resizing | Still near heading 8 based on source identity, not text match or page number |
| AT-X-17 | Change OS theme while `Как в Windows` is selected, then while explicit dark is selected | Follows only in system mode; palette overrides preserved; native light/dark family consistent |
| AT-X-18 | Import duplicate, unknown-token, bad-color, oversized and future-version theme files | No silent overwrite, no partial imports, previous theme usable, clear feedback |
| AT-X-19 | Commit while app-data is read-only, remove restriction in test environment and retry | Old valid generation retained; draft recoverable; no lost document or undo state |
| AT-X-20 | Enable forced colors and keyboard-only navigation; use 200% display scaling | Visible focus and labels, reachable actions and suggestions, dialogs scroll, no phantom clicks |
| AT-X-21 | With read task permission off, navigate via Tab and click where a checkbox used to be | No real or symbolic checkbox, no task change; done text remains visible and struck through |
| AT-X-22 | Select 6th column, move down through empty and 1-character lines, then up; repeat with hidden bold delimiters | Desired visible column recovered; no extra columns from formatting or margins |
| AT-X-23 | IME composition, rapid typing, scroll, switch tabs, 100 repeated theme toggles and 30 language changes | No input loss; bounded workers/listeners; no stale issue or document recreation |
| AT-X-24 | Extract ZIP elsewhere and start EXE with spaces and Cyrillic argument, no network and fresh profile | Opens intended file, both dictionaries usable, no dependency on developer paths or `node_modules` |

### 26.4 Preservation and race oracles

- `A|B + Delete → A|`; `A|⏎B + Delete → A|B`; `A⏎|B + Backspace → A|B`; `|AB + Enter → ⏎|AB`; `А|Б + Enter → А⏎|Б`. `|` denotes caret, `⏎` one logical separator, neither is a stored character. At document boundaries without a neighbor, no-op. A nonempty selection is replaced/deleted first, even if it crosses lines. Ctrl+Z restores text, EOL and selection. Source joins remove only separators; visual joins must never eat a nonempty next body or silently expose a broken completion wrapper. When a lossless visual join is impossible, preserve source and offer `Исходник` rather than losing text.
- Checkbox read switch never changes editor permission. Deleting an empty marked parent deletes exactly that source row and one required separator, **not** its descendants. Enter after a list parent creates a sibling after its subtree. Enter at start of a nonempty visual heading/list must not leave an empty structural marker above the moved line. Numbered item continuation respects marker type. In raw code use ordinary text operations. Do not synthesize hard newlines for wrapped display rows.
- Native save snapshot = immutable `(instance, bindingVersion, path, documentRevision, text, baselineBytes)`. If S1 completes after the user produces S2, set baseline to the bytes **actually** written by S1, not the latest buffer. Keep S2 dirty until separately saved. A path change, copy, reload or tab disposal must not let a stale reply bind another file. No save to the original path once a conflict is unresolved. Real file compare + atomic replacement is not an absolute interprocess lock: document residual races; test common external-editor conflicts and failures. Avoid claiming perfect concurrency protection.
- Measure on 10 KiB, 1 MiB, 10k-line and two-pane corpora. Include Cyrillic, repeated headings, wide tables, folded sections, mixed EOLs and long tokens. Reproducible profile: hardware, Windows build, WebView2 runtime, DPI, viewport, binary build ID, selected mode, warm/cold engine, sample count and p50/p95. Measure input event to next painted change, not only handler duration. Record any skipped budgets and reasons.

<a id="s27"></a>

## 27. Delivery and agent handoff

### 27.1 Build and package gate

1. Confirm the working folder has `Cargo.toml`, `package.json`, `tauri.conf.json`, `src/main.rs`, `src/model.rs`, `engine.ts`, `editor.ts` and lockfiles. Most build files live at the root, not `src-tauri/`. Preserve existing version-control changes. Use a separate test profile. Do not clean the whole Desktop or include unrelated local files in a ZIP.
2. Build with the project's Node, MSVC toolchain, Windows SDK and WebView2. `local.cmd` sets a project-local Cargo home and transient PATH. On a different PC the `.tools` directory is intentionally not shipped. Use installed compatible tools or a prewarmed isolated cache. `npm ci` expects all locked dependencies; do not delete a working dependency tree on a disconnected machine just to prove offline runtime. Compiling a fresh clone offline is not a runtime requirement. Record `node --version`, `cargo --version`, and `rustc --version`.
3. Use §15.1 in a disposable build tree. A `cargo test` binary is **not** the release executable. Build the frontend before embedding it via Tauri. Run standalone generation before UI tests. If the browser version uses workers, validate actual `file://` execution without a development server or external CDNs. Do not rely on permissive dev-server CSP. Keep the displayed version consistent across manifests, lockfile and README.
4. Produce an explicit release manifest and fail packaging if a required file is missing. Include `Leafmark.exe` from the latest successful release build, `Leafmark.html`, README in Russian, samples, Open With helpers, runtime resources, license notices, dictionary metadata, source files, lockfiles, tests, fixtures, build scripts and referenced dist assets for a full project ZIP. Include new modules, not just a historic fixed list. A generated schema is not a replacement for the executable. Do not ship `target/`, `.tools/`, `node_modules/`, personal layouts, learned words, logs, cache profiles, unrelated source backups or real user files. Archive member count is descriptive, not a target.
5. Extract to a new directory whose name contains a space and Cyrillic characters. Verify CRC and file equality against the manifest, launch the **extracted** executable with a copy of `Example.md`, test the Russian spelling fixture offline and double-check the binary is not loading local developer resources. If dictionaries are external, ship the whole directory and explicitly state that the single EXE alone is insufficient. Preserve the previous release until the new package passes.
6. Return evidence by requirement group, not promises. If only P1 was requested, report P2 separately. If no implementation was requested, deliver this specification only. Do not turn writing this document into installing dependencies, running registry scripts or replacing a production build.

### 27.2 Baseline fingerprints for reproducibility

Snapshot only; do not hardcode these as 0.3.0 acceptance values. Different valid rebuilds can produce different hashes. If the user supplies a newer source tree, inspect its differences, update the evidence and preserve their work.

| Baseline artifact | SHA-256 |
|---|---|
| `Leafmark-preview.zip` | `173b34bf3453d2a365e410d0bcd48fc17e13f1690f89781104316b7dc2c2a03b` |
| `Leafmark.exe` | `60328a1a7497925c6862d484dfe7ba5f124e59293d7b53364d428d93f7b403e2` |

### 27.3 Agent completion template

```text
Версия / сборка / окружение:
Согласованный объём: P1 / полная 0.3.0 / отдельная задача
Готово: [ID → наблюдаемое поведение → проверка]
Не готово: [ID → причина → что нужно дальше]
Проверено отдельно: Windows EXE / HTML / автономная орфография / распакованный ZIP
Цвета: где менять, как восстановить, какие ограничения у Windows
Поля: где задаётся начало текста, какие единицы и режимы доступны
Орфография: языки, локальный движок, версия словарей, лицензии и исключения
Сохранность: BOM, смешанные EOL, внешнее изменение, две вкладки
Команды, тесты, измерения и фактические результаты:
Изменённые файлы и миграция данных:
Архив, контрольные суммы, способ запуска, известные ограничения:
```

**End of Leafmark 0.3.0 specification. This document describes a target, not a shipped release.**
