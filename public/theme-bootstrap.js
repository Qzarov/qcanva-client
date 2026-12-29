(function () {
  var preference = 'system';
  var palette = 'emerald';
  var accent = 'sapphire';
  var palettes = { emerald: 1, twilight: 1, graphite: 1, hearth: 1 };
  var accents = { sapphire: 1, emerald: 1, lavender: 1, amber: 1, coral: 1, teal: 1 };
  var metaColors = {
    emerald: { dark: '#071307', light: '#e4eae5' },
    twilight: { dark: '#0c1021', light: '#e4e6ee' },
    graphite: { dark: '#111216', light: '#e4e5e9' },
    hearth: { dark: '#141210', light: '#e8e4dd' },
    pulsar: { dark: '#100c20', light: '#eeeafa' },
  };

  var root = document.documentElement;
  var scriptEl = document.currentScript;
  if ((scriptEl && scriptEl.getAttribute('data-pulsar') === '1') || root.getAttribute('data-pulsar') === '1') {
    palettes.pulsar = 1;
  }
  var multiThemes = Boolean(
    (scriptEl && scriptEl.getAttribute('data-multi-themes') === '1') ||
    root.getAttribute('data-multi-themes') === '1'
  );

  try {
    var stored = window.localStorage.getItem('qcanva:theme:v1');
    if (stored === 'light' || stored === 'dark' || stored === 'system') preference = stored;
    if (multiThemes) {
      var storedPalette = window.localStorage.getItem('qcanva:palette:v1');
      if (storedPalette && palettes[storedPalette] === 1) palette = storedPalette;
      var storedAccent = window.localStorage.getItem('qcanva:accent:v1');
      if (storedAccent && accents[storedAccent] === 1) accent = storedAccent;
    }
  } catch (_) {
    // Storage is optional; System with a light fallback remains deterministic.
  }

  var prefersDark = false;
  if (preference === 'system') {
    try {
      prefersDark = Boolean(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    } catch (_) {
      prefersDark = false;
    }
  }

  var effectiveTheme = preference === 'system' ? (prefersDark ? 'dark' : 'light') : preference;
  root.setAttribute('data-theme', effectiveTheme);
  root.setAttribute('data-palette', palette);
  root.setAttribute('data-accent', accent);
  root.style.colorScheme = effectiveTheme;

  var themeColor = document.querySelector('meta[name="theme-color"]');
  if (themeColor) {
    themeColor.setAttribute('content', metaColors[palette][effectiveTheme]);
  }
})();
