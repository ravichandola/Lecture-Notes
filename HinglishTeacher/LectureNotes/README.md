# Lecture Notes for YouTube

## Install or update

Unzip the package. On a new install, open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and select the `LectureNotes` folder. For an existing unpacked installation, replace the files in its folder with the updated files and click **Reload** on the extensions page.

Open a YouTube lecture on desktop Chrome and click **Lecture Notes** in Chrome's Extensions menu. Keep the side panel open. The extension reads YouTube captions automatically. Turn on **CC** if the video has captions but the panel cannot detect them.

## Get AI notes in Roman Hinglish

Open **Connect Gemini for Hinglish notes** in the side panel. Create an API key in [Google AI Studio](https://aistudio.google.com/apikey), paste it into the panel, and click **Connect Gemini**. Chrome asks once for permission to reach Gemini's API. A Gemini API project and its quota are separate from a Gemini or NotebookLM chat session.

As playback passes each roughly 90-second section, the panel sends that section's captions to Google Gemini 3.1 Flash-Lite. Gemini returns topic headings, brief explanations, cited points, optional examples, and diagrams for supported flows or comparisons. The extension validates cue references before making them clickable. Filler can be skipped. Chrome holds the API key in memory-based session storage until it restarts. Disconnect at any time to stop new requests. API usage follows your Google project's quotas and billing.

Caption highlights and screenshots work without a Gemini connection. When a transcript is available, **Full lecture** can process all its sections. This can consume more API quota at once.

## Capture and export visuals

**Auto screenshots** captures up to one visible video frame per 90-second section while the lecture tab is active, for up to 120 automatic captures per lecture view. **Take screenshot** saves the current frame for that section. If the browser requests access to the tab, reopen the panel from the extension's toolbar icon while on the lecture. Keep the player visible. Click a screenshot timestamp to revisit it.

Screen capture crops to the video area. Screenshots stay in the browser panel and are never sent to Gemini. Diagrams are generated from captions. They may differ from a slide shown on screen. Notes and screenshots live in the open panel, so export before closing it or switching videos.

**Save with visuals** downloads a standalone HTML file containing headings, diagrams, screenshots and clickable YouTube references. Open it in a browser. **Save Markdown** keeps the text, the diagram labels and the screenshot timestamps.
