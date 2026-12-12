import type {Language} from '../../../backend/domain/languages.ts';
import type {NoteEdits, NoteSection, NoteTopic} from '../../../backend/domain/lecture.ts';

export const SAMPLE_LECTURE = {
  id: 'sample-binary-search',
  title: 'Binary Search & Time Complexity — Sample Lecture',
  duration: 420,
  time: 95,
  paused: true,
};

export const SAMPLE_CHAPTERS = [
  {start: 0, end: 180, title: '1. Why Binary Search Is O(log n)'},
  {start: 180, end: 420, title: '2. Loop Invariants & Edge Cases'},
];

const SAMPLE_ROWS = [
  {start: 12, text: 'Linear search checks every element one by one, taking O(n) worst-case time.'},
  {
    start: 28,
    text: 'When an array is sorted, comparing the middle element lets us throw away half the search space each step.',
  },
  {start: 46, text: 'Cutting n in half k times gives n divided by 2 to the k equals 1, so k is log base 2 of n.'},
  {start: 192, text: 'Avoid integer overflow in mid by computing lo + Math.floor((hi - lo) / 2).'},
  {start: 215, text: 'Use while (lo <= hi) when hi starts at nums.length - 1 for an inclusive closed interval.'},
  {start: 242, text: 'If nums[mid] < target, move lo to mid + 1 so mid is never checked twice.'},
];

