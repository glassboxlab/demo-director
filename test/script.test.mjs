import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Ajv from 'ajv';
import {
  ACTIONS, DEFAULT_HOLD, STEP_FIELDS, ScriptError, buildSchema, describeJsonError, lintScript, loadScript,
  locateJson, resolveUrl, stepLocation, suggest, validateScript,
} from '../src/script.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dd-script-test-'));
const write = (name, text) => {
  const p = path.join(tmp, name);
  fs.writeFileSync(p, text);
  return p;
};
const messages = (script) => lintScript(script).errors.map((e) => e.message);
const warningsOf = (script) => lintScript(script).warnings.map((e) => e.message);
const goto = { action: 'goto', url: 'http://127.0.0.1:3000' };

test('accepts every action in its documented form', () => {
  const script = {
    $schema: './schema.json',
    name: 'all',
    preset: 'vertical',
    fps: 10,
    gifMaxMB: 5,
    timeout: 5000,
    cursor: true,
    steps: [
      { ...goto, delay: 300 },
      { action: 'wait', ms: 100 },
      { action: 'waitFor', selector: '#app', state: 'attached', timeout: 2000 },
      { action: 'waitFor', text: 'Saved' },
      { action: 'caption', text: '' },
      { action: 'move', selector: '#a' },
      { action: 'hover', selector: '#a' },
      { action: 'click', selector: '#a', zoom: true, retries: 2, optional: true },
      { action: 'click', selector: '#a', zoom: 1.5 },
      { action: 'type', selector: 'input', text: 'hi', delay: 20, clear: true },
      { action: 'press', key: 'Enter' },
      { action: 'press', key: 'Meta+K', selector: 'body' },
      { action: 'scroll', y: -200 },
      { action: 'scroll', selector: '#list' },
      { action: 'zoom', selector: '#a', scale: 2 },
      { action: 'resetZoom' },
      { action: 'spotlight', selector: '#a', comment: 'why' },
      { action: 'clearSpotlight' },
    ],
  };
  assert.deepEqual(lintScript(script), { errors: [], warnings: [] });
  assert.equal(validateScript(script), true);
});

test('reports every problem at once, with suggestions', () => {
  const errs = messages({
    preset: 'landscpe',
    steps: [
      { action: 'goto', url: 'localhost:3000' },
      { action: 'clik', selector: '#a' },
      { action: 'click', selecter: '#a' },
      { action: 'click', selector: '#a', zoom: 'big' },
      { action: 'caption', text: 'x', ms: -5 },
      { action: 'type', selector: '#a' },
      { action: 'waitFor' },
      'click #a',
    ],
  });
  assert.equal(errs.length, 9, errs.join('\n'));
  assert.match(errs[0], /"preset" must be one of .*did you mean "landscape"\?$/);
  assert.match(errs[1], /needs a scheme, e\.g\. "http:\/\/localhost:3000"/);
  assert.match(errs[2], /Invalid action at steps\[1\]: "clik"\. Did you mean "click"\?/);
  assert.match(errs[3], /steps\[2\] \(click\) needs a "selector"\. Found "selecter"; did you mean "selector"\?/);
  assert.match(errs[4], /"zoom" must be true or a number from 1 to 4 \(got "big"\)/);
  assert.match(errs[5], /"ms" must be a number from 0 to 600000 \(got -5\)/);
  assert.match(errs[6], /\(type\) needs a "text"/);
  assert.match(errs[7], /\(waitFor\) needs a "selector" or a "text"/);
  assert.match(errs[8], /steps\[7\] must be an object/);
});

test('waitFor needs a selector or a text', () => {
  assert.match(messages({ steps: [goto, { action: 'waitFor' }] })[0], /\(waitFor\) needs a "selector" or a "text"/);
});

test('unknown fields are warnings (old scripts keep working), with did-you-mean', () => {
  const script = { colour: 'dark', steps: [goto, { action: 'click', selector: '#a', duration: 300, zom: 1.2 }] };
  assert.deepEqual(messages(script), []);
  const w = warningsOf(script);
  assert.match(w[0], /Unknown top-level field "colour".*did you mean "colorScheme"\?/);
  assert.match(w[1], /unknown field "duration" is ignored; did you mean "ms"\?/);
  assert.match(w[2], /unknown field "zom" is ignored; did you mean "zoom"\?/);
});

test('warns when the script does not start with goto', () => {
  assert.match(warningsOf({ steps: [{ action: 'wait' }] })[0], /No "goto" step/);
  assert.match(warningsOf({ steps: [{ action: 'wait' }, goto] })[0], /first step is not "goto"/);
});

test('rejects non-objects, empty steps and unsafe names', () => {
  assert.throws(() => validateScript(null), /JSON object/);
  assert.throws(() => validateScript([]), /JSON object/);
  assert.throws(() => validateScript({ steps: [] }), /non-empty "steps" array/);
  assert.throws(() => validateScript({ name: 'a/b', steps: [goto] }), /path separators/);
});

test('locateJson maps paths to line and column', () => {
  const src = '{\n  "steps": [\n    { "action": "goto", "url": "x" },\n    {\n      "action": "click"\n    }\n  ]\n}\n';
  const at = locateJson(src);
  assert.deepEqual(at.get('steps/0'), { line: 3, col: 5 });
  assert.deepEqual(at.get('steps/0/url'), { line: 3, col: 25 });
  assert.deepEqual(at.get('steps/1'), { line: 4, col: 5 });
  assert.deepEqual(at.get('steps/1/action'), { line: 5, col: 7 });
});

