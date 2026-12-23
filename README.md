# YouTube Classic Responsive Layout

A userscript that brings back the classic YouTube watch page and makes it scale with your window.

## Features

- Comments and description under the video, recommendations in the right column
- New side rail and its empty space removed
- Page fills the window width, no empty side margins
- Player fits the window height and keeps a fixed shape (16:9, 21:9 or 4:3) whatever the video's resolution, with an option to crop instead of black bars
- Player size presets: Fill, Medium (720p) or Small (480p)
- Classic-width sidebar with slightly larger recommendation thumbnails, optional sticky sidebar with its own scrolling
- Spoiler-safe comments: folded until you click "Show comments"
- Comments sorted by "Newest first", optional
- "Load more" buttons instead of endless scrolling for comments and recommendations
- Always theater mode, optional
- Skips YouTube's "Video paused. Continue watching?" prompt during long sessions
- Hide Shorts in the recommendations, end-screen cards, merch shelves, AI summaries and Premium upsells
- Falls back to YouTube's single column on narrow windows
- Settings panel with live preview: the gear button in YouTube's top bar, or **Alt+Shift+L**
- Debug report for bug reports (enable in the settings panel)

## Install

1. Install a userscript manager, e.g. [Tampermonkey](https://www.tampermonkey.net/).
2. Open `youtube-classic-layout.user.js` on GitHub, click **Raw**, and confirm the install.
3. Reload YouTube.

## License

MIT
