export const DEFAULT_LANGUAGE = 'hinglish';

export const LANGUAGES = {
  english: {
    label: 'English',
    nativeLabel: 'English',
    script: 'latin',
    exampleLabel: 'Example',
    fontStack: '-apple-system, BlinkMacSystemFont, "Segoe UI", Inter, sans-serif',
    instruction:
      'Write all text in plain English, regardless of the source language. Use short sentences, keep standard technical terms, and preserve formulas.',
  },
  hinglish: {
    label: 'Hinglish',
    nativeLabel: 'Hinglish',
    script: 'latin',
    exampleLabel: 'Samajhne ke liye example',
    fontStack: '-apple-system, BlinkMacSystemFont, "Segoe UI", Inter, sans-serif',
    instruction:
      'Write all text in natural Roman Hinglish, regardless of the source language. Use everyday Hindi sentence structure and Hindi words written in Latin letters. Keep technical terms in English and preserve formulas. For style only: "Array ka index kaise kaam karta hai?" and "Array mein har item ki ek position hoti hai. Us position ko index kehte hain."',
  },
  hindi: {
    label: 'Hindi (हिन्दी)',
    nativeLabel: 'हिन्दी',
    script: 'devanagari',
    exampleLabel: 'उदाहरण',
    fontStack:
      '"Noto Sans Devanagari", "Kohinoor Devanagari", "Devanagari Sangam MN", "Mangal", "Nirmala UI", sans-serif',
    instruction:
      'Write all headings, explanations, takeaways, points, examples, and meanings in clear, natural Hindi using Devanagari script, regardless of the source language. Keep technical terms, code identifiers, acronyms, and formulas in English (Latin letters). For style only: "Array में हर item की एक position होती है। उस position को index कहते हैं।"',
  },
};

export type Language = keyof typeof LANGUAGES;
export const LANGUAGE_IDS = Object.keys(LANGUAGES) as Language[];

export function isSupportedLanguage(id: unknown): id is Language {
  return typeof id === 'string' && Object.hasOwn(LANGUAGES, id);
}

export function getLanguage(id: unknown) {
  return isSupportedLanguage(id) ? LANGUAGES[id] : LANGUAGES[DEFAULT_LANGUAGE];
}

export function languageLabel(id: unknown) {
  return getLanguage(id).label;
}

export function createLanguageMap<T>(factory: (id: Language) => T): Record<Language, T> {
  return Object.fromEntries(LANGUAGE_IDS.map(id => [id, factory(id)])) as Record<Language, T>;
}

/** Common Hindi function words as written in Roman script; their density separates Hinglish from English. */
const HINGLISH_MARKERS = new Set([
  'hai',
  'hain',
  'ka',
  'ki',
  'ke',
  'ko',
  'se',
  'mein',
  'aur',
  'yeh',
  'ye',
  'woh',
  'wo',
  'kya',
  'kaise',
  'kyun',
  'hota',
  'hoti',
  'hote',
  'karta',
  'karti',
  'karte',
  'karna',
  'karo',
  'kar',
  'liye',
  'bhi',
  'nahi',
  'nahin',
  'jab',
  'tab',
  'sakte',
  'sakta',
  'sakti',
  'wala',
  'wali',
  'wale',
  'iska',
  'uska',
  'iski',
  'uski',
  'apne',
  'agar',
  'matlab',
  'jaise',
  'hum',
  'aap',
  'isse',
  'usse',
  'kuch',
  'sab',
  'raha',
  'rahi',
  'rahe',
  'gaya',
  'gayi',
  'diya',
  'jata',
  'jati',
  'jate',
  'milta',
  'milti',
  'pehle',
  'baad',
  'sirf',
  'zyada',
  'kam',
  'tarah',
  'ek',
  'dono',
  'hoga',
]);

export type DetectedNoteLanguage = Language | 'unknown';

/**
 * Cheap script/lexicon check for generated notes. Code spans are ignored because identifiers are English in
 * every language. Returns 'unknown' when there is too little prose to judge, so short notes are never rejected.
 */
export function detectNoteLanguage(text: string): DetectedNoteLanguage {
  const prose = text.replace(/`[^`]*`/g, ' ').replace(/https?:\/\/\S+/g, ' ');
  const devanagari = (prose.match(/[ऀ-ॿ]/g) ?? []).length;
  const latin = (prose.match(/[A-Za-z]/g) ?? []).length;
  if (devanagari + latin < 24) return 'unknown';
  if (devanagari / (devanagari + latin) >= 0.3) return 'hindi';
  const words = prose.toLowerCase().match(/[a-z]{2,}/g) ?? [];
  if (words.length < 8) return 'unknown';
  const markers = words.filter(word => HINGLISH_MARKERS.has(word)).length;
  return markers >= 4 || markers / words.length >= 0.08 ? 'hinglish' : 'english';
}

/** Whether generated text is (or may be) in the requested note language. */
export function matchesNoteLanguage(text: string, language: unknown) {
  const detected = detectNoteLanguage(text);
  return detected === 'unknown' || detected === (isSupportedLanguage(language) ? language : DEFAULT_LANGUAGE);
}
