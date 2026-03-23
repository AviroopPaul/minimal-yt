// InnerTube API helper - runs in content script context on youtube.com
// Uses the same session cookies as the YouTube page itself

const InnerTube = (() => {

  function getYtConfig() {
    const apiKey = window.ytcfg?.get?.('INNERTUBE_API_KEY') || '';
    const clientName = window.ytcfg?.get?.('INNERTUBE_CLIENT_NAME') || 'WEB';
    const clientVersion = window.ytcfg?.get?.('INNERTUBE_CLIENT_VERSION') || '2.20240101.00.00';
    return { apiKey, clientName, clientVersion };
  }

  // Build SAPISIDHASH for authenticated InnerTube requests
  async function getSapisidHash() {
    const cookies = document.cookie.split(';').map((c) => c.trim());
    const sapisid = cookies.find((c) => c.startsWith('SAPISID=') || c.startsWith('__Secure-3PAPISID='));
    if (!sapisid) return null;
    const value = sapisid.split('=')[1];
    const timestamp = Math.floor(Date.now() / 1000);
    const origin = 'https://www.youtube.com';
    const input = `${timestamp} ${value} ${origin}`;
    const hash = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(input));
    const hashHex = Array.from(new Uint8Array(hash)).map((b) => b.toString(16).padStart(2, '0')).join('');
    return `SAPISIDHASH ${timestamp}_${hashHex}`;
  }

  // Try to get ytInitialData from the page (already loaded, no API call needed)
  function getInitialData() {
    if (window.ytInitialData) return window.ytInitialData;
    // Fallback: try to extract from script tags
    const scripts = document.querySelectorAll('script');
    for (const script of scripts) {
      const text = script.textContent;
      const match = text.match(/var\s+ytInitialData\s*=\s*(\{.+?\});/s);
      if (match) {
        try { return JSON.parse(match[1]); } catch (e) { /* ignore */ }
      }
    }
    return null;
  }

  async function browseFeed(continuation) {
    const config = getYtConfig();

    const headers = { 'Content-Type': 'application/json' };
    const sapisid = await getSapisidHash();
    if (sapisid) {
      headers['Authorization'] = sapisid;
    }

    const body = {
      context: {
        client: {
          clientName: config.clientName,
          clientVersion: config.clientVersion,
        },
      },
    };

    if (continuation) {
      body.continuation = continuation;
    } else {
      body.browseId = 'FEwhat_to_watch';
    }

    const url = config.apiKey
      ? `https://www.youtube.com/youtubei/v1/browse?key=${config.apiKey}&prettyPrint=false`
      : `https://www.youtube.com/youtubei/v1/browse?prettyPrint=false`;

    const res = await fetch(url, {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify(body),
    });

    if (!res.ok) throw new Error(`InnerTube error: ${res.status}`);
    return res.json();
  }

  function parseFeed(data) {
    const items = [];
    let continuationToken = null;
    const seenIds = new Set();

    // Extract from legacy videoRenderer
    function extractFromVideoRenderer(r) {
      if (!r || !r.videoId) return;
      if (seenIds.has(r.videoId)) return;
      seenIds.add(r.videoId);

      const title = r.title?.runs?.map((t) => t.text).join('') ||
                    r.title?.simpleText || '';
      const channel = r.longBylineText?.runs?.map((t) => t.text).join('') ||
                      r.shortBylineText?.runs?.map((t) => t.text).join('') ||
                      r.ownerText?.runs?.map((t) => t.text).join('') || '';
      const publishedText = r.publishedTimeText?.simpleText ||
                            r.publishedTimeText?.runs?.map((t) => t.text).join('') || '';
      const viewCount = r.viewCountText?.simpleText ||
                        r.viewCountText?.runs?.map((t) => t.text).join('') || '';

      if (title) {
        items.push({ videoId: r.videoId, title, channel, publishedText, viewCount });
      }
    }

    // Extract from new lockupViewModel (current YouTube homepage format)
    function extractFromLockupViewModel(vm) {
      if (!vm) return;
      const videoId = vm.contentId;
      if (!videoId || seenIds.has(videoId)) return;

      // Skip non-video content (e.g. shorts, playlists)
      const contentType = vm.contentType;
      if (contentType && contentType !== 'LOCKUP_CONTENT_TYPE_VIDEO') return;

      seenIds.add(videoId);

      const meta = vm.metadata?.lockupMetadataViewModel;
      const title = meta?.title?.content || '';

      // Channel and metadata are in metadataRows
      let channel = '';
      let publishedText = '';
      let viewCount = '';

      const rows = meta?.metadata?.contentMetadataViewModel?.metadataRows || [];
      for (const row of rows) {
        const parts = row.metadataParts || [];
        for (const part of parts) {
          const text = part.text?.content || '';
          if (!text) continue;

          // First row usually has channel name
          if (!channel && !text.match(/\d/) && !text.includes('ago')) {
            channel = text;
          } else if (text.includes('views') || text.includes('watching')) {
            viewCount = text;
          } else if (text.includes('ago') || text.match(/\d+\s*(second|minute|hour|day|week|month|year)/)) {
            publishedText = text;
          }
        }
      }

      if (title) {
        items.push({ videoId, title, channel, publishedText, viewCount });
      }
    }

    function walk(obj, depth) {
      if (!obj || typeof obj !== 'object') return;
      if (depth > 30) return;

      // Legacy format
      if (obj.videoRenderer) {
        extractFromVideoRenderer(obj.videoRenderer);
        return;
      }

      // New format
      if (obj.lockupViewModel) {
        extractFromLockupViewModel(obj.lockupViewModel);
        return;
      }

      // Skip Shorts
      if (obj.reelItemRenderer || obj.shortsLockupViewModel) return;

      // Continuation token
      if (obj.continuationCommand?.token) {
        continuationToken = obj.continuationCommand.token;
      }
      if (obj.token && (obj.continuationEndpoint || obj.continuation)) {
        continuationToken = obj.token;
      }

      if (Array.isArray(obj)) {
        for (const item of obj) walk(item, depth + 1);
      } else {
        for (const val of Object.values(obj)) {
          if (val && typeof val === 'object') walk(val, depth + 1);
        }
      }
    }

    walk(data, 0);
    console.log('[myt] parsed items:', items.length);
    return { items, continuationToken };
  }

  async function getVideoDetails(videoId) {
    const config = getYtConfig();

    const headers = { 'Content-Type': 'application/json' };
    const sapisid = await getSapisidHash();
    if (sapisid) headers['Authorization'] = sapisid;

    const url = config.apiKey
      ? `https://www.youtube.com/youtubei/v1/player?key=${config.apiKey}&prettyPrint=false`
      : `https://www.youtube.com/youtubei/v1/player?prettyPrint=false`;

    const res = await fetch(url, {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify({
        context: {
          client: {
            clientName: config.clientName,
            clientVersion: config.clientVersion,
          },
        },
        videoId,
      }),
    });

    if (!res.ok) throw new Error(`InnerTube error: ${res.status}`);
    const data = await res.json();

    const details = data.videoDetails || {};
    const microformat = data.microformat?.playerMicroformatRenderer || {};

    return {
      videoId,
      title: details.title || '',
      channel: details.author || '',
      channelId: details.channelId || '',
      publishedAt: microformat.publishDate || '',
      description: details.shortDescription || '',
      duration: details.lengthSeconds
        ? formatSecondsToDisplay(parseInt(details.lengthSeconds))
        : '',
      viewCount: details.viewCount || '0',
      likeCount: '',
    };
  }

  function formatSecondsToDisplay(totalSeconds) {
    const h = Math.floor(totalSeconds / 3600);
    const m = Math.floor((totalSeconds % 3600) / 60);
    const s = totalSeconds % 60;
    if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  async function getComments(videoId, continuation) {
    const config = getYtConfig();
    const headers = { 'Content-Type': 'application/json' };
    const sapisid = await getSapisidHash();
    if (sapisid) headers['Authorization'] = sapisid;

    const url = config.apiKey
      ? `https://www.youtube.com/youtubei/v1/next?key=${config.apiKey}&prettyPrint=false`
      : `https://www.youtube.com/youtubei/v1/next?prettyPrint=false`;

    let body;
    if (continuation) {
      body = {
        context: { client: { clientName: config.clientName, clientVersion: config.clientVersion } },
        continuation,
      };
    } else {
      body = {
        context: { client: { clientName: config.clientName, clientVersion: config.clientVersion } },
        videoId,
      };
    }

    const res = await fetch(url, {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify(body),
    });

    if (!res.ok) throw new Error(`InnerTube error: ${res.status}`);
    return res.json();
  }

  function parseComments(data) {
    const comments = [];
    let continuationToken = null;
    let commentsSectionToken = null;
    let createCommentParams = null;
    const seenIds = new Set();
    // Map commentId -> repliesContinuation token
    const repliesTokenMap = {};

    // New format: comments in frameworkUpdates.entityBatchUpdate.mutations
    const mutations = data.frameworkUpdates?.entityBatchUpdate?.mutations || [];
    for (const mutation of mutations) {
      const payload = mutation.payload?.commentEntityPayload;
      if (!payload) continue;
      const id = payload.properties?.commentId;
      if (!id || seenIds.has(id)) continue;
      seenIds.add(id);

      const text = payload.properties?.content?.content || '';
      const author = payload.author?.displayName || '';
      const time = payload.properties?.publishedTime || '';
      const likes = payload.toolbar?.likeCountNotliked || payload.toolbar?.likeCountLiked || '';
      const replyCount = payload.toolbar?.replyCount || '';

      if (text) {
        comments.push({ id, author, text, likes, time, replyCount, repliesContinuation: null });
      }
    }

    // Legacy format
    function extractLegacyComment(r) {
      if (!r) return;
      const id = r.commentId;
      if (id && seenIds.has(id)) return;
      if (id) seenIds.add(id);
      const author = r.authorText?.simpleText || '';
      const text = r.contentText?.runs?.map((t) => t.text).join('') || '';
      const likes = r.voteCount?.simpleText || '';
      const time = r.publishedTimeText?.runs?.map((t) => t.text).join('') || '';
      if (text) {
        comments.push({ id, author, text, likes, time, replyCount: '', repliesContinuation: null });
      }
    }

    function walk(obj, depth) {
      if (!obj || typeof obj !== 'object' || depth > 30) return;

      if (obj.createCommentParams && !createCommentParams) {
        createCommentParams = obj.createCommentParams;
      }

      // Extract reply continuation from commentThreadRenderer
      if (obj.commentThreadRenderer) {
        const thread = obj.commentThreadRenderer;
        extractLegacyComment(thread.comment?.commentRenderer);

        // Find replies continuation token
        const repliesRenderer = thread.replies?.commentRepliesRenderer;
        if (repliesRenderer) {
          const contItems = repliesRenderer.contents || [];
          for (const item of contItems) {
            const token = item.continuationItemRenderer?.continuationEndpoint?.continuationCommand?.token;
            if (token) {
              const commentId = thread.comment?.commentRenderer?.commentId;
              if (commentId) repliesTokenMap[commentId] = token;
            }
          }
        }
        return;
      }

      // New format: commentViewModel inside commentThreadRenderer-like wrapper
      // The replies continuation for the new format is in the commentRepliesRenderer
      if (obj.commentRepliesRenderer) {
        const contents = obj.commentRepliesRenderer.contents || [];
        for (const item of contents) {
          const token = item.continuationItemRenderer?.continuationEndpoint?.continuationCommand?.token;
          if (token) {
            // Store as latest replies token; we'll match by order
            repliesTokenMap['_latest'] = token;
          }
        }
      }

      if (obj.commentRenderer) {
        extractLegacyComment(obj.commentRenderer);
        return;
      }

      if (obj.continuationItemRenderer) {
        const token = obj.continuationItemRenderer.continuationEndpoint?.continuationCommand?.token;
        if (token) {
          if (!commentsSectionToken && comments.length === 0) commentsSectionToken = token;
          continuationToken = token;
        }
      }
      if (obj.continuationCommand?.token) {
        continuationToken = obj.continuationCommand.token;
      }

      if (Array.isArray(obj)) {
        for (const item of obj) walk(item, depth + 1);
      } else {
        for (const val of Object.values(obj)) {
          if (val && typeof val === 'object') walk(val, depth + 1);
        }
      }
    }

    walk(data, 0);

    // Assign reply continuation tokens to comments
    for (const c of comments) {
      if (c.id && repliesTokenMap[c.id]) {
        c.repliesContinuation = repliesTokenMap[c.id];
      }
    }

    return { comments, continuationToken, commentsSectionToken, createCommentParams };
  }

  // Parse replies from a continuation response (same format as comments)
  function parseReplies(data) {
    const replies = [];
    let continuationToken = null;
    const seenIds = new Set();

    const mutations = data.frameworkUpdates?.entityBatchUpdate?.mutations || [];
    for (const mutation of mutations) {
      const payload = mutation.payload?.commentEntityPayload;
      if (!payload) continue;
      const id = payload.properties?.commentId;
      if (!id || seenIds.has(id)) continue;
      seenIds.add(id);

      const text = payload.properties?.content?.content || '';
      const author = payload.author?.displayName || '';
      const time = payload.properties?.publishedTime || '';
      const likes = payload.toolbar?.likeCountNotliked || payload.toolbar?.likeCountLiked || '';

      if (text) {
        replies.push({ id, author, text, likes, time });
      }
    }

    // Also check for legacy commentRenderer
    function walk(obj, depth) {
      if (!obj || typeof obj !== 'object' || depth > 20) return;
      if (obj.commentRenderer) {
        const r = obj.commentRenderer;
        const id = r.commentId;
        if (id && !seenIds.has(id)) {
          seenIds.add(id);
          replies.push({
            id,
            author: r.authorText?.simpleText || '',
            text: r.contentText?.runs?.map((t) => t.text).join('') || '',
            likes: r.voteCount?.simpleText || '',
            time: r.publishedTimeText?.runs?.map((t) => t.text).join('') || '',
          });
        }
        return;
      }
      if (obj.continuationCommand?.token) continuationToken = obj.continuationCommand.token;
      if (obj.continuationItemRenderer) {
        const token = obj.continuationItemRenderer.continuationEndpoint?.continuationCommand?.token;
        if (token) continuationToken = token;
      }
      if (Array.isArray(obj)) {
        for (const item of obj) walk(item, depth + 1);
      } else {
        for (const val of Object.values(obj)) {
          if (val && typeof val === 'object') walk(val, depth + 1);
        }
      }
    }
    walk(data, 0);

    return { replies, continuationToken };
  }

  // --- Search ---

  async function search(query, continuation) {
    if (continuation) {
      return postRequest('search', { continuation });
    }
    return postRequest('search', { query });
  }

  function parseSearch(data) {
    const items = [];
    let continuationToken = null;

    function walk(obj, depth) {
      if (!obj || typeof obj !== 'object' || depth > 15) return;

      if (obj.videoRenderer) {
        const v = obj.videoRenderer;
        const videoId = v.videoId;
        const title = v.title?.runs?.map(r => r.text).join('') || '';
        const channel = v.ownerText?.runs?.map(r => r.text).join('') || v.longBylineText?.runs?.map(r => r.text).join('') || '';
        const publishedText = v.publishedTimeText?.simpleText || '';
        const viewCount = v.viewCountText?.simpleText || v.shortViewCountText?.simpleText || '';
        if (videoId && title) {
          items.push({ videoId, title, channel, publishedText, viewCount });
        }
        return;
      }

      if (obj.continuationCommand?.token) {
        continuationToken = obj.continuationCommand.token;
      }
      if (obj.continuationItemRenderer) {
        const token = obj.continuationItemRenderer?.continuationEndpoint?.continuationCommand?.token;
        if (token) continuationToken = token;
      }

      if (Array.isArray(obj)) {
        for (const item of obj) walk(item, depth + 1);
      } else {
        for (const val of Object.values(obj)) {
          if (val && typeof val === 'object') walk(val, depth + 1);
        }
      }
    }

    walk(data, 0);
    return { items, continuationToken };
  }

  // --- Comment Actions ---

  async function postRequest(endpoint, body) {
    const config = getYtConfig();
    const headers = { 'Content-Type': 'application/json' };
    const sapisid = await getSapisidHash();
    if (sapisid) headers['Authorization'] = sapisid;

    const url = config.apiKey
      ? `https://www.youtube.com/youtubei/v1/${endpoint}?key=${config.apiKey}&prettyPrint=false`
      : `https://www.youtube.com/youtubei/v1/${endpoint}?prettyPrint=false`;

    body.context = {
      client: { clientName: config.clientName, clientVersion: config.clientVersion },
    };

    const res = await fetch(url, {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const err = await res.text().catch(() => '');
      throw new Error(`InnerTube ${endpoint} error: ${res.status} ${err.substring(0, 200)}`);
    }
    return res.json();
  }

  async function likeComment(commentId, videoId) {
    // perform_comment_action uses an encoded action param
    // The action format: base64 of the comment action protobuf
    // We use the simpler like/unlike endpoint
    return postRequest('comment/perform_comment_action', {
      actions: [`CAUaKhIaVWd${_encodeCommentAction(commentId, videoId)}KAQAA`],
    });
  }

  // Actually, the perform_comment_action endpoint needs properly encoded params.
  // Simpler: use the like endpoint that takes commentId directly.
  async function performCommentAction(actionType, commentId) {
    // actionType: 'like', 'dislike', 'removelike'
    // YouTube's comment like uses a specific action format
    const actionMap = { like: 'CAQ%3D', removelike: 'CAQ%3D' };
    return postRequest('comment/perform_comment_action', {
      actions: [actionType === 'like' ? 'CAQ=' : 'CAY='],
      target: commentId,
    });
  }

  async function createComment(videoId, commentText, createCommentParams) {
    return postRequest('comment/create_comment', {
      commentText,
      createCommentParams,
    });
  }

  async function createReply(commentId, commentText, videoId) {
    // createReplyParams is built from the commentId
    return postRequest('comment/create_comment_reply', {
      commentText,
      createReplyParams: commentId,
    });
  }

  // Helper to encode comment action - not needed for the simple approach
  function _encodeCommentAction(commentId, videoId) {
    return btoa(commentId).replace(/=/g, '');
  }

  return {
    browseFeed,
    parseFeed,
    getInitialData,
    search,
    parseSearch,
    getVideoDetails,
    getComments,
    parseComments,
    parseReplies,
    createComment,
    createReply,
    performCommentAction,
  };
})();
