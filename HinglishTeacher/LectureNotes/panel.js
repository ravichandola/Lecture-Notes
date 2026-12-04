import {makeSections, SECTION_SECONDS, timestamp, videoLink} from './transcript.js';
import {readLecture, seekLecture} from './youtube.js';
import {generateNotes, GEMINI_ORIGIN} from './gemini.js';
import {captureFrame} from './frames.js';
import {element, markdownNotes, sectionCard} from './cards.js';

const ui = Object.fromEntries([...document.querySelectorAll('[id]')].map(node => [node.id, node]));
const sectionNumber = start => Math.floor(start / SECTION_SECONDS);
let lecture;
let tab;
let rows = [];
let watchedThrough = 0;
let captionAttemptAt = 0;
let attemptedVideo;
let reading = false;
let key;
let aiJob;
let aiFailure = '';
let framesBusy = false;
let frameAttemptAt = 0;
let summaries = new Map();
let frames = new Map();
let cards = new Map();

function reset() {
  aiJob?.abort();
  lecture = undefined;
  rows = [];
  watchedThrough = 0;
  attemptedVideo = undefined;
  captionAttemptAt = 0;
  frameAttemptAt = 0;
  aiFailure = '';
  summaries = new Map();
  frames = new Map();
  cards = new Map();
  ui.notes.replaceChildren();
  ui.feedback.textContent = '';
  ui['frame-status'].textContent = '';
}

async function update(retry = false) {
  if (reading) return;
  reading = true;
  try {
    const [active] = await chrome.tabs.query({active: true, currentWindow: true});
    const url = active?.url ? new URL(active.url) : null;
    const id = url?.hostname === 'www.youtube.com' && url.pathname === '/watch' && url.searchParams.get('v');
    if (active?.id !== tab?.id || (lecture && lecture.id !== id)) reset();
    tab = active;
    if (!id) {
      render();
      return;
    }

    const shouldOpen = retry || attemptedVideo !== id;
    if (shouldOpen) captionAttemptAt = Date.now();
    const snapshot = await readLecture(tab.id, shouldOpen, retry || Date.now() - captionAttemptAt >= 3000);
    if (!snapshot || snapshot.id !== id) {
      render();
      return;
    }
    attemptedVideo = id;
    watchedThrough = Math.max(watchedThrough, snapshot.time);
    const keepTranscript = lecture && !lecture.live && snapshot.live;
    lecture = {...snapshot, live: keepTranscript ? false : snapshot.live};
    if (!keepTranscript && snapshot.rows.length) rows = snapshot.rows;
    render();
    void summarizeReady();
    void takeFrame();
  } catch (error) {
    render();
    ui.status.textContent = 'Could not read the YouTube tab. Reload the lecture and reopen Lecture Notes.';
    console.warn(error);
  } finally {
    reading = false;
  }
}

function sectionEntries() {
  if (!lecture) return [];
  const until = ui.scope.value === 'all' && !lecture.live ? Infinity : watchedThrough;
  const entries = new Map();
  for (const section of makeSections(rows, until)) {
    const id = sectionNumber(section[0].start);
    const summary = summaries.get(id);
    const topics = summary?.status === 'ready' ? summary.topics : undefined;
    const state = topics ? (topics.length ? 'ready' : 'skipped') :
      !key ? 'captions' : aiFailure ? 'failed' : summary?.status === 'pending' ? 'pending' : 'waiting';
    entries.set(id, {id, start: section[0].start, end: section.at(-1).start, rows: section, state, topics});
  }
  for (const [id, frame] of frames) {
    const entry = entries.get(id);
    if (entry) {
      entry.frame = frame;
      entry.end = Math.max(entry.end, frame.start);
    } else {
      entries.set(id, {id, start: frame.start, end: frame.start, rows: [], frame});
    }
  }
  return [...entries.values()].sort((a, b) => a.id - b.id);
}

function timeAnchor(start, interactive = true) {
  const videoId = lecture.id;
  const targetTab = tab.id;
  const link = element('a', timestamp(start), 'time');
  link.href = videoLink(videoId, start);
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  if (interactive) link.addEventListener('click', async event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const moved = await seekLecture(targetTab, videoId, start).catch(() => false);
    if (!moved) await chrome.tabs.create({url: link.href});
  });
  return link;
}

