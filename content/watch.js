(function () {
  if (document.getElementById('myt-watch')) return;

  const videoId = new URLSearchParams(window.location.search).get('v');
  if (!videoId) return;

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
  document.documentElement.classList.add('myt-watch-active');

  // Pause video and keep it paused
  function pauseVideo() {
    const video = document.querySelector('video');
    if (video && !video.paused) {
      video.pause();
    }
    // Also mute as a safety net
    if (video) video.muted = true;
  }

  // Pause immediately and keep checking (YouTube auto-plays aggressively)
  pauseVideo();
  const pauseInterval = setInterval(pauseVideo, 300);
  // Stop checking after 10 seconds (by then autoplay attempts are done)
  setTimeout(() => clearInterval(pauseInterval), 10000);

  const root = document.createElement('div');
  root.id = 'myt-watch';
  document.body.appendChild(root);

  function escapeHtml(str) {
    const d = document.createElement('div');
    d.textContent = str;
    return d.innerHTML;
  }

  function formatNumber(num) {
    const n = parseInt(num);
    if (isNaN(n)) return num;
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
    if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
    return String(n);
  }

  function formatDate(dateStr) {
    if (!dateStr) return '';
    return new Date(dateStr).toLocaleDateString('en-US', {
      year: 'numeric', month: 'short', day: 'numeric',
    });
  }

  // --- Render the page layout ---
  function renderPage(video) {
    root.innerHTML = `
      <div class="myt-w-info" id="myt-info-col">
        <div class="myt-w-header">
          <a href="https://www.youtube.com/"><img class="myt-w-header-logo" src="${chrome.runtime.getURL('icon.jpg')}" alt="minimal-yt"></a>
          <a class="myt-w-back" href="/">&lt; home</a>
        </div>
        <div class="myt-w-title">${escapeHtml(video.title)}</div>
        <div class="myt-w-channel">${escapeHtml(video.channel)}</div>
        <div class="myt-w-stats">
          ${formatDate(video.publishedAt)}${video.duration ? ' | ' + video.duration : ''} | ${formatNumber(video.viewCount)} views
        </div>
        <div class="myt-w-section-label">DESCRIPTION</div>
        <div class="myt-w-desc" id="myt-desc">${escapeHtml(video.description)}</div>
        <button class="myt-w-expand" id="myt-expand">show more</button>
        <div class="myt-w-section-label myt-w-comments-toggle" id="myt-comments-toggle">COMMENTS (click to show)</div>
        <div class="myt-w-comments-section myt-collapsed" id="myt-comments-section">
          <div class="myt-w-add-comment" id="myt-add-comment">
            <textarea id="myt-comment-input" placeholder="add a comment..." rows="2"></textarea>
            <button id="myt-comment-submit" disabled>comment</button>
          </div>
          <div class="myt-w-comments" id="myt-comments">
            <div class="myt-w-loading">loading comments...</div>
          </div>
        </div>
      </div>
      <div class="myt-w-chat" id="myt-chat-col">
        <div id="myt-gemini-container">
          <div class="myt-w-gemini-placeholder">looking for gemini panel...</div>
        </div>
      </div>
    `;

    // Description expand/collapse
    const desc = document.getElementById('myt-desc');
    const expandBtn = document.getElementById('myt-expand');
    if (desc.scrollHeight <= 200) {
      expandBtn.style.display = 'none';
    }
    expandBtn.addEventListener('click', () => {
      if (desc.classList.contains('expanded')) {
        desc.classList.remove('expanded');
        expandBtn.textContent = 'show more';
      } else {
        desc.classList.add('expanded');
        expandBtn.textContent = 'show less';
      }
    });

    // Comments toggle (collapsed by default)
    const commentsToggle = document.getElementById('myt-comments-toggle');
    const commentsSection = document.getElementById('myt-comments-section');
    let commentsLoaded = false;
    commentsToggle.addEventListener('click', () => {
      const isCollapsed = commentsSection.classList.contains('myt-collapsed');
      if (isCollapsed) {
        commentsSection.classList.remove('myt-collapsed');
        commentsToggle.textContent = 'COMMENTS (click to hide)';
        if (!commentsLoaded) {
          commentsLoaded = true;
          loadComments();
        }
      } else {
        commentsSection.classList.add('myt-collapsed');
        commentsToggle.textContent = 'COMMENTS (click to show)';
      }
    });

    captureGeminiPanel();
  }

  // --- Comments ---
  let commentsContinuation = null;
  let storedCreateCommentParams = null;

  function setupAddComment() {
    const input = document.getElementById('myt-comment-input');
    const submit = document.getElementById('myt-comment-submit');
    if (!input || !submit) return;

    input.addEventListener('input', () => {
      submit.disabled = !input.value.trim();
    });

    submit.addEventListener('click', async () => {
      const text = input.value.trim();
      if (!text || !storedCreateCommentParams) return;
      submit.disabled = true;
      submit.textContent = 'posting...';
      try {
        await InnerTube.createComment(videoId, text, storedCreateCommentParams);
        input.value = '';
        submit.textContent = 'comment';
        // Add the comment to the top of the list optimistically
        const container = document.getElementById('myt-comments');
        const div = createCommentElement({ id: '', author: 'You', text, likes: '', time: 'just now', replyCount: '' });
        container.insertBefore(div, container.firstChild);
      } catch (err) {
        submit.textContent = 'failed - retry';
        submit.disabled = false;
      }
    });
  }

  function createCommentElement(c) {
    const div = document.createElement('div');
    div.className = 'myt-w-comment';

    const header = document.createElement('div');
    header.className = 'myt-w-comment-author';
    header.textContent = c.author;
    if (c.time) {
      const timeSpan = document.createElement('span');
      timeSpan.className = 'myt-w-comment-time';
      timeSpan.textContent = c.time;
      header.appendChild(timeSpan);
    }

    const textDiv = document.createElement('div');
    textDiv.className = 'myt-w-comment-text';
    textDiv.textContent = c.text;

    const actions = document.createElement('div');
    actions.className = 'myt-w-comment-actions';

    // Like count (display only)
    if (c.likes) {
      const likeCount = document.createElement('span');
      likeCount.className = 'myt-w-action-btn';
      likeCount.style.cursor = 'default';
      likeCount.textContent = `^ ${c.likes}`;
      actions.appendChild(likeCount);
    }

    // Show replies button (if there are replies)
    if (c.repliesContinuation && c.replyCount) {
      const showRepliesBtn = document.createElement('button');
      showRepliesBtn.className = 'myt-w-action-btn';
      showRepliesBtn.textContent = `show ${c.replyCount} ${c.replyCount === '1' ? 'reply' : 'replies'}`;
      let repliesLoaded = false;
      showRepliesBtn.addEventListener('click', async () => {
        if (repliesLoaded) {
          const repliesContainer = div.querySelector('.myt-w-replies');
          if (repliesContainer) {
            repliesContainer.style.display = repliesContainer.style.display === 'none' ? '' : 'none';
            showRepliesBtn.textContent = repliesContainer.style.display === 'none'
              ? `show ${c.replyCount} ${c.replyCount === '1' ? 'reply' : 'replies'}`
              : `hide replies`;
          }
          return;
        }
        showRepliesBtn.textContent = 'loading...';
        try {
          const replyData = await InnerTube.getComments(videoId, c.repliesContinuation);
          const parsed = InnerTube.parseReplies(replyData);
          repliesLoaded = true;
          showRepliesBtn.textContent = 'hide replies';

          const repliesContainer = document.createElement('div');
          repliesContainer.className = 'myt-w-replies';
          for (const r of parsed.replies) {
            const replyEl = document.createElement('div');
            replyEl.className = 'myt-w-comment myt-w-reply';

            const rHeader = document.createElement('div');
            rHeader.className = 'myt-w-comment-author';
            rHeader.textContent = r.author;
            if (r.time) {
              const rTime = document.createElement('span');
              rTime.className = 'myt-w-comment-time';
              rTime.textContent = r.time;
              rHeader.appendChild(rTime);
            }

            const rText = document.createElement('div');
            rText.className = 'myt-w-comment-text';
            rText.textContent = r.text;

            const rLikes = document.createElement('div');
            rLikes.className = 'myt-w-comment-likes';
            if (r.likes) rLikes.textContent = `^ ${r.likes}`;

            replyEl.appendChild(rHeader);
            replyEl.appendChild(rText);
            if (r.likes) replyEl.appendChild(rLikes);
            repliesContainer.appendChild(replyEl);
          }
          div.appendChild(repliesContainer);
        } catch (err) {
          showRepliesBtn.textContent = 'failed to load replies';
        }
      });
      actions.appendChild(showRepliesBtn);
    }

    // Reply button
    const replyBtn = document.createElement('button');
    replyBtn.className = 'myt-w-action-btn';
    replyBtn.textContent = c.replyCount ? `reply (${c.replyCount})` : 'reply';
    replyBtn.addEventListener('click', () => {
      // Toggle reply box
      let replyBox = div.querySelector('.myt-w-reply-box');
      if (replyBox) {
        replyBox.remove();
        return;
      }
      replyBox = document.createElement('div');
      replyBox.className = 'myt-w-reply-box';

      const replyInput = document.createElement('textarea');
      replyInput.className = 'myt-w-reply-input';
      replyInput.placeholder = 'write a reply...';
      replyInput.rows = 2;

      const replySubmit = document.createElement('button');
      replySubmit.className = 'myt-w-action-btn myt-w-reply-submit';
      replySubmit.textContent = 'reply';
      replySubmit.disabled = true;

      replyInput.addEventListener('input', () => {
        replySubmit.disabled = !replyInput.value.trim();
      });

      replySubmit.addEventListener('click', async () => {
        const replyText = replyInput.value.trim();
        if (!replyText) return;
        replySubmit.disabled = true;
        replySubmit.textContent = 'posting...';
        try {
          await InnerTube.createReply(c.id, replyText, videoId);
          replyBox.remove();
          // Show optimistic reply
          const replyDiv = document.createElement('div');
          replyDiv.className = 'myt-w-comment myt-w-reply';
          replyDiv.innerHTML = `
            <div class="myt-w-comment-author">You <span class="myt-w-comment-time">just now</span></div>
            <div class="myt-w-comment-text">${escapeHtml(replyText)}</div>
          `;
          div.appendChild(replyDiv);
        } catch (err) {
          replySubmit.textContent = 'failed - retry';
          replySubmit.disabled = false;
        }
      });

      replyBox.appendChild(replyInput);
      replyBox.appendChild(replySubmit);
      div.appendChild(replyBox);
      replyInput.focus();
    });
    actions.appendChild(replyBtn);

    div.appendChild(header);
    div.appendChild(textDiv);
    div.appendChild(actions);

    return div;
  }

  async function loadComments() {
    const container = document.getElementById('myt-comments');
    try {
      const nextData = await InnerTube.getComments(videoId, null);
      const parsed = InnerTube.parseComments(nextData);

      if (parsed.createCommentParams) storedCreateCommentParams = parsed.createCommentParams;

      if (parsed.comments.length > 0) {
        renderComments(parsed.comments, parsed.continuationToken);
        setupAddComment();
        return;
      }

      if (parsed.commentsSectionToken) {
        const commentsData = await InnerTube.getComments(videoId, parsed.commentsSectionToken);
        const parsed2 = InnerTube.parseComments(commentsData);
        if (parsed2.createCommentParams) storedCreateCommentParams = parsed2.createCommentParams;
        renderComments(parsed2.comments, parsed2.continuationToken);
        setupAddComment();
      } else if (parsed.continuationToken) {
        const commentsData = await InnerTube.getComments(videoId, parsed.continuationToken);
        const parsed2 = InnerTube.parseComments(commentsData);
        if (parsed2.createCommentParams) storedCreateCommentParams = parsed2.createCommentParams;
        if (parsed2.comments.length > 0) {
          renderComments(parsed2.comments, parsed2.continuationToken);
          setupAddComment();
          return;
        }
        container.innerHTML = '<div class="myt-w-loading">no comments found</div>';
      } else {
        container.innerHTML = '<div class="myt-w-loading">no comments found</div>';
      }
    } catch (err) {
      container.innerHTML = `<div class="myt-w-error">failed to load comments: ${escapeHtml(err.message)}</div>`;
    }
  }

  function renderComments(comments, nextToken) {
    const container = document.getElementById('myt-comments');
    const loadingEl = container.querySelector('.myt-w-loading');
    if (loadingEl) loadingEl.remove();

    for (const c of comments) {
      container.appendChild(createCommentElement(c));
    }

    commentsContinuation = nextToken;

    const oldBtn = container.querySelector('.myt-w-load-more');
    if (oldBtn) oldBtn.remove();

    if (nextToken) {
      const loadMore = document.createElement('button');
      loadMore.className = 'myt-w-load-more';
      loadMore.textContent = 'load more comments';
      loadMore.addEventListener('click', async () => {
        loadMore.textContent = 'loading...';
        loadMore.disabled = true;
        try {
          const moreData = await InnerTube.getComments(videoId, commentsContinuation);
          const parsed = InnerTube.parseComments(moreData);
          renderComments(parsed.comments, parsed.continuationToken);
        } catch (err) {
          loadMore.textContent = 'failed to load more';
        }
      });
      container.appendChild(loadMore);
    }
  }

  // --- Gemini "Ask" Panel Capture ---
  // YouTube's elements are pushed off-screen (not display:none) so they
  // still initialize. We search for the Ask button and panel in the
  // background without ever showing YouTube's UI to the user.
  function captureGeminiPanel() {
    const geminiContainer = document.getElementById('myt-gemini-container');
    let attempts = 0;
    const maxAttempts = 40;
    let buttonClicked = false;

    // Show loader
    geminiContainer.innerHTML = `
      <div class="myt-w-gemini-placeholder">
        <div>
          <div class="myt-w-loader-dots"><span>.</span><span>.</span><span>.</span></div>
          <div style="margin-top: 8px;">loading gemini</div>
        </div>
      </div>
    `;

    function findGeminiPanel() {
      const panels = document.querySelectorAll('ytd-engagement-panel-section-list-renderer');
      for (const panel of panels) {
        const targetId = (panel.getAttribute('target-id') || '').toLowerCase();
        if (targetId.includes('gemini') || targetId.includes('ask') ||
            targetId.includes('ai') || targetId.includes('conversation')) {
          return panel;
        }
        // Also check inner content for Gemini keywords
        const inner = panel.innerHTML?.toLowerCase() || '';
        if (inner.includes('ask about this video') || inner.includes('ask gemini') ||
            inner.includes('ask anything')) {
          return panel;
        }
      }
      return null;
    }

    function triggerAskButton() {
      // Elements are off-screen but still in the DOM - we can find and click them
      const buttons = document.querySelectorAll('button, ytd-button-renderer, yt-button-shape');
      for (const btn of buttons) {
        const text = (btn.textContent || '').toLowerCase();
        const label = (btn.getAttribute('aria-label') || '').toLowerCase();
        if (text.includes('ask') || label.includes('ask')) {
          btn.click();
          buttonClicked = true;
          return true;
        }
      }
      return false;
    }

    function tryCapture() {
      attempts++;

      const panel = findGeminiPanel();
      if (panel) {
        // Found it - move into our container
        geminiContainer.innerHTML = '';
        geminiContainer.appendChild(panel);
        panel.style.cssText = 'display:block!important;visibility:visible!important;position:relative!important;width:100%!important;height:100%!important;left:auto!important;top:auto!important;opacity:1!important;pointer-events:auto!important;overflow:auto!important;';
        return;
      }

      // Try clicking the Ask button a few times (YouTube may not have rendered it yet)
      if (!buttonClicked && attempts <= 15) {
        triggerAskButton();
      }

      if (attempts < maxAttempts) {
        setTimeout(tryCapture, 500);
      } else {
        geminiContainer.innerHTML = `
          <div class="myt-w-gemini-placeholder">
            gemini ask panel not found.<br><br>
            this feature requires youtube's "ask" button<br>
            to be available for this video.<br><br>
            try refreshing the page or check if the<br>
            feature is enabled in your region.
          </div>
        `;
      }
    }

    // Wait a bit for YouTube's page to initialize off-screen
    setTimeout(tryCapture, 2000);
  }

  // --- Init ---
  root.innerHTML = `
    <div class="myt-w-info">
      <div class="myt-w-header">
        <a href="https://www.youtube.com/"><img class="myt-w-header-logo" src="${chrome.runtime.getURL('icon.jpg')}" alt="minimal-yt"></a>
        <a class="myt-w-back" href="/">&lt; home</a>
      </div>
      <div class="myt-w-loading">loading...</div>
    </div>
    <div class="myt-w-chat">
      <div id="myt-gemini-container">
        <div class="myt-w-gemini-placeholder">
          <div>
            <div class="myt-w-loader-dots"><span>.</span><span>.</span><span>.</span></div>
            <div style="margin-top: 8px;">loading gemini</div>
          </div>
        </div>
      </div>
    </div>
  `;

  InnerTube.getVideoDetails(videoId)
    .then((video) => renderPage(video))
    .catch((err) => {
      root.innerHTML = `
        <div class="myt-w-info">
          <div class="myt-w-header">
            <a href="https://www.youtube.com/"><img class="myt-w-header-logo" src="${chrome.runtime.getURL('icon.jpg')}" alt="minimal-yt"></a>
            <a class="myt-w-back" href="/">&lt; home</a>
          </div>
          <div class="myt-w-error">error: ${escapeHtml(err.message)}</div>
        </div>
      `;
    });
  } // end init()
})();
