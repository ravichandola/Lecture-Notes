# Lecture sources (YouTube, Udemy, local video)

_Docs › Extension › Backend_

Every source is reduced to the same **snapshot** shape, so the panel pipeline does not care where captions came from:

```ts
{ id, title, time, duration, paused, ended, seeking, ad,
  transcript: CaptionRow[], cues: CaptionRow[], captions: CaptionRow[],
  fullTrack: boolean, chapters?: Chapter[] }
```

```mermaid
flowchart LR
    subgraph Adapters["src/platform/*"]
        Y["youtube/player.ts<br/>readLecture · seekLecture"]
        YC["youtube/chapters.ts<br/>readChapters"]
        U["udemy/player.ts<br/>readUdemyLecture · seekUdemyLecture"]
        L["local/player.ts<br/>readLocalLecture · seekLocalLecture · captureLocalFrame"]
        F["youtube/frames.ts<br/>captureFrame (all providers)"]
    end
    PS["panel-store.update()"] -- "youtube id" --> Y
    PS -- "udemy: id" --> U
    PS -- "local: id" --> L
    PS --> YC
    PS --> F
```

## 7.1 Injected-function rule

`chrome.scripting.executeScript({func})` **serialises the function source** and runs it in the page. Therefore:

- An injected function may not use imports, closures or module-level variables. Pass everything via `args`.
- State that must survive between polls is stored on the page's `globalThis` (`lectureNotesCapture`, `lectureNotesUdemyCaption`). The isolated world keeps it between injections on the same document.
- Results must be structured-cloneable (plain objects, arrays, numbers, strings).

Tests in [tests/unit/fixtures.test.js](../../../tests/unit/fixtures.test.js) run injected functions in isolation to enforce this.

## 7.2 YouTube — [youtube/player.ts](../../../src/extension/backend/platform/youtube/player.ts)

```mermaid
sequenceDiagram
    autonumber
    participant P as panel-store
    participant T as YouTube tab (isolated world)

    P->>T: executeScript(inspectPage, [activate, allowCaptions])
    T->>T: verify /watch?v=ID and ytd-watch-flexy video-id matches
    T->>T: find #movie_player and video.html5-main-video
    T->>T: transcript = visible transcript segment nodes (time + text)
    T->>T: cues = enabled captions/subtitles textTrack cues
    T->>T: ad = player has ad-showing / ad-interrupting
    T->>T: start or reuse globalThis.lectureNotesCapture<br/>(rolling caption sampler, stops on video change)
    opt activate (first read / manual retry)
        T->>T: try turning on CC / opening transcript
    end
    T-->>P: {id, title, time, duration, paused, ended, seeking, ad,<br/>transcript, cues, captions, fullTrack}
    P->>P: parseTime() transcript timestamps (also Devanagari digits)
```

- `fullTrack` = the last cue ends within 30 s of the video duration → the text track covers the whole lecture, enabling **Full lecture** scope.
- `seekLecture` refuses during ads or when the video id changed.
- `probeLectureDom` is a read-only variant used by Self-check.

### Chapters — [youtube/chapters.ts](../../../src/extension/backend/platform/youtube/chapters.ts)

Runs in the **MAIN world** (needs `ytInitialData` / player response). Tried in this order:

```mermaid
flowchart TD
    A["inspectChapters(videoId)"] --> N1{"ytInitialData markersMap<br/>DESCRIPTION_CHAPTERS / AUTO_CHAPTERS<br/>≥ 2 chapters?"}
    N1 -- yes --> NAT(["source = native"])
    N1 -- no --> N2{"engagement panel<br/>macroMarkersListRenderer ≥ 2?"}
    N2 -- yes --> NAT
    N2 -- no --> P1{"rendered chapter marker<br/>elements ≥ 2?"}
    P1 -- yes --> PAN(["source = panel"])
    P1 -- no --> D1{"timestamps parsed from<br/>description lines ≥ 2?"}
    D1 -- yes --> DES(["source = description"])
    D1 -- no --> NONE(["null — use 30 s sections"])
```

