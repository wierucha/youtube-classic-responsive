// ==UserScript==
// @name         YouTube - Classic Responsive Layout
// @namespace    youtube-classic-layout
// @author       wierucha
// @license      MIT
// @version      1.0.1
// @description  Classic YouTube watch page (comments under the video, compact recommendations on the right) that scales with the window.
// @match        https://www.youtube.com/*
// @run-at       document-start
// @grant        none
// @noframes
// ==/UserScript==

(() => {
    'use strict';

    const VERSION = '1.0.1';

    // ==========================================
    // SETTINGS
    // ==========================================
    // Defaults. Change them here, or press Alt+Shift+L on YouTube to open
    // the settings panel (saved in this browser, applied after a reload).

    const DEFAULTS = {
        // Right-hand column width (recommendations). Classic = 402px.
        sidebarWidth: 'clamp(300px, 24vw, 402px)',

        // Recommendation thumbnail width. 168px is the classic size,
        // 192px is a bit larger. Shrinks smoothly on narrow windows.
        thumbnailWidth: 'clamp(140px, 10vw, 192px)',

        // Playlist panel thumbnail width. Empty = YouTube's default.
        playlistThumbnailWidth: '',

        // Use the whole window width: the video and comment column take
        // all the space the sidebar doesn't. false = YouTube's stock widths.
        widePlayer: true,

        // Space left on the left and right edge of the page.
        pageGutter: '24px',

        // Keep the player at a fixed shape whatever the video's own
        // resolution. Options: '16:9', '21:9', '4:3'.
        fixedAspectRatio: true,
        aspectRatio: '16:9',

        // Crop the video to fill the player instead of showing black bars.
        cropPlayer: false,

        // Limit the player's height so it fits the window. This is the
        // space kept free under the player: 0px = player bottom edge at
        // the window bottom, ~140px = title and channel row visible too.
        fitPlayerToHeight: true,
        reservedBelowPlayer: '16px',

        // Remove the new right-hand side rail and the space it reserves.
        hideSideRail: true,

        // Also switch off ambient ("cinematics") mode.
        disableCinematics: true,

        // Print a report to the browser console (F12) that helps to find
        // out why the layout is not applied. Attach it to bug reports.
        debug: false
    };

    const STORAGE_KEY = 'yt-classic-layout-settings';

    function loadSettings() {
        let stored = {};
        try {
            stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') || {};
        } catch (_) { /* ignore */ }

        const settings = { ...DEFAULTS };
        for (const key of Object.keys(DEFAULTS)) {
            if (typeof stored[key] === typeof DEFAULTS[key]) {
                settings[key] = stored[key];
            }
        }
        return settings;
    }

    const SETTINGS = loadSettings();

    // Only plain CSS lengths/functions are accepted from the settings.
    // An empty value falls back to the default (it would break the layout).
    const safeCss = (value, fallback) =>
        typeof value === 'string' && /^[\w\s.,%()+\-*/]+$/.test(value.trim())
            ? value.trim()
            : fallback;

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
    // on narrow windows. So this CSS only
    //   1. removes the side rail and the space it reserves,
    //   2. widens the page and feeds YouTube's own size variables,
    //   3. restyles recommendation and playlist thumbnails.
    // Width rules sit inside a media query matching YouTube's two-column
    // breakpoint, so narrow windows keep the native single-column layout.
    // (No attribute names such as [flexy] are required, so a rename on
    // YouTube's side cannot silently disable the rules.)

    const sidebarWidth = safeCss(SETTINGS.sidebarWidth, DEFAULTS.sidebarWidth);
    const thumbnailWidth = safeCss(SETTINGS.thumbnailWidth, DEFAULTS.thumbnailWidth);
    const playlistThumb = safeCss(SETTINGS.playlistThumbnailWidth, ''); // empty = off
    const pageGutter = safeCss(SETTINGS.pageGutter, DEFAULTS.pageGutter);
    const reservedBelow = safeCss(SETTINGS.reservedBelowPlayer, DEFAULTS.reservedBelowPlayer);

    let [RATIO_W, RATIO_H] = String(SETTINGS.aspectRatio).split(':').map(Number);
    if (!(RATIO_W > 0 && RATIO_H > 0)) [RATIO_W, RATIO_H] = [16, 9];

    const WATCH = 'ytd-watch-flexy';
    const NOT_FULLSCREEN = `${WATCH}:not([fullscreen])`;
    const DEFAULT_VIEW = `${WATCH}:not([theater]):not([fullscreen])`;

    const HEIGHT_FIT = `(
                   (
                       100vh
                       - var(--ytd-watch-flexy-masthead-height, 56px)
                       - ${reservedBelow}
                   ) * ${RATIO_W} / ${RATIO_H}
               )`;

    const playerMaxWidth = SETTINGS.fitPlayerToHeight
        ? `calc${HEIGHT_FIT}`
        : '9999px';

    const css = `
        :root {
            --yt-classic-sidebar-width: ${sidebarWidth};
            --yt-classic-thumb-width: ${thumbnailWidth};
            --yt-classic-page-gutter: ${pageGutter};
        }

        ${SETTINGS.hideSideRail ? `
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

        ${SETTINGS.fixedAspectRatio ? `
        /* ---- Fixed player shape (YouTube sets these from the video) ---- */
        ${WATCH} {
            --ytd-watch-flexy-width-ratio: 1 !important;
            --ytd-watch-flexy-height-ratio: ${RATIO_H / RATIO_W} !important;
        }
        ` : ''}

        ${SETTINGS.cropPlayer ? `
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

        @media (min-width: 1017px) {

            /* ---- Sidebar width follows the window ---- */
            ${WATCH} {
                --ytd-watch-flexy-sidebar-width:
                    var(--yt-classic-sidebar-width) !important;
            }

            ${SETTINGS.widePlayer ? `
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

            /* ---- Player grows into the space ---- */
            ${DEFAULT_VIEW},
            ${DEFAULT_VIEW} #primary {
                --ytd-watch-flexy-max-player-width:
                    ${playerMaxWidth} !important;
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

    // ==========================================
    // STYLE INJECTION
    // ==========================================

    function injectStyle() {
        if (!document.documentElement) return false;

        if (!document.getElementById('yt-classic-responsive-style')) {
            const style = document.createElement('style');
            style.id = 'yt-classic-responsive-style';
            style.textContent = css;
            document.documentElement.appendChild(style);
        }

        return true;
    }

    if (!injectStyle()) {
        const observer = new MutationObserver(() => {
            if (injectStyle()) observer.disconnect();
        });
        observer.observe(document, { childList: true, subtree: true });
    }

    // ==========================================
    // DEBUG REPORT
    // ==========================================
    // Lists the watch-page flags that are still on after the overrides and
    // the attributes YouTube puts on the watch page. Copy it into an issue.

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

    window.addEventListener('yt-navigate-finish', debugReport);
    window.addEventListener('load', debugReport);

    // ==========================================
    // SETTINGS PANEL (Alt+Shift+L)
    // ==========================================
    // Built with DOM calls only (no innerHTML), which YouTube's Trusted
    // Types policy would block.

    const FIELDS = [
        ['checkbox', 'widePlayer', 'Use the full window width'],
        ['checkbox', 'fixedAspectRatio', 'Fixed player shape'],
        ['select', 'aspectRatio', 'Player shape', ['16:9', '21:9', '4:3']],
        ['checkbox', 'fitPlayerToHeight', 'Player fits the window height'],
        ['text', 'reservedBelowPlayer', 'Space under the player (e.g. 16px)'],
        ['checkbox', 'cropPlayer', 'Crop video to fill the player'],
        ['text', 'sidebarWidth', 'Sidebar width (CSS value)'],
        ['text', 'thumbnailWidth', 'Recommendation thumbnail width'],
        ['text', 'playlistThumbnailWidth', 'Playlist thumbnail width (empty = default)'],
        ['text', 'pageGutter', 'Side gutter (e.g. 24px)'],
        ['checkbox', 'hideSideRail', 'Hide the side rail'],
        ['checkbox', 'disableCinematics', 'Turn off ambient mode'],
        ['checkbox', 'debug', 'Debug report in the console']
    ];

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

    function openSettings() {
        if (document.getElementById('yt-classic-settings')) return;

        const inputs = {};

        const rows = FIELDS.map(([type, key, label, options]) => {
            let input;

            if (type === 'checkbox') {
                input = h('input', { type: 'checkbox', checked: !!SETTINGS[key] });
            } else if (type === 'select') {
                input = h('select', {}, ...options.map(option =>
                    h('option', {
                        value: option,
                        textContent: option,
                        selected: option === SETTINGS[key]
                    })));
            } else {
                input = h('input', {
                    type: 'text',
                    value: SETTINGS[key] || '',
                    style: 'width:200px;padding:4px 6px;'
                });
            }

            inputs[key] = input;

            return h('label', {
                style: 'display:flex;justify-content:space-between;' +
                       'align-items:center;gap:12px;margin:8px 0;'
            }, h('span', { textContent: label }), input);
        });

        const close = () => {
            overlay.remove();
            document.removeEventListener('keydown', onKey, true);
        };

        const onKey = event => {
            if (event.key === 'Escape') close();
        };

        const save = () => {
            const next = {};
            for (const [type, key] of FIELDS) {
                const input = inputs[key];
                next[key] = type === 'checkbox' ? input.checked : input.value.trim();
            }
            try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch (_) { /* ignore */ }
            location.reload();
        };

        const reset = () => {
            try { localStorage.removeItem(STORAGE_KEY); } catch (_) { /* ignore */ }
            location.reload();
        };

        const button = (text, onclick, primary) => h('button', {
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
                   'border-radius:12px;padding:20px 24px;width:480px;' +
                   'max-width:92vw;max-height:88vh;overflow:auto;' +
                   'font:14px Roboto,Arial,sans-serif;' +
                   'box-shadow:0 8px 32px rgba(0,0,0,.4);'
        },
            h('h2', {
                textContent: 'Classic Responsive Layout',
                style: 'margin:0 0 4px;font-size:18px;'
            }),
            h('div', {
                textContent: 'Saved in this browser. The page reloads on save.',
                style: 'margin-bottom:12px;opacity:.7;font-size:12px;'
            }),
            ...rows,
            h('div', {
                style: 'display:flex;justify-content:flex-end;gap:8px;margin-top:16px;'
            },
                button('Reset', reset, false),
                button('Cancel', close, false),
                button('Save', save, true))
        );

        const overlay = h('div', {
            id: 'yt-classic-settings',
            style: 'position:fixed;inset:0;z-index:2147483647;display:flex;' +
                   'align-items:center;justify-content:center;' +
                   'background:rgba(0,0,0,.5);',
            onmousedown: event => { if (event.target === overlay) close(); }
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
