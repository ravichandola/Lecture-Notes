import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addToPlaylist,
  applyPlaylistSync,
  createPlaylist,
  isSyncStale,
  linkifyDescription,
  moveInPlaylist,
  parseYouTubePlaylistId,
  playlistNeighbours,
  playlistProgress,
  readPlaylist,
  relativeDate,
  removeFromPlaylist,
  resumeEntry,
} from '../../src/extension/backend/domain/playlist.ts';
import {
  extractJsonAssignment,
  readPlaylistChunk,
  readPlaylistHeader,
  readWatchPageMeta,
} from '../../src/extension/backend/platform/youtube/playlist-sync.ts';

const entry = (videoId, extra = {}) => ({videoId, title: 'Video ' + videoId, duration: 600, ...extra});

test('parseYouTubePlaylistId accepts playlist links, watch links and bare ids', () => {
  assert.equal(parseYouTubePlaylistId('https://www.youtube.com/playlist?list=PLabc123_-x'), 'PLabc123_-x');
  assert.equal(parseYouTubePlaylistId('https://www.youtube.com/watch?v=aaaaaaaaaaa&list=PLxyz&index=3'), 'PLxyz');
  assert.equal(parseYouTubePlaylistId('youtu.be/aaaaaaaaaaa?list=PLshort'), 'PLshort');
  assert.equal(parseYouTubePlaylistId('m.youtube.com/playlist?list=WL'), 'WL');
  assert.equal(parseYouTubePlaylistId('PLbare_ID-9'), 'PLbare_ID-9');
  assert.equal(parseYouTubePlaylistId('https://example.com/playlist?list=PLabc'), null);
  assert.equal(parseYouTubePlaylistId('https://www.youtube.com/watch?v=aaaaaaaaaaa'), null);
  assert.equal(parseYouTubePlaylistId('   '), null);
});

test('playlist editing adds without duplicates, removes and reorders', () => {
  let list = createPlaylist('  DSA  ', 1, 'p1');
  assert.equal(list.title, 'DSA');
  list = addToPlaylist(list, [entry('a'), entry('b'), entry('a')], 2);
  assert.deepEqual(
    list.items.map(item => item.videoId),
    ['a', 'b'],
  );
  assert.equal(addToPlaylist(list, [entry('b')], 3), list, 'unchanged playlists keep their identity');
  list = addToPlaylist(list, [entry('local:lecture-1-2-3')], 4);
  list = moveInPlaylist(list, 'local:lecture-1-2-3', -5, 5);
  assert.deepEqual(
    list.items.map(item => item.videoId),
    ['local:lecture-1-2-3', 'a', 'b'],
  );
  list = removeFromPlaylist(list, 'a', 6);
  assert.deepEqual(
    list.items.map(item => item.videoId),
    ['local:lecture-1-2-3', 'b'],
  );
  assert.equal(list.updatedAt, 6);
  const {previous, next, index} = playlistNeighbours(list, 'b');
  assert.equal(index, 1);
  assert.equal(previous.videoId, 'local:lecture-1-2-3');
  assert.equal(next, undefined);
});

test('sync follows YouTube order, drops removed videos and keeps hand-added local files', () => {
  let list = createPlaylist('Mine', 1, 'p1');
  list = addToPlaylist(list, [entry('aaaaaaaaaaa'), entry('bbbbbbbbbbb'), entry('local:notes-1-2-3')], 10);
  const synced = applyPlaylistSync(
    list,
    {
      title: 'Course',
      channel: 'Prof',
      items: [entry('ccccccccccc'), entry('aaaaaaaaaaa')],
    },
    'PLcourse',
    20,
  );
  assert.deepEqual(
    synced.items.map(item => item.videoId),
    ['ccccccccccc', 'aaaaaaaaaaa', 'local:notes-1-2-3'],
  );
  assert.equal(synced.items[1].addedAt, 10, 'existing entries keep when they were added');
  assert.equal(synced.items[0].addedAt, 20);
  assert.equal(synced.title, 'Course');
  assert.deepEqual(synced.source, {kind: 'youtube', listId: 'PLcourse', syncedAt: 20, channel: 'Prof'});
  assert.equal(isSyncStale(synced, 20 + 60_000), false);
  assert.equal(isSyncStale(synced, 20 + 13 * 3600_000), true);
  assert.equal(isSyncStale(list, Date.now()), false, 'hand-made playlists never auto-sync');
});

test('readPlaylist decodes stored values defensively', () => {
  assert.equal(readPlaylist(null), undefined);
  assert.equal(readPlaylist({title: 'x'}), undefined);
  const decoded = readPlaylist({
    id: 'p',
    title: '',
    items: [{videoId: 'a', duration: 'x'}, null, {videoId: 'a'}, {videoId: 'b', title: 'B', duration: 12}],
    source: {kind: 'youtube', listId: 'bad id!'},
  });
  assert.equal(decoded.title, 'Untitled playlist');
  assert.deepEqual(
    decoded.items.map(item => [item.videoId, item.title, item.duration]),
    [
      ['a', 'a', 0],
      ['b', 'B', 12],
    ],
  );
  assert.equal(decoded.source, undefined);
});

