import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const indexHTML = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const gdSource = readFileSync(new URL('../runtimes/bdd38bf1f740c727/gd.js', import.meta.url), 'utf8');
const runtime = JSON.parse(readFileSync(new URL('../runtimes/bdd38bf1f740c727/runtime.json', import.meta.url), 'utf8'));
const splitAssets = JSON.parse(readFileSync(new URL('../runtimes/bdd38bf1f740c727/split-assets.json', import.meta.url), 'utf8'));

function extractFunction(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  assert.notEqual(start, -1, `missing source marker: ${startMarker}`);
  const end = source.indexOf(endMarker, start);
  assert.notEqual(end, -1, `missing source end marker: ${endMarker}`);
  return source.slice(start, end).trim().replace(/,\s*$/, '');
}

function loadSha256() {
  const start = indexHTML.indexOf('function createSha256() {');
  const end = indexHTML.indexOf('function createSplitLoader(', start);
  assert.ok(start >= 0 && end > start, 'SHA-256 helper must be defined before the split loader');
  const sandbox = {};
  vm.runInNewContext(indexHTML.slice(start, end) + '\nglobalThis.createSha256 = createSha256;', sandbox);
  return sandbox.createSha256;
}

function loadFetchRange(handler) {
  const method = extractFunction(gdSource, 'async fetchRange(', '  fetchBlock(')
    .replace(/^async fetchRange/, 'async function fetchRange');
  const sandbox = {
    RXC: {
      manifest: { 'file.bin': 3 }, BLOCK: 3, base: 'https://game.example/',
      chunked: false, vers: {}, tot: { fetches: 0, fetchKB: 0 },
    },
    fetch: handler,
    TypeError,
    DOMException,
    Uint8Array,
    setTimeout(callback) { callback(); return 0; },
    console: { warn() {}, error() {} },
  };
  vm.runInNewContext(`globalThis.fetchRange = (${method});`, sandbox);
  return { run: sandbox.fetchRange, RXC: sandbox.RXC };
}

function loadStreamLoader(fetchPart) {
  const shaStart = indexHTML.indexOf('function createSha256() {');
  const shaEnd = indexHTML.indexOf('function createSplitLoader(', shaStart);
  const streamStart = indexHTML.indexOf('function createSplitStreamLoader(', shaEnd);
  const streamEnd = indexHTML.indexOf('\n</script>', streamStart);
  assert.ok(shaStart >= 0 && shaEnd > shaStart && streamStart > shaEnd && streamEnd > streamStart);
  const sandbox = {
    URL, Request, Response, ReadableStream, Uint8Array, TextDecoder,
    document: { baseURI: 'https://game.example/' },
    performance: { now: () => 1 },
    addEventListener() {},
    window: { fetch: fetchPart },
  };
  vm.runInNewContext(
    indexHTML.slice(shaStart, shaEnd) + indexHTML.slice(streamStart, streamEnd) +
      '\nglobalThis.createSplitStreamLoader = createSplitStreamLoader;',
    sandbox,
  );
  return sandbox;
}

