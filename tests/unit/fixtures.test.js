import test from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {runInNewContext} from 'node:vm';
import {
  inspectChapters,
  normalizeChapterRows,
  probeChaptersDom,
} from '../../src/extension/backend/platform/youtube/chapters.ts';
import {cleanRows, parseTime} from '../../src/extension/backend/domain/transcript.ts';

function withDomFixture(fixture, fn) {
  const prevLocation = globalThis.location;
  const prevDocument = globalThis.document;
  const prevInitial = globalThis.ytInitialData;

  const makePanelNode = marker => ({
    closest: () => null,
    querySelector: sel => {
      if (sel.includes('title')) return {textContent: marker.title};
      if (sel.includes('time')) return {textContent: marker.time};
      return null;
    },
  });

  const panelNodes = (fixture.panelMarkers ?? []).map(makePanelNode);
  const descNode = fixture.description ? {textContent: fixture.description} : null;

  globalThis.location = {href: 'https://www.youtube.com/watch?v=' + fixture.videoId};
  globalThis.ytInitialData = fixture.ytInitialData ?? null;
  globalThis.document = {
    querySelector: sel => {
      if (sel === 'ytd-watch-flexy') return {getAttribute: () => fixture.videoId, data: fixture.watchData ?? null};
      if (sel === '#movie_player') {
        return {
          getVideoData: () => ({video_id: fixture.videoId}),
          getPlayerResponse: () =>
            fixture.description
              ? {videoDetails: {videoId: fixture.videoId, shortDescription: fixture.description}}
              : null,
        };
      }
      if (sel.includes('description-inline-expander')) return descNode;
      return null;
    },
    querySelectorAll: sel => {
      if (sel.includes('macro-markers')) return panelNodes;
      return [];
    },
  };

  try {
    return fn();
  } finally {
    globalThis.location = prevLocation;
    globalThis.document = prevDocument;
    globalThis.ytInitialData = prevInitial;
  }
}

const fixturesDir = join(process.cwd(), 'tests', 'unit', 'fixtures');
const fixtureFiles = readdirSync(fixturesDir)
  .filter(name => name.endsWith('.json'))
  .sort();

test('DOM fixture snapshots run dynamically for every saved YouTube snapshot', () => {
  assert.ok(fixtureFiles.length >= 5, 'expected at least 5 real-page DOM fixtures');
  for (const file of fixtureFiles) {
    const fixture = JSON.parse(readFileSync(join(fixturesDir, file), 'utf8'));
    const parsed = withDomFixture(fixture, () => normalizeChapterRows(inspectChapters(fixture.videoId)));
    const expectedSource = fixture.expected?.chapterSource ?? null;
    assert.equal(parsed?.source ?? null, expectedSource, `${file}: chapter source mismatch`);

    const gotChapters = (parsed?.chapters ?? []).map(({title, start}) => ({title, start}));
    assert.deepEqual(gotChapters, fixture.expected?.chapters ?? [], `${file}: chapters mismatch`);

    const rows = cleanRows((fixture.transcriptRows ?? []).map(r => ({start: parseTime(r.time), text: r.text})));
    assert.equal(rows.length, fixture.expected?.transcriptCount ?? 0, `${file}: transcript row count`);
  }
});

test('chapter diagnostics inject functions that run without closure access', async () => {
  const fixture = JSON.parse(readFileSync(join(fixturesDir, 'with-chapters.json'), 'utf8'));
  const previous = globalThis.chrome;
  globalThis.chrome = {
    scripting: {
      executeScript: async ({func, args = []}) => {
        return [
          {
            result: runInNewContext('(' + func.toString() + ')(...args)', {
              args,
              URL,
              document: globalThis.document,
              location: globalThis.location,
              ytInitialData: globalThis.ytInitialData,
            }),
          },
        ];
      },
    },
  };
  try {
    const result = await withDomFixture(fixture, () => probeChaptersDom(1, fixture.videoId));
    assert.equal(result.detectedSource, fixture.expected.chapterSource);
    assert.equal(result.chapterCount, fixture.expected.chapters.length);
  } finally {
    globalThis.chrome = previous;
  }
});
