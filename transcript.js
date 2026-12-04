export function timestamp(seconds) {
  const time = Math.floor(seconds);
  const parts = [Math.floor(time / 60) % 60, time % 60].map(part => String(part).padStart(2, '0'));
  if (time >= 3600) parts.unshift(String(Math.floor(time / 3600)));
  return parts.join(':');
}

export function parseTime(value) {
  const normalized = value.replace(/[०-९]/g, digit => String('०१२३४५६७८९'.indexOf(digit)));
  const match = normalized.match(/\d+(?::\d{2}){1,2}/);
  return match ? match[0].split(':').reduce((total, unit) => total * 60 + Number(unit), 0) : NaN;
}

export function cleanRows(rows) {
  const unique = new Map();
  for (const row of rows) {
    const text = row.text.replace(/\s+/g, ' ').trim();
    if (Number.isFinite(row.start) && row.start >= 0 && text) {
      const key = row.start + ':' + text;
      unique.set(key, {start: row.start, text});
    }
  }
  return [...unique.values()].sort((a, b) => a.start - b.start);
}

export const SECTION_SECONDS = 30;
const CHAPTER_SECTION_SECONDS = 60;

const TRANSIENT_SCRIPT_ERROR = /Frame with ID .* was removed|No tab with id|tab was closed|Receiving end does not exist|Cannot access contents|Cannot access a chrome:\/\/|back\/forward cache|Extension context invalidated/i;

export function isTransientScriptError(error) {
  const message = String(error?.message ?? error ?? '');
  return TRANSIENT_SCRIPT_ERROR.test(message);
}

export function chapterAt(chapters, time) {
  return chapters.findLast(chapter => chapter.start <= time);
}

export function sectionAt(chapters, time) {
  const chapter = chapterAt(chapters, time);
  if (!chapter || time < chapter.start + SECTION_SECONDS) {
    const start = chapter?.start ?? Math.floor(time / SECTION_SECONDS) * SECTION_SECONDS;
    return {start, limit: Math.min(start + SECTION_SECONDS, chapter?.end ?? Infinity), chapter};
  }
  const next = chapter.start + SECTION_SECONDS;
  const start = next + Math.floor((time - next) / CHAPTER_SECTION_SECONDS) * CHAPTER_SECTION_SECONDS;
  return {start, limit: Math.min(start + CHAPTER_SECTION_SECONDS, chapter.end), chapter};
}

export function makeSections(rows, until = Infinity, chapters = []) {
  const sections = new Map();
  for (const row of rows) {
    if (row.start > until) break;
    const range = sectionAt(chapters, row.start);
    if (!sections.has(range.start)) sections.set(range.start, {...range, rows: []});
    sections.get(range.start).rows.push(row);
  }
  return [...sections.values()];
}

export function captionPassages(rows) {
  const passages = [];
  let passage;
  const flush = () => {
    if (passage?.text) passages.push(passage);
    passage = undefined;
  };
  for (const row of rows) {
    if (!passage) passage = {start: row.start, text: ''};
    passage.text = (passage.text + ' ' + row.text).trim();
    if (/[.!?।…]$/.test(passage.text) || passage.text.length >= 240) flush();
  }
  flush();
  return passages;
}

const NOISE = /^(?:\[(?:music|applause|laughter|inaudible|silence)\]|♪+|🎵+)$/i;

function decodeEntities(value) {
  return value
    .replace(/<[^>]+>/g, '')
    .replace(/&#(\d+);/g, (_, digits) => String.fromCharCode(Number(digits)))
    .replace(/&#x([0-9a-f]+);/gi, (_, digits) => String.fromCharCode(parseInt(digits, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

function mergePieces(pieces) {
  const lines = [];
  for (const piece of pieces) {
    const text = piece.text.replace(/^>>\s*/, '').replace(/\s+/g, ' ').trim();
    if (!text || NOISE.test(text)) continue;
    const last = lines.at(-1);
    if (last && (text === last.text || (last.text.endsWith(text) && piece.start - last.start < 2))) continue;
    const gap = last ? piece.start - last.end : Infinity;
    if (last && gap < 1.6 && last.text.length < 170 && !/[.!?।…]$/.test(last.text)) {
      last.text = (last.text + ' ' + text).replace(/\s+/g, ' ').trim();
      last.end = Math.max(last.end, piece.end ?? piece.start);
    } else {
      lines.push({start: piece.start, end: piece.end ?? piece.start, text});
    }
  }
  return lines.map(({start, text}) => ({start, text}));
}

function rowsFromSrvXml(xml) {
  const pieces = [];
  const pattern = /<text\b([^>]*)>([\s\S]*?)<\/text>/gi;
  for (let match = pattern.exec(xml); match; match = pattern.exec(xml)) {
    const start = Number(/start="([^"]+)"/.exec(match[1])?.[1]);
    const duration = Number(/dur="([^"]+)"/.exec(match[1])?.[1]);
    const text = decodeEntities(match[2]).replace(/\s+/g, ' ').trim();
    if (!Number.isFinite(start) || !text) continue;
    pieces.push({start, end: start + (Number.isFinite(duration) ? duration : 0), text});
  }
  return mergePieces(pieces);
}

export function rowsFromCaptionPayload(payload) {
  if (payload == null) return [];
  if (typeof payload === 'string') {
    const trimmed = payload.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('<')) return rowsFromSrvXml(trimmed);
    try {
      return rowsFromCaptionPayload(JSON.parse(trimmed));
    } catch {
      return [];
    }
  }
  const events = Array.isArray(payload.events) ? payload.events : [];
  const pieces = [];
  for (const event of events) {
    if (!Array.isArray(event?.segs)) continue;
    const text = decodeEntities(event.segs.map(segment => segment?.utf8 || '').join(''))
      .replace(/\n+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!text) continue;
    const start = Math.max(0, Number(event.tStartMs) || 0) / 1000;
    const end = start + Math.max(0, Number(event.dDurationMs) || 0) / 1000;
    pieces.push({start, end, text});
  }
  return mergePieces(pieces);
}

export function videoLink(id, start) {
  return 'https://www.youtube.com/watch?v=' + encodeURIComponent(id) + '&t=' + Math.floor(start) + 's';
}
