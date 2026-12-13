(function () {
  var link = document.querySelector('link[rel="icon"]');
  if (!link) {
    return;
  }
  var dark = window.matchMedia &&
    window.matchMedia('(prefers-color-scheme: dark)').matches;
  // Relative paths so the site also works under a sub-path.
  link.href = dark ? 'icon/icon-light.ico' : 'icon/icon-dark.ico';
})();