test('loadScript points at the line of each problem', () => {
  const file = write('lines.json', '{\n  "steps": [\n    { "action": "goto", "url": "http://x" },\n    { "action": "click" },\n    { "action": "click", "selector": "#a", "zoom": 9 }\n  ]\n}\n');
  try {
    loadScript(file);
    assert.fail('expected a ScriptError');
  } catch (e) {
    assert.ok(e instanceof ScriptError, e.message);
    assert.equal(e.problems.length, 2);
    assert.match(e.message, /lines\.json:4:5 {2}steps\[1\] \(click\) needs a "selector"/);
    assert.match(e.message, /lines\.json:5:44 {2}steps\[2\] \(click\): "zoom" must be/);
  }
});

test('loadScript reports JSON syntax errors with a line and column', () => {
  const file = write('syntax.json', '{\n  "steps": [\n    { "action": "goto" "url": "x" }\n  ]\n}\n');
  assert.throws(() => loadScript(file), (e) => e instanceof ScriptError && /syntax\.json:3:\d+ {2}Invalid JSON/.test(e.message));
  // older Node versions only give a position
  assert.match(describeJsonError('{\n  "a": x\n}', new SyntaxError('Unexpected token x in JSON at position 9')), /line 2 column 8/);
});

test('loadScript accepts a byte-order mark and returns warnings with positions', () => {
  const file = write('bom.json', '﻿{ "steps": [ { "action": "goto", "url": "http://x", "hold": 3 } ] }');
  const loaded = loadScript(file);
  assert.equal(loaded.script.steps.length, 1);
  assert.equal(loaded.warnings.length, 1);
  assert.equal(loaded.warnings[0].line, 1);
  assert.match(stepLocation(loaded, 0), /bom\.json:1$/);
});

test('loadScript explains a missing file', () => {
  assert.throws(() => loadScript(path.join(tmp, 'nope.json')), /Cannot read demo script: file not found/);
});

test('resolveUrl: absolute URLs, baseUrl paths and files next to the script', () => {
  assert.equal(resolveUrl('http://localhost:3000/a'), 'http://localhost:3000/a');
  assert.equal(resolveUrl('data:text/html,<p>x'), 'data:text/html,<p>x');
  assert.equal(resolveUrl('/settings', { baseUrl: 'http://localhost:5173/' }), 'http://localhost:5173/settings');
  write('page.html', '<p>hi</p>');
  assert.match(resolveUrl('./page.html', { dir: tmp }), /^file:\/\/.*\/page\.html$/);
  assert.throws(() => resolveUrl('./missing.html', { dir: tmp }), /neither a URL nor an existing file/);
});

test('suggest finds near misses and common aliases only', () => {
  assert.equal(suggest('selectr', ['selector', 'text']), 'selector');
  assert.equal(suggest('duration', ['ms', 'selector']), 'ms');
  assert.equal(suggest('banana', ['selector', 'text']), null);
});

test('every action has a default hold and documented fields', () => {
  for (const [name, spec] of Object.entries(ACTIONS)) {
    assert.equal(typeof DEFAULT_HOLD[name], 'number', name);
    for (const f of [...spec.fields, ...spec.required]) assert.ok(STEP_FIELDS[f]?.description, `${name}.${f}`);
  }
});

test('the committed JSON Schema is up to date (run `npm run schema`)', () => {
  const committed = JSON.parse(fs.readFileSync(new URL('../schema/demo-script.schema.json', import.meta.url), 'utf8'));
  assert.deepEqual(committed, buildSchema());
});

test('the JSON Schema agrees with the validator', () => {
  const ajv = new Ajv({ allErrors: true, strict: false });
  const check = ajv.compile(buildSchema());
  const cases = [
    { steps: [goto] },
    { steps: [goto, { action: 'click', selector: '#a', zoom: true }] },
    { steps: [goto, { action: 'click', selector: '#a', zoom: 1.2 }] },
    { steps: [goto, { action: 'waitFor', text: 'Done', state: 'hidden' }] },
    { steps: [goto, { action: 'type', selector: '#a', text: 'x', clear: true }] },
    { preset: 'square', width: 800, height: 600, steps: [goto] },
    // invalid ones
    { steps: [] },
    { steps: [goto, { action: 'click' }] },
    { steps: [goto, { action: 'click', selector: '#a', zoom: 7 }] },
    { steps: [goto, { action: 'explode' }] },
    { steps: [goto, { action: 'waitFor' }] },
    { steps: [goto, { action: 'waitFor', selector: '#a', state: 'gone' }] },
    { steps: [goto, { action: 'press' }] },
    { steps: [goto, { action: 'caption', text: 1 }] },
    { preset: 'wide', steps: [goto] },
    { fps: 0, steps: [goto] },
    { width: 100.5, steps: [goto] },
  ];
  for (const c of cases) {
    assert.equal(check(c), lintScript(c).errors.length === 0, JSON.stringify(c));
  }
  // the schema is stricter about unknown keys, so editors flag typos
  assert.equal(check({ steps: [{ ...goto, hold: 3 }] }), false);
});

test('bundled examples pass the JSON Schema without warnings', () => {
  const ajv = new Ajv({ allErrors: true, strict: false });
  const check = ajv.compile(buildSchema());
  const dir = new URL('../examples/', import.meta.url);
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.json'))) {
    const script = JSON.parse(fs.readFileSync(new URL(f, dir), 'utf8'));
    assert.ok(check(script), `${f}: ${JSON.stringify(check.errors)}`);
    assert.deepEqual(lintScript(script).warnings, [], f);
  }
});
