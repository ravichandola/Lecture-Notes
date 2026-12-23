# Exports

_Docs › Extension › UI_

All exports are built **locally in the browser**. Code: [src/extension/ui/features/exports/](../../../src/extension/ui/features/exports).

| File | Role |
| --- | --- |
| [note-export.ts](../../../src/extension/ui/features/exports/note-export.ts) | `exportLectureNotes(request, chapterOnly, options)` — single-lecture dispatcher |
| [notes-export.ts](../../../src/extension/ui/features/exports/notes-export.ts) | `filterExportEntries`, `chapterGroups`, `markdownNotes` |
| [html-export.tsx](../../../src/extension/ui/features/exports/html-export.tsx) | `renderHtmlExport` (standalone HTML with inlined CSS), legacy `exportVisualNotes` |
| [print.tsx](../../../src/extension/ui/features/exports/print.tsx) | PDF preview page |
| [export-packages.ts](../../../src/extension/ui/features/exports/export-packages.ts) | `buildNotionZipBlob`, `buildLibraryZipBlob` |
| [zip.ts](../../../src/extension/ui/features/exports/zip.ts) | Tiny dependency-free ZIP writer (stored entries, CRC-32, DOS timestamps) |
| [revision.ts](../../../src/extension/backend/study/revision.ts) | `buildAnkiCards`, `exportAnkiTsv` |
| [download.ts](../../../src/extension/backend/platform/download.ts) | Blob → `<a download>` click, URL revoked after 30 s |

## 9.1 Single-lecture export flow

```mermaid
flowchart TD
    A["User: Export → format"] --> B["panel-store.getExportRequest(format)<br/>snapshot: lecture, language, open chapter,<br/>current + all sections, quiz, interview, revision"]
    B --> C["ExportDialog: scope (All / Current chapter),<br/>include screenshots, include personal notes,<br/>exclude flagged topics, Anki style"]
    C --> D["exportLectureNotes()"]
    D --> E["normalise: pending → ready/waiting,<br/>strip frame fingerprints"]
    E --> F["filterExportEntries(options)"]
    F --> G{"entries left?"}
    G -- no --> X(["'No notes matched your export filter.'"])
    G -- yes --> H{"format"}
    H -- md --> MD["markdownNotes() → .md"]
    H -- notion --> NO["buildNotionZipBlob():<br/>notes.md + images/*.jpg<br/>(relative links) → .zip"]
    H -- anki --> AN["buildAnkiCards(notes, quiz, interview,<br/>scoped to chapter) → exportAnkiTsv() → .tsv"]
    H -- html --> HT["readExportStyles() + renderHtmlExport()<br/>→ standalone .html"]
    H -- pdf --> PD["preparePrint(doc) → job id (1 h)<br/>open pdf-preview.html?job=ID"]
```

File name pattern: `notestream-<lectureId>-<language>[-chapter-<start>].<ext>`.

## 9.2 PDF

```mermaid
sequenceDiagram
    participant P as Panel / Studio
    participant DB as IndexedDB prints
    participant T as pdf-preview.html
    P->>DB: preparePrint({lecture, entries, filename})<br/>(also purges expired jobs)
    P->>T: open tab ?job=UUID
    T->>DB: readPrint(UUID)
    alt missing or expired
        T-->>T: "This export has expired…"
    else ok
        T->>T: render VisualNotes(print = true)<br/>(diagrams expanded)
        T->>T: await every img.decode()
        T->>T: window.print()
    end
```

Using a job in IndexedDB (instead of a huge URL) lets the PDF contain screenshots. The old `print.html` → `print.js` path dynamically imports `build/print.js` and shows *"Update the complete extension folder"* if that fails.

## 9.3 HTML with visuals

`renderToStaticMarkup(<VisualNotes …/>)` with `src/extension/ui/styles/panel.css` inlined in a `<style>` tag and screenshots as data URLs. The file works fully offline; `<details>` elements make diagrams expandable without JavaScript; timestamp links go to the source video.

## 9.4 Markdown and Notion

`markdownNotes(lecture, entries, {imagePaths})` writes chapter headings, topic headings, explanations, points with `[mm:ss](link)` timestamps, terms, code fences, diagram steps and personal notes. Plain Markdown references screenshots by timestamp; the Notion ZIP passes `imagePaths` so images become `![](images/…)` next to the `.md`.

## 9.5 Anki TSV

| Column | Content |
| --- | --- |
| Front | Prompt (HTML-escaped; Cloze mode uses `{{c1::…}}` for quiz cards) |
| Back | Answer + explanation + timestamp link |
| Source | Lecture title / link |
| Tags | Sanitised lecture + chapter tags |

Sources: note cards (terms, concepts, diagram steps), quiz questions, interview questions, and — from the Flashcards tab — the review deck including archived quiz misses. The extension's own review schedule is **not** exported.

## 9.6 Library ZIP

```mermaid
flowchart TD
    A["Manage library → Export library"] --> B["choose lectures (all / selected),<br/>languages, options, ZIP or Anki"]
    B --> C["buildLibraryZipBlob()"]
    C --> L{"for each lecture"}
    L --> R["readHistory(videoId)"]
    R --> N["buildLectureNotes() per language"]
    N --> F["filter (screenshots, personal notes, flagged)"]
    F --> W["folder videoId-title/<br/>notes-LANG.md"]
    F --> I["images/ (shared, deduplicated)"]
    F --> K["Anki rows (optional)"]
    W & I & K --> L
    L -- done --> M["manifest.json (lectures, languages, version)"]
    M --> Z["ZipWriter → Blob → download"]
    C -. "onProgress / AbortSignal" .-> UI["progress bar + Cancel export"]
```

> `buildLibraryZipBlob` has a default `version = '2.0.3'` parameter. Callers should pass the manifest version; check this when bumping versions.
