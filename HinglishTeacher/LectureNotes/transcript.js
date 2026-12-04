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

export const SECTION_SECONDS = 90;

export function makeSections(rows, until = Infinity) {
  const sections = new Map();
  for (const row of rows) {
    if (row.start > until) break;
    const bucket = Math.floor(row.start / SECTION_SECONDS);
    if (!sections.has(bucket)) sections.set(bucket, []);
    sections.get(bucket).push(row);
  }
  return [...sections.values()];
}

export function captionHighlights(rows) {
  const passages = [];
  let passage;
  for (const row of rows) {
    if (!passage) passage = {start: row.start, text: ''};
    passage.text = (passage.text + ' ' + row.text).trim();
    if (/[.!?।]$/.test(passage.text) || passage.text.length >= 220) {
      passages.push(passage);
      passage = undefined;
    }
  }
  if (passage) passages.push(passage);
  if (passages.length <= 3) return passages;
  return Array.from({length: 3}, (_, index) => {
    const first = Math.floor(index * passages.length / 3);
    const last = Math.floor((index + 1) * passages.length / 3);
    return passages.slice(first, last).reduce((best, item) => item.text.length > best.text.length ? item : best);
  });
}

export function videoLink(id, start) {
  return 'https://www.youtube.com/watch?v=' + encodeURIComponent(id) + '&t=' + Math.floor(start) + 's';
}
