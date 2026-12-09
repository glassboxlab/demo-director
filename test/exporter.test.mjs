import test from 'node:test';
import assert from 'node:assert/strict';
import { validateScript, PRESETS } from '../src/exporter.mjs';

test('validateScript accepts valid demo scripts', () => {
  assert.equal(
    validateScript({
      name: 'ok',
      steps: [
        { action: 'goto', url: 'http://127.0.0.1:3000' },
        { action: 'caption', text: 'Hello' },
        { action: 'click', selector: '#btn', zoom: 1.3 },
        { action: 'resetZoom' },
      ],
    }),
    true
  );
});

test('validateScript rejects unknown actions', () => {
  assert.throws(
    () => validateScript({ steps: [{ action: 'explode' }] }),
    /Invalid action/
  );
});

test('PRESETS includes landscape and vertical formats', () => {
  assert.equal(PRESETS.landscape.width, 1280);
  assert.equal(PRESETS.vertical.height, 1280);
});

test('validateScript rejects steps missing their selector or url', () => {
  assert.throws(() => validateScript({ steps: [{ action: 'click' }] }), /needs a "selector"/);
  assert.throws(() => validateScript({ steps: [{ action: 'spotlight', ms: 900 }] }), /needs a "selector"/);
  assert.throws(() => validateScript({ steps: [{ action: 'goto' }] }), /needs a "url"/);
});

test('bundled example scripts are valid', async () => {
  const fs = await import('node:fs');
  const dir = new URL('../examples/', import.meta.url);
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.json'))) {
    assert.equal(validateScript(JSON.parse(fs.readFileSync(new URL(f, dir), 'utf8'))), true, f);
  }
});
