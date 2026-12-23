import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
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
    Headers,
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
  assert.equal(sandbox.gdServerConfigured, true);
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


const sessionHeaders = (id) => ({
  'X-Vnet-Host': `boomlings.example#raw.tcp.443.${id}`,
  'X-Vnet-Port': '443',
});

test('pins a TCP session to the relay that accepted its first successful exchange', async () => {
  const seen = [];
  const { sandbox, calls } = createHarness(async ({ url, input, init }) => {
    const host = input instanceof Request ? input.headers.get('X-Vnet-Host') : init?.headers?.['X-Vnet-Host'];
    seen.push({ url, host });
    if (url === external + 'vnet') return new Response('primary unavailable', { status: 502 });
    return new Response('ok', { status: 200 });
  });

  const headers = sessionHeaders('101');
  assert.equal((await sandbox.fetch('vnet', { method: 'POST', headers, body: 'hello' })).status, 200);
  assert.equal((await sandbox.fetch('vnet', { method: 'POST', headers, body: 'next packet' })).status, 200);

  assert.deepEqual(calls.map(call => call.url), [external + 'vnet', local + 'vnet', local + 'vnet']);
  assert.equal(seen.every(item => item.host === headers['X-Vnet-Host']), true);
});

test('does not migrate an established TCP session after its relay returns 5xx', async () => {
  let primaryCalls = 0;
  const { sandbox, calls } = createHarness(async ({ url }) => {
    if (url === external + 'vnet') {
      primaryCalls++;
      return primaryCalls === 1
        ? new Response('ok', { status: 200 })
        : new Response('upstream failed', { status: 503 });
    }
    return new Response('unexpected fallback', { status: 200 });
  });
  const headers = sessionHeaders('202');
  assert.equal((await sandbox.fetch('vnet', { method: 'POST', headers, body: 'hello' })).status, 200);

  const pinned = await sandbox.fetch('vnet', { method: 'POST', headers, body: 'next packet' });
  assert.equal(pinned.status, 503);
  // The failed existing session stays on the primary, but new sessions should
  // observe the cooldown and start on the fallback instead of hammering it.
  const nextSession = await sandbox.fetch('vnet', {
    method: 'POST', headers: sessionHeaders('203'), body: 'new connection',
  });
  assert.equal(nextSession.status, 200);
  assert.deepEqual(calls.map(call => call.url), [
    external + 'vnet', external + 'vnet', local + 'vnet',
  ]);
});

test('keeps a session pinned after an ambiguous network failure instead of replaying bytes', async () => {
  let primaryCalls = 0;
  const { sandbox, calls } = createHarness(async ({ url }) => {
    if (url === external + 'vnet') {
      primaryCalls++;
      if (primaryCalls === 1) throw new TypeError('connection lost after send');
      return new Response('ok', { status: 200 });
    }
    return new Response('local must not receive this session', { status: 200 });
  });
  const headers = sessionHeaders('303');

  await assert.rejects(sandbox.fetch('vnet', { method: 'POST', headers, body: 'possibly delivered' }));
  assert.equal((await sandbox.fetch('vnet', { method: 'POST', headers, body: 'continuation' })).status, 200);
  assert.deepEqual(calls.map(call => call.url), [external + 'vnet', external + 'vnet']);
});

test('retries all intermediary 5xx responses for a new unkeyed VNET request', async () => {
  for (const status of [500, 501, 502, 503, 504, 520, 521, 522, 523, 524, 525, 526, 599]) {
    const { sandbox, calls } = createHarness(async ({ url }) =>
      url === external + 'vnet' ? new Response('temporary', { status }) : new Response('ok', { status: 200 }));
    const response = await sandbox.fetch('vnet', { method: 'POST', body: 'payload' });
    assert.equal(response.status, 200, `status ${status} should fall back`);
    assert.deepEqual(calls.map(call => call.url), [external + 'vnet', local + 'vnet']);
  }
});

