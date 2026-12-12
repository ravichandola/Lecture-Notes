// Pages used to live at the extension root. Old saved links and bookmarks still point there,
// so each root stub loads this file and forwards to the same page in extension/pages/,
// keeping ?query and #hash. Inline scripts are blocked by the extension CSP, hence a file.
const page = location.pathname.split('/').pop();
if (/^(panel|player|study|library)\.html$/.test(page)) {
  location.replace(new URL('extension/pages/' + page, location.href).href + location.search + location.hash);
}