const SAMPLE_SUMMARIES: Record<Language, {sectionId: number; topics: NoteTopic[]}[]> = {
  hinglish: [
    {
      sectionId: 0,
      topics: [
        {
          heading: 'Sorted array me search space aadha karna',
          explanation:
            '**Linear search** har element check karta hai (`O(n)`), jabki **binary search** sorted array ke middle element se compare karke har step me **aadha array eliminate** kar deta hai.',
          takeaway:
            'Sorted data par har comparison search space ko 50% kam karta hai — 10 lakh items sirf ~20 steps me search ho jaate hain.',
          caption: SAMPLE_ROWS[1],
          points: [
            {
              text: 'Sorted order ki wajah se agar `nums[mid] < target` hai to left half skip ho jaata hai.',
              evidence: SAMPLE_ROWS[1],
            },
            {text: '`n / 2^k = 1` solve karne par total steps `k = log2(n)` aate hain.', evidence: SAMPLE_ROWS[2]},
          ],
          terms: [
            {term: 'Search Space', meaning: 'Wo active index range `[lo, hi]` jisme target ho sakta hai.'},
            {term: 'O(log n)', meaning: 'Input double hone par sirf **1 extra step** lagta hai.'},
          ],
          diagram: {
            kind: 'flow',
            steps: [
              {
                label: 'Middle check karo',
                detail: '`mid` index par value ko `target` se compare karein.',
                evidence: SAMPLE_ROWS[1],
              },
              {
                label: 'Half discard karo',
                detail: 'Chhota ya bada dekh kar left ya right half hata dein.',
                evidence: SAMPLE_ROWS[1],
              },
              {
                label: 'Repeat until found',
                detail: 'Har step me size `n/2` hota rehta hai (`O(log n)`).',
                evidence: SAMPLE_ROWS[2],
              },
            ],
          },
        },
      ],
    },
    {
      sectionId: 180,
      topics: [
        {
          heading: 'Safe Midpoint aur Loop Bounds',
          explanation:
            'Infinite loop aur overflow se bachne ke liye **inclusive interval** `[lo, hi]` aur overflow-safe midpoint formula use karein.',
          takeaway: '`mid = lo + Math.floor((hi - lo) / 2)` kabhi integer overflow nahi karta.',
          caption: SAMPLE_ROWS[3],
          points: [
            {
              text: '`lo = 0` aur `hi = nums.length - 1` ho to loop condition `while (lo <= hi)` rakhein.',
              evidence: SAMPLE_ROWS[4],
            },
            {
              text: '`lo = mid + 1` ya `hi = mid - 1` zaroor update karein taaki infinite loop na ho.',
              evidence: SAMPLE_ROWS[5],
            },
          ],
          code: {
            label: 'Binary Search (JS)',
            snippet:
              'let lo = 0, hi = nums.length - 1;\nwhile (lo <= hi) {\n  const mid = lo + ((hi - lo) >> 1);\n  if (nums[mid] === target) return mid;\n  if (nums[mid] < target) lo = mid + 1;\n  else hi = mid - 1;\n}\nreturn -1;',
          },
          example:
            '`[2, 5, 8, 12, 16]` me `target = 12` dhundhne par pehle `mid = 2` (`8 < 12`), phir `lo = 3`, `mid = 3` par `12` mil jaata hai.',
        },
      ],
    },
  ],
  english: [
    {
      sectionId: 0,
      topics: [
        {
          heading: 'Halving the Search Space on Sorted Arrays',
          explanation:
            '**Linear search** scans sequentially in `O(n)`, whereas **binary search** compares the middle element and discards **half the remaining array** on every step.',
          takeaway:
            'Because the data is sorted, each comparison eliminates 50% of candidates — 1M elements take at most ~20 checks.',
          caption: SAMPLE_ROWS[1],
          points: [
            {
              text: 'Sorted order guarantees everything left of `mid` is smaller when `nums[mid] < target`.',
              evidence: SAMPLE_ROWS[1],
            },
            {text: 'Solving `n / 2^k = 1` yields worst-case `O(log n)` comparisons.', evidence: SAMPLE_ROWS[2]},
          ],
          terms: [
            {term: 'Search Space', meaning: 'The active index range `[lo, hi]` that can still contain the target.'},
            {term: 'O(log n)', meaning: 'Doubling input size adds only **one comparison step**.'},
          ],
          diagram: {
            kind: 'flow',
            steps: [
              {label: 'Inspect midpoint', detail: 'Compare `nums[mid]` against `target`.', evidence: SAMPLE_ROWS[1]},
              {
                label: 'Discard half',
                detail: 'Eliminate left or right half based on ordering.',
                evidence: SAMPLE_ROWS[1],
              },
              {
                label: 'Converge',
                detail: 'Size shrinks by half each iteration until match or empty.',
                evidence: SAMPLE_ROWS[2],
              },
            ],
          },
        },
      ],
    },
    {
      sectionId: 180,
      topics: [
        {
          heading: 'Overflow-Safe Midpoint & Inclusive Bounds',
          explanation:
            'Use an **inclusive closed interval** `[lo, hi]` with `lo + Math.floor((hi - lo) / 2)` to avoid integer overflow and off-by-one bugs.',
          takeaway: 'Always advance past `mid` (`mid + 1` or `mid - 1`) so `[lo, hi]` strictly shrinks every step.',
          caption: SAMPLE_ROWS[3],
          points: [
            {
              text: 'Pair `hi = nums.length - 1` with `while (lo <= hi)` so single-element ranges are checked.',
              evidence: SAMPLE_ROWS[4],
            },
            {
              text: 'Move `lo = mid + 1` when `nums[mid] < target` to prevent infinite loops.',
              evidence: SAMPLE_ROWS[5],
            },
          ],
          code: {
            label: 'Binary Search (JS)',
            snippet:
              'let lo = 0, hi = nums.length - 1;\nwhile (lo <= hi) {\n  const mid = lo + ((hi - lo) >> 1);\n  if (nums[mid] === target) return mid;\n  if (nums[mid] < target) lo = mid + 1;\n  else hi = mid - 1;\n}\nreturn -1;',
          },
          example:
            'Searching `12` in `[2, 5, 8, 12, 16]` checks `mid = 2` (`8`), moves `lo = 3`, and hits `12` in step 2.',
        },
      ],
    },
  ],
  hindi: [
    {
      sectionId: 0,
      topics: [
        {
          heading: 'सॉर्टेड ऐरे में सर्च स्पेस को आधा करना',
          explanation:
            '**लीनियर सर्च** `O(n)` में हर तत्व जाँचता है, जबकि **बाइनरी सर्च** बीच के तत्व की तुलना करके हर चरण में **आधे ऐरे को हटा** देता है।',
          takeaway: 'हर तुलना संभावित उत्तरों को 50% कम कर देती है — 10 लाख आइटम केवल ~20 चरणों में मिल जाते हैं।',
          caption: SAMPLE_ROWS[1],
          points: [
            {
              text: 'सॉर्टेड क्रम के कारण `nums[mid] < target` होने पर पूरा बायाँ हिस्सा छोड़ा जा सकता है।',
              evidence: SAMPLE_ROWS[1],
            },
            {text: '`n / 2^k = 1` से कुल चरण `O(log n)` आते हैं।', evidence: SAMPLE_ROWS[2]},
          ],
          terms: [
            {term: 'सर्च स्पेस', meaning: 'सक्रिय इंडेक्स सीमा `[lo, hi]` जहाँ लक्ष्य मिल सकता है।'},
            {term: 'O(log n)', meaning: 'डेटा दोगुना होने पर केवल **1 अतिरिक्त चरण** जुड़ता है।'},
          ],
          diagram: {
            kind: 'flow',
            steps: [
              {label: 'मध्य बिंदु जाँचें', detail: '`nums[mid]` की तुलना `target` से करें।', evidence: SAMPLE_ROWS[1]},
              {label: 'आधा भाग हटाएँ', detail: 'तुलना के आधार पर बायाँ या दायाँ आधा छोड़ दें।', evidence: SAMPLE_ROWS[1]},
              {label: 'लूप दोहराएँ', detail: 'हर चरण में आकार `n/2` होकर उत्तर मिल जाता है।', evidence: SAMPLE_ROWS[2]},
            ],
          },
        },
      ],
    },
    {
      sectionId: 180,
      topics: [
        {
          heading: 'सुरक्षित मिडपॉइंट और लूप सीमाएँ',
          explanation:
            'ओवरफ़्लो और अनंत लूप से बचने के लिए **समावेशी अंतराल** `[lo, hi]` और `lo + Math.floor((hi - lo) / 2)` का उपयोग करें।',
          takeaway: 'हर बार `mid + 1` या `mid - 1` से सीमा घटाएँ ताकि लूप कभी न अटके।',
          caption: SAMPLE_ROWS[3],
          points: [
            {text: '`hi = nums.length - 1` के साथ `while (lo <= hi)` लिखें।', evidence: SAMPLE_ROWS[4]},
            {text: '`nums[mid] < target` होने पर `lo = mid + 1` अपडेट करें।', evidence: SAMPLE_ROWS[5]},
          ],
          code: {
            label: 'Binary Search (JS)',
            snippet:
              'let lo = 0, hi = nums.length - 1;\nwhile (lo <= hi) {\n  const mid = lo + ((hi - lo) >> 1);\n  if (nums[mid] === target) return mid;\n  if (nums[mid] < target) lo = mid + 1;\n  else hi = mid - 1;\n}\nreturn -1;',
          },
          example: '`[2, 5, 8, 12, 16]` में `12` खोजने पर `mid = 2` (`8`) के बाद सीधे `lo = 3` पर `12` मिल जाता है।',
        },
      ],
    },
  ],
};

export function buildSampleEntries(
  language: Language = 'hinglish',
  selectedChapter?: number,
  editsMap: ReadonlyMap<number, NoteEdits> = new Map(),
): NoteSection[] {
  const items = SAMPLE_SUMMARIES[language] ?? SAMPLE_SUMMARIES.hinglish;
  const entries = items.map<NoteSection>((item, idx) => {
    const chapter = SAMPLE_CHAPTERS[idx];
    const rows = SAMPLE_ROWS.filter(row => row.start >= chapter.start && row.start < chapter.end);
    return {
      id: item.sectionId,
      limit: chapter.end,
      chapter,
      start: rows[0]?.start ?? item.sectionId,
      end: rows.at(-1)?.start ?? item.sectionId,
      rows,
      frames: [],
      signature: 'sample-' + language + '-' + item.sectionId,
      state: 'ready',
      topics: item.topics,
      current: idx === 0,
      language,
      edits: editsMap.get(item.sectionId),
      canUndo: false,
      regenerating: false,
      regenError: '',
    };
  });
  return selectedChapter === undefined ? entries : entries.filter(entry => entry.chapter?.start === selectedChapter);
}
