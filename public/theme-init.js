// Runs before the first paint, so the page never flashes in the wrong theme.
(function () {
  var theme;
  try {
    theme = localStorage.getItem('ecoalert.theme');
  } catch (e) {}
  if (!theme) theme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  document.documentElement.dataset.theme = theme;
})();
