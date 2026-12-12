import {DEFAULT_LANGUAGE, getLanguage} from '../../domain/languages.ts';
import {chromeAiGlobals} from '../ai/capabilities.ts';

async function dataUrlToBlob(imageDataUrl: string): Promise<Blob> {
  const match = imageDataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) {
    const response = await fetch(imageDataUrl);
    return response.blob();
  }
  const binary = atob(match[2]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], {type: match[1]});
}

/**
 * Explains a captured lecture screenshot on-device using Chrome's multimodal Prompt API.
 */
export async function explainSlideWithNano(
  imageDataUrl: string,
  {language = DEFAULT_LANGUAGE, context = '', signal}: {language?: string; context?: string; signal?: AbortSignal} = {},
): Promise<string> {
  const api = chromeAiGlobals().LanguageModel;
  if (!api?.create) throw new Error('Chrome Built-in AI is unavailable in this browser.');

  const status = await api.availability({
    expectedInputs: [{type: 'image'}, {type: 'text', languages: ['en']}],
    expectedOutputs: [{type: 'text', languages: ['en']}],
  });
  if (status === 'unavailable') {
    throw new Error('On-device image understanding is unavailable on this device. Connect Gemini for slide vision.');
  }

  const blob = await dataUrlToBlob(imageDataUrl);
  const systemPrompt = [
    'Explain the visible diagram, code, formula, or key points on this lecture slide in 2–4 concise sentences.',
    getLanguage(language).instruction,
  ].join('\n\n');

  const session = await api.create({
    expectedInputs: [{type: 'image'}, {type: 'text', languages: ['en']}],
    expectedOutputs: [{type: 'text', languages: ['en']}],
    initialPrompts: [{role: 'system', content: systemPrompt}],
    signal,
  });
  try {
    const textPrompt = context
      ? `Lecture context: ${context.slice(0, 400)}\nExplain what this lecture slide shows.`
      : 'Explain what this lecture slide shows.';
    const result = await session.prompt(
      [
        {
          role: 'user',
          content: [
            {type: 'text', value: textPrompt},
            {type: 'image', value: blob},
          ],
        },
      ],
      {signal},
    );
    return result.trim();
  } finally {
    session.destroy();
  }
}
