const udemyPath = /^\/course\/[\w-]+\/learn\/lecture\/\d+\/?$/;
const udemyPrefix = 'udemy:';
const localPrefix = 'local:';
const localIdPattern = /^local:[a-z0-9][a-z0-9._-]{2,120}$/i;

export function lectureId(url: URL | null) {
  if (url?.hostname === 'www.youtube.com' && url.pathname === '/watch') return url.searchParams.get('v');
  if (url?.origin === 'https://www.udemy.com' && udemyPath.test(url.pathname)) {
    return udemyPrefix + url.pathname.replace(/\/$/, '');
  }
  if (url?.protocol === 'chrome-extension:' && url.pathname === '/player.html') {
    const extId = (globalThis as {chrome?: {runtime?: {id?: string}}}).chrome?.runtime?.id;
    if (extId && url.hostname !== extId) return null;
    return localLectureId(url.searchParams.get('video') ?? '');
  }
  return null;
}

export function udemyLecturePath(id: string) {
  const path = id.startsWith(udemyPrefix) ? id.slice(udemyPrefix.length) : '';
  return udemyPath.test(path) ? path : null;
}

export function localLectureId(id: string) {
  return localIdPattern.test(id) ? id : null;
}

export function makeLocalLectureId(file: {name: string; size: number; lastModified: number}) {
  const slug = file.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64) || 'video';
  const size = Math.max(0, Math.floor(file.size)).toString(36);
  const mtime = Math.max(0, Math.floor(file.lastModified)).toString(36);
  return `${localPrefix}${slug}-${size}-${mtime}`;
}

export function lectureSource(id: string): 'youtube' | 'udemy' | 'local' {
  if (udemyLecturePath(id)) return 'udemy';
  if (localLectureId(id)) return 'local';
  return 'youtube';
}
