export const DEFAULT_LANGUAGE = 'hinglish';

export const LANGUAGES = {
  english: {
    label: 'English',
    nativeLabel: 'English',
    script: 'latin',
    exampleLabel: 'Example',
    fontStack: '-apple-system, BlinkMacSystemFont, "Segoe UI", Inter, sans-serif',
    instruction: 'Write all text in plain English, regardless of the source language. Use short sentences, keep standard technical terms, and preserve formulas.',
  },
  hinglish: {
    label: 'Hinglish',
    nativeLabel: 'Hinglish',
    script: 'latin',
    exampleLabel: 'Samajhne ke liye example',
    fontStack: '-apple-system, BlinkMacSystemFont, "Segoe UI", Inter, sans-serif',
    instruction: 'Write all text in natural Roman Hinglish, regardless of the source language. Use everyday Hindi sentence structure and Hindi words written in Latin letters. Keep technical terms in English and preserve formulas. For style only: "Array ka index kaise kaam karta hai?" and "Array mein har item ki ek position hoti hai. Us position ko index kehte hain."',
  },
  hindi: {
    label: 'Hindi (हिन्दी)',
    nativeLabel: 'हिन्दी',
    script: 'devanagari',
    exampleLabel: 'उदाहरण',
    fontStack: '"Noto Sans Devanagari", "Kohinoor Devanagari", "Devanagari Sangam MN", "Mangal", "Nirmala UI", sans-serif',
    instruction: 'Write all headings, explanations, takeaways, points, examples, and meanings in clear, natural Hindi using Devanagari script, regardless of the source language. Keep technical terms, code identifiers, acronyms, and formulas in English (Latin letters). For style only: "Array में हर item की एक position होती है। उस position को index कहते हैं।"',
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