function render() {
  ui.title.textContent = lecture?.title || 'YouTube study companion';
  ui.load.hidden = !lecture || Boolean(rows.length);
  ui.tools.hidden = !lecture;
  ui.setup.hidden = !lecture;
  ui['setup-title'].textContent = key ? 'Gemini connected · Hinglish notes' : 'Connect Gemini for Hinglish notes';
  ui['ai-form'].hidden = Boolean(key);
  ui['ai-connected'].hidden = !key;
  ui['retry-ai'].hidden = !key || !aiFailure;
  ui.scope.options[1].disabled = Boolean(lecture?.live);
  if (lecture?.live) ui.scope.value = 'follow';
  ui.status.textContent = !lecture ? 'Open a YouTube lecture to get started.' :
    !rows.length ? 'Waiting for YouTube captions. Play the lecture or turn on CC.' :
    'Playback ' + timestamp(lecture.time) + ' · ' + (key ? 'Hinglish study notes' : 'Caption highlights');

  const visible = new Set();
  let cursor = ui.notes.firstChild;
  for (const entry of sectionEntries()) {
    if (entry.state === 'skipped' && !entry.frame) continue;
    visible.add(entry.id);
    const signature = JSON.stringify([entry.start, entry.end, entry.state, entry.topics,
      entry.state === 'ready' ? null : entry.rows, entry.frame?.start]);
    let current = cards.get(entry.id);
    if (current?.signature !== signature || current.frame !== entry.frame) {
      const node = sectionCard(entry, timeAnchor);
      const wasOpen = current?.node.querySelector('details')?.open;
      if (wasOpen && node.querySelector('details')) node.querySelector('details').open = true;
      if (current) {
        if (cursor === current.node) cursor = node;
        current.node.replaceWith(node);
      }
      current = {signature, node, frame: entry.frame};
      cards.set(entry.id, current);
    }
    if (current.node !== cursor) ui.notes.insertBefore(current.node, cursor);
    cursor = current.node.nextSibling;
  }
  for (const [id, card] of cards) {
    if (visible.has(id)) continue;
    card.node.remove();
    cards.delete(id);
  }
  ui.export.disabled = !visible.size;
  ui['export-md'].disabled = !visible.size;
}

async function summarizeReady() {
  if (!key || aiJob || aiFailure || !lecture) return;
  const job = new AbortController();
  const entry = sectionEntries().find(item => item.rows.length && !summaries.has(item.id) &&
    (lecture.ended || (!lecture.live && ui.scope.value === 'all') || watchedThrough >= (item.id + 1) * SECTION_SECONDS + 3));
  if (!entry) return;
  const readyHeadings = [...summaries.entries()]
    .filter(([id]) => id < entry.id).sort(([a], [b]) => a - b)
    .flatMap(([, item]) => item.topics?.map(topic => topic.heading) ?? []).slice(-5);
  const target = summaries;
  let deadline = false;
  aiJob = job;
  target.set(entry.id, {status: 'pending'});
  render();
  const timer = setTimeout(() => {
    deadline = true;
    job.abort();
  }, 45000);
  try {
    const topics = await generateNotes(key, entry.rows, readyHeadings, job.signal);
    if (!job.signal.aborted) {
      target.set(entry.id, {status: 'ready', topics});
      ui.feedback.textContent = '';
    }
  } catch (error) {
    target.delete(entry.id);
    if (!job.signal.aborted || (deadline && target === summaries)) {
      aiFailure = deadline ? 'Gemini ne time par response nahi diya. Dobara try karo.' :
        error instanceof SyntaxError ? 'Gemini ka response parse nahi hua. Dobara try karo.' : error.message;
      ui.feedback.textContent = aiFailure;
    }
  } finally {
    clearTimeout(timer);
    if (target.get(entry.id)?.status === 'pending') target.delete(entry.id);
    aiJob = undefined;
    render();
  }
}

async function saveSessionKey(newKey) {
  try {
    const storage = globalThis.chrome?.storage?.session;
    if (!storage) return false;
    await storage.set({geminiKey: newKey});
    return true;
  } catch {
    return false;
  }
}

async function connect(event) {
  event.preventDefault();
  const newKey = ui['api-key'].value.trim();
  if (!newKey) return;
  ui.connect.disabled = true;
  try {
    if (!await chrome.permissions.request({origins: [GEMINI_ORIGIN]})) {
      ui.feedback.textContent = 'Gemini connection needs permission to reach Google’s Gemini API.';
      return;
    }
    const saved = await saveSessionKey(newKey);
    key = newKey;
    aiFailure = '';
    ui['api-key'].value = '';
    ui.setup.open = false;
    ui.feedback.textContent = saved ? 'Gemini connected. Completed sections will be processed automatically.' :
      'Gemini connected for this panel. Reconnect when you reopen it.';
    render();
    void summarizeReady();
  } catch {
    ui.feedback.textContent = 'Could not connect Gemini. Try again.';
  } finally {
    ui.connect.disabled = false;
  }
}