test('falls back independently for /mods/* when the selected relay is unreachable', async () => {
  const { sandbox, calls } = createHarness(async ({ url }) => {
    if (url === external + 'mods/status') throw new TypeError('Failed to fetch');
    if (url === local + 'mods/status') return new Response(JSON.stringify({ jobs: [] }), { status: 200 });
    throw new Error('Unexpected URL: ' + url);
  });

  const response = await sandbox.fetch(external + 'mods/status', { cache: 'no-store' });
  assert.equal(response.status, 200);
  assert.deepEqual(calls.map(call => call.url), [external + 'mods/status', local + 'mods/status']);
});

test('preserves a mod-management POST body across relay failover', async () => {
  const bodies = [];
  const { sandbox, calls } = createHarness(async ({ url, input }) => {
    if (input instanceof Request) bodies.push(await input.clone().text());
    if (url === external + 'mods/install') throw new TypeError('Failed to fetch');
    return new Response('ok', { status: 200 });
  });
  const request = new Request(external + 'mods/install', {
    method: 'POST', body: 'mod-payload', headers: { 'Content-Type': 'application/octet-stream' },
    duplex: 'half',
  });

  const response = await sandbox.fetch(request);
  assert.equal(response.status, 200);
  assert.deepEqual(bodies, ['mod-payload', 'mod-payload']);
  assert.deepEqual(calls.map(call => call.url), [external + 'mods/install', local + 'mods/install']);
});

test('does not fail over mod-management HTTP 501 because the endpoint is unsupported', async () => {
  const { sandbox, calls } = createHarness(async () => new Response('not implemented', { status: 501 }));
  const response = await sandbox.fetch(external + 'mods/install', { method: 'POST', body: 'payload' });
  assert.equal(response.status, 501);
  assert.equal(calls.length, 1);
});

test('does not expose a false gdServerReady health promise', async () => {
  const { sandbox } = createHarness(async () => new Response('ok', { status: 200 }));
  assert.equal(sandbox.gdServerReady, undefined);
  assert.equal(sandbox.gdServerConfigured, true);
});


test('respects the primary cooldown and automatically retries it for new sessions', async () => {
  let primaryCalls = 0, fallbackCalls = 0;
  const { sandbox, calls } = createHarness(async ({ url }) => {
    if (url === external + 'vnet') {
      primaryCalls++;
      return new Response(primaryCalls === 1 ? 'primary busy' : 'recovered', {
        status: primaryCalls === 1 ? 502 : 200,
      });
    }
    if (url === local + 'vnet') {
      fallbackCalls++;
      return new Response(fallbackCalls === 1 ? 'ok' : 'fallback busy', {
        status: fallbackCalls === 1 ? 200 : 503,
      });
    }
    throw new Error('Unexpected URL: ' + url);
  });
  let now = Date.now();
  sandbox.Date = class extends Date { static now() { return now; } };

  assert.equal((await sandbox.fetch('vnet', { method: 'POST', body: 'first' })).status, 200);
  assert.equal((await sandbox.fetch('vnet', { method: 'POST', body: 'second' })).status, 503);
  assert.equal(primaryCalls, 1);
  assert.equal(fallbackCalls, 2);

  now += 16000;
  assert.equal((await sandbox.fetch('vnet', { method: 'POST', body: 'after recovery window' })).status, 200);
  assert.equal(primaryCalls, 2);
  assert.equal(fallbackCalls, 2);
  assert.deepEqual(calls.map(call => call.url), [
    external + 'vnet', local + 'vnet', local + 'vnet', external + 'vnet',
  ]);
});

test('mod-management success does not mark the VNET primary as healthy', async () => {
  const { sandbox, calls } = createHarness(async ({ url }) => {
    if (url === external + 'mods/status') return new Response('ok', { status: 200 });
    if (url === external + 'vnet') return new Response('primary down', { status: 502 });
    if (url === local + 'vnet') return new Response('ok', { status: 200 });
    throw new Error('Unexpected URL: ' + url);
  });

  assert.equal((await sandbox.fetch(external + 'mods/status')).status, 200);
  assert.equal(sandbox.GD_SERVER_URL, external);
  assert.equal((await sandbox.fetch('vnet', { method: 'POST', body: 'payload' })).status, 200);
  assert.deepEqual(calls.map(call => call.url), [
    external + 'mods/status', external + 'vnet', local + 'vnet',
  ]);
});


