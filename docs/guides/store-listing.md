# Chrome Web Store listing text

Text to paste into the Chrome Web Store developer dashboard. Keep it in step with [manifest.json](../../src/extension/manifest.json) and [PRIVACY.md](../../PRIVACY.md): when a permission is added or its use changes, update this file in the same change.

## Single purpose

NoteStream turns YouTube, Udemy and local video lectures into structured study notes with screenshots, and helps the learner revise them with quizzes and spaced-repetition flashcards.

## Permission justifications

| Permission | Justification |
| --- | --- |
| `sidePanel` | The notes are shown in Chrome's side panel next to the lecture, opened from the toolbar icon. |
| `scripting` | Reads captions, chapter markers and the current video frame from the YouTube or Udemy lecture tab the user opened the panel on, to build notes and screenshots. |
| `activeTab` | Lets the user grant access to the current lecture tab from the toolbar icon, including the visible-tab screenshot fallback when the player blocks a direct frame read. |
| `storage` | Saves settings (theme, language, review limits, reminder time), exam plans and study progress on the device. |
| `alarms` | Refreshes the due-card count on the toolbar icon about once an hour and at local midnight, and schedules the optional daily review reminder at the time the user chose. |
| `notifications` (optional) | Requested only when the user turns on **Daily review reminder** in Study Studio settings. Shows one notification a day, at the user's chosen time, saying how many flashcards are due or, when the user has planned an exam, the days left and today's study minutes; clicking it opens the review or the exam plan. The count is computed on the device and nothing is sent anywhere. |
| Host: `https://www.youtube.com/*`, `https://www.udemy.com/course/*` | Reads captions and lecture details on the lecture pages the user studies. |
| Optional host: `https://generativelanguage.googleapis.com/*` | Requested when the user connects their own Gemini API key, to generate notes, quizzes and answers. |

## Remote code

Answer **No, I am not using remote code.** If the dashboard asks for a justification, use: "All JavaScript and WebAssembly (including FFmpeg and ONNX Runtime) is bundled in the package and loaded from the extension itself. The CSP is `script-src 'self' 'wasm-unsafe-eval'`. The only thing downloaded at run time is the Whisper speech model data from huggingface.co, which is data, not code."

## Short description (manifest, max 132 characters)

Turn YouTube or Udemy lectures into live structured notes, visual screenshots, and quick revision as you watch.

## Detailed description

NoteStream turns a lecture into study notes while you watch it.

Open the side panel next to a YouTube or Udemy lecture and NoteStream builds structured notes from the captions: sections, key takeaways, terms and examples, with a screenshot of the slide or board at the right moment. Notes appear live as the video plays, so you can pause, read and keep going.

WHAT YOU CAN DO
- Live notes from captions, with chapter-aware sections and screenshots
- Notes in your language, with a Hindi option
- Local video files: transcribe on your device with built-in Whisper, nothing leaves your computer
- Quizzes and spaced-repetition flashcards for every lecture, plus one Review all session across lectures
- Optional daily review reminder and a due-card count on the toolbar icon
- Exam mode: pick a date and syllabus and get a day-by-day plan
- Export your notes and screenshots
- Playlists to keep a course together

PRIVATE BY DEFAULT
- Notes, screenshots and progress are saved only in your own Chrome profile.
- No account, no ads, no analytics, no tracking.
- AI features are optional. They run only if you add your own Google Gemini API key, and then only the text or image for the action you chose is sent to Google. The key is kept in memory and cleared when Chrome closes.
- Speech recognition on your device downloads the Whisper model data once from huggingface.co. All code ships inside the extension.

NoteStream is an independent tool and is not affiliated with YouTube, Udemy or Google.

## Graphic assets

All files are in [docs/store-assets/](../store-assets/). Regenerate them from the built extension with `npm run build` and then `cd site && npm run store-assets`.

| Dashboard field | File |
| --- | --- |
| Store icon (128x128) | `store-icon-128x128.png` |
| Screenshots (1280x800, up to 5) | `1-live-notes`, `2-quiz`, `3-flashcards`, `4-review-all`, `5-library` (`-1280x800.jpg`) |
| Small promo tile (440x280) | `small-promo-tile-440x280.jpg` |
| Marquee promo tile (1400x560, optional) | `marquee-promo-tile-1400x560.jpg` |

The screenshots use the built-in sample lectures, so they show only demo data.

## Data use disclosures

- Website content: lecture captions are read on YouTube and Udemy (and on other video pages only where the user clicks the toolbar icon). Excerpts are sent to the Google Gemini API only when the user triggers an AI action with their own key. With a Gemini key, transcribing a local video sends short audio clips of it, and **Explain screenshot** sends that one screenshot. Gemini is never used unless the user connects a key.
- Remote resources: the Whisper speech model files (data, not code) are downloaded from `huggingface.co` the first time the user transcribes on the device. All code, including FFmpeg and ONNX Runtime, ships in the package; nothing executable is loaded from the internet.
- Authentication information: none in the standard build. The Gemini key stays in `chrome.storage.session` (memory) and is sent only to Google.
- User activity: flashcard reviews, quiz results, streaks, exam plans and reminder history are stored only in the user's Chrome profile. Exam pack files are read on the device and are not uploaded. They are not sent to the developer or any third party.
- Not sold, not used for unrelated purposes, and not used for creditworthiness or lending.

## What's new (release notes)

- **Exam mode:** pick your exam date and syllabus (a playlist or chosen lectures) and get a day-by-day plan to the exam, with a countdown, a readiness estimate and today's checklist. The plan adjusts itself when you study ahead or miss a day.
- **Exam packs:** import a ready syllabus from a file; its lectures become a playlist and an exam plan in one step.
- **Exam-aware review and reminders:** syllabus cards come back before the exam, an "Exam only" filter in Review all, and the daily reminder shows the days left and today's plan.

- **Review all:** one flashcard session across every lecture, with daily limits you control.
- **Toolbar badge:** the NoteStream icon shows how many cards are due today.
- **Daily review reminder (optional):** a notification at a time you choose, with a streak saver. It stays quiet once today's goal is met. Turn it on in Study Studio settings.
