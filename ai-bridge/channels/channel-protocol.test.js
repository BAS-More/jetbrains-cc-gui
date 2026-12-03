import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import test from 'node:test';
import { handleCrewAICommand } from './crewai-channel.js';
import { handleNineRouterCommand } from './ninerouter-channel.js';
import { handleOpenClaudeCommand } from './openclaude-channel.js';

function captureOutput(t) {
  const lines = [];
  t.mock.method(console, 'log', (...args) => lines.push(args.join(' ')));
  return lines;
}

function useMissingOcc(t) {
  const directory = mkdtempSync(join(tmpdir(), 'missing-occ-'));
  const previous = process.env.OCC_PATH;
  process.env.OCC_PATH = join(directory, 'occ');
  t.after(() => {
    if (previous === undefined) delete process.env.OCC_PATH;
    else process.env.OCC_PATH = previous;
    rmSync(directory, { recursive: true, force: true });
  });
}

test('CrewAI error is terminal and cannot be followed by a success result', async (t) => {
  const lines = captureOutput(t);
  t.mock.method(globalThis, 'fetch', async () => new Response(
    'data: {"type":"error","message":"crew failed"}\n\n' +
    'data: {"type":"crew_completed","result":"stale success"}\n\n'
  ));
  await handleCrewAICommand('send', [], { crewId: 'fixture' });
  assert.equal(lines.filter(line => line.startsWith('[SEND_ERROR]')).length, 1);
  assert.equal(lines.filter(line => line.includes('"status":"success"')).length, 0);
  assert.equal(lines.filter(line => line === '[MESSAGE_END]').length, 1);
});

test('CrewAI completion emits one result and preserves the actual result', async (t) => {
  const lines = captureOutput(t);
  t.mock.method(globalThis, 'fetch', async () => new Response(
    'data: {"type":"crew_completed","result":"actual result"}\n\n'
  ));
  await handleCrewAICommand('send', [], { crewId: 'fixture' });
  const results = lines.filter(line => line.startsWith('[MESSAGE]')).map(line => JSON.parse(line.slice(9)));
  assert.deepEqual(results, [{ type: 'result', status: 'success', text: 'actual result' }]);
});

test('OpenClaude missing executable emits one error and one completion', async (t) => {
  const lines = captureOutput(t);
  useMissingOcc(t);
  await handleOpenClaudeCommand('send', [], { message: 'fixture' });
  // A failed spawn emits error followed by close; allow both actual process events.
  await setTimeout(50);
  assert.equal(lines.filter(line => line.startsWith('[SEND_ERROR]')).length, 1);
  assert.equal(lines.filter(line => line === '[MESSAGE_END]').length, 1);
});

test('OpenClaude health check waits for one definitive missing-executable response', async (t) => {
  const lines = captureOutput(t);
  useMissingOcc(t);
  await handleOpenClaudeCommand('healthCheck', [], null);
  assert.equal(lines.length, 1, 'healthCheck must resolve after its result');
  await setTimeout(50);
  assert.equal(lines.length, 1, 'close must not emit a second response after error');
  assert.equal(JSON.parse(lines[0]).data.installed, false);
});

test('9Router account list and combined status expose only account summary fields', async (t) => {
  const lines = captureOutput(t);
  const account = { id: 'fixture', name: 'Fixture', provider: 'local', status: 'active' };
  t.mock.method(globalThis, 'fetch', async url => Response.json(url.endsWith('/connections')
    ? { connections: [{ ...account, apiKey: 'synthetic-key', accessToken: 'synthetic-token', nested: { secret: true } }] }
    : {}));
  await handleNineRouterCommand('getAccounts', [], null);
  await handleNineRouterCommand('getStatus', [], null);
  assert.deepEqual(JSON.parse(lines[0]).data, [account]);
  assert.deepEqual(JSON.parse(lines[1]).data.accounts, [account]);
});
