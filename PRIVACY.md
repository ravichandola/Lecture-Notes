# Privacy Policy for NoteStream

**Last Updated:** December 23, 2026

NoteStream ("we", "our", or "the extension") is a Chrome extension that turns lecture videos into study notes. This policy explains what data it handles, where that data goes, and the choices you have.

## In short

- Your lectures, notes, screenshots, quizzes, flashcards and study history are stored **on your device**, in your Chrome profile. We do not receive them.
- NoteStream has **no analytics, advertising or tracking**.
- Data leaves your device only when you use a feature that needs another service: Google Gemini with **your own API key**, or the one-time download of the Whisper speech model. Section 2 lists exactly what is sent.
- We do **not** sell your data. NoteStream does not download or run any code from the internet: everything it runs ships inside the extension package.

## 1. Data that stays on your device

- **Your library:** captions, generated notes, captured screenshots, quizzes, flashcards, chats, playlists, review history, exam plans and settings. They are saved in your browser's storage (IndexedDB and Chrome extension storage) in your Chrome profile and are not uploaded to us.
- **Local video and audio files:** files you open in the NoteStream Player are read on your device. Audio is decoded on your device. When you transcribe with Whisper, the transcription also runs on your device and the audio is not uploaded.
- **Exam plans and exam packs:** exam dates, syllabus lectures and revision progress stay in your browser. An exam pack file you import is read on your device and is not uploaded; it only lists public YouTube videos by id.
- **Review badge and reminders:** the due-card count on the toolbar icon and the optional daily review notification are computed on your device from your saved review history. No reminder data is sent to us or to any third party. The notifications permission is optional: it is requested only when you turn on the daily reminder, and you can turn it off or revoke it in Chrome at any time.
- **Exports and backups:** PDF, HTML, Markdown, Notion ZIP, Anki and Library ZIP files, and the backup file, are created on your device and saved where you choose. Backups do not include your Gemini key or any sign-in.

## 2. Data sent to other services, only when you use the feature

### Google Gemini (your own API key)

If you connect a Gemini API key, the extension calls the Google Gemini API directly from your browser. Nothing passes through a NoteStream server. Only the feature you trigger sends data:

- **Notes, chapters, quizzes, flashcards, answers to your questions, rewriting, translation and review grading:** transcript excerpts, your prompts and answers, and the text of notes or flashcards involved.
- **Transcribing a local video with Gemini:** short audio clips (about 45 seconds each) of the video you chose. Choose Whisper instead to keep audio on your device.
- **Explain screenshot:** the one screenshot you ask to be explained, with a little surrounding lecture text. No other screenshot is sent.
- **Hindi audio (Beta, NoteStream Player):** captions are translated by Chrome's built-in on-device Translator when it is available. If it is not and you have connected a key, caption lines are sent to Gemini to be translated. Translations are kept in memory only.

Your API key is kept in Chrome's session storage, in memory only. It is cleared when you close Chrome or reload the extension, and it is sent only to Google as the credential for your requests. We never receive it. Google processes what you send under its own terms and privacy policy, which apply to your Gemini account and plan.

### Chrome built-in AI

When you choose Chrome's built-in AI, Chrome processes the text on your device. NoteStream does not send it anywhere.

### Hugging Face (Whisper speech model)

The first time you transcribe with Whisper, your browser downloads the speech model files from `huggingface.co` and keeps them in the browser cache. These are data files, not code. The request does not contain your audio or lecture content, but, as with any website, Hugging Face can see your IP address and which files were requested. The code that runs the model (ONNX Runtime and FFmpeg) is part of the extension and is not downloaded.

### YouTube, Udemy and other lecture pages

- NoteStream reads closed captions, chapter markers, video timestamps and video frames on the lecture pages you open it on, only to build your notes and screenshots. On YouTube and Udemy this is available on those sites; on other video pages it works only on a tab where you click the NoteStream icon.
- **YouTube playlist sync** requests the playlist pages you ask for from `youtube.com`, using your signed-in YouTube session, to list the videos. The result is saved on your device and sent nowhere else.
- Video thumbnails are loaded from YouTube's image servers.

### Text to speech

The Hindi text of the Hindi audio feature is spoken by a voice from your browser or operating system. Chrome's Google voices may send that text to Google to synthesise speech.

### NoteStream accounts (only in account-enabled builds)

The standard version of NoteStream has no sign-in and does not contact any NoteStream server. Builds configured with an account service add the following:

- **Accounts:** when you sign in or use the web console, we process your email address, workspace memberships and authentication session through Supabase. For company workspaces, authorized administrators manage invitations and product permissions. We record access and billing changes for administrative history.
- **Free plan list:** these builds ask the account service which features are free, including when you are signed out. The request carries no account, lecture or device identifier.
- **Subscriptions:** Razorpay processes payments and billing information for online subscriptions. We store billing identifiers, subscription status and period dates to provide the purchased access.

## 3. Data sharing, selling and limited use

- We do **not** sell, rent or trade your personal data or browsing history.
- We do not use or transfer your data for advertising, for profiling, for determining creditworthiness or lending, or for any purpose other than providing and improving the features described here.
- We cannot read your library, because it is stored on your device. Data you choose to send to Google Gemini, or the account services listed above, is handled by those services under their own terms.
- The use of information received from Chrome APIs adheres to the Chrome Web Store User Data Policy, including the Limited Use requirements.

## 4. Permissions

| Permission                                                  | Why NoteStream needs it                                                                                                              |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `sidePanel`                                                 | Shows your notes in Chrome's side panel next to the lecture.                                                                         |
| `activeTab`, `scripting`                                    | Read captions, video position and frames from the lecture tab you opened NoteStream on.                                              |
| `storage`                                                   | Saves settings, exam plans and study progress on your device, and keeps your Gemini key in session storage.                          |
| `alarms`                                                    | Refreshes the due-card count on the toolbar icon and schedules the optional daily reminder.                                          |
| `youtube.com`, `udemy.com/course/` (site access)            | Read captions and lecture details on lecture pages, and list playlists you sync.                                                     |
| `notifications` (optional)                                  | Only when you turn on the daily reminder.                                                                                            |
| `generativelanguage.googleapis.com` (optional site access)  | Only when you connect your own Gemini key.                                                                                           |

## 5. Security

- Requests to Google Gemini, Hugging Face and YouTube use HTTPS.
- Your Gemini key is not saved in the extension's persistent storage and is cleared when Chrome closes.
- Your saved library is protected by your Chrome profile and your device. Anyone who can open your Chrome profile can see it, so use a device account password and a separate Chrome profile if you share a computer.

## 6. Your choices and deleting your data

- Delete a saved lecture, a lecture's screenshots, or all saved data from the extension's Lecture Library and Study Studio.
- Export your data at any time (Library ZIP, backup, Markdown, PDF and more).
- Uninstalling the extension removes the data it stored in your browser.
- Revoke the optional notifications or Gemini site access in Chrome's extension settings, or remove your Gemini key in the panel.
- Data you sent to Google Gemini is governed by Google. See your Google account's activity and privacy controls.

## 7. Changes to this policy

We may update this policy from time to time. Updates appear on this page with a revised "Last Updated" date.

## 8. Contact us

If you have any questions about this Privacy Policy, please contact us at: [aipan.research.engineering@gmail.com](mailto:aipan.research.engineering@gmail.com)
