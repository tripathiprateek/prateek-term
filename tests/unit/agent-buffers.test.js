'use strict';
/**
 * The output side of an AI agent's terminal session, shared by the desktop
 * bridge (one instance) and the web server's MCP endpoint (one per person):
 * buffered output, run-a-command-and-read-its-exit-code, and session state.
 */
const { createAgentBuffers, stripAnsi } = require('../../src/main/agent-buffers');

test('run: output and exit code come back; the echoed command line is not mistaken for the end', async () => {
  const b = createAgentBuffers();
  b.ensureBuf('1');
  const { marker, wrapped } = b.wrapCommand('uname');
  expect(wrapped).toBe(`uname ; printf '${marker}%d_MTERM_END' $?\r`);
  const done = b.waitForDone('1', marker, 1000);
  b.appendOutput('1', `uname ; printf '${marker}%d_MTERM_END' $?\r\n`); // the shell echoes the line
  b.appendOutput('1', `Linux\r\n${marker}0_MTERM_END`);
  const r = await done;
  expect(r.exitCode).toBe(0);
  expect(r.output).toContain('Linux');
});

test('run: a command stuck at a password prompt reports waiting_for_input instead of timing out', async () => {
  const b = createAgentBuffers();
  b.ensureBuf('2');
  const { marker } = b.wrapCommand('sudo id');
  const done = b.waitForDone('2', marker, 50);
  b.appendOutput('2', '[sudo] password for pi: ');
  await expect(done).resolves.toMatchObject({ status: 'waiting_for_input', exitCode: -1 });
});

test('output is kept only for sessions an agent opened', () => {
  const b = createAgentBuffers();
  b.appendOutput('9', 'ignored');
  expect(b.outputBuffers.has('9')).toBe(false);
});

test('state: disconnected, waiting_for_input, idle, busy', () => {
  const b = createAgentBuffers();
  b.ensureBuf('3');
  expect(b.sessionState('3', false).state).toBe('disconnected');
  b.appendOutput('3', 'Are you sure you want to continue connecting (yes/no)? ');
  expect(b.sessionState('3', true)).toMatchObject({ state: 'waiting_for_input', prompt: expect.stringMatching(/yes\/no/) });
  b.appendOutput('3', '\r\npi@pi:~ $ ');
  expect(b.sessionState('3', true).state).toBe('idle');
  b.appendOutput('3', 'compiling...');
  expect(b.sessionState('3', true).state).toBe('busy');
});

test('two instances never share sessions', () => {
  const a = createAgentBuffers(); const c = createAgentBuffers();
  a.ensureBuf('1');
  expect(c.outputBuffers.has('1')).toBe(false);
});

test('stripAnsi removes colour and control sequences', () => {
  expect(stripAnsi('\x1b[31mred\x1b[0m\x1b]0;title\x07 ok')).toBe('red ok');
});
