const udemyPath = /^\/course\/[\w-]+\/learn\/lecture\/\d+\/?$/;
const udemyPrefix = 'udemy:';

export function lectureId(url: URL | null) {
  if (url?.hostname === 'www.youtube.com' && url.pathname === '/watch') return url.searchParams.get('v');
  if (url?.origin === 'https://www.udemy.com' && udemyPath.test(url.pathname)) {
    return udemyPrefix + url.pathname.replace(/\/$/, '');
  }
  return null;
}

export function udemyLecturePath(id: string) {
  const path = id.startsWith(udemyPrefix) ? id.slice(udemyPrefix.length) : '';
  return udemyPath.test(path) ? path : null;
}
