'use strict';
/**
 * Serial ports attached to the web server (the Pi), for the browser. Same
 * channels as the desktop's serial handlers in src/main/main.js, so the
 * renderer's serial tabs work unchanged, with the rules of a shared server:
 *
 *  - The port and its settings come from the STORED profile (by profileId);
 *    whatever port the browser sends is ignored.
 *  - Only real serial devices: /dev/ttyUSB<n> and /dev/ttyACM<n>, or links to
 *    them such as /dev/serial/by-id/… (the stable names the port list offers).
 *  - One opener per device. Reservations apply. Only the opener (that browser
 *    page) gets the data and can type or close; closing the page closes it.
 */

const fs = require('fs');

const TTY_RE = /^\/dev\/tty(USB|ACM)\d+$/;
const BY_ID = '/dev/serial/by-id/';

/**
 * @param {{SerialPort: any, store: any, reservations?: any, log?: Function,
 *          realpath?: (p: string) => string, exists?: (p: string) => boolean}} deps
 */
function createSerial({ SerialPort, store, reservations = null, log = () => {}, realpath = fs.realpathSync, exists = fs.existsSync }) {
  const open = new Map(); // id -> { sp, device, email, connId }
  let next = 0;

  /** The openable ports, named by their stable by-id link when there is one. */
  async function listPorts() {
    const ports = await SerialPort.list();
    return ports.filter((p) => TTY_RE.test(p.path)).map((p) => {
      const byId = p.pnpId ? `${BY_ID}${p.pnpId}` : null;
      return byId && exists(byId)
        ? { path: byId, manufacturer: `${p.manufacturer || 'Serial'} (${p.path})` }
        : { path: p.path, manufacturer: p.manufacturer || '' };
    });
  }

  /** The device a stored profile names, or an error. Links are resolved before the check. */
  function deviceFor(profile) {
    let device = null;
    try { device = realpath(String(profile.serialPort || '')); } catch { device = null; }
    if (!device || !TTY_RE.test(device)) {
      throw new Error(`${profile.serialPort || '(no port)'} is not a serial device on this server.`);
    }
    return device;
  }

  // async: every refusal is a rejected promise, never a synchronous throw.
  async function connect(c, opts = {}) {
    const profile = opts.profileId ? store.getProfile(c.email, String(opts.profileId)) : null;
    if (!profile || profile.protocol !== 'serial') throw new Error('Open serial ports from a saved serial profile.');
    const device = deviceFor(profile);
    if (reservations) reservations.check(c.email, profile.id);
    const holder = [...open.values()].find((o) => o.device === device);
    if (holder) {
      throw new Error(`${profile.serialPort} is in use by ${holder.email === c.email ? 'you, in another tab' : holder.email}.`);
    }

    const id = `serial-${++next}`;
    const sp = new SerialPort({
      path: device,
      baudRate: parseInt(profile.baudRate, 10) || 115200,
      dataBits: parseInt(profile.dataBits, 10) || 8,
      stopBits: parseFloat(profile.stopBits) || 1,
      parity: profile.parity || 'none',
      rtscts: profile.flowControl === 'hardware',
      xon: profile.flowControl === 'software',
      autoOpen: false,
    });
    open.set(id, { sp, device, email: c.email, connId: c.id }); // claimed before the async open
    return new Promise((resolve, reject) => {
      sp.open((err) => {
        if (err) {
          open.delete(id);
          log(`[serial] ${c.email} could not open ${device}: ${err.message}`);
          reject(new Error(/lock|busy|temporarily unavailable/i.test(err.message)
            ? `${profile.serialPort} is open in another program on the server.`
            : `Could not open ${profile.serialPort}: ${err.message}`));
          return;
        }
        sp.on('data', (d) => c.owner.send('serial:data', { id, data: Buffer.from(d).toString('binary') }));
        sp.on('close', () => {
          open.delete(id);
          log(`[serial] ${id} closed (${device})`);
          c.owner.send('serial:exit', { id });
        });
        sp.on('error', (e) => c.owner.send('serial:exit', { id, error: e.message }));
        log(`[serial] ${c.email} opened ${device} as ${id} for profile "${profile.name}"`);
        resolve({ id });
      });
    });
  }

  /** This page's open port, or null (another page's id does nothing). */
  const mine = (c, id) => {
    const o = open.get(String(id));
    return o && o.connId === c.id ? o : null;
  };

  return {
    listPorts,
    connect,
    write(c, { id, data } = {}) {
      const o = mine(c, id);
      if (!o || !o.sp.isOpen) return false;
      o.sp.write(Buffer.from(String(data ?? ''), 'binary'));
      return true;
    },
    close(c, { id } = {}) {
      const o = mine(c, id);
      if (!o) return false;
      o.sp.close();
      return true;
    },
    /** Someone left the lab: close every port they have open. */
    closeEmail(email) {
      const who = String(email).toLowerCase();
      for (const o of [...open.values()]) if (String(o.email).toLowerCase() === who && o.sp.isOpen) o.sp.close();
    },
    /** The page went away: close its ports. */
    closeOwner(c) {
      for (const o of [...open.values()]) if (o.connId === c.id && o.sp.isOpen) o.sp.close();
    },
  };
}

module.exports = { createSerial, TTY_RE };
