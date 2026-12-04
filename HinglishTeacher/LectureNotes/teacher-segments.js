const words = text => text.trim().split(/\s+/);
const comparable = word => word.toLocaleLowerCase('en').replace(/[^\p{L}\p{N}]/gu, '');

function withoutOverlap(previous, text) {
  if (!previous) return text;
  const before = words(previous).map(comparable);
  const after = words(text);
  const normalized = after.map(comparable);
  for (let size = Math.min(before.length, after.length); size >= 2; size--) {
    if (normalized.slice(0, size).every((word, index) => word && word === before[before.length - size + index])) {
      return after.slice(size).join(' ');
    }
  }
  return previous.trim().toLocaleLowerCase('en') === text.trim().toLocaleLowerCase('en') ? '' : text;
}

// Each call is bounded to the current playback window. The cursor is the last
// caption reserved for narration, so a growing snapshot cannot enqueue it twice.
export function makeTeacherSegments(rows, {from, through, time, duration, live, ended, count}) {
  const segments = [];
  let group;
  let preceding;
  function emit(next) {
    if (!group) return;
    const estimatedEnd = group.last + Math.min(3, Math.max(1, group.lastWords / 2.8));
    const end = Math.min(duration || Infinity, next ?? Infinity, group.cueEnd ?? estimatedEnd);
    if (end > group.start) {
      segments.push({start: group.start, end, after: group.last, text: group.text});
    }
    group = undefined;
  }
  for (const [index, row] of rows.entries()) {
    if (row.start <= from) {
      preceding = row;
      continue;
    }
    if (row.start > through || segments.length >= count) break;
    const text = row.text.replace(/^>>\s*/, '').trim();
    if (!text || /^\[[^\]]+\]$|^[♪♫\s]+$/.test(text)) continue;
    if (group && row.start - group.last >= 4.5) emit(row.start);
    if (segments.length >= count) break;
    const clean = live && preceding && row.start - preceding.start < 4 ? withoutOverlap(preceding.text, text) : text;
    preceding = row;
    if (!clean) continue;
    if (!group) group = {start: row.start, text: ''};
    group.last = row.start;
    group.cueEnd = row.end;
    group.lastWords = words(clean).length;
    group.text = (group.text + ' ' + clean).trim();
    const length = words(group.text).length;
    const next = rows[index + 1]?.start;
    if ((length >= 6 && /[.!?।…]["')\]]?$/.test(group.text)) || length >= 24 ||
        (length >= 7 && row.start - group.start >= 6)) {
      emit(next);
    }
  }
  if (group && segments.length < count) {
    const next = rows.find(row => row.start > group.last)?.start;
    if (ended || (live ? time - group.last >= 4.5 : next == null || next - group.last >= 4.5)) emit(next);
  }
  return segments;
}
