const pageSizeSelect = document.getElementById('pageSize');
const saveBtn = document.getElementById('save');
const status = document.getElementById('status');

// Load saved settings
chrome.storage.sync.get('pageSize', (result) => {
  if (result.pageSize) {
    pageSizeSelect.value = String(result.pageSize);
  }
});

saveBtn.addEventListener('click', () => {
  chrome.storage.sync.set(
    { pageSize: parseInt(pageSizeSelect.value) },
    () => {
      status.textContent = 'saved.';
      setTimeout(() => { status.textContent = ''; }, 2000);
    }
  );
});
