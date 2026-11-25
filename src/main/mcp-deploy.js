'use strict';
/**
 * mcp-deploy.js — keep the MCP server copy that AI clients launch in step with
 * the build that is running.
 *
 * An external Node cannot execute a script from inside app.asar, so a packaged
 * build copies src/mcp/server.js to ~/.prateek-term/mcp/server.js and clients are
 * pointed at the copy. That copy used to be written ONLY by the Register button
 * (`mcp:register`), so installing a new build left every registered client running
 * the previous server until someone clicked Register again — a fix shipped in the
 * app and never reached the thing that needed it.
 *
 * "Same version" means "same bytes", so the version is a content hash: nothing to
 * remember to bump, and it changes exactly when the code does. The app's semver is
 * no use here — it did not move across three separate server fixes in one day.
 *
 * Lives outside main.js for the same reason version.js does: main.js requires
 * `electron` and cannot be loaded under Jest.
 */

const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const path = require('path');

/**
 * 12 hex chars of sha256 over a file's bytes. src/mcp/server.js computes the same
 * value about itself (it is deployed alone, so it cannot require this module); the
 * test suite pins the two together by comparing what the real server advertises.
 */
function fileVersion(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex').slice(0, 12);
}

/**
 * Bring `dest` up to date with `src`. Never throws — it runs during app launch and
 * must not be able to stop the app starting.
 *
 *  - Does nothing if `dest` is absent: that user never registered, and launching
 *    the app is not consent to register for them.
 *  - Does nothing if the versions match, so a launch that changes nothing does not
 *    touch the file and needlessly bounce every running server.
 *  - Writes atomically (temp file, then rename). A running server notices the new
 *    mtime and exits so its client respawns it; a plain copy could be caught
 *    half-written by that respawn.
 *
 * @returns {{action:'skipped',reason:string}|{action:'current',version:string}|
 *           {action:'refreshed',from:string,to:string}|{action:'failed',error:string}}
 */
function refreshDeployedServer({ src, dest }) {
  const tmp = `${dest}.${process.pid}.tmp`;
  try {
    if (!fs.existsSync(dest)) return { action: 'skipped', reason: 'not registered' };
    if (!fs.existsSync(src)) return { action: 'skipped', reason: 'bundled copy missing' };

    const to = fileVersion(src);
    const from = fileVersion(dest);
    if (from === to) return { action: 'current', version: to };

    fs.copyFileSync(src, tmp);
    fs.renameSync(tmp, dest);
    return { action: 'refreshed', from, to };
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch { /* never created, or already gone */ }
    return { action: 'failed', error: e.message };
  }
}

/** Show a path relative to home, the way a shell prompt would. */
function tildify(p) {
  const home = os.homedir();
  return home && (p === home || p.startsWith(home + '/') || p.startsWith(home + '\\')) ? '~' + p.slice(home.length) : p;
}

/**
 * Which MCP server file AI clients launch, and whether it is this build's. Feeds the
 * Settings → AI / MCP line, so a user can answer "is the thing my client runs the thing I
 * just installed?" without hunting through `ps` — which is how it was answered the day
 * this existed. Never throws: it backs a settings panel, not anything load-bearing.
 *
 * This describes the FILE on disk. A server process that is already running keeps the
 * code it loaded until its next tool call (see src/mcp/server.js), so a client can lag
 * what is shown here by one call.
 *
 * @returns {{path:string,state:'dev'|'current'|'differs'|'not-registered'|'unreadable',
 *            version:(string|null),bundledVersion:(string|null),summary:string}}
 */
function describeServer({ src, dest }) {
  const shown = tildify(dest);
  const out = (state, version, bundledVersion, summary) =>
    ({ path: dest, state, version, bundledVersion, summary });
  try {
    if (!fs.existsSync(dest)) {
      return out('not-registered', null, null,
        `Server: not set up yet — "Register with AI Clients" will install it at ${shown}`);
    }
    const version = fileVersion(dest);
    if (path.resolve(src) === path.resolve(dest)) {
      return out('dev', version, version, `Server: ${shown} · version ${version} · running from the source tree`);
    }
    const bundled = fileVersion(src);
    if (version === bundled) {
      return out('current', version, bundled, `Server: ${shown} · version ${version} · matches this build`);
    }
    return out('differs', version, bundled,
      `Server: ${shown} · version ${version} · differs from this build (${bundled}) — relaunch the app to refresh it (see debug.log if it persists)`);
  } catch (e) {
    return out('unreadable', null, null, `Server: ${shown} — could not be read (${e.message})`);
  }
}

module.exports = { fileVersion, refreshDeployedServer, describeServer };
