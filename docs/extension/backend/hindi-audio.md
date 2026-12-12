# Hindi audio (beta)

_Docs › Extension › Backend_

The NoteStream Player can **read a lecture aloud in Hindi** while the video plays. It translates the lecture's
captions into Hindi a few lines ahead of the playhead, speaks each line at a calm, natural pace when its moment
arrives, and ducks the original audio under the voice. Like a dubbed video, a Hindi line is never rushed or cut
off: when it runs longer than its moment, the video waits for it. It is a beta: the voice is whatever Hindi voice the system has, and the dub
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
| `off`, captions loaded | "Reads the captions aloud in Hindi at a natural pace; the video waits for long lines." | 100 % |
| `off`, no captions | "Needs captions: load subtitles or transcribe first." (switch disabled) | 100 % |
| `starting` | "Getting Hindi audio ready…", then "Translating the first lines…" | 100 % |
| `on` | "Voice: Google हिन्दी" (or "Already in Hindi: reading captions aloud") | The chosen level (default 15 %) |
| `on`, video waiting for the voice | "The video waits while the Hindi line finishes." Video pill: *Hindi line finishing…* | The chosen level |
| `on`, video waiting for a translation | "Translating the next lines…" Video pill: *Translating to Hindi…* | The chosen level |
| `error` | The reason, e.g. no Hindi voice, no translator. Toggling again retries. | 100 % |

While the dub waits, the video is paused by the dub itself and a small pill on the video says why. It resumes on
its own as soon as the line finishes. Pressing **Play** during a wait skips ahead: the finishing line is cut and
the next one starts (or, if it is still being translated, is skipped).

A pause or seek by the learner silences the voice. On resume, the line at the playhead is spoken again from its
start. Volume and mute apply to the voice too. The voice speaks at rate 1 and follows the video's speed only
between 0.9× and 1.2×; at faster video speeds the video simply waits more often.

Two more rows appear under the switch once the video has captions:

| Row | Options | Saved in |
| --- | --- | --- |
| **Hindi voice** | *Auto (best available)* or any installed Hindi voice, marked *on-device* (starts faster) or *online* (Google voices) | `notestream-player-prefs.dubVoice` |
| **Original audio while dubbing** | Muted, 15 % (default), 30 %, 50 % | `notestream-player-prefs.dubDuck` |

Changing the voice while the dub plays swaps only the voice; translations already made are kept. A saved
voice that is no longer installed falls back to Auto.

## 14.2 Module map and boundaries

```text
src/extension/backend/domain/dubbing.ts                         Planning (pure): lines, timing, speech rate, batching
src/extension/backend/platform/translate/hindi-translator.ts    Translation adapter: Chrome Translator → Gemini → passthrough
src/extension/backend/platform/tts/hindi-speech.ts              Speech adapter: Web Speech API, Hindi voice choice
src/extension/ui/features/player/use-hindi-dub.ts          React hook: wires the above to the <video> element
src/extension/ui/features/player/player-settings-menu.tsx  UI: switch + status note, driven only by props
src/extension/ui/features/player/player.tsx                Mounts the hook, applies the duck factor to the video volume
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
| `dubbing.ts` has no DOM, no `chrome.*`, no network. | It follows the domain layer rule ([3.3](../architecture.md#33-layered-architecture)) and runs in Node tests. |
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
    H->>T: translate(first 4 lines)
    T-->>H: Hindi lines
    H-->>M: phase "on", duckFactor = chosen level
    loop every rendered video frame (timeupdate as fallback)
        V->>H: requestVideoFrameCallback
        H->>D: pendingTranslationIndexes(cues, time)
        opt lines missing and no batch in flight
            H->>T: translate(batch)
            T-->>H: Hindi lines (kept in memory)
        end
        H->>D: nextDubAction(cues, time, lastStarted, speakingIndex)
        alt speak
            H->>D: dubSpeechRate(playbackRate)
            H->>S: speak(text, rate, volume)
            H->>V: play() if the dub was holding it
        else hold (voice still speaking / line not translated)
            H->>V: pause() (own pause, voice keeps going)
            S-->>H: line finished → tick again → speak next line
        else none
            H-->>H: nothing this tick
        end
    end
    V->>H: pause / seeking by the learner
    H->>S: cancel()
```

