/* Applies the saved theme before the first paint, so dark mode never flashes white. */
(function () {
  try {
    var t = localStorage.getItem('hearth-theme') || 'system';
    var dark = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    document.documentElement.dataset.accent = localStorage.getItem('hearth-accent') || 'navy';
  } catch (e) { document.documentElement.dataset.theme = 'light'; }
})();
