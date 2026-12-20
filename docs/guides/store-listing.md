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
| Host: `https://www.youtube.com/*`, `https://www.udemy.com/course/*` | Reads captions and lecture details on the lecture pages the user studies. When the user pastes a YouTube playlist link, it reads that playlist's video list from YouTube using the user's signed-in browser session. |
| Optional host: `https://generativelanguage.googleapis.com/*` | Requested when the user connects their own Gemini API key, to generate notes, quizzes and answers. |

## Scope of the store build

The Chrome Web Store build is local-only. It is built without `NOTESTREAM_ACCOUNT_ORIGIN`, so it has no sign-in, no account service, no subscriptions and no payment processing. Do not declare account, personal-identifier or payment data for this build. Those features belong to the account-enabled build and the web console only.

## Data use disclosures

- Website content: lecture captions are read on YouTube and Udemy. Excerpts are sent to the Google Gemini API only when the user has connected their own Gemini key and has not set AI to Chrome on-device only.
- Website content (Hindi audio, beta): caption lines may be sent to Gemini for translation when Chrome's on-device Translator is unavailable and the user has a Gemini key. The Hindi speech is produced by the browser or operating system voice, and Chrome's Google voices may send that text to Google.
- Website content (playlists): pasting a YouTube playlist link reads the playlist's video list from YouTube. Nothing is sent to the developer.
- Model download: the speech-recognition model (Whisper) is downloaded once from Hugging Face. No lecture or personal data is sent with the download. Speech recognition then runs on the device.
- User activity: flashcard reviews, quiz results, streaks, exam plans and reminder history are stored only in the user's Chrome profile. Exam pack files are read on the device and are not uploaded. They are not sent to the developer or any third party.
- Not sold, not used for unrelated purposes, and not used for creditworthiness or lending.

## Data Usage form answers (store build)

Check these against the dashboard's current questions before you submit.

- Off-device data: website content only, and only for the Gemini and Hindi-speech cases above.
- Personally identifiable information, health, financial, authentication and location: none collected.
- Certify the three statements: no sale of data, no use for unrelated purposes, no use for creditworthiness or lending.

## What's new (release notes)

- **Exam mode:** pick your exam date and syllabus (a playlist or chosen lectures) and get a day-by-day plan to the exam, with a countdown, a readiness estimate and today's checklist. The plan adjusts itself when you study ahead or miss a day.
- **Exam packs:** import a ready syllabus from a file; its lectures become a playlist and an exam plan in one step.
- **Exam-aware review and reminders:** syllabus cards come back before the exam, an "Exam only" filter in Review all, and the daily reminder shows the days left and today's plan.

- **Review all:** one flashcard session across every lecture, with daily limits you control.
- **Toolbar badge:** the NoteStream icon shows how many cards are due today.
- **Daily review reminder (optional):** a notification at a time you choose, with a streak saver. It stays quiet once today's goal is met. Turn it on in Study Studio settings.
