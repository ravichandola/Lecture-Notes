# Lecture Notes for YouTube

## Install or update

Unzip the package. On a new install, open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and select the `LectureNotes` folder containing `manifest.json`. For an existing unpacked installation, update the complete set of files in the same folder to keep your saved history, then click **Reload**. Check that Chrome shows version **2.0.2** and reopen the side panel.

Open a YouTube lecture on desktop Chrome and click **Lecture Notes** in Chrome's Extensions menu. Keep the side panel open. The extension reads YouTube captions automatically. Turn on **CC** if the video has captions but the panel cannot detect them.

## Browse by chapter

As the lecture plays, notes automatically scroll to the topic being explained. Scroll manually or choose **Pause follow** to read at your own pace. Choose **Follow playback** to resume automatic scrolling.

For videos with YouTube chapters, the **Chapters** picker shows their titles and timestamps. Select a title to read the notes for that chapter while playback continues. Click its timestamp to jump in the video, or click **Follow playback** to bring the playing chapter back into view. Screenshots and caption references stay with their chapters.

## Resume a lecture

Open the same YouTube video again to restore your notes in both languages, screenshots, interview questions, and quiz answers from this Chrome profile. When playback is behind your saved position, **Resume at** jumps to it. Lecture history is saved locally as you go and stays available after closing the panel or restarting Chrome.

## Get notes in English or Roman Hinglish

Open **Note settings** (⋯) and select **Gemini**. Create an API key in [Google AI Studio](https://aistudio.google.com/apikey), paste it into the panel, and click **Connect**. Chrome asks once for permission to reach Gemini's API. A Gemini API project and its quota are separate from a Gemini or NotebookLM chat session.

Select **English** or **Hinglish** above the notes. Gemini generates notes for the selected language and saves completed sections in both languages. It starts with about 30 seconds of a chapter and continues in chunks of up to one minute. Videos without chapters use 30-second sections. Pausing for several seconds or reaching the end also processes the current partial section. Gemini explains unfamiliar terms and acronyms in simple words and can add examples and diagrams. Expand a diagram step to read its explanation and jump to the supporting caption. Chrome holds the API key in session storage until it restarts. Disconnect at any time to stop new requests. API usage follows your Google project's quotas and billing.

Caption highlights and screenshots work without a Gemini connection. When a transcript is available, **Note settings → Notes range → Full lecture** can process all its sections. This can consume more API quota at once.

## Practice with your notes

Click **Interview questions** to try open-ended questions, then expand each one to see a sample answer. Click **Quiz**, choose your answers, and click **Check answers** for your score, explanations, and timestamps to review. The browser scores your answers locally.

Both activities use the completed notes across chapters in the selected language. **Up to playback** uses notes available so far. **Full lecture** waits for the lecture notes to finish before generating a practice set.

## Capture and export visuals

**Auto screenshots** looks for slides, diagrams, and other useful visual changes during playback. It skips repeated frames. Click **Screenshot** next to **Export** to save the current frame. Screenshots appear inline with the matching notes. Click a screenshot timestamp to revisit it.

The extension reads the video frame when the player allows it and can crop the visible player as a fallback. If Chrome asks for access to capture the visible player, reopen the panel from the extension's toolbar icon while on the lecture. Screenshots stay in local lecture history. Gemini uses captions to generate note diagrams.

Choose **PDF**, **HTML with visuals**, or **Markdown** in **Export**, then choose **All lecture notes** or **Current chapter**. The chapter option uses the chapter open in the panel. Exports contain the saved notes in the selected language.

For **PDF**, choose **Save as PDF** in Chrome's print dialog. PDFs include the note text, expanded diagrams, screenshots, and clickable timestamps. **HTML with visuals** keeps the diagrams expandable. **Markdown** includes text, diagram explanations, and screenshot timestamps.

## Build from source

With Node.js 22.18 or newer, run `npm ci` and `npm run build` to bundle the extension. `npm run verify` runs strict TypeScript checks, tests and packaging. Reload the unpacked extension after rebuilding. `npm run package` creates the installable ZIP using the system `zip` command.

The source project includes `PROJECT_HANDOFF.md` with the architecture, storage format, release workflow, and instructions for sharing project context with a coding model.