## 14.4 Domain planning

All in [src/extension/backend/domain/dubbing.ts](../../../src/extension/backend/domain/dubbing.ts).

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

Returns `none`, `hold {reason}`, or `speak {index}`:

| Situation | Action |
| --- | --- |
| No cue at the playhead (a gap or past the end), or this cue already started | `none` |
| A new cue arrived while the previous line is still speaking | `hold`, reason `voice` |
| The new cue is not translated yet | `hold`, reason `translation` |
| Otherwise | `speak` |

Every line is spoken in full; nothing is ever interrupted to catch up. A gap never holds, so a line that overruns
into silence just keeps talking while the video plays on. `DUB_MAX_HOLD_SECONDS` (20 s) is a safety net for a
voice that never reports finishing or a translation that never arrives: the hold is released and that line is
dropped.

This replaced an earlier "fit the time slot" design that sped long lines up to 1.5× and cut them after a grace
period. In testing that made Hindi too fast to follow, because Hindi translations usually run longer than the
English captions.

### Speed (`dubSpeechRate`)

```text
rate = clamp(videoPlaybackRate, 0.9, 1.2)      (MIN_SPEECH_RATE, MAX_SPEECH_RATE)
```

The voice speaks at its natural pace. It nudges along with the video's speed only inside a narrow band; outside
it, the hold absorbs the difference.

### What to translate next (`pendingTranslationIndexes`)

From the cue at the playhead (or the next cue, in a gap), look 8 cues ahead and return up to 4 that are not
translated. After a seek, the window moves with the playhead, so the new position is translated first.

### Preload and duck levels

`DUB_PRELOAD_LINES` (4) lines from the playhead are translated before the dub reports `on`, so the first line
never waits. `DUB_DUCK_LEVELS` lists the original-audio levels the menu offers; `normalizeDuckLevel` turns a saved
preference back into one of them (anything else becomes the 15 % default).

### Batching for Gemini (`packNumberedLines` / `unpackNumberedLines`)

Lines are sent as one numbered block (`[1] … \n[2] …`) so a batch costs one request. `unpackNumberedLines`
accepts `[n]`, `n.` and `n)` and returns `null` unless every number from 1 to n is present once.

## 14.5 Translation

[src/extension/backend/platform/translate/hindi-translator.ts](../../../src/extension/backend/platform/translate/hindi-translator.ts)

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
   ([chrome-ai/language.ts](../../../src/extension/backend/platform/chrome-ai/language.ts)). If it is Hindi (confidence ≥ 0.6), return
   **passthrough**: the captions are read as they are. Otherwise the source is the detected language, or `en`.
2. **Chrome Translator** (`source → hi`), if `availability()` is not `unavailable`. One `translate` call per
   line, all lines of a batch in flight together. `create()` is started from the toggle click on purpose: Chrome downloads a missing language pack only
   with a fresh user gesture.
3. **Gemini**, if a key is in `chrome.storage.session`. Uses `translateTextWithGemini`
   ([gemini.ts](../../../src/extension/backend/platform/gemini.ts)) with a numbered batch. If the reply does not unpack cleanly, it
   translates line by line.
4. Otherwise it throws `HindiTranslatorUnavailableError`, which becomes the `error` note.

