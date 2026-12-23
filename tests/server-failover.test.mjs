import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const scriptStart = html.indexOf('<script>');
const scriptEnd = html.indexOf('</script>', scriptStart);
const bootstrap = scriptStart < 0 || scriptEnd < 0 ? null : html.slice(scriptStart + '<script>'.length, scriptEnd);
assert.ok(bootstrap, 'index.html must contain its server bootstrap script');

function createHarness(handler) {
  const calls = [];
  const document = {
    baseURI: 'https://game.example/',
    createElement: () => ({ href: '' }),
    head: {
      prepend(base) {
        document.baseURI = base.href;
      },
    },
  };
  const nativeFetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    const method = input instanceof Request ? input.method : init?.method || 'GET';
    calls.push({ url, method });
    return handler({ input, init, url, method, calls });
  };
  const sandbox = {
    URL,
    URLSearchParams,
    Request,
    Response,
    AbortController,
    DOMException,
    document,
    location: { href: 'https://game.example/', search: '' },
    fetch: nativeFetch,
    console: { info() {}, warn() {}, error() {} },
  };
  vm.runInNewContext(bootstrap, sandbox, { filename: 'index.html#server-bootstrap' });
  return { sandbox, calls };
}

const external = 'https://gdserver.chedar.dev/';
const local = 'http://127.0.0.1:8120/';

test('does not trust /mods/status; falls back when real VNET returns 502', async () => {
  const { sandbox, calls } = createHarness(async ({ url }) => {
    if (url.endsWith('/vnet')) {
      return url.startsWith(external)
        ? new Response('upstream unavailable', { status: 502 })
        : new Response('ok', { status: 200 });
    }
    throw new Error('Unexpected health-check request: ' + url);
  });

  const response = await sandbox.fetch('vnet', { method: 'POST', body: 'payload' });

  assert.equal(response.status, 200);
  assert.deepEqual(calls.map(call => call.url), [external + 'vnet', local + 'vnet']);
  assert.equal(calls.some(call => call.url.endsWith('/mods/status')), false);
  assert.equal(await sandbox.gdServerReady, external);
  assert.equal(sandbox.GD_SERVER_URL, local);
});

test('retries VNET on HTTP 429 and uses the successful relay', async () => {
  const { sandbox, calls } = createHarness(async ({ url }) => {
    if (url === external + 'vnet') return new Response('busy', { status: 429 });
    return new Response('ok', { status: 200 });
  });

  const response = await sandbox.fetch('vnet', { method: 'POST', body: 'payload' });

  assert.equal(response.status, 200);
  assert.deepEqual(calls.map(call => call.url), [external + 'vnet', local + 'vnet']);
  assert.equal(sandbox.GD_SERVER_URL, local);
});

test('retries after a network/CORS-style fetch failure', async () => {
  const { sandbox, calls } = createHarness(async ({ url }) => {
    if (url === external + 'vnet') throw new TypeError('Failed to fetch');
    return new Response('ok', { status: 200 });
  });

  const response = await sandbox.fetch('vnet', { method: 'POST', body: 'payload' });

  assert.equal(response.status, 200);
  assert.deepEqual(calls.map(call => call.url), [external + 'vnet', local + 'vnet']);
});

test('does not retry non-recoverable VNET HTTP errors', async () => {
  const { sandbox, calls } = createHarness(async () => new Response('bad request', { status: 400 }));

  const response = await sandbox.fetch('vnet', { method: 'POST', body: 'payload' });

  assert.equal(response.status, 400);
  assert.equal(calls.length, 1);
});

test('preserves Request method and body across a VNET fallback retry', async () => {
  const receivedBodies = [];
  const { sandbox, calls } = createHarness(async ({ input, url }) => {
    if (input instanceof Request) receivedBodies.push(await input.clone().text());
    return url === external + 'vnet'
      ? new Response('upstream unavailable', { status: 502 })
      : new Response('ok', { status: 200 });
  });
  const request = new Request(new URL('vnet', sandbox.document.baseURI), {
    method: 'POST',
    body: 'request-body',
    duplex: 'half',
  });

  const response = await sandbox.fetch(request);

  assert.equal(response.status, 200);
  assert.deepEqual(receivedBodies, ['request-body', 'request-body']);
  assert.deepEqual(calls.map(call => call.method), ['POST', 'POST']);
  assert.deepEqual(calls.map(call => call.url), [external + 'vnet', local + 'vnet']);
});

test('does not retry when the caller aborts a Request', async () => {
  const { sandbox, calls } = createHarness(async () => new Response('unexpected', { status: 200 }));
  const controller = new AbortController();
  const request = new Request(new URL('vnet', sandbox.document.baseURI), {
    method: 'POST',
    body: 'payload',
    duplex: 'half',
    signal: controller.signal,
  });
  controller.abort();

  await assert.rejects(sandbox.fetch(request));
  assert.equal(calls.length, 0);
});

test('does not start a fallback when the caller aborts during the primary request', async () => {
  const controller = new AbortController();
  let calls = 0;
  const { sandbox } = createHarness(async () => {
    calls++;
    controller.abort();
    return new Response('upstream unavailable', { status: 502 });
  });
  const request = new Request(new URL('vnet', sandbox.document.baseURI), {
    method: 'POST',
    body: 'payload',
    duplex: 'half',
    signal: controller.signal,
  });

  await assert.rejects(sandbox.fetch(request));
  assert.equal(calls, 1);
});

test('does not retry when the caller aborts through init.signal', async () => {
  const { sandbox, calls } = createHarness(async () => new Response('unexpected', { status: 200 }));
  const controller = new AbortController();
  controller.abort();

  await assert.rejects(sandbox.fetch('vnet', {
    method: 'POST',
    body: 'payload',
    signal: controller.signal,
  }));
  assert.equal(calls.length, 0);
});

test('concurrent requests keep independent retry order', async () => {
  let primaryCalls = 0;
  const { sandbox, calls } = createHarness(async ({ url }) => {
    if (url === external + 'vnet') {
      primaryCalls++;
      if (primaryCalls === 1) {
        await new Promise(resolve => setTimeout(resolve, 15));
        throw new TypeError('temporary network failure');
      }
      return new Response('primary ok', { status: 200 });
    }
    if (url === local + 'vnet') return new Response('fallback ok', { status: 200 });
    throw new Error('Unexpected request: ' + url);
  });

  const [first, second] = await Promise.all([
    sandbox.fetch('vnet', { method: 'POST', body: 'first' }),
    sandbox.fetch('vnet', { method: 'POST', body: 'second' }),
  ]);

  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  assert.equal(calls.filter(call => call.url === external + 'vnet').length, 2);
  assert.equal(calls.filter(call => call.url === local + 'vnet').length, 1);
  assert.equal(calls.some(call => call.url.endsWith('/mods/status')), false);
  assert.equal(sandbox.GD_SERVER_URL, external);
});
