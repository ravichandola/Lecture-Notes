# Lecture Notes

Lecture Notes is a desktop Chrome extension for learning from YouTube and Udemy lectures. Keep its side panel open while the video plays to collect captions, generate timestamped notes with Gemini, and capture useful frames. You can return to saved lectures, practice in Study Studio, and export what you have collected.

[Setup guide](SETUP.md) · [Developer handoff and architecture](docs/guides/project-handoff.md) · [Full developer documentation (HLD + LLD with diagrams)](docs/README.md)

## Contents

- [Install, update and get started](#install-update-and-get-started)
- [Use it on Udemy](#use-it-on-udemy)
- [Connect Gemini](#connect-gemini)
- [Generate and follow live notes](#generate-and-follow-live-notes)
- [Read, edit and regenerate notes](#read-edit-and-regenerate-notes)
- [Capture screenshots](#capture-screenshots)
- [Study Studio](#study-studio)
- [Flashcards and weak topics](#flashcards-and-weak-topics)
- [Exam mode](#exam-mode)
- [Saved Library and resume](#saved-library-and-resume)
- [Export notes and flashcards](#export-notes-and-flashcards)
- [Hindi audio in the NoteStream Player (beta)](#hindi-audio-in-the-notestream-player-beta)
- [Reading Comfort](#reading-comfort)
- [Progress, XP and sounds](#progress-xp-and-sounds)
- [Self-check and troubleshooting](#self-check-and-troubleshooting)
- [Privacy and local storage](#privacy-and-local-storage)
- [Build from source](#build-from-source)

## Install, update and get started

Use desktop Chrome 114 or newer. The extension appears as **Lecture Notes** on Chrome’s Extensions page.

### 1. Prepare the extension folder

- **If you have the installable ZIP**, extract it to a folder you plan to keep. The extracted folder itself contains `manifest.json`, `build/` and `extension/`. The ZIP already includes the compiled files.
- **If you have the source repository**, use its root `LectureNotes` folder. Run the following from that folder if you are starting from a fresh checkout or have changed the source. Use Node.js 22.18 or newer.

  ```sh
  npm ci
  npm run build
  ```

### 2. Load it in Chrome

1. Enter `chrome://extensions` in Chrome’s address bar.
2. Turn on **Developer mode** in the upper-right corner.
3. Click **Load unpacked** and select the folder that directly contains `manifest.json`. From the source repository, run `npm run build` and select `dist/extension`; while developing, run `npm run dev` and click **Reload** after each change. From a ZIP, select the folder you extracted it into, not the `extension/` subfolder inside it. Do not select `src/extension` from the source repository: it is unbuilt and Chrome cannot load it.
4. Confirm that **Lecture Notes** appears and is enabled. Open the puzzle-piece **Extensions** menu and click the pin next to it for toolbar access. [Chrome’s unpacked installation guide](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked)

### 3. Capture your first lecture

1. Open a regular YouTube lecture page in the same Chrome profile. Start playback and turn on **CC** if available.
2. Click the **Lecture Notes** toolbar icon while that video tab is active. The side panel opens next to the video.
3. Keep the panel open and confirm that **Caption Preview** or caption highlights appear. Use **Try Sample Lecture** for an example of generated notes, diagrams and language switching.
4. [Connect Gemini](#connect-gemini) and choose **English**, **Hinglish** or **Hindi** above **Notes**. Let the video play. As enough caption material arrives, generated sections appear and the panel follows the relevant topic.
5. Click **Screenshot** when a frame is worth saving. Use **Study Studio** to find saved lectures in the Library sidebar and review their notes and study material. Use **Export** when you want a copy of the notes.

### Use it on Udemy

1. If the extension is already installed, update the original unpacked folder, then open `chrome://extensions` and click **Reload** on **Lecture Notes**. Accept the updated site access if Chrome prompts.
2. Sign in to Udemy and open an actual video lecture on `www.udemy.com`, for example `https://www.udemy.com/course/example/learn/lecture/12345678`. Refresh the lecture tab after reloading the extension.
3. Start playback, turn on **CC** in Udemy, and open **Lecture Notes** from the Chrome toolbar. The lecture title and moving playback timer indicate that the panel detected the player.
4. Leave the panel open and let a few captions play. Look for lecture text in **Caption Preview** or in the notes. With [Gemini connected](#connect-gemini), sections generate when enough caption material is available. Select **English**, **Hinglish**, or **Hindi** to generate notes in that language.
5. Click a timestamp in the side panel to seek within the active lecture. Open the next lecture and confirm the panel follows it. Reopen the first lecture in the same Chrome profile to check its saved notes.

| What you see | What to try |
| --- | --- |
| The panel still says **Open a YouTube lecture** | Chrome is likely running the older build. Open the original unpacked folder, update the complete build, and click **Reload**. Refresh the Udemy tab and reopen the panel. |
| The panel says **Open a YouTube or Udemy lecture** on Udemy | Open the individual video lecture. Check that the address is on `www.udemy.com` and ends in `/learn/lecture/<number>`. If Chrome restricts the extension’s site access, allow it on that site. |
| The timer moves and captions are missing | Confirm that Udemy itself displays subtitles, let the lecture play through several lines, then click **Retry captions** if shown. If the panel stays empty, record the lecture URL and whether the player visibly shows CC when reporting the issue. |
| Captions appear and generated notes are missing | Check the Gemini connection and selected language, then let playback continue long enough to collect a note section. |

With on-screen captions, collection starts while the panel is open and captures lines as they appear. The panel groups notes by time on Udemy. Manual and automatic screenshots work on both YouTube and Udemy. Native chapter detection and the player Self-check are available on YouTube. Links opened from Library or exports go to the Udemy lecture page. Timestamp seeking is available within the active lecture in the side panel.

### Update an existing installation

Update the files in the original unpacked folder. For a source install, rebuild in that folder. For a ZIP update, copy the complete extracted file set into that folder, including `build/` and `extension/`. Click **Reload** on the extension’s card at `chrome://extensions`, refresh the lecture tab, and reopen the panel. Keeping the original folder and Chrome profile preserves access to your saved lectures.

If Chrome reports a missing manifest, open the extracted folder one level deeper and select the directory where `manifest.json` is visible. If the extension loads but its page is blank, check that the folder also contains `build/panel.js` and `extension/background.js`, then reload the extension.

## Connect Gemini

1. Open **Note settings** (⋯) → **Gemini** or select **Connect Gemini** in the side panel.
2. If you need a key, expand **How to get an API key** and open Google AI Studio. Sign in and copy an existing key or choose **Create API key**. Paste the key into Lecture Notes, click **Connect**, and approve Chrome’s request to reach the Gemini API. [Open the AI Studio API keys page](https://aistudio.google.com/apikey)
3. Wait for **Gemini connected**. Leave the panel open and play the lecture so eligible caption sections can be summarized.

A connected key enables generated notes, Ask, interview questions, and new quizzes. Caption preview, screenshot capture, saved notes, local flashcard review, and exports of existing material can be used without a key. Study Studio has a connection control if the current tab needs a key.

Chrome keeps the key in session storage when available. After Chrome restarts, reconnect. If session storage is unavailable, the panel can use the key while it stays open. **Disconnect Gemini** clears the active connection from the panel and removes the session key when Chrome allows it. API usage follows your Gemini project’s quota and billing.

## Generate and follow live notes

### Languages and range

Use the language selector above **Notes**. The count shown for a language is the number of saved topics.

| Option | What the generated text looks like |
| --- | --- |
| **Hinglish** | Everyday Roman Hinglish with standard English technical terms and formulas. This is the default. |
| **English** | Plain English, even when the lecture captions are in another language. |
| **Hindi (हिन्दी)** | Hindi in Devanagari, with technical terms, code identifiers and acronyms retained where useful. |

Each language has its own notes, personal edits, Ask history, practice sets, and flashcard scheduling. Switching back restores saved material for that language. A language with no saved notes needs its own generation pass. Captions and captured screenshots are shared lecture sources.

**Note settings → Notes range** appears when a usable transcript or full caption track is detected.

- **Up to playback** works with material through the furthest playback position the panel has observed. This is the default. Seeking backward keeps previously collected material available.
- **Full lecture** lets the panel generate from captions it can access ahead of playback. It can submit more requests in a short time. Keep the panel open while it processes the lecture.

Generated notes arrive in sections. For a chapter, the first section spans up to 30 seconds and later sections span up to 60 seconds. A video without chapters uses 30-second sections. An active section can start generating before its end when enough caption material is available. Pausing for about six seconds or reaching the end can make a partial section eligible. Capture and automatic generation pause during ads and seeks.

### Auto-scroll, chapters and timestamps

- **Hands-free following** starts automatically. As the lecture advances, the panel follows the relevant topic or the most recent ready notes while the next section is being written. It can move between topics within one section.
- **Pause follow** lets you read at your own pace. Scrolling manually also pauses auto-follow. Pick **Follow playback** to return to the current video position.
- **Chapter titles** in the chapter picker open that chapter’s notes while the video keeps playing. Select a chapter’s timestamp to seek the video. **Follow playback** exits manual chapter browsing.
- **Note timestamps** seek the lecture in the side panel. In Study Studio, Library and exported documents, source links open the video at the cited time. Timed sections and source links also work on videos without chapters.

## Read, edit and regenerate notes

| In a note | How to use it |
| --- | --- |
| Heading, explanation and points | Read the main idea, then use the timestamps next to supported points to revisit the original explanation. |
| **Key takeaway**, terms and examples | Review the short takeaway or term definitions when available. Terms explain unfamiliar words and acronyms using the lecture context. An example can show how to apply the idea. |
| Code snippet | Use **Copy** in the panel to copy the snippet. |
| Flow or comparison diagram | Expand a step or comparison item to read its details and open its source timestamp. |
| **View source** | Reveal the caption excerpts cited by the note. The links help you check what the lecturer said. |

**Helpful** marks the topic and locks the section against automatic replacement. **Incorrect** records a concern. You can select **Incorrect explanation**, **Wrong timestamp**, or **Unclear explanation**. New Study Studio practice sets exclude topics flagged as incorrect. The panel’s export dialog and bulk Library export also let you exclude flagged topics.

Use **+ My note** beneath a topic to add a clarification or reminder. **Edit** and **Delete** manage the personal note. Adding or editing a personal note locks the section against automatic replacement. Personal notes can be included in exports.

**Regenerate** rewrites a section using its available captions. Select **Default**, **Simpler**, **Add example**, **Shorter**, or enter a custom hint and choose **Run**. After successful regeneration, **Undo** restores the previous generated summary in the current panel session.

**Delete** on a section removes the selected language’s generated content and personal edits for that section, along with its associated screenshots. **Clear notes → Clear all** removes generated notes and personal edits across languages and clears screenshots for the lecture. The lecture’s playback history and saved study records are managed separately. Use **Generate notes** when offered to restart a cleared language from available captions. To remove the entire lecture record, use **Delete lecture** in Library.

## Capture screenshots

### Automatic and manual capture

**Note settings → Auto screenshots** enables automatic capture. The panel looks for useful visual changes, such as slides, graphs, formulas, and diagrams mentioned in nearby captions. Capture depends on what the player makes available and whether the frame is sufficiently different from saved frames. Use manual capture when a short-lived slide matters.

1. Play or pause at the frame you want.
2. In **Notes**, click **Screenshot**.
3. Open the screenshot preview in the corresponding notes section and click the timestamp to return to that frame in the lecture.

The extension first tries to read the video frame directly. If the player blocks that read, Chrome can capture the visible player as a fallback. Use the active YouTube or Udemy lecture tab, keep most of the video visible, and open the panel from the extension’s toolbar icon so Chrome can grant access. Captures are checked against the lecture identity before saving and appear under **Study Studio → Notes**, including for lectures without saved captions. If the player produces a blank capture, the extension reports it instead of saving an empty image. A flashcard can show a nearby saved screenshot from the same note section after you check its answer. A Gemini-generated diagram uses caption evidence and is available independently of screenshot capture.

## Study Studio

Open **Study Studio** from the panel header. Its **Lecture Library** sidebar searches saved lecture titles, notes, and terms. Select a lecture to use **Notes**, **Ask this lecture**, **Interview questions**, **Quiz**, and **Flashcards** in the same workspace. Use **Change lecture** to open the sidebar; long lecture titles wrap within the header. The **Library** button collapses or reopens the sidebar. Each lecture remembers its selected tab and language. Existing Library bookmarks redirect here. Generating new study material requires a connected Gemini key.

### Ask this lecture

1. Pick a suggested question or type one in **Ask this lecture**.
2. Read the answer in short claims with caption timestamps. **Go to this note** appears when a matching note is cited.
3. Ask a follow-up or use **Clear chat** to remove the saved conversation for the selected lecture and language.

Ask searches available captions and notes before calling Gemini. **Up to playback** restricts the search to the furthest observed position. **Full lecture** allows later caption material when available. If the lecture does not support an answer, the app can report that it was not found. Questions, relevant excerpts, and recent conversation context are sent to Gemini for this feature.

### Interview questions

Select **Interview questions → Generate interview questions**. A set can contain up to six open-ended questions grounded in completed notes. Try answering aloud, then expand the question for the sample answer and source timestamp. Use **Generate new interview questions** to replace the current set.

### Quiz

1. Select **Quiz → Generate quiz**. A set can contain up to ten questions with four choices each.
2. Pick one answer per question. The progress bar shows how many are answered.
3. Choose **Check answers** to see the score, which choices were correct, an explanation, and a source timestamp. Scoring happens locally.
4. Choose **Retake quiz** to reset answers for the same questions or generate a new set. Graded misses are saved for flashcard review.

Interview and quiz generation use the completed saved notes available for the selected language. Let the panel finish generating the material you want covered before requesting a new set. Reopening Study Studio restores the current saved sets and quiz answers.

## Flashcards and weak topics

Open **Study Studio → Flashcards** for a lecture in the Library sidebar. The deck is built locally from saved terms, concepts, named diagram steps and missed quiz questions. For example, a term card asks **Transformer kya hai?** in Hinglish when the notes include a definition. Generic topic titles and glossary entries without a useful definition are skipped.

1. Use **Due** for scheduled review, **Weak** when available for weak-topic cards, or **All** to browse the deck.
2. Type what you remember for a concept card, or choose an option on a quiz card.
3. Click **Check my answer**. Compare your response with the reference answer or see whether your choice was correct. An explanation, source timestamp or nearby saved screenshot appears when available.
4. Rate your recall using **Again**, **Hard**, **Good**, or **Easy**. A wrong choice or **I don’t remember** opens the answer and offers **Again** for an eligible review.

**Again** can bring the card back after up to two other reviews in the same session. The same card counts once toward the daily limit. Choose **Review tomorrow** on a retry to defer it. The end-of-session summary shows misses, cards recalled on retry, and cards left for tomorrow.

The daily limit is **20 distinct rated cards per lecture and language**. It resets at local midnight. Reviews progress through Leitner intervals of **1, 2, 4, 8 and 16 days**. **Again** returns the card to the first interval, **Hard** keeps it at its current interval with a one-day minimum, **Good** advances one interval, and **Easy** advances two. **All** stays available for browsing after the limit.

**Weak topics** accumulate quiz misses and **Again** ratings. Choose the timestamp to revisit the explanation. A topic can resolve after its known missed cards are recalled with **Good** or **Easy**. **Mastered** resolves it manually. Later misses can reopen it. Quiz misses are archived by lecture and language, so replacing a quiz keeps those cards available.

### Review all lectures

**Review all** in the Study Studio header, or **Today’s review** at the top of the Library sidebar, opens one session with the due cards from every saved lecture and language. The count on the button is the number of cards waiting today.

- Retries and quiz misses come first, then weak topics, then the cards that have waited longest. New cards are mixed in, one after every four reviews, in the order they were taught.
- Cards from different lectures alternate when possible. Each card shows its lecture and language.
- **Again** brings the card back after two others. **Review tomorrow** on a retry moves it out of today’s session.
- Each rating is saved to that lecture, so its own Flashcards tab, weak topics, XP and quests stay in step. A card rated in another tab leaves the session.
- **Studio settings → Daily review** sets the most reviews per day (30, 60, 100 or no limit; default 60), new cards per day (0, 5, 10 or 20; default 10) and **Mix lectures**. The per-lecture limit of 20 still applies.

The Today strip’s review and new-card quests open this session.

### Review reminders

- **Toolbar badge:** the NoteStream icon shows how many cards Review all has for you today. It is the same number as the button, and it clears when you are done. Turn it off in **Studio settings → Reminders → Show due count on the toolbar icon**.
- **Daily reminder (optional):** turn on **Daily review reminder** in the same place. Chrome asks once for permission to show notifications. Pick a time (default 19:00) and the days. Clicking the notification or **Review now** opens Review all; **Snooze 1 hr** brings it back an hour later.
- The reminder stays quiet when today’s goal is already met, when you reviewed in the last two hours, when nothing is due, or when Chrome was closed at the reminder time for more than three hours.
- If reminders are ignored three days in a row, they come every other day, and after a week of being ignored, once a week. **Remind me daily again** in settings restores them.
- **Streak saver:** if your streak is three days or more and the evening reminder went unanswered, one more reminder comes 2½ hours later. It is off when **Celebrations & XP** is off.
- Notifications use the language of the lecture you reviewed most recently. Lecture names appear only if you tick **Name lectures in the notification**, because others may see your screen.

| Shortcut | Action |
| --- | --- |
| **Ctrl+Enter** or **Cmd+Enter** in the answer field | Check a typed answer. |
| **Space** with focus on the card, after entering or selecting an answer | Check the answer. |
| **1**, **2**, **3**, **4** after checking | Rate **Again**, **Hard**, **Good**, or **Easy**, when the rating is available. |

Flashcard answer drafts stay in memory. Review ratings, schedules and weak topics are saved locally.

## Exam mode

Tell NoteStream when your exam is and which lectures are on the syllabus, and you get a day-by-day plan to the exam. The plan is recomputed from your real progress every time you open it, so a missed day is spread over the days that are left.

**Create an exam** with the **Exam** button in the Study Studio header, or **Plan an exam from this playlist** on an open playlist in the Library sidebar. Choose the exam name, date, study time per day (default 90 min) and study weekdays. The syllabus is a playlist, in playlist order, or lectures you pick from your library. You can keep up to 10 exams.

The exam screen shows:

- **Countdown and readiness.** Readiness is an estimate from what you have watched, revision rounds done, cards in long-term memory and open weak topics. A status line says whether the plan is on track, tight, or needs more time per day.
- **Today's checklist.** Review all, lectures to watch (with the exact range, e.g. 0:00–38:00), revision rounds, weak topics, and a mock test on the last study day. Items tick themselves from real progress. Revision rounds tick when you finish the lecture's cards for today after opening it from the checklist, or by hand with **Mark revised**. Today's list stays fixed for the day, so finishing a task does not pull in tomorrow's work.
- **Plan to the exam.** The rest of the study days with their tasks and minutes. A lecture you have never opened is estimated from its playlist duration, or 30 min if unknown, until you open it.

Exams also change **Review all**: a syllabus card is always due again before the exam, syllabus cards come first in an exam's last 7 days, and the **Exam only** filter shows just that exam's cards. With the daily reminder on, it leads with your nearest exam (for example "OS exam: 5 din bache" / "Aaj ka plan 70 min"), keeps reminding while today's plan has work left even if the review goal is met, and says "All the best! 🍀" on exam day. Clicking it opens the exam plan. The toolbar badge still counts Review all cards.

### Exam packs

An exam pack is a ready syllabus in a `.json` file. In the exam form, choose **Import exam pack…**: the pack fills in the exam name, the lectures in order and, if given, the suggested study time. You only pick the date. When you create the plan, the lectures are saved as a playlist; importing the same pack again reuses that playlist. With an empty library, **Plan an exam or import an exam pack** on the start screen opens the same form.

```json
{"format": "notestream-exam-pack", "version": 1, "title": "GATE CSE · Operating Systems",
 "suggestedDailyMinutes": 120,
 "lectures": [{"videoId": "VIDEO_ID_1", "title": "Processes", "duration": 2710}]}
```

| Field | Rules |
| --- | --- |
| `format`, `version` | Must be `notestream-exam-pack` and `1`. A higher version asks you to update the extension. |
| `title` | Exam name, up to 120 characters. |
| `lectures` | 1–500 entries, in study order. `videoId` is a YouTube video id or a YouTube video URL (`url` also works). `title` and `duration` (seconds) are optional. Other videos and repeats are skipped and counted. |
| `suggestedDailyMinutes` | Optional, 15–960. |
| `weight`, `notes` | Accepted and ignored for now. |

Files over 1 MB are refused. A sample is in [docs/examples/exam-pack.sample.json](docs/examples/exam-pack.sample.json); replace its placeholder ids with real ones. Packs only reference public videos: nothing is downloaded until you open a lecture.

## Saved Library and resume

The **Lecture Library** sidebar in **Study Studio** lists lectures saved in this Chrome profile. Search by lecture title, chapter, note text or term. Open **Manage library** for detailed search matches, storage estimates, bulk export and deletion. Sort by **Most notes**, **Largest size**, **Furthest watched**, or **Title (A–Z)**. **Refresh** in the manager reloads records and storage estimates.

| Library action | What it does |
| --- | --- |
| **Open notes** | Open the lecture’s Notes tab in the same workspace, with saved notes, screenshots and exports. |
| **Notes / Ask / Interview / Quiz / Flashcards** | Switch between the selected lecture’s notes and study tools. |
| **Resume lecture ↗** | Open YouTube at the furthest saved playback position or reopen the Udemy lecture page. |
| **Clear screenshots** | Remove the lecture’s saved frames. Its notes and practice are retained. |
| **Delete lecture** | Remove the lecture’s local records across languages, including captions, progress, notes, screenshots, chat, practice and review state, after confirmation. |

The Library shows lecture and screenshot counts, estimated saved size, and browser storage usage when available. When you reopen the same lecture, the side panel restores its history. **Resume at** appears when playback is sufficiently behind the saved position and the lecture is still resumable. Library ZIPs are portable copies for reading or importing into destination tools. Keep the original Chrome installation for access to the extension’s saved review state.

## Export notes and flashcards

### From the lecture panel

1. Select the language to export. Open the relevant chapter if you only want one chapter.
2. Click **Export** and select a format.
3. Choose **All lecture notes** or **Current chapter**. The current chapter is the one open in the panel, which can differ from where the video is playing. It is selectable when that chapter has exportable material.
4. Set the available options for screenshots, personal notes, and excluding flagged topics. Confirm **Export**.

**All lecture notes** exports the material already available for the chosen language, including saved sections beyond the current playback position. Generate any missing sections in the panel before exporting.

| Format | Result and use |
| --- | --- |
| **PDF** | Opens a print preview with text, expanded diagrams, included screenshots and clickable timestamps. Choose **Save as PDF** in Chrome’s print dialog. If it was dismissed, use **Print / Save as PDF** in the preview. A preview job expires after one hour. |
| **HTML with visuals** | Downloads a standalone HTML file with embedded styles and included screenshots. Open it in a browser to read offline and expand diagrams. Timestamp links open the source lecture. |
| **Markdown** | Downloads text, terms, notes, diagram details and timestamp links. Included screenshots appear as references. |
| **Notion (ZIP + images)** | Downloads Markdown and an `images/` folder with relative links. Keep the files together when extracting. Use the Markdown file for import and keep the images alongside it. |
| **Anki (.tsv)** | Downloads note cards and available quiz or interview questions in the selected scope. Choose **Basic** question-and-answer cards or **Cloze** for quiz cards. |

### From Library and Study Studio

- **Study Studio → Notes → Export notes** offers PDF, HTML, Markdown, Notion ZIP and Anki for the saved lecture. Set the language in the lecture header.
- **Lecture Library → Manage library → Backup & restore** downloads everything this install has saved (lectures, screenshots, flashcards, playlists, progress and settings) and restores it in another install. Your Gemini key and sign-in are not in the file.
- **Lecture Library → Manage library → Export library** lets you choose the entire library or selected lectures, choose languages, and download a **Library ZIP** or **Anki TSV**. The ZIP can include one Markdown file per available language, images, Anki cards, and a manifest listing the exported lectures. The export panel shows progress and offers **Cancel export**.
- **Flashcards → Export Anki (.tsv)** exports the current lecture and language’s review deck, including archived quiz misses present in the deck. The lecture export and bulk export build cards from available notes and saved quiz or interview sets.

For Anki import, pick the downloaded `.tsv` and use tab-separated fields. The file supplies **Front**, **Back**, **Source**, and **Tags**, with HTML enabled and source timestamps in the answer field. For Basic cards, map Front and Back to the matching fields. Map Source if your note type has a matching field. Select Anki’s Cloze note type for rows that contain cloze placeholders and map the prompt to its Text field. If an export mixes Basic and Cloze rows, import each group with its own note type. The TSV contains card content and references, while the extension’s review schedule is stored locally.

## Hindi audio in the NoteStream Player (beta)

The local video player can read a lecture aloud in Hindi while it plays. The video needs captions first: load a subtitle file or transcribe it in the player.

1. Open the gear menu in the player and turn on **Hindi audio (Beta)**.
2. The captions are translated into Hindi a few lines ahead and spoken at a calm, natural pace when each moment arrives. The original audio is turned down while the voice speaks. If a Hindi line is longer than its moment, the video waits for it (a small *Hindi line finishing…* pill shows on the video) and carries on by itself; press **Play** to skip the rest of that line.
3. Pause or seek and the voice stops; play again and the current line is read from its start. The player's volume, mute and speed apply to the voice.
4. Under the switch, **Hindi voice** picks the voice (on-device voices start each line sooner than online ones) and **Original audio while dubbing** sets how loud the lecture stays: muted, 15 %, 30 % or 50 %.

It needs two things:

- **A translator.** Chrome's built-in Translator (Chrome 138 or newer) is used first and runs on your device. Without it, a connected Gemini key is used. Lectures already in Hindi are read as they are.
- **A Hindi voice.** Chrome's *Google हिन्दी* voice or a system voice such as macOS *Lekha*. If none is found, the switch shows how to add one.

Translations are not saved, and the dubbed audio cannot be exported.

## Reading Comfort

Open **Note settings → Reading**. The options are saved for the Chrome profile and applied across the panel and Study Studio.

| Setting | Options |
| --- | --- |
| Theme | **Auto**, **Light**, **Sepia**, **Dark**. The header icon cycles through Light, Sepia and Dark. |
| Auto schedule | **Time of day** uses Light from 07:00, Sepia from 17:00 and Dark from 20:00 in local time. **System appearance** follows the browser’s light or dark preference. |
| Text size | 14, 15, 16, 18 or 20 px. The panel tries to keep the same reading position when resizing. |
| Line spacing | 1.5, 1.7 or 1.9. Devanagari text keeps a minimum line height of 1.7. |
| Reduce motion | Turns off animations, shimmer and smooth scrolling when enabled. The system Reduced Motion preference is also respected. Auto-follow still moves the view. |

Use **Reset to defaults** to return to Auto by time of day, 16 px, and 1.7 line spacing. The extension applies its reading settings at startup to reduce theme flashes.

## Progress, XP and sounds

Studying earns **XP** and builds a daily **streak**. Recalling cards correctly also earns **mastery**, which
sets your rank (Novice → Grandmaster). Everything stays on this device.

### The progress card

Click the **Lv** chip in the header of the side panel, Study Studio or the NoteStream Player.

| Part | What it shows |
| --- | --- |
| Level ring | Your level. The ring fills as you approach the next level. Next to it are your rank, the XP still needed, and a bar towards the next rank. |
| Streak | Days in a row you met your daily goal, your best streak, and freezes ❄. You earn a freeze every 7 streak days and can hold 2; each covers one missed day. |
| Today's quests | Three small goals for today with their progress. Finish all three to open the 🎁 chest for bonus XP. |
| Achievements | Unlocked badges first; locked ones show 🔒. Hover a badge for its details. |

**Hide XP** in the card hides XP, streaks and celebrations everywhere. To bring them back, click
**✦ Show XP** in the header (or tick **Celebrations & XP** under **Themes**). **Reset progress** asks you to
confirm before it clears everything.

### Theme sounds

Sounds are **off** until you turn them on: open **Themes** in the header and tick **🔊 Theme sounds**.

| Setting | What it does |
| --- | --- |
| **Master** | Overall volume, 0–100%. |
| **Style** | **Match theme** gives each theme its own sound (a bell, a koto, a taiko drum, synthwave…). Or pick one style for every theme. |
| ✨ **XP gained** | Short coin sound when a card, quiz or note earns XP. |
| 🎁 **Rewards** | Level up, chest opened, achievement, quest done, daily goal met. |
| 🎓 **Lecture complete** | When you watch a lecture to the end. |
| 🏁 **Watch milestones** | At 25%, 50% and 75% watched. |
| 👆 **Button clicks** | A soft tick on each press. |

Each moment has its own on/off switch, volume slider and ▶ button to hear it. The sounds are made on
your device: no audio files are downloaded and nothing is copyrighted.

## Self-check and troubleshooting

On YouTube, open **Note settings → Self-check** to run nine read-only checks covering the active tab, player, transcript rows, text track, rolling captions, chapters, Gemini access, storage, and screenshot access. The report gives next steps per check. **Copy report** omits the video ID unless you tick **Include video ID in copied report**. Gemini’s check looks at the connection and origin permission.

| What you see | What to try |
| --- | --- |
| **Waiting for captions** | Confirm it is a desktop YouTube watch page. Turn on **CC**, open **Show transcript** if available, let the video play, then click **Retry captions**. Use Self-check to see which caption source is present. |
| Captions appear and AI notes are missing | Connect Gemini, check the selected language, and wait for an eligible section. Pause for several seconds for a partial section. If shown, use **Retry Gemini**. |
| Only the current language has notes | Select the language you want and let it generate. Switch back to see previously saved material. |
| Auto-scroll did not move | Return to **Follow playback** after manual scrolling or chapter browsing. The panel continues following as captions or a ready note become available. |
| Screenshots are missing | Open the extension from its toolbar icon on the active YouTube or Udemy lecture tab. Keep the player visible, try **Screenshot** at the desired moment, and check **Auto screenshots** under Note settings. |
| Saved lecture seems missing | Check the original unpacked installation, Chrome profile and video. Open **Library → Refresh** to reload the saved index. |
| **This export has expired** | Update the complete unpacked extension folder, reload it, close the older preview, then start a fresh export. Current PDF exports open `pdf-preview.html`. |
| No sounds play | Open **Themes** and tick **🔊 Theme sounds**; check the master slider and that moment's switch. Watch milestones and rewards also need **Celebrations & XP** on. Right after a page opens, click anything once: Chrome blocks sound until you interact. |
| The **Lv** chip is gone | XP is hidden: click **✦ Show XP** in the header. A brand-new profile shows the chip after its first XP. |
| No review reminder appeared | Check **Studio settings → Reminders**: the reminder is on, today is a chosen day, and Chrome may show notifications (chrome://settings/content/notifications and your system notification settings). It also stays quiet when the goal is met, you reviewed in the last two hours, or nothing is due. |
| Flashcards are empty or there are no cards due | Generate notes or grade a quiz to build the deck. If Due is empty, check **All**, the daily count, or the next review day. |

## Privacy and local storage

| Feature | Data used |
| --- | --- |
| Gemini note generation | Sends selected caption excerpts, chapter context, recent headings and any regeneration hint directly to Gemini. |
| New quiz or interview set | Sends the relevant completed note content to Gemini. |
| Ask | Sends the question, selected lecture excerpts and recent chat context to Gemini. |
| Screenshots, saved history, grades and flashcard review | Stored and processed in the extension’s local Chrome profile. Screenshot pixels and flashcard drafts are kept out of Gemini requests. |
| Toolbar badge and review reminders | Counted and shown on this device from your saved review state. Nothing is sent anywhere. The notifications permission is optional and only requested when you turn the reminder on. |
| Export | Builds the file locally. Exported files can include personal notes, screenshots, and video links, depending on format and options. |

The Gemini API key is session-scoped when Chrome supports session storage. Lecture data is stored in IndexedDB and tied to the extension installation and Chrome profile.

## Build from source

Use Node.js 22.18 or newer with npm. Packaging also requires the system `zip` command.

```sh
npm ci
npm run build
```

Run `npm run build`, then load or reload `dist/extension` (the folder containing `manifest.json`) in Chrome. `npm run package` creates an installable ZIP in `dist/`. Both fail if the build or ZIP could load code from outside the package, which the Chrome Web Store rejects: FFmpeg and ONNX Runtime ship in `build/`, and the CDN fallbacks inside those libraries are removed at build time. To check a ZIP yourself, run `npm run check:remote-code -- <path>`. `npm run verify` runs strict TypeScript checks, the build, local tests, Playwright Chromium tests and packaging in sequence. See the [developer handoff](docs/guides/project-handoff.md) for file locations, the storage schema, and verification details.
