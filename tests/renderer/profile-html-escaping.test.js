'use strict';
/**
 * Profiles can come from a remote lab, which is an untrusted peer: every
 * profile field that app.js puts into HTML is escaped (quotes too, since many
 * land inside attributes), and the protocol / SSH mode used as CSS classes are
 * allowlisted. The CSP also stops forms, <base> and plugins. The HTML builders
 * are pulled out of app.js and run with a browser-like text serializer.
 */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '../../src/renderer');
const src = fs.readFileSync(path.join(root, 'js/app.js'), 'utf-8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf-8');

function extractFn(name) {
  const start = src.indexOf(`function ${name}(`);
  if (start === -1) throw new Error(`${name} not found in app.js`);
  let depth = 0; let i = start;
  for (; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) { i++; break; }
  }
  return src.slice(start, i);
}
function extractConst(name) {
  const m = src.match(new RegExp(`const ${name} = [^;]+;`));
  if (!m) throw new Error(`const ${name} not found in app.js`);
  return m[0];
}

// What a browser does for div.textContent = x; div.innerHTML: &, <, > only (never quotes).
const browserDocument = {
  createElement: () => {
    let text = '';
    return {
      set textContent(v) { text = v == null ? '' : String(v); },
      get innerHTML() { return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); },
    };
  },
};

const BUILDERS = ['escapeHtml', 'safeProtocol', 'safeSshMode', 'socksForward', 'tagDotsHtml', 'sidebarGroupHeaderHtml', 'sidebarHostHtml',
  'profileItemHtml', 'serialPortOptionsHtml', 'pfRuleHtml', 'pfFilterRowHtml', 'actionRowHtml'];
const load = () => new Function('document', [ // eslint-disable-line no-new-func
  extractConst('PROFILE_PROTOCOLS'), extractConst('SSH_MODES'),
  ...BUILDERS.map(extractFn),
  `return { ${BUILDERS.join(', ')} };`,
].join('\n'))(browserDocument);

const EVIL = '"><img src=x onerror=alert(1)>';
const ATTR = '" onmouseover="alert(1)" x="';
const evilProfile = {
  id: 'p1', name: EVIL, host: EVIL, username: ATTR, port: EVIL, protocol: EVIL, sshMode: EVIL, serialPort: EVIL,
  tags: [{ name: ATTR, color: ATTR }],
  portForwards: [{ enabled: true, type: 'dynamic', localPort: ATTR }],
};

/** No markup or attribute came from the payload: no <img>, no handler attribute opened by a quote. */
function expectInert(out) {
  expect(out).not.toMatch(/<img/i);
  expect(out).not.toMatch(/"\s*onmouseover=/i);
  expect(out).not.toMatch(/"\s*onerror=/i);
  expect(out).not.toMatch(/\s+x=""/);
}

test('escapeHtml escapes quotes as well as &, < and > (attributes are sinks too)', () => {
  const { escapeHtml } = load();
  expect(escapeHtml(`a&b<c>"d'e`)).toBe('a&amp;b&lt;c&gt;&quot;d&#39;e');
  expect(escapeHtml(undefined)).toBe('');
  expect(escapeHtml(null)).toBe('');
  expect(escapeHtml(42)).toBe('42');
});

test('protocol and SSH mode used as classes are allowlisted, with safe defaults', () => {
  const { safeProtocol, safeSshMode } = load();
  for (const p of ['ssh', 'telnet', 'ftp', 'serial', 'local']) expect(safeProtocol(p)).toBe(p);
  for (const p of [EVIL, '__proto__', 'constructor', undefined, null, 7]) expect(safeProtocol(p)).toBe('ssh');
  for (const m of ['terminal', 'sftp', 'scp']) expect(safeSshMode(m)).toBe(m);
  for (const m of [EVIL, '__proto__', undefined]) expect(safeSshMode(m)).toBe('terminal');
});

test('sidebar: group header and host row are inert for a malicious profile', () => {
  const b = load();
  const head = b.sidebarGroupHeaderHtml(EVIL.toUpperCase(), 3);
  expectInert(head);
  expect(head).toContain('&quot;&gt;&lt;IMG SRC=X ONERROR=ALERT(1)&gt;');
  expect(head).toContain('<span class="group-count">3</span>');
  const row = b.sidebarHostHtml(evilProfile, b.safeProtocol(evilProfile.protocol), '');
  expectInert(row);
  expect(row).toContain('class="host-dot ssh"');
  expect(row).toContain(`<span class="host-label">${b.escapeHtml(EVIL)}</span>`);
});

test('connection manager: profile item is inert; a bad sshMode shows no badge', () => {
  const b = load();
  const item = b.profileItemHtml(evilProfile);
  expectInert(item);
  expect(item).toContain('class="profile-icon ssh"');
  expect(item).not.toMatch(/profile-mode-badge/);
  const scp = b.profileItemHtml({ ...evilProfile, protocol: 'ssh', sshMode: 'scp' });
  expect(scp).toContain('<span class="profile-mode-badge scp">SCP</span>');
});

test('serial port options, port-forward rules and actions are inert', () => {
  const b = load();
  expectInert(b.serialPortOptionsHtml([], EVIL));
  expect(b.serialPortOptionsHtml([], '')).toBe('<option value="">No ports found</option>');
  expectInert(b.serialPortOptionsHtml([{ path: EVIL, manufacturer: ATTR }], EVIL));
  expectInert(b.pfRuleHtml({ enabled: true, type: 'local', localPort: ATTR, remoteHost: EVIL, remotePort: ATTR }));
  expectInert(b.pfFilterRowHtml({ proxyFilterMode: 'include', proxyFilterList: EVIL }));
  expectInert(b.actionRowHtml({ id: ATTR, name: EVIL }));
  expectInert(b.tagDotsHtml(evilProfile.tags));
});

test('the sinks use the builders, and sidebar grouping goes through safeProtocol', () => {
  expect(src).toMatch(/header\.innerHTML = sidebarGroupHeaderHtml\(/);
  expect(src).toMatch(/host\.innerHTML = sidebarHostHtml\(/);
  expect(src).toMatch(/item\.innerHTML = profileItemHtml\(profile\)/);
  expect(src).toMatch(/dom\.serialPort\.innerHTML = serialPortOptionsHtml\(ports, profile\.serialPort\)/);
  expect(src).toMatch(/row\.innerHTML = pfRuleHtml\(rule\)/);
  expect(src).toMatch(/filterRow\.innerHTML = pfFilterRowHtml\(rule\)/);
  expect(src).toMatch(/row\.innerHTML = actionRowHtml\(action\)/);
  expect(src).toMatch(/const key = safeProtocol\(p\.protocol\)/);
});

test('CSP keeps its directives and adds form-action, base-uri and object-src', () => {
  const csp = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
  for (const d of ["default-src 'self'", "style-src 'self' 'unsafe-inline'", "font-src 'self' data:",
    "form-action 'self'", "base-uri 'none'", "object-src 'none'"]) {
    expect(csp).toContain(d);
  }
  expect(csp).not.toMatch(/script-src[^;]*'unsafe-inline'/);
});