Captions are untrusted input ([3.1](../architecture.md#31-system-context)). Here the only output is spoken
text, but keep that in mind before using translations anywhere else.

## 14.6 Speech

[src/extension/backend/platform/tts/hindi-speech.ts](../../../src/extension/backend/platform/tts/hindi-speech.ts)

```ts
interface HindiSpeech {
  readonly voiceName: string;
  speak(text: string, options: {rate: number; volume: number}): Promise<void>; // resolves on end or cancel
  cancel(): void;
}
createHindiSpeech(preferredName?: string): Promise<HindiSpeech>
listHindiVoices(): Promise<{name: string; onDevice: boolean}[]>
pickHindiVoice(voices, preferredName?): voice | null
```

- Chrome fills `getVoices()` asynchronously, so `createHindiSpeech` waits up to 2 s for `voiceschanged`.
- `pickHindiVoice` keeps voices whose `lang` is `hi`, `hi-IN` or `hi_IN`. It takes the learner's chosen voice if
  it is installed, else a Google voice (usually clearer), then `hi-IN`, then any Hindi voice.
- `listHindiVoices` feeds the **Hindi voice** menu. `onDevice` is the voice's `localService`: on-device voices
  start a line sooner because nothing goes over the network.
- No Hindi voice → `HindiVoiceUnavailableError('no-voice')`. No Web Speech API →
  `HindiVoiceUnavailableError('no-speech-api')`.
- `cancel()` makes Chrome fire `error` (`interrupted`) on the current utterance. `speak` treats that as the line
  ending, so callers never see an error from a normal interruption.

Google voices in Chrome synthesise on Google's servers; system voices (e.g. macOS *Lekha*) are local. Which one
is used depends on what `pickHindiVoice` finds.

## 14.7 Player integration

[src/extension/ui/features/player/use-hindi-dub.ts](../../../src/extension/ui/features/player/use-hindi-dub.ts)

```ts
useHindiDub({videoRef, videoUrl, rows, duration, volume, muted, voiceName, duckLevel}): {
  phase: 'off' | 'starting' | 'on' | 'error';
  holdReason: 'voice' | 'translation' | '';   // why the dub is holding the video now
  message: string;
  duckFactor: number;   // duckLevel while on, else 1
  voices: {name: string; onDevice: boolean}[];
  activeVoice: string;
  toggle(): void;
}
```

- **Cues** are rebuilt with `useMemo` when `rows` or the rounded duration change.
- **Translations** are kept in a `Map` keyed by `start|text`, so they survive a cue rebuild. The map is cleared
  when `videoUrl` changes. Nothing is written to IndexedDB.
- **Engines** live in two separate states, `translator` and `speech`, each with its own cleanup effect (`destroy()`
  and `cancel()`). A voice change replaces only `speech`, so the translator and its translations survive.
  Turning off, an error, or unmount clears both. A start token stops a slow start from switching the dub back on after the user
  turned it off.
- **Timing.** While playing, the hook ticks on every rendered frame with `requestVideoFrameCallback`
  (`requestAnimationFrame` where missing), so a line starts within one frame of its cue. `timeupdate` (~4×/s)
  stays as a fallback because frame callbacks stop in background tabs. A finished line, a finished translation
  batch and `seeked` also tick. Only one translation batch runs at a time.
- **Holding.** On `hold` the hook calls `video.pause()` itself and marks it (`ownPause`), so its own `pause` event
  does not silence the voice. When the line finishes, the next tick speaks the waiting line and calls
  `video.play()` (`ownPlay`). A `play` the learner triggers during a hold is treated as *skip*. A learner `pause`
  or `seeking` silences the voice and drops the hold. Turning the dub off mid-hold resumes the video.
- `holdReason` is pushed to React only when it changes, so per-frame ticks do not re-render the player.
  `player.tsx` passes it to `VideoStage` as `statusPill`, shown where the OSD pill appears.
- **A translation error** stops the dub and shows the error. An aborted batch (turning off, changing video) is
  ignored.

In [player.tsx](../../../src/extension/ui/features/player/player.tsx) the video's volume is `volume * hindiDub.duckFactor` in three
places: the effect that reacts to the duck factor, `applyVolume`, and `onLoadedMetadata`. The saved volume
preference is never ducked.

## 14.8 Testing

[tests/unit/dubbing.test.js](../../../tests/unit/dubbing.test.js) runs in Node (`npm test`):

| Test | Covers |
| --- | --- |
| `buildDubCues …` | Sentence merging, cue ends, gap split, length cap |
| `dubCueIndexAt …` | Active cue, gaps, past the end, empty list |
| `dubSpeechRate …` | Natural rate, follows video speed only within 0.9–1.2× |
| `nextDubAction …` | Speak once; hold for the voice and for translations; no hold in gaps or at the end |
| `pendingTranslationIndexes …` | Look-ahead window, skips translated lines, batch size |
| `numbered line packing …` | Round trip, alternate numbering, mismatch → `null` |
| `normalizeDuckLevel …` | Saved duck level kept or reset to default |
| `pickHindiVoice …` | Learner's choice first, prefers Google, falls back, rejects non-Hindi |
| `createHindiTranslator …` | Hindi passthrough; `HindiTranslatorUnavailableError` with no engine |

The hook and the real voice are not covered by automated tests. To check by hand: build, reload the extension,
open a local video with English captions, turn on **Hindi audio (Beta)**, then play, pause, seek and change speed. Check that a long line makes the video wait with the *Hindi line
finishing…* pill, and that pressing Play during the wait skips to the next line.

## 14.9 Recipes

### Add a translation engine

Write a function returning `HindiTranslator` in `hindi-translator.ts` and add it to the order in
`createHindiTranslator`. Nothing else changes.

### Add an offline engine (Transformers.js)

`@huggingface/transformers` is already a dependency (Whisper uses it). A fully offline path could be:

- Translation: an NLLB or OPUS-MT ONNX model in a web worker, like
  [whisper-worker.ts](../../../src/extension/backend/platform/local/whisper-worker.ts), behind `HindiTranslator`.
- Speech: an MMS-TTS model in a worker that returns PCM, played with Web Audio, behind `HindiSpeech`.

Before shipping either, check: `facebook/nllb-200-*` and `facebook/mms-tts-*` are **CC-BY-NC 4.0**
(non-commercial). They are also large (hundreds of MB) to download on first use. Add the worker entry to
[scripts/build.mjs](../../../scripts/build.mjs) like `whisper-worker`.

### Another target language

The planning in `dubbing.ts` is language-neutral. A second language needs a
translator target code, a voice filter, and a menu entry. Rename the `Hindi*` types to something general first.

## 14.10 Troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| "No Hindi voice is installed" | The OS has no `hi` voice and Chrome's Google voices are not loaded | macOS: System Settings → Accessibility → Spoken Content → add Hindi (Lekha). Windows: add Hindi speech. Or use Chrome with Google voices. |
| "Hindi translation needs Chrome's built-in Translator…" | Chrome older than 138, Translator disabled, and no Gemini key | Update Chrome, or connect Gemini in the side panel. |
| Switch stuck on "Getting Hindi audio ready…" | Chrome is downloading the en→hi language pack | Wait; it continues once the pack is ready. |
| "Translating the next lines…" for long | Gemini rate limit or slow network | Lines wait rather than play untranslated. Check the Gemini key's quota. |
| The video keeps stopping | Hindi lines are longer than their English moments, especially at high video speed | Expected: the video waits so each line is heard in full. Lower the video speed, or press Play to skip a line. |
| Video paused with *Hindi line finishing…* for long | A voice that never reports the end of a line | Released automatically after 20 s (`DUB_MAX_HOLD_SECONDS`); press Play to skip sooner. |
| Each line starts a beat late | An online (Google) voice: every line is synthesised over the network | Pick an *on-device* voice in **Hindi voice**. |
| Only a female voice | Chrome's Google हिन्दी and macOS Lekha are both female; Web Speech has no male Hindi voice on most systems | A male voice needs another engine behind `HindiSpeech` (see [14.9](#149-recipes)). |
| Voice silent but phase is `on` | Player is muted or volume is 0 | The voice uses the player's volume and mute. |
