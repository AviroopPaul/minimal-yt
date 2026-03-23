(function () {
  // Idempotency guard
  if (document.getElementById('myt-root')) return;

  // Check if extension is enabled
  chrome.storage.sync.get('myt_enabled', (result) => {
    if (result.myt_enabled === false) {
      document.documentElement.classList.remove('myt-early-hide');
      return;
    }
    init();
  });

  function init() {
  // Hide YouTube's UI (replace early-hide with our proper layout class)
  document.documentElement.classList.remove('myt-early-hide');
  document.documentElement.classList.add('myt-active');

  const root = document.createElement('div');
  root.id = 'myt-root';
  document.body.appendChild(root);

  let currentContinuation = null;
  let continuationHistory = []; // stack for "Prev"
  let pageSize = DEFAULT_PAGE_SIZE;

  function timeAgo(text) {
    // InnerTube gives us relative text like "2 hours ago" already
    // but if it's empty, return empty
    return text || '';
  }

  function render(content) {
    root.innerHTML = '';
    root.appendChild(content);
  }

  let searchMode = false;
  let searchContinuation = null;
  let searchQuery = '';

  function createHeader() {
    const header = document.createElement('div');
    header.className = 'myt-header';
    header.innerHTML = `
      <a href="https://www.youtube.com/"><img class="myt-header-logo" src="${chrome.runtime.getURL('icon.jpg')}" alt="minimal-yt"></a>
      <div class="myt-search">
        <input class="myt-search-input" type="text" placeholder="search..." />
      </div>
    `;

    const input = header.querySelector('.myt-search-input');
    input.value = searchQuery;
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        const q = input.value.trim();
        if (!q) return;
        searchMode = true;
        searchQuery = q;
        searchContinuation = null;
        continuationHistory = [];
        currentContinuation = null;
        loadSearch();
      }
    });

    return header;
  }

  function renderLoading() {
    const container = document.createElement('div');
    container.appendChild(createHeader());
    const loading = document.createElement('div');
    loading.className = 'myt-loading';
    loading.textContent = 'loading...';
    container.appendChild(loading);
    render(container);
  }

  function renderError(message) {
    const container = document.createElement('div');
    container.appendChild(createHeader());
    const error = document.createElement('div');
    error.className = 'myt-error';
    error.textContent = `error: ${message}`;
    container.appendChild(error);
    render(container);
  }

  function renderFeed(data) {
    const container = document.createElement('div');
    container.appendChild(createHeader());

    if (data.items.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'myt-empty';
      empty.textContent = 'no videos found. make sure you are signed in to YouTube.';
      container.appendChild(empty);
      render(container);
      return;
    }

    const list = document.createElement('ul');
    list.className = 'myt-list';

    const startIndex = continuationHistory.length * pageSize;

    data.items.forEach((item, i) => {
      const li = document.createElement('li');
      li.className = 'myt-item';

      const link = document.createElement('a');
      link.href = `https://www.youtube.com/watch?v=${item.videoId}`;

      const titleDiv = document.createElement('div');
      titleDiv.className = 'myt-title';

      const titleText = document.createTextNode(item.title);
      titleDiv.appendChild(titleText);

      const metaDiv = document.createElement('div');
      metaDiv.className = 'myt-meta';

      const channelSpan = document.createElement('span');
      channelSpan.className = 'myt-channel';
      channelSpan.textContent = item.channel;

      metaDiv.appendChild(channelSpan);

      if (item.publishedText) {
        const sep = document.createElement('span');
        sep.className = 'myt-sep';
        sep.textContent = '|';
        const dateSpan = document.createElement('span');
        dateSpan.className = 'myt-date';
        dateSpan.textContent = item.publishedText;
        metaDiv.appendChild(sep);
        metaDiv.appendChild(dateSpan);
      }

      if (item.viewCount) {
        const sep = document.createElement('span');
        sep.className = 'myt-sep';
        sep.textContent = '|';
        const viewSpan = document.createElement('span');
        viewSpan.className = 'myt-date';
        viewSpan.textContent = item.viewCount;
        metaDiv.appendChild(sep);
        metaDiv.appendChild(viewSpan);
      }

      link.appendChild(titleDiv);
      link.appendChild(metaDiv);
      li.appendChild(link);
      list.appendChild(li);
    });

    container.appendChild(list);

    // Pagination
    const pagination = document.createElement('div');
    pagination.className = 'myt-pagination';

    if (searchMode) {
      const backBtn = document.createElement('button');
      backBtn.textContent = '< back to feed';
      backBtn.addEventListener('click', () => {
        searchMode = false;
        searchQuery = '';
        searchContinuation = null;
        continuationHistory = [];
        currentContinuation = null;
        loadFeed();
      });
      pagination.appendChild(backBtn);

      const nextBtn = document.createElement('button');
      nextBtn.textContent = 'next >';
      nextBtn.disabled = !data.continuationToken;
      nextBtn.addEventListener('click', () => {
        searchContinuation = data.continuationToken;
        loadSearch();
      });
      pagination.appendChild(nextBtn);
    } else {
      const prevBtn = document.createElement('button');
      prevBtn.textContent = '< prev';
      prevBtn.disabled = continuationHistory.length === 0;
      prevBtn.addEventListener('click', () => {
        currentContinuation = continuationHistory.pop();
        loadFeed();
      });

      const nextBtn = document.createElement('button');
      nextBtn.textContent = 'next >';
      nextBtn.disabled = !data.continuationToken;
      nextBtn.addEventListener('click', () => {
        continuationHistory.push(currentContinuation);
        currentContinuation = data.continuationToken;
        loadFeed();
      });

      pagination.appendChild(prevBtn);
      pagination.appendChild(nextBtn);
    }
    container.appendChild(pagination);

    render(container);
    window.scrollTo(0, 0);
  }

  async function loadFeed() {
    renderLoading();
    try {
      let data;
      if (!currentContinuation && !initialDataUsed) {
        const initialData = InnerTube.getInitialData();
        if (initialData) {
          data = InnerTube.parseFeed(initialData);
          initialDataUsed = true;
        }
      }
      if (!data || data.items.length === 0) {
        const raw = await InnerTube.browseFeed(currentContinuation);
        data = InnerTube.parseFeed(raw);
      }
      renderFeed(data);
    } catch (err) {
      renderError(err.message);
    }
  }

  async function loadSearch() {
    renderLoading();
    try {
      const raw = await InnerTube.search(searchQuery, searchContinuation);
      const data = InnerTube.parseSearch(raw);
      renderFeed(data);
    } catch (err) {
      renderError(err.message);
    }
  }

  let initialDataUsed = false;

  // Load page size from storage, then start
  chrome.storage.sync.get(STORAGE_KEYS.PAGE_SIZE, (result) => {
    if (result[STORAGE_KEYS.PAGE_SIZE]) {
      pageSize = result[STORAGE_KEYS.PAGE_SIZE];
    }
    loadFeed();
  });
  } // end init()
})();
