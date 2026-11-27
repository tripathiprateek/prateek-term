'use strict';
/**
 * Export carries key-file profiles' key CONTENT, so an import elsewhere (another
 * computer, the web client on the Pi) works without the original file.
 */
const { inlineKeyFiles, fillDefaultUser } = require('../../src/main/ssh-utils');

test('an SSH profile with no username gets the exporting login name (what ssh used here)', () => {
  const src = [
    { name: 'gcp', protocol: 'ssh', host: 'h', username: '' },
    { name: 'set', protocol: 'ssh', host: 'h', username: 'root' },
    { name: 'legacy', host: 'h' },                       // no protocol = ssh
    { name: 'serial', protocol: 'serial' },
    { name: 'tel', protocol: 'telnet', host: 'h', username: '' },
  ];
  const out = fillDefaultUser(src, 'prateek');
  expect(out.map((p) => p.username)).toEqual(['prateek', 'root', 'prateek', undefined, '']);
  expect(src[0].username).toBe(''); // input untouched
  expect(fillDefaultUser(src, '')).toEqual(src);
});

const files = { '/home/me/.ssh/aws.pem': '-----BEGIN RSA PRIVATE KEY-----\nAAA\n-----END RSA PRIVATE KEY-----\n' };
const read = (p) => { if (!(p in files)) throw new Error('ENOENT'); return files[p]; };

test('a key-file profile becomes a pasted-key profile holding the file content', () => {
  const src = [{ name: 'aws', authType: 'key', keyMode: 'file', pemFile: '~/.ssh/aws.pem', pemText: null }];
  const { profiles, missing } = inlineKeyFiles(src, { readFile: read, home: '/home/me' });
  expect(profiles[0]).toMatchObject({ keyMode: 'paste', pemFile: null, pemText: files['/home/me/.ssh/aws.pem'] });
  expect(missing).toEqual([]);
  expect(src[0].pemFile).toBe('~/.ssh/aws.pem'); // input untouched
});

test('an unreadable key file is reported and the profile is left as it was', () => {
  const src = [{ name: 'gone', authType: 'key', keyMode: 'file', pemFile: '/nope.pem' }];
  const { profiles, missing } = inlineKeyFiles(src, { readFile: read, home: '/home/me' });
  expect(profiles[0]).toEqual(src[0]);
  expect(missing).toEqual(['gone']);
});

test('password, pasted-key and non-SSH profiles pass through unchanged', () => {
  const src = [
    { name: 'pw', authType: 'password', keyMode: 'file', pemFile: null, password: 'x' },
    { name: 'pasted', authType: 'key', keyMode: 'paste', pemText: 'KEY' },
    { name: 'serial', protocol: 'serial' },
  ];
  expect(inlineKeyFiles(src, { readFile: read, home: '/home/me' }).profiles).toEqual(src);
});