The panel re-checks every 2.5 s for the first 5 checks, then every 15 s, and **stops once it has `native` chapters**. A better source always replaces a weaker one.

## 7.3 Udemy — [udemy/player.ts](../../../src/extension/backend/platform/udemy/player.ts)

| Step | Detail |
| --- | --- |
| URL check | Must be `https://www.udemy.com/course/<slug>/learn/lecture/<n>` and match the stored path |
| Video | First visible `<video>` with `readyState` |
| Preferred captions | Text track (`showing` first) cues |
| Fallback | Sample visible caption DOM (`[data-purpose="captions-cue-text"]`, `.vjs-text-track-display`…) every poll; record a row when the text changes; de-dupe within 2 s |
| State | `globalThis.lectureNotesUdemyCaption = {path, video, rows}` reset when the path or video element changes |
| Chapters | None (timed 30 s sections) |
| Seeking | In-panel only; links from exports open the lecture page |

## 7.4 Local video — `player.html`

The NoteStream Player is a full React app: [player.tsx](../../../src/extension/ui/features/player/player.tsx) with [video-stage.tsx](../../../src/extension/ui/features/player/video-stage.tsx), [player-sidebar.tsx](../../../src/extension/ui/features/player/player-sidebar.tsx), [scrubber.tsx](../../../src/extension/ui/features/player/scrubber.tsx), [player-settings-menu.tsx](../../../src/extension/ui/features/player/player-settings-menu.tsx).

### MPEG files — [mpeg-convert.ts](../../../src/extension/backend/platform/local/mpeg-convert.ts)

Chrome cannot decode MPEG-1/MPEG-2 (`.mpeg`, `.mpg`, `.mpe`), so `openFile` passes these through `ensurePlayableVideo` first:

1. The lecture id is still `makeLocalLectureId(original file)`, so notes, progress and the saved file handle stay tied to the `.mpeg`.
2. A converted MP4 cached in OPFS (`converted-videos/`, newest 5 kept) is used when present.
3. Otherwise, if a probe `<video>` cannot show frames, ffmpeg.wasm (`build/ffmpeg/`, single-threaded, about 31 MB) converts it in a worker: `yadif` only when ffmpeg's stream listing marks the video interlaced, or does not say (`isInterlacedLog`), at most 854 px wide (`MAX_WIDTH`; encoding time grows with the number of pixels), H.264 `ultrafast` CRF 26 plus AAC 128k, `+faststart`. The input is mounted with WORKERFS, so it is read lazily and not copied into memory.
Why it is slow: the whole pipeline (decode, `yadif`, scale, H.264 encode) runs in one WebAssembly thread, and x264 is the largest cost. Expect the first open of a long file to take a while; reopening uses the cache. Further options, not yet done: the multi-threaded `@ffmpeg/core-mt` build, which needs cross-origin isolation headers (these can block cross-origin images such as playlist thumbnails, so it needs a test first). Until then, convert the file natively once (`ffmpeg -i in.mpg -vf scale=854:-2 -c:v libx264 -preset veryfast -crf 26 -c:a aac out.mp4`) and open the MP4.

4. The player shows `#mpeg-conversion` with progress and a Cancel button. Playback, Whisper and screenshots then use the MP4.

### Panel ↔ player protocol

```mermaid
sequenceDiagram
    participant PS as Side panel
    participant PT as player.html tab
    participant V as video element

    PS->>PT: tabs.sendMessage {type: notestream:local-read, videoId}
    PT->>V: read currentTime, paused, ended, seeking, textTracks
    PT-->>PS: snapshot (transcript = loaded rows or track cues, chapters)
    PS->>PT: {type: notestream:local-seek, videoId, time}
    PT->>V: currentTime = time
    PT-->>PS: {ok: true}
    PS->>PT: {type: notestream:local-frame, videoId}
    PT->>V: drawImage to canvas (≤720 px)
    PT-->>PS: {start, image: JPEG data URL}
    Note over PS,PT: BroadcastChannel "notestream-sidepanel":<br/>panel-opened / panel-closed / panel-ping / panel-close
```

