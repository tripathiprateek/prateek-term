'use strict';
/**
 * Web client stand-in for src/main/preload.js: the same window.terminalAPI the
 * renderer already uses, carried over a WebSocket to src/web/rpc.js instead of
 * Electron IPC. Loaded before js/app.js. Methods the web client does not
 * implement yet resolve to a safe empty value so the UI degrades, not breaks.
 */
(function () {
  const pending = new Map();
  const listeners = new Map();   // channel -> Set<callback>
  const queue = [];
  // The server sends web:identity as the socket opens, maybe before app.js
  // listens; keep the last one so a late listener still gets it.
  let lastIdentity = null;
  let nextId = 0;
  let ws = null;

  function connect() {
    ws = new WebSocket(`${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/ws`);
    ws.onopen = () => { while (queue.length) ws.send(queue.shift()); };
    ws.onmessage = (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.t === 'reply') {
        const p = pending.get(msg.id);
        if (!p) return;
        pending.delete(msg.id);
        if (msg.ok) p.resolve(msg.value); else p.reject(new Error(msg.error));
      } else if (msg.t === 'event') {
        if (msg.ch === 'web:identity') lastIdentity = msg.payload;
        (listeners.get(msg.ch) || []).forEach((cb) => { try { cb(msg.payload); } catch { /* listener error */ } });
      }
    };
    ws.onclose = () => {
      for (const [, p] of pending) p.reject(new Error('Disconnected from the server'));
      pending.clear();
      showDisconnected();
    };
  }

  function post(frame) {
    const text = JSON.stringify(frame);
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(text); else queue.push(text);
  }
  const invoke = (ch, args) => new Promise((resolve, reject) => {
    const id = ++nextId;
    pending.set(id, { resolve, reject });
    post({ t: 'call', id, ch, args });
  });
  const send = (ch, args) => { post({ t: 'call', ch, args }); };
  const on = (ch) => (cb) => {
    if (!listeners.has(ch)) listeners.set(ch, new Set());
    listeners.get(ch).add(cb);
    return () => listeners.get(ch).delete(cb);
  };

  function showDisconnected() {
    if (document.getElementById('web-disconnected')) return;
    const bar = document.createElement('div');
    bar.id = 'web-disconnected';
    bar.setAttribute('role', 'alert');
    bar.style.cssText = 'position:fixed;left:0;right:0;top:0;z-index:99999;padding:10px 16px;'
      + 'background:#7a1f1f;color:#fff;font:14px system-ui,sans-serif;display:flex;gap:12px;align-items:center';
    bar.textContent = 'Disconnected from the server. Open terminals were closed.';
    const btn = document.createElement('button');
    btn.textContent = 'Reload';
    btn.onclick = () => location.reload();
    bar.appendChild(btn);
    document.body.appendChild(bar);
  }

  // Browser stand-ins for the desktop's open/save dialogs. Resolves null on cancel.
  function pickFileText(accept) {
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      if (accept) input.accept = accept;
      input.onchange = () => {
        const file = input.files && input.files[0];
        if (!file) { resolve(null); return; }
        file.text().then(resolve, () => resolve(null));
      };
      input.oncancel = () => resolve(null);
      input.click();
    });
  }
  function download(name, text, type) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  }
  const parseJsonArray = (text) => {
    try { const data = JSON.parse(text); return Array.isArray(data) ? data : null; } catch { return null; }
  };

  const ua = navigator.userAgent;
  const api = {
    platform: /Mac/i.test(ua) ? 'darwin' : /Win/i.test(ua) ? 'win32' : 'linux',
    isWeb: true,

    // Terminals — same channels and argument shapes as src/main/preload.js.
    createTerminal: (options) => invoke('terminal:create', [options]),
    sendInput: (id, data) => send('terminal:input', [{ id, data }]),
    resizeTerminal: (id, cols, rows) => send('terminal:resize', [{ id, cols, rows }]),
    killTerminal: (id) => send('terminal:kill', [{ id }]),
    adoptTerminal: (id) => invoke('terminal:adopt', [id]),
    releaseTerminal: (id) => send('terminal:release', [{ id }]),
    endAuth: (id) => send('terminal:auth-done', [{ id }]),
    onTerminalData: on('terminal:data'),
    onTerminalExit: on('terminal:exit'),
    onTerminalAuth: on('terminal:auth'),

    // Profiles, settings, session — stored per person on the server.
    connect: (profile) => invoke('connection:connect', [profile]),
    loadProfiles: () => invoke('profiles:load', []),
    saveProfiles: (profiles) => invoke('profiles:save', [profiles]),
    onProfilesChanged: on('profiles:changed'),
    // Import/export through the browser's file picker and downloads. Exported
    // profiles carry no passwords: the browser never receives them.
    importJSON: () => pickFileText('.json,application/json').then((t) => (t == null ? null : parseJsonArray(t))),
    importSSHConfig: () => pickFileText('').then((t) => (t == null ? null : invoke('profiles:parse-ssh-config', [t]))),
    exportJSON: (profiles) => download('prateek-term-hosts.json', JSON.stringify(profiles, null, 2), 'application/json'),
    exportSSHConfig: (profiles) => invoke('profiles:to-ssh-config', [profiles])
      .then((text) => download('prateek-term-hosts.ssh', text, 'text/plain')),
    loadSettings: () => invoke('settings:load', []),
    saveSettings: (settings) => invoke('settings:save', [settings]),
    loadSession: () => invoke('session:load', []),
    saveSessionSync: (data) => { send('session:save-sync', [data]); return true; },  // best effort: no sync IPC in a browser
    clearSession: () => send('session:clear', []),
    rendererReady: () => send('renderer:ready', []),

    // Web defaults for calls whose result the renderer reads directly.
    // The web client's own version (the desktop app has its own numbering).
    getVersionInfo: () => Promise.resolve({ version: '0.0.1', buildNum: 'alpha', label: 'alpha v0.0.1' }),
    mcpStatus: () => Promise.resolve({ running: false, port: null, server: null }),
    isDefaultTerminal: () => Promise.resolve({ isDefault: false }),
    getPathForFile: () => '',
    onWebIdentity: (cb) => {
      const off = on('web:identity')(cb);
      if (lastIdentity) { try { cb(lastIdentity); } catch { /* listener error */ } }
      return off;
    },

    // Serial ports attached to the server (src/web/serial.js). The server opens
    // the stored profile's port by profileId; the port sent here is ignored.
    listSerialPorts: () => invoke('serial:list-ports', []).then((l) => l || []),
    serialConnect: (opts) => invoke('serial:connect', [opts]),
    serialWrite: (id, data) => send('serial:write', [{ id, data }]),
    serialClose: (id) => send('serial:close', [{ id }]),
    onSerialData: on('serial:data'),
    onSerialExit: on('serial:exit'),

    // Device reservations (web lab only; the desktop preload has none, so the
    // renderer checks for listReservations before showing anything).
    listReservations: () => invoke('reservations:list', []),
    reserveDevice: (profileId, minutes) => invoke('reservations:reserve', [profileId, minutes]),
    releaseDevice: (profileId) => invoke('reservations:release', [profileId]),
    onReservationsChanged: on('reservations:changed'),

    // The lab this server is (src/web/lab.js): {name, admin}; admins rename it.
    getLab: () => invoke('lab:info', []),
    renameLab: (name) => invoke('lab:rename', [name]),
    onLabChanged: on('lab:changed'),

    // Lab members (src/web/members.js). Everything but membersMe and
    // requestAccess is refused for non-members, and member changes for non-admins.
    membersMe: () => invoke('members:me', []),
    requestAccess: () => invoke('members:request', []),
    listMembers: () => invoke('members:list', []),
    addMember: (email, role) => invoke('members:add', [email, role]),
    setMemberRole: (email, role) => invoke('members:set-role', [email, role]),
    removeMember: (email) => invoke('members:remove', [email]),
    declineMember: (email) => invoke('members:decline', [email]),
    onMembersChanged: on('members:changed'),

    // Labs on this hub (src/web/hub-rpc.js): your labs (every lab for a hub
    // admin), which one this page works on, and hub-admin lab management. A
    // create / rotate-key reply carries the install command, the only time the
    // lab key is ever sent.
    labsList: () => invoke('labs:list', []),
    labsSelect: (id) => invoke('labs:select', [id]),
    labsCreate: (name, owner) => invoke('labs:create', [{ name, owner }]),
    labsRotateKey: (id) => invoke('labs:rotate-key', [id]),
    labsRemove: (id) => invoke('labs:remove', [id]),
    onLabsChanged: on('labs:changed'),
  };

  // Anything else the desktop preload offers: listeners become no-ops, calls
  // resolve to null. Implemented on the server over later milestones.
  window.terminalAPI = new Proxy(api, {
    get(target, name) {
      if (name in target) return target[name];
      if (typeof name !== 'string') return undefined;
      return /^on[A-Z]/.test(name) ? () => () => {} : () => Promise.resolve(null);
    },
  });

  connect();
})();
