(function () {
  try {
    var theme = localStorage.getItem("ctd-theme");
    var prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    if (theme === "dark" || (theme === null && prefersDark)) {
      document.documentElement.classList.add("dark");
    }
  } catch (error) {
    // Keep first paint usable when storage or media queries are unavailable.
  }
})();