A message for a different `videoId` gets `null`, so a stale panel can never control the wrong video.

### Getting captions for a local file

```mermaid
flowchart TD
    O["User opens a file<br/>(showOpenFilePicker / drop / input)"] --> ID["makeLocalLectureId(file)<br/>save FileSystemFileHandle"]
    ID --> H{"saved rows in IndexedDB?"}
    H -- yes --> PLAY(["play with saved transcript"])
    H -- no --> S{"user uploads .vtt / .srt / .txt?"}
    S -- yes --> PS["parseSubtitles()<br/>(file named *chapters* → parseChaptersText)"]
    PS --> SAVE
    S -- no --> AUTO["auto-start transcription"]
    AUTO --> E{"resolveTranscriptionEngine():<br/>Gemini key in session?"}
    E -- yes --> G["decode audio → 16 kHz mono<br/>45 s chunks → WAV → Gemini"]
    E -- no --> W["decode audio → 30 s chunks →<br/>Whisper worker (local)"]
    G --> SAVE
    W --> SAVE
    SAVE["persistTranscriptRows():<br/>progress + rows:{bucket}<br/>broadcast notes-updated"] --> VTT["toWebVtt() → track element in the player"]
    SAVE --> PLAY
    PLAY --> CH{"no chapters?"}
    CH -- "user clicks Generate chapters" --> GC["generateSmartChapters()<br/>(Gemini or Nano)"]
```

Limits: in-browser decode is capped at **500 MB**; files without an audio track or with unsupported codecs show a clear error and suggest uploading subtitles.

### Whisper worker — [whisper.ts](../../../src/extension/backend/platform/local/whisper.ts) + [whisper-worker.ts](../../../src/extension/backend/platform/local/whisper-worker.ts)

```mermaid
sequenceDiagram
    participant C as WhisperClient (page)
    participant W as whisper-worker.js
    participant HF as Hugging Face CDN

    C->>W: new Worker(build/whisper-worker.js, module)
    C->>W: {type: init, ortBaseUrl: build/ort/}
    W->>HF: download onnx-community/whisper-tiny (cached by browser)
    W-->>C: model-progress … (UI shows %)
    alt WebGPU adapter available
        W->>W: pipeline(asr, device webgpu, encoder fp32, decoder q4)
    else
        W->>W: pipeline(asr, device wasm, q8, 1 thread)
    end
    W-->>C: ready
    loop each 30 s chunk
        C->>W: {type: transcribe, id, samples (transferred), offset}
        W-->>C: {type: chunk-result, id, rows (absolute time)}
    end
    C->>W: terminate() (also on abort)
```

ONNX Runtime files are copied to `build/ort/` by the build script, which is why the manifest CSP allows `'wasm-unsafe-eval'`.

### Hindi audio (beta)

Gear menu → **Hindi audio (Beta)** reads the captions aloud in Hindi at a natural pace; the video waits for long lines. Full design: [14 Hindi audio](hindi-audio.md).

### Playlists and description

`player.html?playlist=<id>` (or choosing a playlist on the landing page) makes the saved playlist drive the queue: its local entries, in order. Entries not opened yet reopen through their saved file handle (`queryPermission`, then `requestPermission` on a click); autoplay-next without a click falls back to asking the user to click. The queue drawer can save the current queue as a playlist. Under the video, a YouTube-style description card can be written per lecture; timestamps in it seek the video.

### Re-opening local lectures

[file-handles.ts](../../../src/extension/backend/platform/local/file-handles.ts) stores the `FileSystemFileHandle` per lecture id in a separate IndexedDB. Library "Resume" calls `openLocalPlayerTab(id, t)`, which focuses an existing player tab for that id (seeking it), or opens `player.html?video=<id>&t=<s>`. The player asks for read permission on the saved handle; if denied, the user picks the file again.
