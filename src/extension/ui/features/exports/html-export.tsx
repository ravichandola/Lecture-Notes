import {extensionApi} from '../../../backend/platform/extension-api.ts';
import type {Lecture, NoteSection} from '../../../backend/domain/lecture.ts';
import {renderToStaticMarkup} from 'react-dom/server';
import {VisualNotes} from '../notes/notes.tsx';

export async function readExportStyles() {
  const styles = await Promise.all(
    ['shared/design-system/foundation.css', 'extension/styles/panel.css'].map(async path => {
      const url = extensionApi()?.runtime?.getURL?.(path) ?? path;
      const response = await fetch(url);
      if (!response.ok) throw new Error('Could not load the stylesheet for HTML export.');
      return response.text();
    }),
  );
  return styles.join('\n');
}

export function renderHtmlExport(lecture: Lecture, entries: readonly NoteSection[], css: string) {
  return (
    '<!doctype html>\n' +
    renderToStaticMarkup(
      <html lang="en">
        <head>
          <meta charSet="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <title>{lecture.title}</title>
          <style>{css}</style>
        </head>
        <body className="export-page">
          <VisualNotes lecture={lecture} entries={entries} />
        </body>
      </html>,
    )
  );
}
