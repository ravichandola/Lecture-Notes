import test from 'node:test';
import assert from 'node:assert/strict';
import {generateNotes} from '../../src/extension/backend/platform/gemini.ts';
import {
  cleanRows,
  makeSections,
  rowsFromCaptionPayload,
  timestamp,
} from '../../src/extension/backend/domain/transcript.ts';
import {buildFlashcards, buildAnkiCards, exportAnkiTsv} from '../../src/extension/backend/study/revision.ts';
import {buildNotionZipBlob} from '../../src/extension/ui/features/exports/export-packages.ts';
import {filterExportEntries, markdownNotes} from '../../src/extension/ui/features/exports/notes-export.ts';
import {retrieveLectureContext} from '../../src/extension/ui/features/study/ask-retrieval.ts';

const PROFILES = [
  {id: '01-cs-dsa', lang: 'english', duration: 2700, cuesCount: 60, chapters: 6, label: 'DSA Graphs (EN)'},
  {id: '02-math-calc', lang: 'hinglish', duration: 4800, cuesCount: 90, chapters: 8, label: 'Calculus Hinglish'},
  {id: '03-chem-dev', lang: 'hindi', duration: 2100, cuesCount: 45, chapters: 4, label: 'Organic Chem (Devanagari)'},
  {id: '04-sys-design', lang: 'english', duration: 3600, cuesCount: 70, chapters: 5, label: 'System Design'},
  {
    id: '05-python-xml',
    lang: 'english',
    duration: 1500,
    cuesCount: 25,
    chapters: 0,
    mode: 'xml',
    label: 'Python XML Captions',
  },
  {
    id: '06-history-mix',
    lang: 'hinglish',
    duration: 1800,
    cuesCount: 36,
    chapters: 3,
    label: 'Modern History Hinglish',
  },
  {
    id: '07-physics-nocc',
    lang: 'english',
    duration: 900,
    cuesCount: 0,
    chapters: 2,
    mode: 'no-captions',
    label: 'Physics No Captions',
  },
  {
    id: '08-music-noise',
    lang: 'english',
    duration: 600,
    cuesCount: 15,
    chapters: 0,
    mode: 'noise-only',
    label: 'Music/Noise Only',
  },
  {id: '09-marathon-3h', lang: 'english', duration: 12600, cuesCount: 420, chapters: 18, label: '3.5-Hour Marathon'},
  {id: '10-short-45s', lang: 'hinglish', duration: 45, cuesCount: 3, chapters: 0, label: 'Short 45s Tip'},
  {id: '11-bio-terms', lang: 'english', duration: 2400, cuesCount: 40, chapters: 4, label: 'Molecular Biology'},
  {id: '12-econ-hindi', lang: 'hindi', duration: 1800, cuesCount: 30, chapters: 3, label: 'Macroeconomics (HI)'},
  {
    id: '13-progressive-cc',
    lang: 'english',
    duration: 600,
    cuesCount: 20,
    chapters: 0,
    mode: 'progressive',
    label: 'Word-by-Word CC',
  },
  {
    id: '14-json3-cc',
    lang: 'hinglish',
    duration: 1200,
    cuesCount: 28,
    chapters: 2,
    mode: 'json3',
    label: 'JSON3 Events CC',
  },
  {id: '15-ml-code', lang: 'hinglish', duration: 3000, cuesCount: 55, chapters: 6, label: 'PyTorch Backprop'},
  {id: '16-os-locks', lang: 'english', duration: 2000, cuesCount: 42, chapters: 5, label: 'OS Mutexes & Deadlocks'},
  {id: '17-stats-bayes', lang: 'english', duration: 1600, cuesCount: 35, chapters: 3, label: 'Bayesian Statistics'},
  {
    id: '18-multilingual',
    lang: 'english',
    duration: 1000,
    cuesCount: 22,
    chapters: 2,
    mode: 'multilingual',
    label: 'Mixed Script Tech',
  },
  {id: '19-long-chapter', lang: 'hinglish', duration: 5400, cuesCount: 100, chapters: 2, label: '2 Giant Chapters'},
  {id: '20-seek-heavy', lang: 'english', duration: 3200, cuesCount: 64, chapters: 6, label: 'Non-Linear Seeking'},
];

