import {renderToStaticMarkup} from 'react-dom/server';
import {VisualNotes} from './notes.jsx';

export {chapterGroups, markdownNotes} from '../notes-export.js';

export function exportVisualNotes(lecture, entries, print = false) {
  const template = document.createElement('template');
  template.innerHTML = renderToStaticMarkup(<VisualNotes lecture={lecture} entries={entries} print={print} />);
  return template.content.querySelector('main');
}

export function renderHtmlExport(lecture, entries, css) {
  return '<!doctype html>\n' + renderToStaticMarkup(<html lang="en">
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>{lecture.title}</title>
      <style>{css}</style>
    </head>
    <body className="export-page"><VisualNotes lecture={lecture} entries={entries} /></body>
  </html>);
}
