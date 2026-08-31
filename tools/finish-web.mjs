// Post-processing for the web export, so the page behaves like an app when it
// is added to the iOS Home Screen.
//
// Expo's generated index.html carries a title and a viewport and nothing else.
// Without an apple-touch-icon iOS uses a screenshot of the page as the icon,
// and without apple-mobile-web-app-capable it opens inside Safari with the
// address bar rather than standalone. Both are what separate a home-screen
// bookmark from something that reads as an app.
//
// Run after `expo export --platform web`; see the build:web script.

import fs from 'node:fs';
import path from 'node:path';

const DIST = 'dist';
const APP = JSON.parse(fs.readFileSync('app.json', 'utf8')).expo;

// Serve paths under whatever the build was based at, so this keeps working if
// the repo is ever renamed.
const base = (APP.experiments?.baseUrl ?? '').replace(/\/$/, '');
const at = (p) => `${base}/${p}`;

const BACKGROUND = APP.backgroundColor ?? '#5D1725';
const NAME = APP.name ?? 'App';

fs.mkdirSync(path.join(DIST, 'icons'), { recursive: true });
fs.copyFileSync('assets/icons/icon.png', path.join(DIST, 'icons', 'apple-touch-icon.png'));

const manifest = {
  name: NAME,
  short_name: NAME,
  start_url: base + '/',
  scope: base + '/',
  display: 'standalone',
  orientation: 'portrait',
  background_color: BACKGROUND,
  theme_color: BACKGROUND,
  icons: [{ src: at('icons/apple-touch-icon.png'), sizes: '1024x1024', type: 'image/png' }],
};
fs.writeFileSync(path.join(DIST, 'manifest.webmanifest'), JSON.stringify(manifest, null, 2));

// GitHub Pages runs Jekyll otherwise, which drops directories that start with
// an underscore -- and the whole bundle lives in _expo.
fs.writeFileSync(path.join(DIST, '.nojekyll'), '');

const head = [
  `<link rel="apple-touch-icon" href="${at('icons/apple-touch-icon.png')}" />`,
  `<link rel="manifest" href="${at('manifest.webmanifest')}" />`,
  `<meta name="apple-mobile-web-app-capable" content="yes" />`,
  `<meta name="apple-mobile-web-app-title" content="${NAME}" />`,
  // black-translucent lets the maroon run under the status bar.
  `<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />`,
  `<meta name="theme-color" content="${BACKGROUND}" />`,
].map(t => '    ' + t).join('\n');

const file = path.join(DIST, 'index.html');
let html = fs.readFileSync(file, 'utf8');

if (html.includes('apple-touch-icon')) {
  console.log('index.html already processed; nothing to do');
} else {
  // viewport-fit=cover so the background reaches the notch and home indicator
  // once the page is running standalone.
  html = html.replace('initial-scale=1, shrink-to-fit=no',
    'initial-scale=1, shrink-to-fit=no, viewport-fit=cover');
  html = html.replace('</head>', head + '\n  </head>');
  fs.writeFileSync(file, html);
  console.log(`index.html: added home-screen metadata, base "${base || '/'}"`);
}