function makeProfileRows(profile) {
  if (profile.mode === 'no-captions') return [];
  if (profile.mode === 'noise-only') {
    return rowsFromCaptionPayload({
      events: Array.from({length: profile.cuesCount}, (_, i) => ({
        tStartMs: i * 10000,
        dDurationMs: 3000,
        segs: [{utf8: i % 2 === 0 ? '[Music]' : '♪'}],
      })),
    });
  }
  if (profile.mode === 'xml') {
    const items = Array.from(
      {length: profile.cuesCount},
      (_, i) => `<text start="${i * 20}" dur="4">${profile.label} concept ${i} &amp; code</text>`,
    ).join('');
    return rowsFromCaptionPayload(`<transcript>${items}</transcript>`);
  }
  if (profile.mode === 'json3') {
    return rowsFromCaptionPayload({
      events: Array.from({length: profile.cuesCount}, (_, i) => ({
        tStartMs: i * 15000,
        dDurationMs: 4000,
        segs: [{utf8: `${profile.label} point ${i}.`}],
      })),
    });
  }
  if (profile.mode === 'progressive') {
    const raw = [];
    for (let i = 0; i < profile.cuesCount; i++) {
      raw.push({start: i * 10, text: 'Dynamic'});
      raw.push({start: i * 10, text: `Dynamic programming state ${i}`});
    }
    return cleanRows(raw);
  }
  if (profile.mode === 'multilingual') {
    return cleanRows(
      Array.from({length: profile.cuesCount}, (_, i) => ({
        start: i * 18,
        text: `アルゴリズム ${i} uses \`O(log n)\` in हिंदी / English.`,
      })),
    );
  }
  return cleanRows(
    Array.from({length: profile.cuesCount}, (_, i) => ({
      start: i * Math.max(5, Math.floor(profile.duration / Math.max(1, profile.cuesCount))),
      text: `${profile.label} explains topic ${i} with variable x_${i}.`,
    })),
  );
}

test('20-lecture reliability stress suite across languages, lengths, captions, and exports', async () => {
  const headers = {get: () => null};
  globalThis.fetch = async (_url, init) => {
    const body = JSON.parse(init.body);
    const input = JSON.parse(body.contents[0].parts[0].text);
    const count = input.captions?.length ?? 0;
    return {
      ok: true,
      status: 200,
      headers,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    topics: count
                      ? [
                          {
                            heading: 'Topic at ' + count,
                            explanation: '**Verified** from captions with `sample()`.',
                            cue: 0,
                            points: [{text: 'Point verified.', cue: Math.min(1, count - 1)}],
                            terms: [{term: 'Term ' + count, meaning: 'Core meaning.'}],
                          },
                        ]
                      : [],
                  }),
                },
              ],
            },
          },
        ],
      }),
    };
  };

  for (const profile of PROFILES) {
    const rows = makeProfileRows(profile);
    const chapters =
      profile.chapters > 0
        ? Array.from({length: profile.chapters}, (_, i) => ({
            start: i * Math.floor(profile.duration / profile.chapters),
            end: (i + 1) * Math.floor(profile.duration / profile.chapters),
            title: `Chapter ${i + 1}`,
          }))
        : [];
    const sections = makeSections(rows, Infinity, chapters);

    if (profile.mode === 'no-captions' || profile.mode === 'noise-only') {
      assert.equal(sections.length, 0, `${profile.id} should produce 0 sections cleanly`);
      continue;
    }

    assert.ok(sections.length >= 1, `${profile.id} should have sections`);
    const sampleSection = sections[0];
    const generated = await generateNotes(
      'k',
      sampleSection.rows,
      [],
      new AbortController().signal,
      sampleSection.chapter?.title,
      profile.lang,
    );
    assert.ok(generated.length >= 1, `${profile.id} generated notes`);

    const entry = {
      id: sampleSection.start,
      start: sampleSection.rows[0].start,
      end: sampleSection.rows.at(-1).start,
      chapter: sampleSection.chapter,
      state: 'ready',
      topics: generated,
      frames: [],
      edits: null,
    };

    const retrieval = retrieveLectureContext({
      question: profile.label.split(' ')[0],
      rows,
      entries: [entry],
      chapters,
      scope: 'all',
      watchedThrough: profile.duration,
    });
    assert.ok(retrieval.rows.length >= 1 || profile.mode === 'multilingual', `${profile.id} retrieval works`);

    const filtered = filterExportEntries([entry], {excludeBad: true});
    const md = markdownNotes({id: profile.id, title: profile.label}, filtered);
    assert.ok(md.includes(generated[0].heading));

    const cards = buildFlashcards({videoId: profile.id, entries: filtered, language: profile.lang});
    const anki = buildAnkiCards({
      videoId: profile.id,
      lectureTitle: profile.label,
      entries: filtered,
      revision: {cards: {}},
      language: profile.lang,
    });
    const tsv = exportAnkiTsv(anki);
    assert.ok(cards.length >= 1 && tsv.length > 0, `${profile.id} flashcards & Anki export work`);

    const zip = buildNotionZipBlob({id: profile.id, title: profile.label}, filtered);
    assert.ok(zip.size > 50, `${profile.id} Notion ZIP non-empty (${timestamp(profile.duration)})`);
  }
});
