const udemyPath = /^\/course\/[\w-]+\/learn\/lecture\/\d+\/?$/;
const udemyPrefix = 'udemy:';
const localPrefix = 'local:';
const webPrefix = 'web:';
/** Sites with their own adapter: their other pages are never read as generic lectures. */
const adaptedHosts = /(^|\.)(youtube\.com|udemy\.com)$/;
const localIdPattern = /^local:[a-z0-9][a-z0-9._-]{2,120}$/i;

export function lectureId(url: URL | null) {
  if (url?.hostname === 'www.youtube.com' && url.pathname === '/watch') return url.searchParams.get('v');
  if (url?.origin === 'https://www.udemy.com' && udemyPath.test(url.pathname)) {
    return udemyPrefix + url.pathname.replace(/\/$/, '');
  }
  if (
    url?.protocol === 'chrome-extension:' &&
    (url.pathname === '/extension/pages/player.html' || url.pathname === '/player.html')
  ) {
    const extId = (globalThis as {chrome?: {runtime?: {id?: string}}}).chrome?.runtime?.id;
    if (extId && url.hostname !== extId) return null;
    return localLectureId(url.searchParams.get('video') ?? '');
  }
  return null;
}

/**
 * A lecture on any other site, identified by its address without the fragment. Kept apart from `lectureId`
 * because it says nothing about the page having a video: the panel checks that before treating it as a lecture.
 */
export function webLectureId(url: URL | null) {
  if (!url || (url.protocol !== 'https:' && url.protocol !== 'http:') || adaptedHosts.test(url.hostname)) return null;
  return webPrefix + url.href.split('#')[0];
}

/** The page address of a `web:` lecture id. Only http(s), since the result is opened as a link. */
export function webLectureUrl(id: string) {
  if (!id.startsWith(webPrefix)) return null;
  const url = id.slice(webPrefix.length);
  return /^https?:\/\//i.test(url) ? url : null;
}

export function udemyLecturePath(id: string) {
  const path = id.startsWith(udemyPrefix) ? id.slice(udemyPrefix.length) : '';
  return udemyPath.test(path) ? path : null;
}

export function localLectureId(id: string) {
  return localIdPattern.test(id) ? id : null;
}

export function makeLocalLectureId(file: {name: string; size: number; lastModified: number}) {
  const slug =
    file.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64) || 'video';
  const size = Math.max(0, Math.floor(file.size)).toString(36);
  const mtime = Math.max(0, Math.floor(file.lastModified)).toString(36);
  return `${localPrefix}${slug}-${size}-${mtime}`;
}

export function lectureSource(id: string): 'youtube' | 'udemy' | 'local' | 'web' {
  if (webLectureUrl(id)) return 'web';
  if (udemyLecturePath(id)) return 'udemy';
  if (localLectureId(id)) return 'local';
  return 'youtube';
}