test('incremental SHA-256 matches standard vectors across arbitrary chunk boundaries', () => {
  const createSha256 = loadSha256();
  for (const [value, expected] of [
    ['', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
    ['abc', 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'],
    ['The quick brown fox jumps over the lazy dog', 'd7a8fbb307d7809469ca9abcb0082e4f8d5651e46d3cdb762d02d0bf37c9e592'],
  ]) {
    const bytes = new TextEncoder().encode(value);
    const hash = createSha256();
    for (let offset = 0; offset < bytes.length; offset += 3) hash.update(bytes.subarray(offset, offset + 3));
    assert.equal(hash.digest(), expected);
  }
});

test('runtime.json SHA-256 matches the checked-in gd.js runtime', () => {
  const actual = createHash('sha256').update(gdSource).digest('hex');
  assert.equal(actual, runtime.sha256['gd.js']);
});

test('stream loader accepts an asset whose reconstructed SHA-256 matches', async () => {
  const bytes = Buffer.from('split runtime bytes across several network chunks');
  const parts = [bytes.subarray(0, 9), bytes.subarray(9, 23), bytes.subarray(23)];
  const responses = new Map(parts.map((part, index) => [
    `https://game.example/part-${index}`, new Response(part),
  ]));
  const sandbox = loadStreamLoader(async input => {
    const response = responses.get(String(input));
    if (!response) throw new Error('Unexpected part request: ' + input);
    return response;
  });
  const asset = {
    url: 'runtime.bin', bytes: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    parts: parts.map((part, index) => ({ url: `part-${index}`, bytes: part.length })),
  };
  const loader = sandbox.createSplitStreamLoader([asset], { textContent: '' }, 'https://game.example/');
  await loader.download();
  const response = await sandbox.window.fetch('https://game.example/runtime.bin');
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes);
  assert.equal(loader.loadedBytes, bytes.length);
});

test('stream loader rejects a same-size asset with a mismatched SHA-256', async () => {
  const bytes = Buffer.from('same size, wrong content');
  const sandbox = loadStreamLoader(async () => new Response(bytes));
  const asset = {
    url: 'runtime.bin', bytes: bytes.length, sha256: '0'.repeat(64),
    parts: [{ url: 'part.bin', bytes: bytes.length }],
  };
  const loader = sandbox.createSplitStreamLoader([asset], { textContent: '' }, 'https://game.example/');
  await loader.download();
  const response = await sandbox.window.fetch('https://game.example/runtime.bin');
  await assert.rejects(response.arrayBuffer(), /SHA-256 mismatch for runtime.bin/);
});

test('range fetch fails immediately for permanent HTTP errors', async () => {
  let calls = 0;
  const { run } = loadFetchRange(async () => {
    calls++;
    return new Response('missing', { status: 404 });
  });
  await assert.rejects(run('file.bin', 0, 1, false), /HTTP 404/);
  assert.equal(calls, 1);
});

test('range fetch retries transient HTTP errors and succeeds', async () => {
  let calls = 0;
  const { run, RXC } = loadFetchRange(async () => {
    calls++;
    if (calls < 3) return new Response('temporarily unavailable', { status: 503 });
    return new Response(Uint8Array.from([1, 2, 3]), { status: 206 });
  });
  assert.deepEqual(Array.from(await run('file.bin', 0, 1, false)), [1, 2, 3]);
  assert.equal(calls, 3);
  assert.equal(RXC.tot.fetches, 1);
});

test('range fetch retries transient network errors but stops after six attempts', async () => {
  let calls = 0;
  const { run } = loadFetchRange(async () => {
    calls++;
    throw new TypeError('network unavailable');
  });
  await assert.rejects(run('file.bin', 0, 1, false), /after 6 attempts/);
  assert.equal(calls, 6);
});

test('range fetch does not retry caller cancellation', async () => {
  let calls = 0;
  const { run } = loadFetchRange(async () => {
    calls++;
    throw new DOMException('aborted', 'AbortError');
  });
  await assert.rejects(run('file.bin', 0, 1, false), error => error.name === 'AbortError');
  assert.equal(calls, 1);
});

test('range fetch does not retry an invalid block length', async () => {
  let calls = 0;
  const { run } = loadFetchRange(async () => {
    calls++;
    return new Response(Uint8Array.from([1, 2]), { status: 206 });
  });
  await assert.rejects(run('file.bin', 0, 1, false), /wrong block size/);
  assert.equal(calls, 1);
});

test('split asset SHA-256 entries are valid and match runtime.json', () => {
  assert.ok(Array.isArray(splitAssets) && splitAssets.length > 0);
  for (const asset of splitAssets) {
    assert.match(asset.sha256 || '', /^[a-f0-9]{64}$/i, `invalid hash for ${asset.url}`);
    assert.equal(runtime.sha256[asset.url], asset.sha256, `runtime hash mismatch for ${asset.url}`);
  }
});

test('all inline scripts and the generated runtime parse as JavaScript', () => {
  let scriptCount = 0;
  for (const match of indexHTML.matchAll(/<script\\b[^>]*>([\\s\\S]*?)<\\/script>/gi)) {
    if (!match[1].trim()) continue;
    scriptCount++;
    new vm.Script(match[1], { filename: `index.html:inline-script-${scriptCount}` });
  }
  assert.ok(scriptCount > 0, 'index.html should contain inline JavaScript');
  new vm.Script(gdSource, { filename: 'runtimes/bdd38bf1f740c727/gd.js' });
});
