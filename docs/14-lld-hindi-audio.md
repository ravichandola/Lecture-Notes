# 14. LLD — Hindi audio (beta)

The local player can **read a lecture aloud in Hindi** while the video plays. It translates the lecture's
captions into Hindi a few lines ahead of the playhead, speaks each line when its moment arrives, and ducks the
original audio under the voice. It is a beta: the voice is whatever Hindi voice the system has, and the dub
cannot be exported.

Nothing new is downloaded or installed. Translation uses Chrome's on-device Translator (or the user's Gemini
key), speech uses the browser's Web Speech API, and the captions are the ones the player already has.

| Read this if you want to… | Section |
| --- | --- |
| Know what the user sees | [14.1](#141-user-experience) |
| See the files and their rules | [14.2](#142-module-map-and-boundaries) |
| Follow a caption from text to voice | [14.3](#143-runtime-flow) |
| Change line merging, timing or speed | [14.4](#144-domain-planning) |
| Change or add a translation engine | [14.5](#145-translation) |
| Change the voice | [14.6](#146-speech) |
| Change how it hooks into the player | [14.7](#147-player-integration) |
| Test it | [14.8](#148-testing) |
| Add an offline engine (Transformers.js) | [14.9](#149-recipes) |
| Debug "no voice" or "unavailable" | [14.10](#1410-troubleshooting) |

---

## 14.1 User experience

1. Open a local video that has captions (saved, uploaded, or transcribed with Gemini/Whisper).
2. Gear menu → **Hindi audio (Beta)**.
3. The note under the switch shows the state:

| State (`phase`) | Note | Original audio |
| --- | --- | --- |
| `off`, captions loaded | "Translates the captions and reads them aloud in Hindi." | 100 % |
| `off`, no captions | "Needs captions: load subtitles or transcribe first." (switch disabled) | 100 % |
| `starting` | "Getting Hindi audio ready…" | 100 % |
| `on` | "Voice: Google हिन्दी" (or "Already in Hindi: reading captions aloud") | 15 % |
| `on`, line not translated yet | "Translating the next lines…" | 15 % |
| `error` | The reason, e.g. no Hindi voice, no translator. Toggling again retries. | 100 % |

Pause or seek silences the voice. On resume, the line at the playhead is spoken again from its start. Volume
and mute apply to the voice too. Speed follows the video's playback rate.

## 14.2 Module map and boundaries

```text
src/domain/dubbing.ts                         Planning (pure): lines, timing, speech rate, batching
src/platform/translate/hindi-translator.ts    Translation adapter: Chrome Translator → Gemini → passthrough
src/platform/tts/hindi-speech.ts              Speech adapter: Web Speech API, Hindi voice choice
src/features/player/use-hindi-dub.ts          React hook: wires the above to the <video> element
src/features/player/player-settings-menu.tsx  UI: switch + status note, driven only by props
src/features/player/player.tsx                Mounts the hook, applies the duck factor to the video volume
```

```mermaid
flowchart TB
    UI["player-settings-menu.tsx<br/>switch + note (props only)"]
    P["player.tsx<br/>rows, volume, videoRef"]
    H["use-hindi-dub.ts<br/>video events → actions"]
    D["domain/dubbing.ts<br/>pure planning"]
    T["platform/translate/<br/>hindi-translator.ts"]
    S["platform/tts/<br/>hindi-speech.ts"]
    CT["Chrome Translator<br/>(on-device)"]
    GM["Gemini API<br/>(user key)"]
    WS["speechSynthesis<br/>(hi voice)"]

    P --> UI
    P --> H
    H --> D
    H --> T
    H --> S
    T --> D
    T --> CT
    T --> GM
    S --> WS
```

| Rule | Why |
| --- | --- |
| `dubbing.ts` has no DOM, no `chrome.*`, no network. | It follows the domain layer rule ([3.3](03-architecture-hld.md#33-layered-architecture)) and runs in Node tests. |
| Only `hindi-translator.ts` knows which translation engine runs. | The hook calls `translate(lines)` and nothing else. Adding an engine touches one file. |
| Only `hindi-speech.ts` touches `speechSynthesis`. | Voice selection and Chrome's cancel quirks stay in one place, and the speech engine can be swapped. |
| The settings menu gets a plain `HindiAudioMenuState` prop. | The UI never imports the hook or the platform. It only renders a phase and a message. |
| The hook does not change the user's volume state. | It exposes `duckFactor`; `player.tsx` multiplies the video volume by it. The saved volume preference stays what the user set. |

## 14.3 Runtime flow

```mermaid
sequenceDiagram
    autonumber
    actor U as Learner
    participant M as Settings menu
    participant H as use-hindi-dub
    participant D as dubbing.ts
    participant T as HindiTranslator
    participant S as HindiSpeech
    participant V as <video>

    U->>M: Click "Hindi audio (Beta)"
    M->>H: toggle()
    H->>T: createHindiTranslator(sample) (inside the click)
    H->>S: createHindiSpeech()
    T-->>H: chrome | gemini | passthrough
    S-->>H: voice ready
    H-->>M: phase "on", duckFactor 0.15
    loop every timeupdate (~4 per second)
        V->>H: timeupdate
        H->>D: pendingTranslationIndexes(cues, time)
        opt lines missing and no batch in flight
            H->>T: translate(batch)
            T-->>H: Hindi lines (kept in memory)
        end
        H->>D: nextDubAction(cues, time, lastStarted, speakingIndex)
        alt speak
            H->>D: fitSpeechRate(text, cue.end - time, playbackRate)
            H->>S: speak(text, rate, volume)
        else wait / none
            H-->>H: nothing this tick
        end
    end
    V->>H: pause / seeking
    H->>S: cancel()
```

## 14.4 Domain planning

All in [src/domain/dubbing.ts](../src/domain/dubbing.ts).

### Lines (`buildDubCues`)

Captions usually arrive as short fragments of 2–4 words. Translating fragments loses grammar, and speaking them
sounds choppy, so consecutive rows are merged into one `DubCue {start, end, text}` until any of these holds:

| Stop merging when | Default |
| --- | --- |
| The line ends a sentence (`. ! ? । …`) | — |
| The gap to the next row is longer than `maxGap` | 2.5 s |
| The line already spans `maxSeconds` | 12 s |
| The line would reach `maxChars` | 180 chars |

A cue ends where the next cue starts. The last cue runs `tailSeconds` (5 s), capped at the video duration.

### Which line is playing (`dubCueIndexAt`)

Binary search over the sorted cues. Returns `-1` in a gap or past the end.

### When to speak (`nextDubAction`)

Returns `none`, `wait`, or `speak {index, interrupt}`:

| Situation | Action |
| --- | --- |
| No cue at the playhead, or this cue already started | `none` |
| The cue is not translated yet | `wait` (the note shows "Translating the next lines…") |
| Nothing is speaking | `speak`, no interrupt |
| The previous line is still speaking and the new cue began less than 1.5 s ago | `wait` (grace period) |
| Anything else is speaking | `speak`, interrupt |

The grace period lets a line finish its last word. The interrupt stops the dub from drifting behind the video.

### Speed (`fitSpeechRate`)

```text
realSeconds   = max(0.5, cue.end - now) / videoPlaybackRate
neededSeconds = text.length / 14            (HINDI_CHARS_PER_SECOND)
rate          = clamp(max(videoPlaybackRate, neededSeconds / realSeconds), 0.8, 2)
```

The voice never goes slower than the video. Long lines speed up, up to 2×. `14` chars/s is a rough figure for
Devanagari TTS at rate 1. Tune it here if voices consistently finish early or late.

### What to translate next (`pendingTranslationIndexes`)

From the cue at the playhead (or the next cue, in a gap), look 8 cues ahead and return up to 4 that are not
translated. After a seek, the window moves with the playhead, so the new position is translated first.

### Batching for Gemini (`packNumberedLines` / `unpackNumberedLines`)

Lines are sent as one numbered block (`[1] … \n[2] …`) so a batch costs one request. `unpackNumberedLines`
accepts `[n]`, `n.` and `n)` and returns `null` unless every number from 1 to n is present once.

## 14.5 Translation

[src/platform/translate/hindi-translator.ts](../src/platform/translate/hindi-translator.ts)

```ts
interface HindiTranslator {
  readonly engine: 'chrome' | 'gemini' | 'passthrough';
  translate(lines: readonly string[], signal?: AbortSignal): Promise<string[]>; // same length and order
  destroy(): void;
}
createHindiTranslator(sample: string, signal?: AbortSignal): Promise<HindiTranslator>
```

`createHindiTranslator` picks the engine:

1. **Detect the source language** from the first lines with `detectLanguageWithChrome`
   ([chrome-ai/language.ts](../src/platform/chrome-ai/language.ts)). If it is Hindi (confidence ≥ 0.6), return
   **passthrough**: the captions are read as they are. Otherwise the source is the detected language, or `en`.
2. **Chrome Translator** (`source → hi`), if `availability()` is not `unavailable`. One line per `translate`
   call. `create()` is started from the toggle click on purpose: Chrome downloads a missing language pack only
   with a fresh user gesture.
3. **Gemini**, if a key is in `chrome.storage.session`. Uses `translateTextWithGemini`
   ([gemini.ts](../src/platform/gemini.ts)) with a numbered batch. If the reply does not unpack cleanly, it
   translates line by line.
4. Otherwise it throws `HindiTranslatorUnavailableError`, which becomes the `error` note.

Captions are untrusted input ([3.1](03-architecture-hld.md#31-system-context)). Here the only output is spoken
text, but keep that in mind before using translations anywhere else.

## 14.6 Speech

[src/platform/tts/hindi-speech.ts](../src/platform/tts/hindi-speech.ts)

```ts
interface HindiSpeech {
  readonly voiceName: string;
  speak(text: string, options: {rate: number; volume: number}): Promise<void>; // resolves on end or cancel
  cancel(): void;
}
createHindiSpeech(): Promise<HindiSpeech>
pickHindiVoice(voices): voice | null
```

- Chrome fills `getVoices()` asynchronously, so `createHindiSpeech` waits up to 2 s for `voiceschanged`.
- `pickHindiVoice` keeps voices whose `lang` is `hi`, `hi-IN` or `hi_IN`. It prefers a Google voice (usually
  clearer), then `hi-IN`, then any Hindi voice.
- No Hindi voice → `HindiVoiceUnavailableError('no-voice')`. No Web Speech API →
  `HindiVoiceUnavailableError('no-speech-api')`.
- `cancel()` makes Chrome fire `error` (`interrupted`) on the current utterance. `speak` treats that as the line
  ending, so callers never see an error from a normal interruption.

Google voices in Chrome synthesise on Google's servers; system voices (e.g. macOS *Lekha*) are local. Which one
is used depends on what `pickHindiVoice` finds.

## 14.7 Player integration

[src/features/player/use-hindi-dub.ts](../src/features/player/use-hindi-dub.ts)

```ts
useHindiDub({videoRef, videoUrl, rows, duration, volume, muted}): {
  phase: 'off' | 'starting' | 'on' | 'error';
  catchingUp: boolean;
  message: string;
  duckFactor: number;   // 0.15 while on, else 1
  toggle(): void;
}
```

- **Cues** are rebuilt with `useMemo` when `rows` or the rounded duration change.
- **Translations** are kept in a `Map` keyed by `start|text`, so they survive a cue rebuild. The map is cleared
  when `videoUrl` changes. Nothing is written to IndexedDB.
- **Engines** live in state. Turning off, an error, or unmount clears them; the effect cleanup cancels speech and
  calls `translator.destroy()`. A start token stops a slow start from switching the dub back on after the user
  turned it off.
- **Events** on the `<video>`: `timeupdate`, `play`, `seeked` → tick; `pause`, `seeking` → silence. Only one
  translation batch runs at a time; when it finishes it ticks again.
- **A translation error** stops the dub and shows the error. An aborted batch (turning off, changing video) is
  ignored.

In [player.tsx](../src/features/player/player.tsx) the video's volume is `volume * hindiDub.duckFactor` in three
places: the effect that reacts to the duck factor, `applyVolume`, and `onLoadedMetadata`. The saved volume
preference is never ducked.

## 14.8 Testing

[tests/dubbing.test.js](../tests/dubbing.test.js) runs in Node (`npm test`):

| Test | Covers |
| --- | --- |
| `buildDubCues …` | Sentence merging, cue ends, gap split, length cap |
| `dubCueIndexAt …` | Active cue, gaps, past the end, empty list |
| `fitSpeechRate …` | Follows video speed, speeds up long lines, cap |
| `nextDubAction …` | Speak once, wait for translation, grace period, interrupt |
| `pendingTranslationIndexes …` | Look-ahead window, skips translated lines, batch size |
| `numbered line packing …` | Round trip, alternate numbering, mismatch → `null` |
| `pickHindiVoice …` | Prefers Google, falls back, rejects non-Hindi |
| `createHindiTranslator …` | Hindi passthrough; `HindiTranslatorUnavailableError` with no engine |

The hook and the real voice are not covered by automated tests. To check by hand: build, reload the extension,
open a local video with English captions, turn on **Hindi audio (Beta)**, then play, pause, seek and change speed.

## 14.9 Recipes

### Add a translation engine

Write a function returning `HindiTranslator` in `hindi-translator.ts` and add it to the order in
`createHindiTranslator`. Nothing else changes.

### Add an offline engine (Transformers.js)

`@huggingface/transformers` is already a dependency (Whisper uses it). A fully offline path could be:

- Translation: an NLLB or OPUS-MT ONNX model in a web worker, like
  [whisper-worker.ts](../src/platform/local/whisper-worker.ts), behind `HindiTranslator`.
- Speech: an MMS-TTS model in a worker that returns PCM, played with Web Audio, behind `HindiSpeech`.

Before shipping either, check: `facebook/nllb-200-*` and `facebook/mms-tts-*` are **CC-BY-NC 4.0**
(non-commercial). They are also large (hundreds of MB) to download on first use. Add the worker entry to
[scripts/build.mjs](../scripts/build.mjs) like `whisper-worker`.

### Another target language

The planning in `dubbing.ts` is language-neutral except `HINDI_CHARS_PER_SECOND`. A second language needs a
translator target code, a voice filter, and a menu entry. Rename the `Hindi*` types to something general first.

## 14.10 Troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| "No Hindi voice is installed" | The OS has no `hi` voice and Chrome's Google voices are not loaded | macOS: System Settings → Accessibility → Spoken Content → add Hindi (Lekha). Windows: add Hindi speech. Or use Chrome with Google voices. |
| "Hindi translation needs Chrome's built-in Translator…" | Chrome older than 138, Translator disabled, and no Gemini key | Update Chrome, or connect Gemini in the side panel. |
| Switch stuck on "Getting Hindi audio ready…" | Chrome is downloading the en→hi language pack | Wait; it continues once the pack is ready. |
| "Translating the next lines…" for long | Gemini rate limit or slow network | Lines wait rather than play untranslated. Check the Gemini key's quota. |
| Voice runs behind the video | Very dense captions at high playback speed | Lines are interrupted after the 1.5 s grace. Lower the speed, or tune `HINDI_CHARS_PER_SECOND` / `MAX_SPEECH_RATE`. |
| Voice silent but phase is `on` | Player is muted or volume is 0 | The voice uses the player's volume and mute. |