test('progress and resume use saved lecture progress', () => {
  const list = addToPlaylist(createPlaylist('P', 1, 'p'), [entry('a'), entry('b'), entry('c')], 1);
  const watched = new Map([
    ['a', {watchedThrough: 590, duration: 600}],
    ['b', {watchedThrough: 100, duration: 600}],
  ]);
  assert.deepEqual(playlistProgress(list, watched), {done: 1, started: 2, total: 3});
  assert.equal(resumeEntry(list, watched).videoId, 'b');
  assert.equal(
    resumeEntry(
      list,
      new Map([
        ['a', {watchedThrough: 600, duration: 600}],
        ['b', {watchedThrough: 600, duration: 600}],
        ['c', {watchedThrough: 600, duration: 600}],
      ]),
    ).videoId,
    'a',
  );
});

test('linkifyDescription finds links, timestamps and hashtags but not lookalikes', () => {
  const parts = linkifyDescription(
    'Notes: https://example.com/a?b=1.\n0:00 Intro\n1:02:03 Trees #DSA ratio 3:2:1 v1.2:30x',
  );
  const kinds = parts
    .filter(part => part.kind !== 'text')
    .map(part => [part.kind, part.text, part.seconds ?? part.href]);
  assert.deepEqual(kinds, [
    ['link', 'https://example.com/a?b=1', 'https://example.com/a?b=1'],
    ['time', '0:00', 0],
    ['time', '1:02:03', 3723],
    ['hashtag', '#DSA', undefined],
  ]);
  assert.equal(
    parts.map(part => part.text).join(''),
    'Notes: https://example.com/a?b=1.\n0:00 Intro\n1:02:03 Trees #DSA ratio 3:2:1 v1.2:30x',
  );
  assert.deepEqual(linkifyDescription('javascript:alert(1) 9:75'), [{kind: 'text', text: 'javascript:alert(1) 9:75'}]);
});

test('relativeDate reads like YouTube', () => {
  const now = Date.parse('2026-12-08T12:00:00Z');
  assert.equal(relativeDate('2026-12-08', now), 'today');
  assert.equal(relativeDate('2026-12-05', now), '3 days ago');
  assert.equal(relativeDate('2025-11-01', now), '1 year ago');
  assert.equal(relativeDate('nope', now), '');
});

const playlistPage = `<html><script>var ytcfg={};ytcfg.set({"INNERTUBE_API_KEY":"KEY_1","INNERTUBE_CLIENT_VERSION":"2.2026"});</script>
<script nonce="x">var ytInitialData = {"metadata":{"playlistMetadataRenderer":{"title":"Graph Theory","description":"All lectures"}},
"header":{"playlistHeaderRenderer":{"ownerText":{"runs":[{"text":"Prof \\"Q\\" {brace}"}]}}},
"contents":{"x":[{"playlistVideoRenderer":{"videoId":"aaaaaaaaaaa","title":{"runs":[{"text":"BFS"}]},"lengthSeconds":"754",
"shortBylineText":{"runs":[{"text":"Prof"}]},"thumbnail":{"thumbnails":[{"url":"https://i.ytimg.com/vi/aaaaaaaaaaa/default.jpg?sqp=1"}]}}},
{"playlistVideoRenderer":{"videoId":"bbbbbbbbbbb","title":{"simpleText":"[Private video]"},"isPlayable":false}},
{"playlistVideoRenderer":{"videoId":"ccccccccccc","title":{"runs":[{"text":"DFS"}]},"lengthText":{"simpleText":"1:02:03"}}},
{"continuationItemRenderer":{"continuationEndpoint":{"continuationCommand":{"token":"NEXT_TOKEN"}}}}]}};</script></html>`;

test('playlist pages parse into entries, header and continuation', () => {
  const data = extractJsonAssignment(playlistPage, 'ytInitialData');
  assert.ok(data, 'object literal with escaped quotes and braces in strings is extracted');
  const header = readPlaylistHeader(data);
  assert.equal(header.title, 'Graph Theory');
  assert.equal(header.description, 'All lectures');
  assert.equal(header.channel, 'Prof "Q" {brace}');
  const chunk = readPlaylistChunk(data);
  assert.equal(chunk.continuation, 'NEXT_TOKEN');
  assert.deepEqual(chunk.items, [
    {
      videoId: 'aaaaaaaaaaa',
      title: 'BFS',
      duration: 754,
      channel: 'Prof',
      thumbnail: 'https://i.ytimg.com/vi/aaaaaaaaaaa/default.jpg',
    },
    {videoId: 'ccccccccccc', title: 'DFS', duration: 3723, channel: undefined, thumbnail: undefined},
  ]);
  assert.equal(extractJsonAssignment('<html>consent</html>', 'ytInitialData'), undefined);
});

test('watch pages give the description, channel and publish date', () => {
  const html = `<script>var ytInitialPlayerResponse = {"videoDetails":{"videoId":"aaaaaaaaaaa","title":"BFS","shortDescription":"Line 1\\n0:30 Queue",
"author":"Prof","lengthSeconds":"754","thumbnail":{"thumbnails":[{"url":"https://i.ytimg.com/a.jpg"}]}},
"microformat":{"playerMicroformatRenderer":{"publishDate":"2024-03-01T00:00:00-08:00"}}};var meta = 1;</script>`;
  const meta = readWatchPageMeta('aaaaaaaaaaa', html);
  assert.equal(meta.description, 'Line 1\n0:30 Queue');
  assert.equal(meta.channel, 'Prof');
  assert.equal(meta.publishedAt, '2024-03-01');
  assert.equal(meta.duration, 754);
  assert.equal(meta.edited, false);
  assert.equal(readWatchPageMeta('bbbbbbbbbbb', html), undefined, 'a page for another video is ignored');
});