async function disconnect() {
  aiJob?.abort();
  key = undefined;
  aiFailure = '';
  ui.feedback.textContent = 'Gemini disconnected.';
  render();
  try {
    await globalThis.chrome?.storage?.session?.remove?.('geminiKey');
  } catch {
    ui.feedback.textContent = 'Gemini stopped for this panel. Restart Chrome to clear the saved session key.';
  }
}

async function takeFrame(manual = false) {
  if (!lecture || framesBusy || (!manual && (!ui['auto-frames'].checked || Date.now() - frameAttemptAt < 6000))) return;
  const videoId = lecture.id;
  const tabId = tab.id;
  const currentFrames = frames;
  const current = currentFrames.get(sectionNumber(lecture.time));
  if (!manual && (current || frames.size >= 120)) return;
  framesBusy = true;
  frameAttemptAt = Date.now();
  try {
    const captured = await captureFrame(tabId, tab.windowId, videoId);
    if (currentFrames !== frames || (!manual && !ui['auto-frames'].checked)) return;
    if (captured) {
      const id = sectionNumber(captured.start);
      if (manual || !frames.has(id)) frames.set(id, captured);
      ui['frame-status'].textContent = manual ? 'Screenshot saved at ' + timestamp(captured.start) + '.' : '';
      render();
    } else if (manual) {
      ui['frame-status'].textContent = 'Keep most of the lecture video visible and try again.';
    }
  } catch {
    if (currentFrames === frames) ui['frame-status'].textContent = 'To capture frames, click Lecture Notes in Chrome’s toolbar on the YouTube tab.';
  } finally {
    framesBusy = false;
  }
}

function download(content, type, extension, videoId) {
  const url = URL.createObjectURL(new Blob([content], {type}));
  const link = element('a');
  link.href = url;
  link.download = 'lecture-notes-' + videoId.replace(/[^\w-]/g, '') + '.' + extension;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

async function saveVisualNotes() {
  const {title, id} = lecture;
  const entries = sectionEntries().filter(entry => entry.state !== 'skipped' || entry.frame);
  const content = element('main');
  content.append(element('h1', title));
  for (const entry of entries) content.append(sectionCard(entry, start => timeAnchor(start, false)));
  try {
    const css = await (await fetch(chrome.runtime.getURL('panel.css'))).text();
    const doc = document.implementation.createHTMLDocument(title);
    const charset = element('meta');
    charset.setAttribute('charset', 'utf-8');
    doc.head.prepend(charset);
    const viewport = element('meta');
    viewport.setAttribute('name', 'viewport');
    viewport.setAttribute('content', 'width=device-width, initial-scale=1');
    doc.head.append(viewport, element('style', css));
    doc.body.append(content);
    download('<!doctype html>\n' + doc.documentElement.outerHTML, 'text/html;charset=utf-8', 'html', id);
  } catch {
    ui.feedback.textContent = 'Could not export the visual notes. Try again.';
  }
}

ui.read.addEventListener('click', () => update(true));
ui.scope.addEventListener('change', () => { render(); void summarizeReady(); });
ui['ai-form'].addEventListener('submit', connect);
ui.disconnect.addEventListener('click', disconnect);
ui['retry-ai'].addEventListener('click', () => {
  aiFailure = '';
  ui.feedback.textContent = '';
  render();
  void summarizeReady();
});
ui.capture.addEventListener('click', () => takeFrame(true));
ui['auto-frames'].addEventListener('change', () => {
  ui['frame-status'].textContent = '';
  if (ui['auto-frames'].checked) {
    frameAttemptAt = 0;
    void takeFrame();
  }
});
ui.export.addEventListener('click', saveVisualNotes);
ui['export-md'].addEventListener('click', () => {
  download(markdownNotes(lecture, sectionEntries()), 'text/markdown;charset=utf-8', 'md', lecture.id);
});
async function startPanel() {
  const api = globalThis.chrome;
  try {
    key = (await api?.storage?.session?.get?.('geminiKey'))?.geminiKey;
  } catch {
    // Captions and a new Gemini connection work without a saved key.
  }
  const tabs = api?.tabs;
  if (!tabs?.query || !api.scripting?.executeScript) {
    ui.status.textContent = 'Open a YouTube lecture and launch Lecture Notes from Chrome’s Extensions menu.';
    return;
  }
  tabs.onActivated?.addListener(() => update());
  void update();
  setInterval(update, 1800);
}

void startPanel();
