'use strict';
/**
 * Serial ports attached to the web server (the Pi), opened from the browser.
 * Same channels as the desktop (serial:list-ports / connect / write / close,
 * serial:data / serial:exit events), with the shared-server rules:
 *  - the port and its settings come from the STORED profile, never the browser;
 *  - only real serial devices (/dev/ttyUSB*, /dev/ttyACM*, or links to them);
 *  - one person per port at a time, and reservations apply;
 *  - only the opener sees the data, can type, or can close it.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createUserStore } = require('../../src/web/user-store');
const { createReservations } = require('../../src/web/reservations');
const { createRpc } = require('../../src/web/rpc');
const { createSerial } = require('../../src/web/serial');

const BYID = '/dev/serial/by-id/usb-STLINK-if02';
const LINKS = { [BYID]: '/dev/ttyACM0', '/dev/ttyUSB0': '/dev/ttyUSB0', '/dev/ttyACM0': '/dev/ttyACM0' };

class FakePort {
  constructor(opts) { this.opts = opts; this.isOpen = false; this.cbs = {}; this.written = []; FakePort.made.push(this); }
  open(cb) {
    if (FakePort.failWith) { const e = FakePort.failWith; FakePort.failWith = null; cb(e); return; }
    this.isOpen = true; cb(null);
  }
  on(ev, cb) { this.cbs[ev] = cb; }
  write(buf) { this.written.push(Buffer.from(buf).toString('binary')); }
  close() { if (!this.isOpen) return; this.isOpen = false; if (this.cbs.close) this.cbs.close(); }
  emit(ev, arg) { if (this.cbs[ev]) this.cbs[ev](arg); }
}
FakePort.list = async () => [
  { path: '/dev/ttyACM0', manufacturer: 'STMicroelectronics', pnpId: 'usb-STLINK-if02' },
  { path: '/dev/ttyUSB0', manufacturer: 'FIBOCOM' },
];

let base; let rpc; let store; let resv;
function conn(email, id) {
  const sent = [];
  return { id, email, sent, owner: { id, send: (ch, p) => sent.push([ch, p]), isDestroyed: () => false } };
}

beforeEach(() => {
  FakePort.made = []; FakePort.failWith = null;
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'web-serial-'));
  store = createUserStore(base, { sharedProfiles: true });
  store.saveProfiles('alice@x.com', [
    { id: 's1', name: 'STM32 console', protocol: 'serial', serialPort: BYID, baudRate: '115200', dataBits: '8', stopBits: '1', parity: 'none', flowControl: 'none' },
    { id: 's2', name: 'Modem AT', protocol: 'serial', serialPort: '/dev/ttyUSB0', baudRate: '9600', dataBits: '7', stopBits: '2', parity: 'even', flowControl: 'hardware' },
    { id: 'bad', name: 'Not a tty', protocol: 'serial', serialPort: '/etc/passwd' },
    { id: 'ssh1', name: 'router', protocol: 'ssh', host: '10.0.0.1' },
  ]);
  resv = createReservations(path.join(base, 'shared', 'reservations.json'));
  const serial = createSerial({
    SerialPort: FakePort, store, reservations: resv,
    realpath: (p) => { if (!LINKS[p]) throw new Error(`ENOENT: ${p}`); return LINKS[p]; },
    exists: (p) => p === BYID,
  });
  rpc = createRpc({ sessions: { terminals: new Map(), closeOwner() {} }, store, serial, reservations: resv, buildCommand: () => ({}), platform: {} });
});
afterEach(() => fs.rmSync(base, { recursive: true, force: true }));

test('wired in: the page sends the profile id on open and reconnect; the web shim carries the serial calls', () => {
  const app = fs.readFileSync(path.join(__dirname, '../../src/renderer/js/app.js'), 'utf8');
  const calls = app.match(/serialConnect\(\{[\s\S]*?\}\)/g);
  expect(calls).toHaveLength(2);
  for (const call of calls) expect(call).toMatch(/profileId: cp\.id/);
  const shim = fs.readFileSync(path.join(__dirname, '../../src/web/public/web-preload.js'), 'utf8');
  for (const ch of ['serial:list-ports', 'serial:connect', 'serial:write', 'serial:close', 'serial:data', 'serial:exit']) {
    expect(shim).toContain(`'${ch}'`);
  }
  // The hub's own lab is assembled in hub.js (server.js main() calls buildHub).
  expect(fs.readFileSync(path.join(__dirname, '../../src/web/hub.js'), 'utf8')).toMatch(/createSerial\(/);
});

test('the port list offers the stable /dev/serial/by-id name when there is one', async () => {
  const ports = await rpc.handle(conn('alice@x.com', 'c1'), 'serial:list-ports', []);
  expect(ports).toEqual([
    { path: BYID, manufacturer: 'STMicroelectronics (/dev/ttyACM0)' },
    { path: '/dev/ttyUSB0', manufacturer: 'FIBOCOM' },
  ]);
});

test('connect opens the STORED profile\'s port and settings; a browser-sent port is ignored', async () => {
  const r = await rpc.handle(conn('alice@x.com', 'c1'), 'serial:connect',
    [{ profileId: 's2', port: '/dev/sda', baudRate: 1 }]);
  expect(r.id).toMatch(/^serial-/);
  expect(FakePort.made[0].opts).toMatchObject({
    path: '/dev/ttyUSB0', baudRate: 9600, dataBits: 7, stopBits: 2, parity: 'even', rtscts: true, xon: false, autoOpen: false,
  });
});

test('without a saved serial profile, or for a path that is not a serial device, nothing is opened', async () => {
  const a = conn('alice@x.com', 'c1');
  await expect(rpc.handle(a, 'serial:connect', [{ port: '/dev/ttyUSB0' }])).rejects.toThrow(/saved serial profile/);
  await expect(rpc.handle(a, 'serial:connect', [{ profileId: 'ssh1' }])).rejects.toThrow(/saved serial profile/);
  await expect(rpc.handle(a, 'serial:connect', [{ profileId: 'bad' }])).rejects.toThrow(/not a serial device/);
  expect(FakePort.made).toHaveLength(0);
});

test('one person per port: the second is told who has it, and can open it once it is closed', async () => {
  const alice = conn('alice@x.com', 'c1'); const bob = conn('bob@x.com', 'c2');
  const { id } = await rpc.handle(alice, 'serial:connect', [{ profileId: 's1' }]);
  await expect(rpc.handle(bob, 'serial:connect', [{ profileId: 's1' }])).rejects.toThrow(/in use by alice@x.com/);
  await rpc.handle(alice, 'serial:close', [{ id }]);
  await expect(rpc.handle(bob, 'serial:connect', [{ profileId: 's1' }])).resolves.toMatchObject({ id: expect.any(String) });
});

test('connect called directly refuses with a rejected promise, never a synchronous throw', async () => {
  const s = createSerial({ SerialPort: FakePort, store, realpath: (p) => LINKS[p], exists: () => false });
  const p = s.connect(conn('alice@x.com', 'c1'), {});   // must not throw here
  await expect(p).rejects.toThrow(/saved serial profile/);
});

test('a port held by another program on the Pi gets a plain explanation', async () => {
  FakePort.failWith = new Error('Error Resource temporarily unavailable Cannot lock port');
  await expect(rpc.handle(conn('alice@x.com', 'c1'), 'serial:connect', [{ profileId: 's1' }]))
    .rejects.toThrow(/open in another program on the server/);
});

test('reservations apply to serial devices too', async () => {
  resv.reserve('alice@x.com', 's1', 30);
  await expect(rpc.handle(conn('bob@x.com', 'c2'), 'serial:connect', [{ profileId: 's1' }])).rejects.toThrow(/Reserved by alice@x.com/);
});

test('data goes only to the opener; only the opener can type or close; leaving closes the port', async () => {
  const alice = conn('alice@x.com', 'c1'); const bob = conn('bob@x.com', 'c2');
  const { id } = await rpc.handle(alice, 'serial:connect', [{ profileId: 's1' }]);
  const port = FakePort.made[0];
  port.emit('data', Buffer.from([0x41, 0xff]));
  expect(alice.sent).toEqual([['serial:data', { id, data: 'A\xff' }]]);
  expect(bob.sent).toEqual([]);
  await rpc.handle(bob, 'serial:write', [{ id, data: 'reboot\r' }]);
  await rpc.handle(bob, 'serial:close', [{ id }]);
  expect(port.written).toEqual([]);
  expect(port.isOpen).toBe(true);
  await rpc.handle(alice, 'serial:write', [{ id, data: 'AT\r' }]);
  expect(port.written).toEqual(['AT\r']);
  rpc.close(alice);
  expect(port.isOpen).toBe(false);
  expect(alice.sent).toContainEqual(['serial:exit', { id }]);
});
