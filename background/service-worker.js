// Service worker - handles SPA navigation detection and dynamic script injection

// Helper: inject early-hide CSS + JS first, then the page-specific scripts
function injectEarlyHide(tabId) {
  chrome.scripting.insertCSS({
    target: { tabId },
    files: ['content/early-hide.css'],
  });
  chrome.scripting.executeScript({
    target: { tabId },
    files: ['content/early-hide.js'],
  });
}

// Dynamic script injection for YouTube SPA navigation
chrome.webNavigation.onHistoryStateUpdated.addListener(
  (details) => {
    const url = new URL(details.url);

    if (url.pathname === '/') {
      injectEarlyHide(details.tabId);
      chrome.scripting.insertCSS({
        target: { tabId: details.tabId },
        files: ['content/subscriptions.css'],
      });
      chrome.scripting.executeScript({
        target: { tabId: details.tabId },
        files: ['shared/constants.js', 'shared/innertube.js', 'content/subscriptions.js'],
      });
    } else if (url.pathname === '/watch') {
      injectEarlyHide(details.tabId);
      chrome.scripting.insertCSS({
        target: { tabId: details.tabId },
        files: ['content/watch.css'],
      });
      chrome.scripting.executeScript({
        target: { tabId: details.tabId },
        files: ['shared/constants.js', 'shared/innertube.js', 'content/watch.js'],
      });
    } else {
      // Not a page we handle - remove early-hide if present
      chrome.scripting.executeScript({
        target: { tabId: details.tabId },
        func: () => document.documentElement.classList.remove('myt-early-hide', 'myt-active', 'myt-watch-active'),
      });
    }
  },
  { url: [{ hostSuffix: 'youtube.com' }] }
);

// Handle full page loads for watch pages
chrome.webNavigation.onCompleted.addListener(
  (details) => {
    const url = new URL(details.url);
    if (url.pathname === '/watch') {
      chrome.scripting.insertCSS({
        target: { tabId: details.tabId },
        files: ['content/watch.css'],
      });
      chrome.scripting.executeScript({
        target: { tabId: details.tabId },
        files: ['shared/constants.js', 'shared/innertube.js', 'content/watch.js'],
      });
    }
  },
  { url: [{ hostSuffix: 'youtube.com' }] }
);
