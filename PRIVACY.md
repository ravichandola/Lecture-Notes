# Privacy Policy for NoteStream

**Last Updated:** December 2026

NoteStream ("we", "our", or "the extension") is committed to protecting your privacy. This Privacy Policy explains how your information is handled when you use the NoteStream Chrome extension.

The Chrome Web Store build of NoteStream runs entirely on your device. It has no sign-in, subscriptions or payments. The account, free-plan and subscription items below apply only to the account-enabled build and the NoteStream web console.

## 1. Data We Collect and How We Use It

- **NoteStream Accounts (account-enabled build and web console only):** When you sign in, NoteStream processes your email address, workspace memberships and authentication session through Supabase. For company workspaces, authorized administrators manage invitations and product permissions. NoteStream records access and billing changes for administrative history.
- **Free plan list (account-enabled build only):** the build asks the account service which features are free, including when you are signed out. The request carries no account, lecture or device identifier.
- **Subscriptions (account-enabled build and web console only):** Razorpay processes payments and billing information for online subscriptions. NoteStream stores billing identifiers, subscription status and period dates to provide the purchased access.

- **Lecture Captions & User Queries:** When you use Study Studio AI features with your own Gemini API key connected, relevant video transcript excerpts and your prompts are sent to the Google Gemini API solely to generate responses. If you set AI to Chrome on-device only, nothing is sent to Gemini.
- **Speech Recognition Model:** When you transcribe a lecture on your device, the speech-recognition model (Whisper) is downloaded once from Hugging Face. No lecture or personal data is sent with the download, and the transcription runs on your device.
- **Screenshots & Notes:** All captured video screenshots, generated notes, quizzes, and preferences are stored locally in your browser's local storage. Screenshots are never uploaded to our servers.
- **Exam Plans & Exam Packs:** Exam dates, syllabus lectures and revision progress are stored locally in your browser. An exam pack file you import is read on your device and is not uploaded; it only lists public YouTube videos by id.
- **Review Badge & Reminders:** The due-card count on the toolbar icon and the optional daily review notification are computed on your device from your locally saved review history. No reminder data is sent to us or to any third party. The notifications permission is optional: it is requested only when you turn on the daily reminder, and you can turn it off or revoke it in Chrome at any time.
- **Hindi Audio (Beta, NoteStream Player):** When you turn on Hindi audio, the video's captions are translated by Chrome's built-in on-device Translator when available. If it is not available and you have connected a Gemini key, caption lines are sent to the Google Gemini API to be translated. The Hindi text is spoken by a voice from your browser or operating system; Chrome's Google voices may send that text to Google to synthesise speech. Translations are kept in memory only and are not stored.
- **Website Access (YouTube & Udemy):** The extension reads closed captions and video timestamps on YouTube and Udemy pages strictly to generate synchronized study notes when you activate the tool.
- **Playlist Import (YouTube):** When you paste a YouTube playlist link, the extension reads that playlist's list of videos from YouTube, using your signed-in browser session. The list is stored on your device.

## 2. Data Sharing and Selling

- We do **not** sell, rent, or trade your personal data or browsing history to third parties.
- The Chrome Web Store build sends data off your device only to Google Gemini, and only when you have connected your own key and have not set AI to Chrome on-device only. Chrome's Google voices may also process Hindi speech text, as described above.
- The account-enabled build and web console also use Supabase for account services and Razorpay for online payments.

## 3. Data Storage and Security

- Your lecture library, notes, and screenshots remain on your local device. You can view, export, or delete your saved data at any time directly from the extension's Lecture Library.

## 4. Changes to This Policy

We may update this Privacy Policy from time to time. Any updates will be reflected on this page with a revised "Last Updated" date.

## 5. Contact Us

If you have any questions about this Privacy Policy, please contact us at: [aipan.research.engineering@gmail.com](mailto:aipan.research.engineering@gmail.com)
