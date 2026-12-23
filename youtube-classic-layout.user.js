// ==UserScript==
// @name         YouTube - Classic Responsive Layout
// @namespace    youtube-classic-layout
// @author       wierucha
// @license      MIT
// @version      2.2.0
// @description  Classic YouTube watch page (comments under the video, compact recommendations on the right) that scales with the window, with spoiler-safe comments, player size presets and clutter switches.
// @match        https://www.youtube.com/*
// @run-at       document-start
// @grant        none
// @noframes
// ==/UserScript==

(() => {
    'use strict';

    const VERSION = '2.2.0';

    // ==========================================
    // SETTINGS
    // ==========================================
    // Defaults. Change them here, or open the settings panel on YouTube:
    // the gear button in the top bar, or Alt+Shift+L (saved in this
    // browser, applied right away).

    const DEFAULTS = {
        // ---- Layout ----

        // Use the whole window width: the video and comment column take
        // all the space the sidebar doesn't. false = YouTube's stock widths.
        widePlayer: true,

        // Space left on the left and right edge of the page.
        pageGutter: '24px',

        // Right-hand column width (recommendations). Classic = 402px.
        sidebarWidth: 'clamp(300px, 24vw, 402px)',

        // Recommendation thumbnail width. 168px is the classic size,
        // 192px is a bit larger. Shrinks smoothly on narrow windows.
        thumbnailWidth: 'clamp(140px, 10vw, 192px)',

        // Playlist panel thumbnail width. Empty = YouTube's default.
        playlistThumbnailWidth: '',

        // Recommendations scroll in their own column and stay in view
        // while you read the comments.
        stickySidebar: false,

        // Remove the new right-hand side rail and the space it reserves.
        hideSideRail: true,

        // ---- Player ----

        // 'fill' = as big as the window allows, 'medium' = up to 1280px
        // wide (720p), 'small' = up to 854px wide (480p). Medium and small
        // keep the page centered.
        playerSize: 'fill',

        // Limit the player's height so it fits the window. For 'fill',
        // this is the space kept free under the player: 0px = player
        // bottom edge at the window bottom, ~140px = title row visible too.
        fitPlayerToHeight: true,
        reservedBelowPlayer: '16px',

        // Keep the player at a fixed shape whatever the video's own
        // resolution. Options: '16:9', '21:9', '4:3'.
        fixedAspectRatio: true,
        aspectRatio: '16:9',

        // Crop the video to fill the player instead of showing black bars.
        cropPlayer: false,

        // Open every video in theater mode.
        alwaysTheater: false,

        // Skip YouTube's "Video paused. Continue watching?" prompt during
        // long sessions, and resume the video if it shows up anyway.
        autoContinueWatching: true,

        // Switch off ambient ("cinematics") mode. Needs a page reload.
        disableCinematics: true,

        // ---- Comments ----

        // Keep the comments folded behind a "Show comments" bar until you
        // click it, so they can't spoil the video.
        spoilerSafeComments: false,

        // Sort comments by "Newest first" instead of "Top comments".
        commentsNewestFirst: false,

        // A "Load more" button instead of endless scrolling.
        loadMoreComments: true,
        loadMoreRelated: true,

        // ---- Hide ----

        hideShorts: false,          // Shorts in the recommendations
        hideEndScreen: false,       // end-screen cards and video wall
        hideMerch: false,           // merch, tickets and offers shelves
        hideAiAndUpsells: false,    // AI summaries, Premium upsells

        // ---- Advanced ----

        // Gear button in YouTube's top bar that opens the settings panel.
        // It also shows at a glance that the script is running.
        showSettingsButton: true,

        // Print a report to the browser console (F12) that helps to find
        // out why the layout is not applied. Attach it to bug reports.
        debug: false
    };

    const CHOICES = {
        playerSize: ['fill', 'medium', 'small'],
        aspectRatio: ['16:9', '21:9', '4:3']
    };

    // Settings that only take effect after a reload (read once by YouTube).
    const RELOAD_KEYS = ['disableCinematics'];

    const STORAGE_KEY = 'yt-classic-layout-settings';

    function normalize(input) {
        const settings = { ...DEFAULTS };
        if (!input || typeof input !== 'object') return settings;

        for (const key of Object.keys(DEFAULTS)) {
            const value = input[key];
            if (typeof value !== typeof DEFAULTS[key]) continue;
            if (CHOICES[key] && !CHOICES[key].includes(value)) continue;
            settings[key] = value;
        }
        return settings;
    }

    function loadSettings() {
        try {
            return normalize(JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}'));
        } catch (_) {
            return { ...DEFAULTS };
        }
    }

    function storeSettings(settings) {
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(settings)); } catch (_) { /* ignore */ }
    }

    const SETTINGS = loadSettings();

    // Only plain CSS lengths/functions are accepted from the settings.
    // An empty value falls back to the default (it would break the layout).
    const safeCss = (value, fallback) =>
        typeof value === 'string' && /^[\w\s.,%()+\-*/]+$/.test(value.trim())
            ? value.trim()
            : fallback;

    const isWatchPage = () => location.pathname === '/watch';
    const currentVideoId = () => new URLSearchParams(location.search).get('v');

    // ==========================================
    // EXPERIMENT FLAGS (switch the new layout off)
    // ==========================================
    // Flag list based on the community uBlock Origin filter for the
    // October 2026 watch-page test (reddit user u/s4muka11).

    const FLAG_NAMES = [
        'enable_web_side_rail',
        'web_watch_eligible_to_switch_to_grid',
        'web_watch_enable_single_column_grid_view',
        'web_fixed_panel_watch_next_grid_swap',
        'web_live_chat_panel_watch_next_grid_swap',
        'web_watch_fixed_default_panels',
        'web_engagement_panel_show_description',
        'web_watch_move_summary_to_sd',
        'web_watch_hero_list',
        'web_watch_split_scroll',
        'web_side_rail_dismissible_panels',
        'kevlar_watch_hide_comments_while_panel_open',
        'disable_theater_mode'
    ];

    if (SETTINGS.disableCinematics) FLAG_NAMES.push('kevlar_watch_cinematics');

    const FLAGS = Object.fromEntries(FLAG_NAMES.map(name => [name, false]));
    const hasFlag = key =>
        typeof key === 'string' &&
        Object.prototype.hasOwnProperty.call(FLAGS, key);

    const patched = new WeakSet();

    function forceFlags(flags) {
        if (!flags || typeof flags !== 'object' || patched.has(flags)) {
            return flags;
        }

        // A frozen object can't be changed, and a proxy returning other
        // values than it holds would throw on every read. Use a copy.
        if (Object.isFrozen(flags)) {
            const copy = { ...flags, ...FLAGS };
            patched.add(copy);
            return copy;
        }

        // Overwrite the real values so enumeration / spreading sees them...
        try { Object.assign(flags, FLAGS); } catch (_) { /* read-only */ }

        // ...and keep them forced if the page writes them again later.
        const proxy = new Proxy(flags, {
            get: (target, key, receiver) =>
                hasFlag(key) ? FLAGS[key] : Reflect.get(target, key, receiver)
        });

        patched.add(proxy);
        return proxy;
    }

    function trap(object, property, transform) {
        if (!object) return;

        let value = object[property];
        if (value) value = transform(value) ?? value;

        try {
            Object.defineProperty(object, property, {
                configurable: true,
                enumerable: true,
                get: () => value,
                set: next => {
                    value = next ? (transform(next) ?? next) : next;
                }
            });
        } catch (error) {
            console.warn('[YT Classic] Config hook failed:', error);
        }
    }

    trap(window, 'yt', yt => {
        trap(yt, 'config_', config => {
            trap(config, 'EXPERIMENT_FLAGS', forceFlags);
            return config;
        });
        return yt;
    });

    // Safety net in case the hook above was bypassed (e.g. the config was
    // created before this script ran).
    function reapplyFlags() {
        try {
            const config = window.yt && window.yt.config_;
            if (config && config.EXPERIMENT_FLAGS) {
                config.EXPERIMENT_FLAGS = forceFlags(config.EXPERIMENT_FLAGS);
            }
        } catch (_) { /* ignore */ }
    }

    document.addEventListener('DOMContentLoaded', reapplyFlags);
    window.addEventListener('yt-navigate-start', reapplyFlags);

    // ==========================================
    // CSS
    // ==========================================
    //
    // Design rule: YouTube's own layout engine (ytd-watch-flexy) already
    // sizes the columns and the player and switches to a single column
    // on narrow windows. So this CSS mostly feeds YouTube's own size
    // variables and leaves the layout engine in charge.
    // Width rules sit inside a media query matching YouTube's two-column
    // breakpoint, so narrow windows keep the native single-column layout.
    // Nothing applies in fullscreen.

    const WATCH = 'ytd-watch-flexy';
    const NOT_FULLSCREEN = `${WATCH}:not([fullscreen])`;
    const DEFAULT_VIEW = `${WATCH}:not([theater]):not([fullscreen])`;

    const PRESET_WIDTHS = { medium: '1280px', small: '854px' };

    // Top-level continuation items only (never "Show more replies"), and
    // only after the first batch, so the first comments still load.
    const MORE_COMMENTS =
        'ytd-comments#comments #contents > ytd-comment-thread-renderer ~ ytd-continuation-item-renderer';
    const MORE_RELATED =
        '#related :is(#items, #contents) > :not(ytd-continuation-item-renderer) ~ ytd-continuation-item-renderer';

    function buildCss(S) {
        const sidebarWidth = safeCss(S.sidebarWidth, DEFAULTS.sidebarWidth);
        const thumbnailWidth = safeCss(S.thumbnailWidth, DEFAULTS.thumbnailWidth);
        const playlistThumb = safeCss(S.playlistThumbnailWidth, ''); // empty = off
        const pageGutter = safeCss(S.pageGutter, DEFAULTS.pageGutter);
        const reservedBelow = safeCss(S.reservedBelowPlayer, DEFAULTS.reservedBelowPlayer);

        let [ratioW, ratioH] = String(S.aspectRatio).split(':').map(Number);
        if (!(ratioW > 0 && ratioH > 0)) [ratioW, ratioH] = [16, 9];

        const heightFit = `calc(
            (
                100vh
                - var(--ytd-watch-flexy-masthead-height, 56px)
                - ${reservedBelow}
            ) * ${ratioW} / ${ratioH}
        )`;

        const preset = PRESET_WIDTHS[S.playerSize];
        const playerMaxWidth = preset
            ? (S.fitPlayerToHeight ? `min(${preset}, ${heightFit})` : preset)
            : (S.fitPlayerToHeight ? heightFit : '9999px');

        return `
        :root {
            --yt-classic-sidebar-width: ${sidebarWidth};
            --yt-classic-thumb-width: ${thumbnailWidth};
            --yt-classic-page-gutter: ${pageGutter};
        }

        ${S.hideSideRail ? `
        /* ---- Side rail and the space it reserves ---- */
        .ytSideRailViewModelHost,
        yt-side-rail-view-model,
        yt-side-rail-view-model-host {
            display: none !important;
        }

        ${WATCH} {
            --ytd-watch-flexy-fixed-side-menu-width: 0px !important;
        }

        ${WATCH} #columns::after {
            width: 0 !important;
            display: none !important;
        }
        ` : ''}

        ${S.fixedAspectRatio ? `
        /* ---- Fixed player shape (YouTube sets these from the video) ---- */
        ${WATCH} {
            --ytd-watch-flexy-width-ratio: 1 !important;
            --ytd-watch-flexy-height-ratio: ${ratioH / ratioW} !important;
        }
        ` : ''}

        ${S.cropPlayer ? `
        /* ---- Crop the video to fill the player (no black bars) ---- */
        ${NOT_FULLSCREEN} #movie_player .html5-main-video {
            width: 100% !important;
            height: 100% !important;
            left: 0 !important;
            top: 0 !important;
            object-fit: cover !important;
        }
        ` : ''}

        ${playlistThumb ? `
        /* ---- Playlist panel thumbnails ---- */
        ${WATCH} #playlist :is(
            ytd-playlist-panel-video-renderer ytd-thumbnail,
            ytd-playlist-panel-video-renderer #thumbnail-container
        ) {
            width: ${playlistThumb} !important;
            min-width: ${playlistThumb} !important;
            max-width: ${playlistThumb} !important;
            flex: 0 0 ${playlistThumb} !important;
            height: auto !important;
            aspect-ratio: 16 / 9 !important;
        }

        ${WATCH} #playlist yt-thumbnail-view-model {
            width: 100% !important;
        }
        ` : ''}

        /* ---- Spoiler-safe comments ---- */
        #ytcl-comments-gate {
            display: none;
        }

        html[ytcl-comments-gated] ${WATCH} ytd-comments#comments,
        html[ytcl-comments-gated] #ytcl-more-comments {
            display: none !important;
        }

        html[ytcl-comments-gated] #ytcl-comments-gate {
            display: flex;
            align-items: center;
            gap: 8px;
            width: 100%;
            margin: 24px 0;
            padding: 14px 16px;
            border: 0;
            border-radius: 12px;
            cursor: pointer;
            text-align: left;
            font: 500 14px/20px Roboto, Arial, sans-serif;
            background: var(--yt-spec-badge-chip-background, rgba(0, 0, 0, .05));
            color: var(--yt-spec-text-primary, #0f0f0f);
        }

        html[ytcl-comments-gated] #ytcl-comments-gate:hover {
            background: var(--yt-spec-button-chip-background-hover, rgba(0, 0, 0, .1));
        }

        #ytcl-comments-gate .ytcl-note {
            font-weight: 400;
            opacity: .7;
        }

        /* No comments on this video (e.g. live streams): no gate either. */
        ${WATCH}:has(ytd-comments#comments[hidden]) #ytcl-comments-gate {
            display: none !important;
        }

        /* ---- "Load more" instead of endless scrolling ---- */
        ${S.loadMoreComments ? `
        ${WATCH} ${MORE_COMMENTS}:not([ytcl-load]) {
            display: none !important;
        }
        ` : ''}

        ${S.loadMoreRelated ? `
        ${WATCH} ${MORE_RELATED}:not([ytcl-load]) {
            display: none !important;
        }
        ` : ''}

        .ytcl-load-more {
            display: block;
            width: 100%;
            margin: 8px 0 16px;
            padding: 10px 16px;
            border: 0;
            border-radius: 18px;
            cursor: pointer;
            font: 500 14px/20px Roboto, Arial, sans-serif;
            background: var(--yt-spec-badge-chip-background, rgba(0, 0, 0, .05));
            color: var(--yt-spec-text-primary, #0f0f0f);
        }

        .ytcl-load-more:hover {
            background: var(--yt-spec-button-chip-background-hover, rgba(0, 0, 0, .1));
        }

        /* ---- Settings button in the top bar ---- */
        #ytcl-settings-button {
            display: ${S.showSettingsButton ? 'inline-flex' : 'none'};
            align-items: center;
            justify-content: center;
            flex: none;
            width: 40px;
            height: 40px;
            margin-right: 8px;
            padding: 0;
            border: 0;
            border-radius: 50%;
            cursor: pointer;
            background: transparent;
            color: var(--yt-spec-text-primary, #0f0f0f);
        }

        #ytcl-settings-button:hover {
            background: var(--yt-spec-badge-chip-background, rgba(0, 0, 0, .1));
        }

        #ytcl-settings-button svg {
            width: 24px;
            height: 24px;
            fill: currentColor;
        }

        /* ---- Hide switches ---- */
        ${S.hideShorts ? `
        ${WATCH} #related :is(
            ytd-reel-shelf-renderer,
            ytd-rich-shelf-renderer,
            grid-shelf-view-model,
            ytm-shorts-lockup-view-model,
            ytm-shorts-lockup-view-model-v2
        ),
        ${WATCH} #related :is(
            .yt-lockup-view-model--wrapper,
            yt-lockup-view-model,
            ytd-compact-video-renderer
        ):has(a[href^="/shorts/"]) {
            display: none !important;
        }
        ` : ''}

        ${S.hideEndScreen ? `
        #movie_player :is(
            .ytp-ce-element,
            .ytp-ce-shadow,
            .ytp-endscreen-content,
            .html5-endscreen,
            .ytp-fullscreen-grid
        ) {
            display: none !important;
        }
        ` : ''}

        ${S.hideMerch ? `
        ${WATCH} :is(
            ytd-merch-shelf-renderer,
            ytd-ticket-shelf-renderer,
            ytd-donation-shelf-renderer,
            ytd-offer-module-renderer,
            #ticket-shelf,
            #merch-shelf
        ) {
            display: none !important;
        }
        ` : ''}

        ${S.hideAiAndUpsells ? `
        ytd-mealbar-promo-renderer,
        ytd-banner-promo-renderer,
        ytd-statement-banner-renderer,
        ytd-primetime-promo-renderer,
        tp-yt-paper-dialog:has(ytd-mealbar-promo-renderer),
        ${WATCH} #below :is(
            [class*="video-summary" i],
            [class*="VideoSummary"],
            [class*="ai-summary" i],
            [class*="AiSummary"]
        ),
        ${WATCH} ytd-engagement-panel-section-list-renderer[target-id*="summary" i] {
            display: none !important;
        }
        ` : ''}

        @media (min-width: 1017px) {

            /* ---- Sidebar width follows the window ---- */
            ${WATCH} {
                --ytd-watch-flexy-sidebar-width:
                    var(--yt-classic-sidebar-width) !important;
            }

            ${S.widePlayer ? `
            /* ---- Page uses the full window width ---- */
            ${NOT_FULLSCREEN} #columns {
                max-width: none !important;
                width: 100% !important;
                box-sizing: border-box !important;
                margin-left: 0 !important;
                margin-right: 0 !important;
                padding-left: var(--yt-classic-page-gutter) !important;
                padding-right: var(--yt-classic-page-gutter) !important;
            }
            ` : ''}

            ${preset ? `
            /* ---- Smaller player: keep the page centered ---- */
            ${DEFAULT_VIEW} #columns {
                max-width: calc(
                    ${playerMaxWidth}
                    + var(--yt-classic-sidebar-width)
                    + 2 * var(--yt-classic-page-gutter)
                    + 24px
                ) !important;
                margin-left: auto !important;
                margin-right: auto !important;
            }
            ` : ''}

            ${S.widePlayer || preset ? `
            /* ---- Player size ---- */
            ${DEFAULT_VIEW},
            ${DEFAULT_VIEW} #primary {
                --ytd-watch-flexy-max-player-width:
                    ${playerMaxWidth} !important;
            }
            ` : ''}

            ${S.stickySidebar ? `
            /* ---- Sidebar scrolls on its own and stays in view ---- */
            ${NOT_FULLSCREEN} #secondary {
                position: sticky !important;
                top: var(--ytd-watch-flexy-masthead-height, 56px) !important;
                align-self: flex-start !important;
                max-height: calc(100vh - var(--ytd-watch-flexy-masthead-height, 56px)) !important;
                overflow-y: auto !important;
                overscroll-behavior: contain;
                scrollbar-width: thin;
                box-sizing: border-box !important;
            }
            ` : ''}

            /* ---- Recommendation thumbnails (classic: 168 x 94) ---- */
            ${WATCH} #related :is(
                a.yt-lockup-view-model__content-image,
                .ytLockupViewModelContentImage,
                ytd-thumbnail
            ) {
                display: block !important;
                width: var(--yt-classic-thumb-width) !important;
                min-width: var(--yt-classic-thumb-width) !important;
                max-width: var(--yt-classic-thumb-width) !important;
                flex: 0 0 var(--yt-classic-thumb-width) !important;
                aspect-ratio: 16 / 9 !important;
                height: auto !important;
                margin: 0 !important;
                overflow: hidden !important;
            }

            ${WATCH} #related yt-thumbnail-view-model,
            ${WATCH} #related .ytThumbnailViewModelImage {
                display: block !important;
                width: 100% !important;
                min-width: 0 !important;
                max-width: 100% !important;
                aspect-ratio: 16 / 9 !important;
            }

            ${WATCH} #related .ytThumbnailViewModelImage img {
                width: 100% !important;
                height: 100% !important;
                object-fit: cover !important;
            }

            /* ---- Horizontal recommendation cards ---- */
            ${WATCH} #related .yt-lockup-view-model--wrapper {
                display: block !important;
                width: 100% !important;
                margin: 0 0 8px !important;
            }

            ${WATCH} #related .yt-lockup-view-model {
                display: flex !important;
                flex-direction: row !important;
                align-items: flex-start !important;
                gap: 8px !important;
                width: 100% !important;
                min-width: 0 !important;
            }

            ${WATCH} #related :is(
                .yt-lockup-metadata-view-model__text-container,
                .ytLockupMetadataViewModelTextContainer
            ) {
                flex: 1 1 0 !important;
                min-width: 0 !important;
                max-width: none !important;
            }

            ${WATCH} #related :is(
                .yt-lockup-metadata-view-model__title,
                .ytLockupMetadataViewModelTitle
            ) {
                font-size: 14px !important;
                line-height: 20px !important;
            }

            ${WATCH} #related :is(
                .yt-content-metadata-view-model,
                .ytContentMetadataViewModelHost
            ) {
                font-size: 12px !important;
                line-height: 18px !important;
            }

            /* ---- Legacy renderer fallback ---- */
            ${WATCH} #related ytd-compact-video-renderer #thumbnail {
                width: var(--yt-classic-thumb-width) !important;
                min-width: var(--yt-classic-thumb-width) !important;
                max-width: var(--yt-classic-thumb-width) !important;
                flex: 0 0 var(--yt-classic-thumb-width) !important;
            }
        }
        `;
    }

    // ==========================================
    // STYLE INJECTION
    // ==========================================

    const styleEl = document.createElement('style');
    styleEl.id = 'yt-classic-responsive-style';

    function applyCss(settings) {
        styleEl.textContent = buildCss(settings);
    }

    applyCss(SETTINGS);

    function injectStyle() {
        if (!document.documentElement) return false;
        if (!styleEl.isConnected) document.documentElement.appendChild(styleEl);
        return true;
    }

    if (!injectStyle()) {
        const observer = new MutationObserver(() => {
            if (injectStyle()) observer.disconnect();
        });
        observer.observe(document, { childList: true, subtree: true });
    }

    // ==========================================
    // DOM HELPER
    // ==========================================
    // DOM calls only (no innerHTML), which YouTube's Trusted Types policy
    // would block.

    function h(tag, props = {}, ...children) {
        const node = document.createElement(tag);
        for (const [key, value] of Object.entries(props)) {
            if (key === 'style') node.style.cssText = value;
            else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
            else node[key] = value;
        }
        node.append(...children);
        return node;
    }

    // ==========================================
    // SPOILER-SAFE COMMENTS
    // ==========================================

    let revealedVideo = null;

    function updateCommentsGate() {
        const gated =
            SETTINGS.spoilerSafeComments &&
            isWatchPage() &&
            revealedVideo !== currentVideoId();

        document.documentElement.toggleAttribute('ytcl-comments-gated', gated);
        if (!gated) return;

        const comments = document.querySelector(`${WATCH} ytd-comments#comments`);
        if (!comments) return;

        let gate = document.getElementById('ytcl-comments-gate');
        if (gate && gate.nextElementSibling === comments) return;
        if (gate) gate.remove();

        gate = h('button', {
            id: 'ytcl-comments-gate',
            type: 'button',
            onclick: () => {
                revealedVideo = currentVideoId();
                updateCommentsGate();
            }
        },
            'Show comments',
            h('span', { className: 'ytcl-note', textContent: '(may contain spoilers)' })
        );

        comments.before(gate);
    }

    // ==========================================
    // COMMENTS: NEWEST FIRST
    // ==========================================
    // Picks the second entry of the sort menu ("Newest first"), so it works
    // in every interface language. Once per video: choosing "Top comments"
    // by hand afterwards is kept.

    let sortedVideo = null;

    function isSelected(node) {
        const SELECTED = '.iron-selected, [aria-selected="true"], [selected]';
        return node.matches(SELECTED) || !!node.querySelector(SELECTED);
    }

    function sortCommentsNewest() {
        if (!SETTINGS.commentsNewestFirst || !isWatchPage()) return;

        const videoId = currentVideoId();
        if (sortedVideo === videoId) return;

        const menu = document.querySelector(`${WATCH} ytd-comments#comments #sort-menu`);
        if (!menu) return;

        const options = [
            ...menu.querySelectorAll('tp-yt-paper-listbox > a, tp-yt-paper-listbox > tp-yt-paper-item')
        ];
        const chips = [...menu.querySelectorAll('yt-chip-cloud-chip-renderer, chip-view-model')];
        const newest = options[1] || chips[1];
        if (!newest) return;

        sortedVideo = videoId;
        if (!isSelected(newest)) newest.click();
    }

    // ==========================================
    // "LOAD MORE" BUTTONS
    // ==========================================
    // The continuation item that would load more on scrolling is hidden by
    // the CSS; the button un-hides it, and YouTube then loads the next part.
    // The buttons sit right after YouTube's lists, never inside them:
    // YouTube redraws its lists and would remove a button placed there.

    const LOAD_MORE = [
        {
            key: 'loadMoreComments',
            hidden: MORE_COMMENTS,
            anchor: `${WATCH} ytd-comments#comments`,
            id: 'ytcl-more-comments',
            label: 'Load more comments'
        },
        {
            key: 'loadMoreRelated',
            hidden: MORE_RELATED,
            anchor: `${WATCH} #related`,
            id: 'ytcl-more-related',
            label: 'Load more videos'
        }
    ];

    const pendingContinuations = item =>
        [...document.querySelectorAll(`${WATCH} ${item.hidden}:not([ytcl-load])`)];

    function updateLoadMore() {
        for (const item of LOAD_MORE) {
            let button = document.getElementById(item.id);

            const active = SETTINGS[item.key] && isWatchPage() &&
                pendingContinuations(item).length > 0;
            const anchor = active ? document.querySelector(item.anchor) : null;

            if (!anchor) {
                if (button) button.remove();
                continue;
            }

            if (!button) {
                button = h('button', {
                    id: item.id,
                    type: 'button',
                    className: 'ytcl-load-more',
                    textContent: item.label,
                    onclick: () => {
                        for (const continuation of pendingContinuations(item)) {
                            continuation.setAttribute('ytcl-load', '');
                        }
                        button.remove();
                    }
                });
            }

            if (button.previousElementSibling !== anchor) anchor.after(button);
        }
    }

    // ==========================================
    // ALWAYS THEATER MODE
    // ==========================================
    // YouTube restores theater mode by itself a moment after loading, so
    // this only clicks the button once that had time to happen, and only
    // once per video: leaving theater mode by hand is kept.

    let theaterVideo = null;

    function ensureTheater() {
        if (!SETTINGS.alwaysTheater || !isWatchPage()) return;

        const videoId = currentVideoId();
        if (theaterVideo === videoId) return;

        const watch = document.querySelector(WATCH);
        if (!watch || watch.hidden) return;

        if (watch.hasAttribute('theater') || watch.hasAttribute('fullscreen')) {
            theaterVideo = videoId;
            return;
        }

        const button = document.querySelector('#movie_player .ytp-size-button');
        if (!button || button.offsetParent === null) return;

        theaterVideo = videoId;
        button.click();
    }

    function scheduleTheater() {
        for (const delay of [800, 2000, 4000]) setTimeout(ensureTheater, delay);
    }

    // ==========================================
    // "CONTINUE WATCHING?" BYPASS
    // ==========================================
    // 1. YouTube asks when its last-activity time (_lact) is old, so keep it
    //    fresh. Works when the script runs in the page itself.
    // 2. If the prompt shows anyway, confirm it and resume the video, but
    //    only when there was no click or key press in the last 10 seconds:
    //    the prompt only comes after long inactivity, while other YouTube
    //    confirm dialogs ("Remove from playlist?" etc.) follow a click.

    const NO_INPUT_FOR = 10000;
    let lastInput = 0;

    for (const type of ['mousedown', 'keydown', 'touchstart', 'wheel']) {
        window.addEventListener(type, () => { lastInput = Date.now(); }, { capture: true, passive: true });
    }

    setInterval(() => {
        if (!SETTINGS.autoContinueWatching) return;
        try {
            if (typeof window._lact === 'number') window._lact = Date.now();
        } catch (_) { /* ignore */ }
    }, 60000);

    function continueWatching() {
        if (!SETTINGS.autoContinueWatching || !isWatchPage()) return;
        if (Date.now() - lastInput < NO_INPUT_FOR) return;

        for (const dialog of document.querySelectorAll('ytd-popup-container yt-confirm-dialog-renderer')) {
            const shell = dialog.closest('tp-yt-paper-dialog') || dialog;
            if (shell.hidden || shell.getAttribute('aria-hidden') === 'true') continue;
            if (getComputedStyle(shell).display === 'none' || !dialog.getClientRects().length) continue;

            // Most specific first: a selector list would return the outer
            // #confirm-button wrapper, which comes first on the page.
            const confirm =
                dialog.querySelector('#confirm-button button') ||
                dialog.querySelector('#confirm-button tp-yt-paper-button') ||
                dialog.querySelector('#confirm-button');
            if (!confirm) continue;

            confirm.click();

            const video = document.querySelector('#movie_player video');
            if (video && video.paused) {
                const played = video.play();
                if (played && played.catch) played.catch(() => { /* ignore */ });
            }

            if (SETTINGS.debug) console.info('[YT Classic] "Continue watching?" confirmed.');
        }
    }

    // YouTube reuses the same dialog and only un-hides it, which adds no
    // new elements, so also check when the video pauses and every 2 s.
    document.addEventListener('pause', () => {
        setTimeout(continueWatching, 300);
        setTimeout(continueWatching, 1500);
    }, true);
    setInterval(continueWatching, 2000);

    // ==========================================
    // SETTINGS BUTTON (top bar)
    // ==========================================

    const GEAR_PATH =
        'M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58a.49.49 ' +
        '0 0 0 .12-.61l-1.92-3.32a.488.488 0 0 0-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94' +
        'l-.36-2.54a.484.484 0 0 0-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13' +
        '.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 ' +
        '1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c' +
        '.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c' +
        '.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22' +
        'l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6' +
        's1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z';

    function ensureSettingsButton() {
        if (document.getElementById('ytcl-settings-button')) return;

        const end = document.querySelector('ytd-masthead #end');
        if (!end) return;

        const SVG = 'http://www.w3.org/2000/svg';
        const svg = document.createElementNS(SVG, 'svg');
        svg.setAttribute('viewBox', '0 0 24 24');
        const path = document.createElementNS(SVG, 'path');
        path.setAttribute('d', GEAR_PATH);
        svg.append(path);

        const button = h('button', {
            id: 'ytcl-settings-button',
            type: 'button',
            title: `Classic Responsive Layout ${VERSION}: settings (Alt+Shift+L)`,
            onclick: () => openSettings()
        }, svg);
        button.setAttribute('aria-label', 'Classic Responsive Layout settings');

        end.prepend(button);
    }

    // ==========================================
    // PAGE WATCHER
    // ==========================================

    let refreshTimer = 0;

    function refresh() {
        ensureSettingsButton();
        updateCommentsGate();
        updateLoadMore();
        sortCommentsNewest();
        continueWatching();
    }

    function scheduleRefresh() {
        if (refreshTimer) return;
        refreshTimer = setTimeout(() => {
            refreshTimer = 0;
            refresh();
        }, 150);
    }

    function startWatcher() {
        new MutationObserver(scheduleRefresh)
            .observe(document.documentElement, { childList: true, subtree: true });
        refresh();
        scheduleTheater();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', startWatcher, { once: true });
    } else {
        startWatcher();
    }

    window.addEventListener('yt-navigate-finish', () => {
        scheduleRefresh();
        scheduleTheater();
        debugReport();
    });

    // ==========================================
    // DEBUG REPORT
    // ==========================================
    // Lists the watch-page flags that are still on after the overrides and
    // the state of the watch page. Copy it into an issue.

    let debugTimer = 0;

    function debugReport() {
        if (!SETTINGS.debug) return;

        // 'load' and 'yt-navigate-finish' both fire on the first page.
        clearTimeout(debugTimer);
        debugTimer = setTimeout(() => {
            try {
                const flags =
                    (window.yt && window.yt.config_ &&
                        window.yt.config_.EXPERIMENT_FLAGS) || {};
                const watch = document.querySelector(WATCH);

                const report = {
                    script: VERSION,
                    userAgent: navigator.userAgent,
                    window: `${innerWidth}x${innerHeight}`,
                    page: watch ? {
                        theater: watch.hasAttribute('theater'),
                        fullscreen: watch.hasAttribute('fullscreen'),
                        twoColumns: watch.hasAttribute('is-two-columns_'),
                        liveChat: !!document.querySelector('ytd-live-chat-frame'),
                        comments: !!document.querySelector(`${WATCH} ytd-comments#comments`),
                        sortMenu: !!document.querySelector(`${WATCH} #sort-menu`),
                        related: {
                            items: document.querySelectorAll(
                                `${WATCH} #related :is(yt-lockup-view-model, ytd-compact-video-renderer)`).length,
                            continuations: document.querySelectorAll(
                                `${WATCH} #related ytd-continuation-item-renderer`).length,
                            waitingForButton: pendingContinuations(LOAD_MORE[1]).length,
                            button: !!document.getElementById('ytcl-more-related')
                        },
                        sideRail: !!document.querySelector('.ytSideRailViewModelHost, yt-side-rail-view-model')
                    } : null,
                    flagsStillOn: Object.keys(flags).filter(key =>
                        /watch|grid|theater|panel|rail/.test(key) && flags[key]),
                    watchPageAttributes: watch
                        ? Array.from(watch.attributes).map(a => a.name)
                        : null,
                    settings: SETTINGS
                };

                console.info(
                    '[YT Classic] debug report:\n' +
                    JSON.stringify(report, null, 2)
                );
            } catch (error) {
                console.warn('[YT Classic] debug report failed:', error);
            }
        }, 1500);
    }

    window.addEventListener('load', debugReport);

    // ==========================================
    // SETTINGS PANEL (Alt+Shift+L)
    // ==========================================
    // Changes are previewed while you edit and applied on save without a
    // reload (except the settings marked "reload").

    const FIELDS = [
        ['section', 'Layout'],
        ['checkbox', 'widePlayer', 'Use the full window width'],
        ['text', 'pageGutter', 'Side gutter (e.g. 24px)'],
        ['text', 'sidebarWidth', 'Sidebar width (CSS value)'],
        ['text', 'thumbnailWidth', 'Recommendation thumbnail width'],
        ['text', 'playlistThumbnailWidth', 'Playlist thumbnail width (empty = default)'],
        ['checkbox', 'stickySidebar', 'Sticky sidebar with its own scrolling'],
        ['checkbox', 'hideSideRail', 'Hide the side rail'],

        ['section', 'Player'],
        ['select', 'playerSize', 'Player size', [
            ['fill', 'Fill'], ['medium', 'Medium (720p)'], ['small', 'Small (480p)']
        ]],
        ['checkbox', 'fitPlayerToHeight', 'Player fits the window height'],
        ['text', 'reservedBelowPlayer', 'Space under the player (Fill)'],
        ['checkbox', 'fixedAspectRatio', 'Fixed player shape'],
        ['select', 'aspectRatio', 'Player shape', [
            ['16:9', '16:9'], ['21:9', '21:9'], ['4:3', '4:3']
        ]],
        ['checkbox', 'cropPlayer', 'Crop video to fill the player'],
        ['checkbox', 'alwaysTheater', 'Always theater mode'],
        ['checkbox', 'autoContinueWatching', 'Skip "Continue watching?" pauses'],
        ['checkbox', 'disableCinematics', 'Turn off ambient mode (reload)'],

        ['section', 'Comments'],
        ['checkbox', 'spoilerSafeComments', 'Spoiler-safe: fold comments until clicked'],
        ['checkbox', 'commentsNewestFirst', 'Sort by "Newest first"'],
        ['checkbox', 'loadMoreComments', '"Load more" button for comments'],
        ['checkbox', 'loadMoreRelated', '"Load more" button for recommendations'],

        ['section', 'Hide'],
        ['checkbox', 'hideShorts', 'Shorts in the recommendations'],
        ['checkbox', 'hideEndScreen', 'End-screen cards and video wall'],
        ['checkbox', 'hideMerch', 'Merch, tickets and offers'],
        ['checkbox', 'hideAiAndUpsells', 'AI summaries and Premium upsells'],

        ['section', 'Advanced'],
        ['checkbox', 'showSettingsButton', 'Settings button in the top bar'],
        ['checkbox', 'debug', 'Debug report in the console']
    ];

    function commit(next) {
        const needsReload = RELOAD_KEYS.some(key => next[key] !== SETTINGS[key]);

        Object.assign(SETTINGS, next);
        applyCss(SETTINGS);

        // Let the comment features act again on the current video.
        sortedVideo = null;
        refresh();
        ensureTheater();

        if (needsReload) location.reload();
    }

    function openSettings() {
        if (document.getElementById('yt-classic-settings')) return;

        const inputs = {};

        const rows = FIELDS.map(([type, key, label, options]) => {
            if (type === 'section') {
                return h('h3', {
                    textContent: key,
                    style: 'margin:18px 0 4px;font-size:13px;font-weight:500;' +
                           'text-transform:uppercase;letter-spacing:.04em;opacity:.6;'
                });
            }

            let input;

            if (type === 'checkbox') {
                input = h('input', { type: 'checkbox', checked: !!SETTINGS[key] });
            } else if (type === 'select') {
                input = h('select', { style: 'padding:4px 6px;' }, ...options.map(([value, text]) =>
                    h('option', {
                        value,
                        textContent: text,
                        selected: value === SETTINGS[key]
                    })));
            } else {
                input = h('input', {
                    type: 'text',
                    value: SETTINGS[key] || '',
                    style: 'width:200px;padding:4px 6px;'
                });
            }

            inputs[key] = { type, input };

            return h('label', {
                style: 'display:flex;justify-content:space-between;' +
                       'align-items:center;gap:12px;margin:6px 0;'
            }, h('span', { textContent: label }), input);
        });

        const readDraft = () => {
            const draft = {};
            for (const [key, { type, input }] of Object.entries(inputs)) {
                draft[key] = type === 'checkbox' ? input.checked : input.value.trim();
            }
            return normalize(draft);
        };

        const preview = () => applyCss(readDraft());

        const close = () => {
            overlay.remove();
            document.removeEventListener('keydown', onKey, true);
        };

        const cancel = () => {
            applyCss(SETTINGS);
            close();
        };

        const onKey = event => {
            if (event.key === 'Escape') cancel();
        };

        const save = () => {
            const next = readDraft();
            storeSettings(next);
            close();
            commit(next);
        };

        const reset = () => {
            try { localStorage.removeItem(STORAGE_KEY); } catch (_) { /* ignore */ }
            close();
            commit({ ...DEFAULTS });
        };

        const button = (text, onclick, primary) => h('button', {
            type: 'button',
            textContent: text,
            onclick,
            style: 'padding:8px 16px;border-radius:18px;border:0;cursor:pointer;' +
                   'font-size:14px;' + (primary
                    ? 'background:var(--yt-spec-text-primary,#0f0f0f);' +
                      'color:var(--yt-spec-base-background,#fff);'
                    : 'background:var(--yt-spec-badge-chip-background,#f2f2f2);' +
                      'color:var(--yt-spec-text-primary,#0f0f0f);')
        });

        const panel = h('div', {
            style: 'background:var(--yt-spec-base-background,#fff);' +
                   'color:var(--yt-spec-text-primary,#0f0f0f);' +
                   'border-radius:12px;padding:20px 24px;width:500px;' +
                   'max-width:92vw;max-height:88vh;overflow:auto;' +
                   'font:14px Roboto,Arial,sans-serif;' +
                   'box-shadow:0 8px 32px rgba(0,0,0,.4);',
            oninput: preview,
            onchange: preview
        },
            h('h2', {
                textContent: `Classic Responsive Layout ${VERSION}`,
                style: 'margin:0 0 4px;font-size:18px;'
            }),
            h('div', {
                textContent: 'Changes preview live. Saved in this browser.',
                style: 'opacity:.7;font-size:12px;'
            }),
            ...rows,
            h('div', {
                style: 'display:flex;justify-content:flex-end;gap:8px;margin-top:20px;'
            },
                button('Reset', reset, false),
                button('Cancel', cancel, false),
                button('Save', save, true))
        );

        const overlay = h('div', {
            id: 'yt-classic-settings',
            style: 'position:fixed;inset:0;z-index:2147483647;display:flex;' +
                   'align-items:center;justify-content:center;' +
                   'background:rgba(0,0,0,.35);',
            onmousedown: event => { if (event.target === overlay) cancel(); }
        }, panel);

        // Keep YouTube's hotkeys (space, k, j, l, numbers...) from acting on
        // what is typed or toggled in the panel.
        for (const type of ['keydown', 'keypress', 'keyup']) {
            overlay.addEventListener(type, event => event.stopPropagation());
        }

        document.addEventListener('keydown', onKey, true);
        document.documentElement.appendChild(overlay);
    }

    const isTyping = target =>
        !!target && (target.isContentEditable ||
            /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName || ''));

    window.addEventListener('keydown', event => {
        if (
            event.code !== 'KeyL' || !event.altKey || !event.shiftKey ||
            event.repeat ||
            // AltGr reports as Ctrl+Alt on Windows: AltGr+Shift+L types "Ł"
            // on Polish keyboards and must not open the panel.
            event.ctrlKey || event.metaKey ||
            (event.getModifierState && event.getModifierState('AltGraph')) ||
            isTyping(event.composedPath ? event.composedPath()[0] : event.target)
        ) return;

        event.preventDefault();
        openSettings();
    });

    // Also available from the console: ytClassicSettings()
    try { window.ytClassicSettings = openSettings; } catch (_) { /* ignore */ }

    console.info(`[YT Classic] Responsive classic layout v${VERSION} initialized.`);
})();
