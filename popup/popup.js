const toggleBtn = document.getElementById('toggle-btn');
const toggleLabel = document.getElementById('toggle-label');

function updateUI(enabled) {
  if (enabled) {
    toggleBtn.textContent = 'ON';
    toggleBtn.className = 'toggle-btn on';
    toggleLabel.textContent = 'enabled';
  } else {
    toggleBtn.textContent = 'OFF';
    toggleBtn.className = 'toggle-btn off';
    toggleLabel.textContent = 'disabled';
  }
}

// Load current state
chrome.storage.sync.get('myt_enabled', (result) => {
  const enabled = result.myt_enabled !== false; // default to true
  updateUI(enabled);
});

toggleBtn.addEventListener('click', () => {
  chrome.storage.sync.get('myt_enabled', (result) => {
    const newState = result.myt_enabled === false; // toggle
    chrome.storage.sync.set({ myt_enabled: newState }, () => {
      updateUI(newState);
      // Reload active YouTube tabs to apply the change
      chrome.tabs.query({ url: 'https://www.youtube.com/*' }, (tabs) => {
        for (const tab of tabs) {
          chrome.tabs.reload(tab.id);
        }
      });
    });
  });
});

document.getElementById('open-feed').addEventListener('click', (e) => {
  e.preventDefault();
  chrome.tabs.create({ url: 'https://www.youtube.com/' });
});

document.getElementById('open-settings').addEventListener('click', (e) => {
  e.preventDefault();
  chrome.runtime.openOptionsPage();
});
