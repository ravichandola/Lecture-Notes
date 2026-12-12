// Applies the saved console theme before the page paints, so there is no flash of the wrong colours.
// Choices: system (follows the device), light, dark, ember. The colours themselves live in
// shared/design-system/themes.css, the same file the extension uses.
(function () {
  var KEY = 'notestream-console-theme';
  var CHOICES = ['system', 'light', 'dark', 'ember'];
  var root = document.documentElement;
  var query = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

  function stored() {
    try {
      var value = localStorage.getItem(KEY);
      return CHOICES.indexOf(value) >= 0 ? value : 'system';
    } catch (error) {
      return 'system';
    }
  }

  function resolve(choice) {
    if (choice !== 'system') return choice;
    return query && query.matches ? 'dark' : 'light';
  }

  // animate: fade the colours for a moment, so switching feels smooth instead of abrupt.
  function apply(choice, animate) {
    if (animate && !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) {
      root.dataset.themeAnimate = 'true';
      setTimeout(function () {
        delete root.dataset.themeAnimate;
      }, 450);
    }
    root.dataset.theme = resolve(choice);
    root.dataset.themeChoice = choice;
  }

  window.nsTheme = {
    choices: CHOICES,
    get: stored,
    set: function (choice) {
      if (CHOICES.indexOf(choice) < 0) return;
      try {
        localStorage.setItem(KEY, choice);
      } catch (error) {
        /* private mode: still apply for this visit */
      }
      apply(choice, true);
    },
  };

  apply(stored(), false);
  if (query && query.addEventListener)
    query.addEventListener('change', function () {
      if (stored() === 'system') apply('system', true);
    });
})();
