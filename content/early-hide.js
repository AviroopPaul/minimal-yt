// Runs at document_start - before YouTube renders anything.
// Adds a class that hides the page with a black background instantly.
// The main content scripts will remove this once our UI is ready.
(function () {
  const path = window.location.pathname;
  if (path === '/' || path === '/watch') {
    // Check if extension is enabled (default: true)
    chrome.storage.sync.get('myt_enabled', (result) => {
      if (result.myt_enabled === false) return;
      document.documentElement.classList.add('myt-early-hide');
    });
  }
})();
