// Preserve bookmarks and already-open Library tabs after merging into Study Studio.
const destination = new URL('study.html', location.href);
destination.search = location.search;
destination.hash = location.hash;
if (!destination.searchParams.has('tab')) destination.searchParams.set('tab', 'notes');
location.replace(destination.href);
