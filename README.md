# minimal-yt

A Chrome extension that replaces YouTube's UI with a minimal, text-only, black & white interface. No distractions, no thumbnails, no recommendations algorithm fighting for your attention.
### Home Page
<img width="1919" height="1044" alt="image" src="https://github.com/user-attachments/assets/ae3c3439-986d-49a6-a865-9d6c89e279ed" />

### Video Player 
<img width="1919" height="1044" alt="image" src="https://github.com/user-attachments/assets/b677076e-fc5d-48c8-a19d-9d7e969f5926" />


## Features

- **Text-only feed** — Your YouTube homepage as a clean, paginated list of video titles and channel names
- **Distraction-free video pages** — Title, description, and comments only. No video player (auto-paused and hidden)
- **Gemini Ask integration** — YouTube's native "Ask about this video" Gemini chat is embedded as the primary interaction, so you can ask questions about the video instead of watching it
- **Search** — Search YouTube directly from the minimal interface
- **Comments** — Read, post, and reply to comments. Collapsible with threaded replies
- **Toggle on/off** — Quickly enable or disable from the popup without uninstalling

## Install

1. Download the latest release zip from the [Releases](../../releases) page
2. Unzip to a folder
3. Open `chrome://extensions` in Chrome
4. Enable **Developer mode** (top right toggle)
5. Click **Load unpacked** and select the unzipped folder
6. Navigate to [youtube.com](https://www.youtube.com) — the minimal UI should appear

## How it works

- Runs as a Chrome Extension (Manifest V3) on `youtube.com`
- Uses YouTube's internal InnerTube API with your existing session cookies — no API keys or OAuth required
- Injects CSS at `document_start` to hide YouTube's UI before it renders (no flash)
- YouTube elements are positioned off-screen (not `display:none`) so features like the Gemini Ask panel can still initialize in the background
- SPA navigation is handled via `chrome.webNavigation.onHistoryStateUpdated`

## Project structure

```
minimal-yt/
  manifest.json              # MV3 manifest
  icon.jpg                   # Extension icon
  background/
    service-worker.js        # SPA navigation detection, script injection
  content/
    early-hide.css/js        # Instant page hiding at document_start
    subscriptions.css/js     # Homepage feed UI
    watch.css/js             # Video detail page UI
  shared/
    constants.js             # Config defaults
    innertube.js             # InnerTube API client (feed, search, comments, video details)
  popup/
    popup.html/js/css        # Extension popup with on/off toggle
  options/
    options.html/js/css      # Settings page
```

## Development

```bash
git clone https://github.com/AviroopPaul/minimal-yt.git
cd minimal-yt
# Load as unpacked extension in chrome://extensions
```

No build step. No dependencies. Just vanilla JS + CSS.

## License

MIT
