'use strict';
/**
 * The host sidebar can be widened by dragging the divider between it and the
 * terminal, so long profile names fit. The width is kept between 160 px and
 * 600 px (and never more than 60% of the window), saved in settings, restored at
 * start, and a double-click on the divider puts it back to the default 220 px.
 */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '../../src/renderer');
const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf-8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf-8');
const css = fs.readFileSync(path.join(root, 'css/style.css'), 'utf-8');

function extractFn(name) {
  const start = app.indexOf(`function ${name}(`);
  if (start === -1) throw new Error(`${name} not found in app.js`);
  let depth = 0; let i = start;
  for (; i < app.length; i++) {
    if (app[i] === '{') depth++;
    else if (app[i] === '}' && --depth === 0) { i++; break; }
  }
  return app.slice(start, i);
}
// eslint-disable-next-line no-new-func
const clampSidebarWidth = new Function(
  'const SIDEBAR_DEFAULT_WIDTH = 220, SIDEBAR_MIN_WIDTH = 160, SIDEBAR_MAX_WIDTH = 600;\n'
  + `${extractFn('clampSidebarWidth')}\nreturn clampSidebarWidth;`)();

test('width is kept between 160 px and 600 px, and at most 60% of the window', () => {
  expect(clampSidebarWidth(300, 1600)).toBe(300);
  expect(clampSidebarWidth(50, 1600)).toBe(160);
  expect(clampSidebarWidth(900, 1600)).toBe(600);
  expect(clampSidebarWidth(700, 800)).toBe(480);   // 60% of 800
  expect(clampSidebarWidth(287.6, 1600)).toBe(288);
});

test('a missing or broken saved value falls back to the default', () => {
  expect(clampSidebarWidth(undefined, 1600)).toBe(220);
  expect(clampSidebarWidth('wide', 1600)).toBe(220);
});

test('the divider sits between the sidebar and the terminal', () => {
  expect(html).toMatch(/id="hosts-sidebar"[\s\S]*id="sidebar-resizer"[\s\S]*id="terminal-container"/);
});

test('the sidebar width comes from a CSS variable; the divider hides with a collapsed sidebar', () => {
  expect(css).toMatch(/#hosts-sidebar \{[^}]*width: var\(--sidebar-width, 220px\)/);
  expect(css).toMatch(/#main-area\.sidebar-collapsed \.sidebar-resizer \{[^}]*display: none/);
});

test('saved with a read-modify-write, restored at start, reset on double-click', () => {
  const block = extractFn('persistSidebarWidth');
  expect(block).toContain('loadSettings()');
  expect(block).toContain('s.sidebarWidth = width');
  expect(block).toContain('saveSettings(s)');
  expect(app).toContain('applySidebarWidth(savedSettings.sidebarWidth)');
  expect(extractFn('setupSidebarResizer')).toMatch(/dblclick[\s\S]*SIDEBAR_DEFAULT_WIDTH/);
});
