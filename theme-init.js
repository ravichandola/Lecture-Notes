(function () {
  try {
    var root = document.documentElement;
    var raw = localStorage.getItem('lecture-notes-comfort');
    var prefs = raw ? JSON.parse(raw) : {};
    var theme = prefs.theme || 'auto';
    var autoMethod = prefs.autoMethod || 'time';
    var resolved = theme;
    if (theme === 'auto') {
      if (autoMethod === 'system') {
        resolved = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
      } else {
        var hour = new Date().getHours();
        resolved = hour >= 7 && hour < 17 ? 'light' : hour >= 17 && hour < 20 ? 'sepia' : 'dark';
      }
    }
    if (resolved !== 'light' && resolved !== 'sepia' && resolved !== 'dark') resolved = 'light';
    root.dataset.theme = resolved;
    var fontSize = Number(prefs.fontSize);
    if ([14, 15, 16, 18, 20].indexOf(fontSize) === -1) fontSize = 16;
    var lineHeight = Number(prefs.lineHeight);
    if ([1.5, 1.7, 1.9].indexOf(lineHeight) === -1) lineHeight = 1.7;
    root.style.setProperty('--reader-font-size', fontSize + 'px');
    root.style.setProperty('--reader-line-height', String(lineHeight));
    var sysReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefs.reduceMotion || sysReduced) root.dataset.reducedMotion = 'true';
    else delete root.dataset.reducedMotion;
  } catch (e) {
    document.documentElement.dataset.theme = 'light';
  }
})();
