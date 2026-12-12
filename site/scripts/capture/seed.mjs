// Demo data written into the extension's own storage before screenshots are taken.
// Everything runs inside an extension page (page.evaluate), so it uses the extension's real storage code.

export const captionRows = [
  {start: 12, duration: 14, text: 'Linear search checks every element one by one, taking O(n) worst-case time.'},
  {
    start: 28,
    duration: 16,
    text: 'When an array is sorted, comparing the middle element lets us throw away half the search space each step.',
  },
  {
    start: 46,
    duration: 18,
    text: 'Cutting n in half k times gives n divided by 2 to the k equals 1, so k is log base 2 of n.',
  },
  {start: 192, duration: 20, text: 'Avoid integer overflow in mid by computing lo + Math.floor((hi - lo) / 2).'},
  {
    start: 215,
    duration: 20,
    text: 'Use while (lo <= hi) when hi starts at nums.length - 1 for an inclusive closed interval.',
  },
  {start: 242, duration: 20, text: 'If nums[mid] < target, move lo to mid + 1 so mid is never checked twice.'},
];

/** Five lectures; "bsearch" is the rich one (notes, quiz, flashcards). */
export async function seedLibrary(page) {
  await page.evaluate(async rows => {
    const {writeHistory} = await import('/build/history.js');
    await chrome.storage.local.set({lectureNotesComfort: {theme: 'light'}});
    const day = 86_400_000,
      now = Date.now();
    const s0 = {
      first: 0,
      last: 60,
      topics: [
        {
          heading: 'Halving the search space on a sorted array',
          explanation:
            '**Linear search** checks every element (`O(n)`), while **binary search** compares with the middle element of a sorted array and **throws away half** of it on every step.',
          takeaway:
            'On sorted data every comparison removes 50% of the candidates — a million items take only ~20 steps.',
          caption: rows[1],
          points: [
            {
              text: 'Because the array is sorted, if `nums[mid] < target` the whole left half can be skipped.',
              evidence: rows[1],
            },
            {text: 'Solving `n / 2^k = 1` gives `k = log2(n)` steps in total.', evidence: rows[2]},
          ],
          terms: [
            {term: 'Search space', meaning: 'The active index range `[lo, hi]` where the target can still be.'},
            {term: 'O(log n)', meaning: 'Doubling the input adds only **one extra step**.'},
          ],
          diagram: {
            kind: 'flow',
            steps: [
              {label: 'Check the middle', detail: 'Compare the value at `mid` with `target`.', evidence: rows[1]},
              {label: 'Drop one half', detail: 'Smaller or bigger decides which half goes.', evidence: rows[1]},
              {label: 'Repeat until found', detail: 'The range shrinks to `n/2` each time.', evidence: rows[2]},
            ],
          },
        },
      ],
    };
    const s1 = {
      first: 180,
      last: 260,
      topics: [
        {
          heading: 'Safe midpoint and loop bounds',
          explanation:
            'Use an **inclusive interval** `[lo, hi]` and an overflow-safe midpoint to avoid infinite loops.',
          takeaway: '`mid = lo + Math.floor((hi - lo) / 2)` never overflows.',
          caption: rows[3],
          points: [
            {text: 'With `lo = 0` and `hi = nums.length - 1`, loop on `while (lo <= hi)`.', evidence: rows[4]},
            {text: 'Always move `lo = mid + 1` or `hi = mid - 1` so the loop ends.', evidence: rows[5]},
          ],
          terms: [{term: 'Loop invariant', meaning: 'A fact that stays true before every iteration.'}],
          code: {
            label: 'Binary Search (JS)',
            snippet:
              'let lo = 0, hi = nums.length - 1;\nwhile (lo <= hi) {\n  const mid = lo + ((hi - lo) >> 1);\n  if (nums[mid] === target) return mid;\n  if (nums[mid] < target) lo = mid + 1;\n  else hi = mid - 1;\n}\nreturn -1;',
          },
          example: 'Searching `12` in `[2, 5, 8, 12, 16]`: `mid = 2` (`8 < 12`), so `lo = 3`; `mid = 3` finds `12`.',
        },
      ],
    };
    const quiz = {
      kind: 'quiz',
      sectionCount: 2,
      graded: true,
      answers: [1, 0],
      questions: [
        {
          question: 'Why can binary search drop half the array after one comparison?',
          options: [
            'Because arrays are always small',
            'Because the array is sorted',
            'Because it uses hashing',
            'Because it skips duplicates',
          ],
          correctIndex: 1,
          start: 28,
          explanation: 'Sorted order tells you which half cannot hold the target.',
        },
        {
          question: 'Which midpoint formula avoids integer overflow?',
          options: ['lo + (hi - lo) / 2', '(lo + hi) / 2', 'hi - lo', 'lo * hi / 2'],
          correctIndex: 0,
          start: 192,
          explanation: 'It never adds two large indexes together.',
        },
      ],
    };
    const progress = (title, watched, dur = 420) => [
      'progress',
      {
        title,
        duration: dur,
        watchedThrough: watched,
        chapters: [
          {start: 0, title: '1. Why Binary Search Is O(log n)'},
          {start: 180, title: '2. Loop Invariants & Edge Cases'},
        ],
      },
    ];
    await writeHistory('bsearch', [
      progress('Binary Search & Time Complexity', 260),
      ['view', {language: 'english', scope: 'follow'}],
      ['rows', rows],
      ['notes:english:0', s0],
      ['notes:english:180', s1],
      ['practice:english:quiz', quiz],
      [
        'revision:english',
        {
          cards: {
            'term:search space:28': {
              intervalDays: 1,
              ease: 2.5,
              reps: 1,
              lapses: 1,
              dueAt: now - 1000,
              lastReviewedAt: now - 2 * day,
              lastRating: 'hard',
            },
          },
          weakTopics: {},
        },
      ],
    ]);
    const simple = (heading, term, meaning) => ({
      first: 0,
      last: 30,
      topics: [
        {
          heading,
          explanation: `${heading} explained with a simple example.`,
          caption: {start: 5},
          terms: [{term, meaning}],
        },
      ],
    });
    for (const [id, title, heading, term, meaning, w] of [
      [
        'graphs',
        'Graph Traversal: BFS vs DFS',
        'Breadth-first search',
        'Queue',
        'FIFO structure BFS uses to visit level by level.',
        900,
      ],
      [
        'dp',
        'Dynamic Programming — Memoization',
        'Overlapping subproblems',
        'Memoization',
        'Caching results of expensive calls.',
        400,
      ],
      [
        'nn',
        'Introduction to Neural Networks',
        'Neurons and weights',
        'Neuron',
        'A unit that combines weighted inputs.',
        1200,
      ],
      [
        'os',
        'Operating Systems: Processes & Threads',
        'Process vs thread',
        'Context switch',
        'Saving one task state and loading another.',
        100,
      ],
    ]) {
      await writeHistory(id, [
        ['progress', {title, duration: 1800, watchedThrough: w, chapters: []}],
        ['notes:english:0', simple(heading, term, meaning)],
      ]);
    }
  }, captionRows);
}

/** A playlist "DSA Finals" with three of the seeded lectures, used for the playlist and exam shots. */
export async function seedPlaylist(page) {
  await page.evaluate(async () => {
    const now = Date.now();
    const items = [
      ['graphs', 'Graph Traversal: BFS vs DFS'],
      ['dp', 'Dynamic Programming — Memoization'],
      ['bsearch', 'Binary Search & Time Complexity'],
    ];
    const playlist = {
      id: 'dsa',
      title: 'DSA Finals',
      description: '',
      createdAt: now,
      updatedAt: now,
      items: items.map(([videoId, title]) => ({videoId, title, duration: 1800, addedAt: now})),
    };
    await new Promise((resolve, reject) => {
      const r = indexedDB.open('notestream-playlists', 1);
      r.onupgradeneeded = () => {
        r.result.createObjectStore('playlists', {keyPath: 'id'});
        r.result.createObjectStore('videos', {keyPath: 'videoId'});
      };
      r.onerror = () => reject(r.error);
      r.onsuccess = () => {
        const tx = r.result.transaction('playlists', 'readwrite');
        tx.objectStore('playlists').put(playlist);
        tx.oncomplete = () => {
          r.result.close();
          resolve();
        };
      };
    });
  });
}
