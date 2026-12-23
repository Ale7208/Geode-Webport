import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const single = await readFile(new URL('../single-file.html', import.meta.url), 'utf8');
const index = await readFile(new URL('../index.html', import.meta.url), 'utf8');

function inlineScripts(html) {
  return [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi)].map(match => match[1]);
}

test('single-file launcher contains no external script or stylesheet dependencies', () => {
  assert.doesNotMatch(single, /<script\b[^>]*\bsrc\s*=/i);
  assert.doesNotMatch(single, /<link\b[^>]*\b rel\s*=\s*["']stylesheet["']/i);
  assert.match(single, /cdn\.jsdelivr\.net\/gh\/Ale7208\/Geode-Webport@main\//);
  assert.match(single, /raw\.githubusercontent\.com\/Ale7208\/Geode-Webport\/main\//);
});

test('single-file launcher caches successful assets and serves cached copies after host failures', () => {
  assert.match(single, /caches\.open\('geode-webport-single-file-v1'\)/);
  assert.match(single, /cache\?\.put\(cacheKey, response\.clone\(\)\)/);
  assert.match(single, /cache\.match\(cacheKey\)/);
  assert.match(single, /serving saved asset/);
});

test('both launchers request game saves on visibility loss and page exit', () => {
  for (const [name, html] of [['index', index], ['single-file', single]]) {
    assert.match(html, /document\.visibilityState === 'hidden'\) flushGameState\(\)/, name);
    assert.match(html, /addEventListener\('pagehide', event => \{\s*flushGameState\(\)/, name);
    assert.match(html, /addEventListener\('beforeunload', e => \{\s*if \(started \|\| modWorkPending\(\)\) flushGameState\(\)/, name);
    assert.match(html, /globalThis\.__gdSaveLearned = saveLearned/);
    assert.match(html, /M\?\.flushPersistentFiles\?\.\(\)/);
  }
});

test('all inline JavaScript parses successfully', () => {
  for (const [name, html] of [['index', index], ['single-file', single]]) {
    const scripts = inlineScripts(html);
    assert.ok(scripts.length > 0, name);
    scripts.forEach((source, i) => {
      assert.doesNotThrow(() => new vm.Script(source, { filename: name + '-inline-' + i }), name + ' script ' + i);
    });
  }
});