test('falls back for a missing /mods/* endpoint on the primary relay', async () => {
  const { sandbox, calls } = createHarness(async ({ url }) => {
    if (url === external + 'mods/status') return new Response('not found', { status: 404 });
    if (url === local + 'mods/status') return new Response(JSON.stringify({ jobs: [] }), { status: 200 });
    throw new Error('Unexpected URL: ' + url);
  });

  const response = await sandbox.fetch(external + 'mods/status');
  assert.equal(response.status, 200);
  assert.deepEqual(calls.map(call => call.url), [external + 'mods/status', local + 'mods/status']);
});


test('does not retry known malformed VNET 403 responses', async () => {
  const { sandbox, calls } = createHarness(async () =>
    new Response('Only TLS ClientHello traffic is accepted', { status: 403 }));
  const response = await sandbox.fetch('vnet', { method: 'POST', body: 'invalid-payload' });
  assert.equal(response.status, 403);
  assert.equal(calls.length, 1);
});

test('retries a relay-origin 403 while preserving client-error classification', async () => {
  const { sandbox, calls } = createHarness(async ({ url }) => {
    if (url === external + 'vnet') {
      return new Response(JSON.stringify({ error: 'This page is not allowed to use this relay' }), { status: 403 });
    }
    return new Response('ok', { status: 200 });
  });
  const response = await sandbox.fetch('vnet', { method: 'POST', body: 'payload' });
  assert.equal(response.status, 200);
  assert.deepEqual(calls.map(call => call.url), [external + 'vnet', local + 'vnet']);
});


test('routes a real HTTP VNET session through one relay without migrating it', async () => {
  const primaryRequests = [], fallbackRequests = [];
  let primaryCalls = 0;
  const readRequest = req => new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', () => resolve({
      path: req.url,
      host: req.headers['x-vnet-host'],
      port: req.headers['x-vnet-port'],
      body: Buffer.concat(chunks).toString(),
    }));
    req.on('error', reject);
  });
  const primary = createServer(async (req, res) => {
    primaryRequests.push(await readRequest(req));
    primaryCalls++;
    res.writeHead(primaryCalls === 1 ? 502 : 200);
    res.end(primaryCalls === 1 ? 'primary unavailable' : 'primary ok');
  });
  const fallback = createServer(async (req, res) => {
    fallbackRequests.push(await readRequest(req));
    res.writeHead(200);
    res.end('fallback ok');
  });
  const listen = server => new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${server.address().port}/`));
  });
  const close = server => new Promise(resolve => server.close(resolve));

  const primaryUrl = await listen(primary);
  const fallbackUrl = await listen(fallback);
  try {
    const document = {
      baseURI: 'https://game.example/',
      createElement: () => ({ href: '' }),
      head: { prepend(base) { document.baseURI = base.href; } },
    };
    const search = new URLSearchParams({ server: primaryUrl + ',' + fallbackUrl }).toString();
    const sandbox = {
      URL, URLSearchParams, Request, Response, Headers, AbortController, DOMException,
      document,
      location: { href: 'http://127.0.0.1/game/', protocol: 'http:', search: '?' + search },
      fetch: globalThis.fetch,
      console: { info() {}, warn() {}, error() {} },
    };
    vm.runInNewContext(bootstrap, sandbox, { filename: 'index.html#http-integration' });
    const headers = sessionHeaders('909');

    assert.equal((await sandbox.fetch('vnet', { method: 'POST', headers, body: 'first packet' })).status, 200);
    assert.equal((await sandbox.fetch('vnet', { method: 'POST', headers, body: 'second packet' })).status, 200);
    assert.deepEqual(primaryRequests.map(request => request.body), ['first packet']);
    assert.deepEqual(fallbackRequests.map(request => request.body), ['first packet', 'second packet']);
    assert.equal(primaryRequests[0].host, headers['X-Vnet-Host']);
    assert.equal(fallbackRequests.every(request => request.host === headers['X-Vnet-Host']), true);
    assert.equal(fallbackRequests.every(request => request.port === '443'), true);
  } finally {
    await Promise.all([close(primary), close(fallback)]);
  }
});
