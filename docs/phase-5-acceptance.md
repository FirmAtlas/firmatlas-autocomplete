# Phase 5 acceptance: widget

Run on 2026-11-09 against a local Firmatlas engine (`/v1/autocomplete` on the full KBO database). These are the widget's three criteria from the Phase 5 spec; the WooCommerce plugin is checked in its own repo.

| Criterion | Result | Evidence |
| --- | --- | --- |
| Under 10 KB gzipped | Pass | ESM `dist/firmatlas-autocomplete.js` 13,278 bytes, 4,986 gzipped; IIFE `dist/firmatlas-autocomplete.iife.js` 11,216 bytes, 4,550 gzipped (`scripts/size.mjs`, gzip level 9). CSS is inlined in the JS; there is no separate CSS file. |
| Works in current Chrome, Firefox, Safari and mobile Safari | Pass with caveat | `scripts/browser-check.sh` (Playwright 1.65.0): Chromium 158.0.8127.18, Firefox 159.0 and WebKit 27.2 pass 24 of 24 checks; WebKit 27.2 with the iPhone 15 profile (touch, 393×659 viewport) passes 21 of 21. Run twice against the live engine and once on sample data. Caveat: WebKit stands in for Safari; no real Safari or iOS device was used. |
| Passes an axe scan | Pass with caveat | axe-core 4.14 in all four browsers, list closed, open and with an option highlighted. After the contrast fix below: no WCAG violations. One best-practice finding remains: `region` (moderate). The Vitest axe scan (WCAG 2.0 to 2.2 A/AA tags, jsdom) also passes. |
| Fully usable by keyboard | Pass | ArrowDown and ArrowUp move the highlight (`aria-activedescendant`, `aria-selected`); Enter picks and fills every target field; a full enterprise number shows one highlighted result that Enter picks; Escape closes and keeps the text; ArrowDown reopens; Tab closes and moves to the next field. Focus stays on the input after a pick. |
| Demo shows the declarative and programmatic setups | Pass | `demo/index.html`: a `data-kbo-autocomplete` input with `data-kbo-fill-*` for VAT, street, number, box, postcode, city and a country `<select>`, and a French `attach(input, { key, lang: "fr", onSelect })` input that prints the `kbo:select` event. Sample data by default, the live API with `?key=…&endpoint=…`. |

## What the browser check covers

- Name search (`electr`) and number search (`0786.570.723`) against the engine, through a same-origin proxy: the engine sends no CORS headers, so a page on another origin cannot call it directly (the widget sends `X-Api-Key`, which needs a preflight; `OPTIONS` answers 405). In production the platform gateway answers CORS for allowed origins; the gateway was not run here.
- Keyboard selection on desktop browsers, tap selection on the iPhone profile; options are at least 44 px tall and the popup fits the viewport (it opens above the input when there is no room below).
- The programmatic widget sends `lang=fr`, shows "Données : BCE" and fires `kbo:select`.
- Fails quietly: with nothing listening on the endpoint, no list opens, the typed text stays, the form still works by keyboard and one `[firmatlas-autocomplete]` warning goes to the console. With a 403 answer the widget makes one request, then the field stays a plain input with a warning.
- The built IIFE bundle (`dist/firmatlas-autocomplete.iife.js`) attaches from attributes alone and fills the fields.
- No console warnings or errors on the demo in live mode.

The engine's search index on this machine answers only part of the data (`electrabel` and `solvay` return nothing), so the check used names and numbers that it does answer. This says nothing about the widget.

## Fixes made

- `src/styles.css`, README: `--kbo-muted` from `#6b7280` to `#4b5563`. The address line of a highlighted option (12.5 px on `#f3f4f6`) had a contrast of 4.39:1, under the 4.5:1 that WCAG 1.4.3 asks; axe flagged it as serious in every browser. It is now about 6.9:1. The bundle size did not change.
- `scripts/browser-check.sh` and `scripts/browser-check.mjs`: the browser and axe check above, reusable. It runs in the Playwright Docker image and installs Playwright and axe into a Docker volume, so `package.json` is unchanged. Documented in the README.

## Open

- axe `region` (moderate, best practice, not WCAG): the popup and the status region are appended to `<body>`, outside the page's landmarks. Fixing it means rendering the popup next to the input or in a container the site chooses (an option such as `container`), which touches positioning and is a design decision; not done.
- Real Safari on macOS and Safari on an iPhone, including VoiceOver announcements, were not tested.
- The `data-kbo-theme="auto"` dark palette is not on the demo page, so axe did not scan it.
- The platform gateway's key and origin rules were exercised on 2026-11-12 through the WooCommerce plugin: allowed origin, refused origin (403 `origin_not_allowed`), CORS preflight, and a revoked key (401, the widget turns itself off with one console warning). See the plugin repository's `docs/phase-5-acceptance.md`.
