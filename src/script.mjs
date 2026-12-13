/**
 * The demo script format: one table of fields and actions drives the validator,
 * the JSON Schema (schema/demo-script.schema.json) and the docs, so they cannot drift apart.
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const PRESETS = {
  landscape: { width: 1280, height: 720, label: '16:9 Landscape (README / X / HN)' },
  vertical: { width: 720, height: 1280, label: '9:16 Vertical (Douyin / Xiaohongshu / Reels)' },
  square: { width: 960, height: 960, label: '1:1 Square' },
};

export const DEFAULT_TIMEOUT = 10000;

// ---------------------------------------------------------------------------
// Field types. `type` is one of: string, number, integer, boolean, zoom (true or a number).
// ---------------------------------------------------------------------------

const ms = (description) => ({ type: 'number', min: 0, max: 600000, description });

export const STEP_FIELDS = {
  action: { type: 'string', description: 'What this step does.' },
  selector: {
    type: 'string',
    minLength: 1,
    description: 'Playwright selector of the target element (CSS, `text=Save`, `role=button[name="Save"]`, ...). The first match is used.',
  },
  url: {
    type: 'string',
    minLength: 1,
    description: 'Page to open: an http(s)/file URL, a path relative to the script file (`./app/index.html`), or a `/path` joined to `baseUrl`.',
  },
  text: { type: 'string', description: 'Caption text (empty string hides the caption), text to type, or text to wait for.' },
  key: { type: 'string', minLength: 1, description: 'Key to press, e.g. `Enter`, `Escape`, `Meta+K`.' },
  ms: ms('Hold time in milliseconds after the step, before the next one starts.'),
  delay: ms('`goto`: hold time after the page loads (same as `ms`). `type`: milliseconds between keystrokes (default 45).'),
  zoom: {
    type: 'zoom',
    min: 1,
    max: 4,
    description: 'Zoom the camera toward the target before acting: `true` (1.32x) or a scale from 1 to 4.',
  },
  scale: { type: 'number', min: 1, max: 4, description: 'Zoom scale from 1 to 4 (default 1.35).' },
  y: { type: 'number', min: -100000, max: 100000, description: 'Pixels to scroll down (negative scrolls up). Default 320.' },
  clear: { type: 'boolean', description: 'Clear the field before typing.' },
  state: {
    type: 'string',
    enum: ['visible', 'hidden', 'attached', 'detached'],
    description: 'State to wait for (default `visible`).',
  },
  timeout: ms('How long to wait for the target, in milliseconds. Overrides the script-level `timeout`.'),
  retries: { type: 'integer', min: 0, max: 5, description: 'Retry the whole step this many times if it fails (default 0).' },
  optional: { type: 'boolean', description: 'If the step still fails, log a warning and carry on instead of aborting.' },
  comment: { type: 'string', description: 'Free-form note; ignored by the recorder.' },
};

const COMMON = ['action', 'ms', 'timeout', 'retries', 'optional', 'comment'];

export const ACTIONS = {
  goto: { summary: 'Open a URL and wait for it to load.', required: ['url'], fields: ['url', 'delay'] },
  wait: { summary: 'Pause for `ms` milliseconds (default 1000).', required: [], fields: [] },
  waitFor: {
    summary: 'Wait until an element (`selector`) or some text (`text`) reaches `state`. Records nothing new.',
    required: [],
    oneOf: ['selector', 'text'],
    fields: ['selector', 'text', 'state'],
  },
  caption: { summary: 'Show a caption at the bottom of the frame until the next caption; `""` hides it.', required: ['text'], fields: ['text'] },
  move: { summary: 'Glide the cursor to an element and hover it.', required: ['selector'], fields: ['selector'] },
  hover: { summary: 'Alias of `move`.', required: ['selector'], fields: ['selector'] },
  click: { summary: 'Glide the cursor to an element, optionally zoom in, and click it.', required: ['selector'], fields: ['selector', 'zoom'] },
  type: {
    summary: 'Click a field and type into it key by key.',
    required: ['selector', 'text'],
    fields: ['selector', 'text', 'delay', 'zoom', 'clear'],
  },
  press: { summary: 'Press a key or chord, optionally after focusing `selector`.', required: ['key'], fields: ['key', 'selector'] },
  scroll: {
    summary: 'Smooth-scroll the page by `y` pixels; with `selector`, scroll inside that element, or bring it into view when `y` is omitted.',
    required: [],
    fields: ['y', 'selector'],
  },
  zoom: { summary: 'Zoom the camera toward an element.', required: ['selector'], fields: ['selector', 'scale'] },
  resetZoom: { summary: 'Zoom back out to the full page.', required: [], fields: [] },
  spotlight: { summary: 'Dim everything except one element.', required: ['selector'], fields: ['selector'] },
  clearSpotlight: { summary: 'Remove the spotlight.', required: [], fields: [] },
};

export const DEFAULT_HOLD = {
  goto: 500, wait: 1000, waitFor: 0, caption: 0, move: 520, hover: 520, click: 700, type: 500, press: 400,
  scroll: 650, zoom: 800, resetZoom: 650, spotlight: 900, clearSpotlight: 350,
};

export const SCRIPT_FIELDS = {
  $schema: { type: 'string', description: 'JSON Schema URL, for editor completion.' },
  name: { type: 'string', minLength: 1, pattern: '^[^/\\\\]+$', description: 'Base name of the output files (default: the script file name).' },
  preset: { type: 'string', enum: Object.keys(PRESETS), description: 'Frame size: `landscape` 1280x720, `vertical` 720x1280, `square` 960x960.' },
  width: { type: 'integer', min: 200, max: 3840, description: 'Viewport width in CSS pixels; overrides the preset.' },
  height: { type: 'integer', min: 200, max: 3840, description: 'Viewport height in CSS pixels; overrides the preset.' },
  fps: { type: 'integer', min: 1, max: 30, description: 'Maximum GIF frame rate (default 12). The MP4 is always 30 fps.' },
  gifMaxMB: { type: 'number', min: 0.5, max: 50, description: 'GIF size budget in MB (default 8). Width and frame rate step down until the GIF fits.' },
  colorScheme: { type: 'string', enum: ['light', 'dark'], description: 'Preferred color scheme reported to the page.' },
  studioFrame: { type: 'boolean', description: 'Draw the subtle studio border and vignette (default true).' },
  cursor: { type: 'boolean', description: 'Draw the animated cursor (default true).' },
  baseUrl: { type: 'string', minLength: 1, description: 'Prefix for `goto` URLs that start with `/`. The CLI flag `--base-url` overrides it.' },
  timeout: ms('Default time to wait for each selector, in milliseconds (default 10000).'),
  outDir: { type: 'string', minLength: 1, description: 'Output directory, relative to the working directory (default `./demo-output`). `--out` overrides it.' },
  comment: { type: 'string', description: 'Free-form note; ignored.' },
  steps: { type: 'array', description: 'The steps, run in order.' },
};

// ---------------------------------------------------------------------------
// Positions: map a JSON path like "steps/3/zoom" to its line and column in the source text.
// ---------------------------------------------------------------------------

/** Scan valid JSON text and return Map(path -> {line, col}) for every value (and the key, for object members). */
export function locateJson(text) {
  const map = new Map();
  let i = 0;
  const lineStarts = [0];
  for (let k = 0; k < text.length; k++) if (text[k] === '\n') lineStarts.push(k + 1);
  const pos = (offset) => {
    let lo = 0, hi = lineStarts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (lineStarts[mid] <= offset) lo = mid; else hi = mid - 1;
    }
    return { line: lo + 1, col: offset - lineStarts[lo] + 1 };
  };
  const ws = () => { while (i < text.length && /\s/.test(text[i])) i++; };
  const str = () => {
    const start = i++;
    while (i < text.length && text[i] !== '"') i += text[i] === '\\' ? 2 : 1;
    i++;
    return JSON.parse(text.slice(start, i));
  };
  const value = (p, at) => {
    ws();
    if (!map.has(p)) map.set(p, pos(at ?? i));
    const c = text[i];
    if (c === '{') {
      i++; ws();
      if (text[i] === '}') { i++; return; }
      for (;;) {
        ws();
        const keyAt = i;
        const key = str();
        ws(); i++; // ':'
        value(p ? `${p}/${key}` : key, keyAt);
        ws();
        if (text[i++] === '}') return;
      }
    } else if (c === '[') {
      i++; ws();
      if (text[i] === ']') { i++; return; }
      for (let n = 0; ; n++) {
        ws();
        value(p ? `${p}/${n}` : String(n));
        ws();
        if (text[i++] === ']') return;
      }
    } else if (c === '"') {
      str();
    } else {
      while (i < text.length && /[^\s,\]}]/.test(text[i])) i++;
    }
  };
  value('');
  return map;
}

/** Turn a JSON.parse error into "line L, column C: message". */
export function describeJsonError(text, err) {
  const msg = String(err.message || err);
  if (/line \d+ column \d+/.test(msg)) return msg;
  const m = msg.match(/position (\d+)/);
  if (!m) return msg;
  const offset = Number(m[1]);
  const before = text.slice(0, offset);
  const line = before.split('\n').length;
  const col = offset - before.lastIndexOf('\n');
  return `${msg} (line ${line} column ${col})`;
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

/** "file:line:col  message", the format editors and agents can jump to. */
export function formatProblem(p, file) {
  const at = [file, p.line && `${p.line}:${p.col}`].filter(Boolean).join(':');
  return `${at ? `${at}  ` : ''}${p.message}`;
}

export class ScriptError extends Error {
  constructor(problems, file, warnings = []) {
    const lines = [
      ...problems.map((p) => `  ${formatProblem(p, file)}`),
      ...warnings.map((w) => `  ${formatProblem({ ...w, message: `warning: ${w.message}` }, file)}`),
    ];
    super(`Demo script has ${problems.length} problem${problems.length === 1 ? '' : 's'}:\n${lines.join('\n')}`);
    this.name = 'ScriptError';
    this.problems = problems;
    this.warnings = warnings;
  }
}

/** A path for messages: relative to the working directory when inside it, else absolute. */
export function displayPath(p) {
  const rel = path.relative(process.cwd(), p);
  return rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? rel : path.resolve(p);
}

function editDistance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, r) => [r, ...Array(b.length).fill(0)]);
  for (let c = 1; c <= b.length; c++) d[0][c] = c;
  for (let r = 1; r <= a.length; r++)
    for (let c = 1; c <= b.length; c++)
      d[r][c] = Math.min(d[r - 1][c] + 1, d[r][c - 1] + 1, d[r - 1][c - 1] + (a[r - 1].toLowerCase() === b[c - 1].toLowerCase() ? 0 : 1));
  return d[a.length][b.length];
}

const ALIASES = {
  duration: 'ms', wait: 'ms', hold: 'ms', sleep: 'ms', href: 'url', link: 'url', value: 'text', label: 'text',
  target: 'selector', element: 'selector', el: 'selector', css: 'selector',
  colour: 'colorScheme', color: 'colorScheme', theme: 'colorScheme', frame: 'studioFrame', size: 'preset', aspect: 'preset',
};

export function suggest(word, options) {
  if (ALIASES[word] && options.includes(ALIASES[word])) return ALIASES[word];
  let best = null, bestD = Infinity;
  for (const o of options) {
    const dist = editDistance(word, o);
    if (dist < bestD) { best = o; bestD = dist; }
  }
  return bestD <= Math.max(2, Math.floor(word.length / 3)) ? best : null;
}

function describe(v) {
  return typeof v === 'string' ? JSON.stringify(v) : Array.isArray(v) ? 'an array' : v === null ? 'null' : typeof v === 'object' ? 'an object' : String(v);
}

function checkField(spec, v) {
  const range = spec.min !== undefined ? ` from ${spec.min} to ${spec.max}` : '';
  switch (spec.type) {
    case 'string':
      if (typeof v !== 'string') return `must be a string (got ${describe(v)})`;
      if (spec.minLength && v.length < spec.minLength) return 'must not be empty';
      if (spec.enum && !spec.enum.includes(v)) {
        const s = suggest(v, spec.enum);
        return `must be one of ${spec.enum.map((e) => JSON.stringify(e)).join(', ')} (got ${describe(v)})${s ? `; did you mean "${s}"?` : ''}`;
      }
      if (spec.pattern && !new RegExp(spec.pattern).test(v)) return `must not contain path separators (got ${describe(v)})`;
      return null;
    case 'boolean':
      return typeof v === 'boolean' ? null : `must be true or false (got ${describe(v)})`;
    case 'zoom':
      if (v === true || v === false) return null;
    // falls through
    case 'number':
    case 'integer': {
      const okType = typeof v === 'number' && Number.isFinite(v) && (spec.type !== 'integer' || Number.isInteger(v));
      const what = spec.type === 'zoom' ? `true or a number${range}` : `${spec.type === 'integer' ? 'a whole number' : 'a number'}${range}`;
      if (!okType || (spec.min !== undefined && (v < spec.min || v > spec.max))) return `must be ${what} (got ${describe(v)})`;
      return null;
    }
    default:
      return null;
  }
}

const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const sentence = (s) => (/[.?!]$/.test(s) ? s : `${s}.`);

/**
 * Check a parsed script. Returns { errors, warnings }, each a list of { path, message }.
 * Paths look like "steps/3/zoom" and can be turned into line numbers with locateJson().
 */
export function lintScript(script) {
  const errors = [];
  const warnings = [];
  const err = (p, message) => errors.push({ path: p, message });
  const warn = (p, message) => warnings.push({ path: p, message });

  if (!script || typeof script !== 'object' || Array.isArray(script)) {
    err('', 'Demo script must be a JSON object with a "steps" array.');
    return { errors, warnings };
  }

  for (const [key, v] of Object.entries(script)) {
    const spec = SCRIPT_FIELDS[key];
    if (!spec) {
      const s = suggest(key, Object.keys(SCRIPT_FIELDS));
      warn(key, `Unknown top-level field "${key}" is ignored${s ? `; did you mean "${s}"?` : ''}.`);
      continue;
    }
    if (key === 'steps') continue;
    const problem = checkField(spec, v);
    if (problem) err(key, sentence(`"${key}" ${problem}`));
  }

  if (!Array.isArray(script.steps) || script.steps.length === 0) {
    err(script.steps === undefined ? '' : 'steps', 'Demo script must contain a non-empty "steps" array.');
    return { errors, warnings };
  }

  const actionNames = Object.keys(ACTIONS);
  script.steps.forEach((step, i) => {
    const p = `steps/${i}`;
    const label = `steps[${i}]`;
    if (!step || typeof step !== 'object' || Array.isArray(step)) {
      err(p, `${label} must be an object like { "action": "click", "selector": "#save" } (got ${describe(step)}).`);
      return;
    }
    const spec = ACTIONS[step.action];
    if (!spec) {
      const s = typeof step.action === 'string' ? suggest(step.action, actionNames) : null;
      err(step.action === undefined ? p : `${p}/action`,
        `Invalid action at ${label}: "${step.action}".${s ? ` Did you mean "${s}"?` : ''} Allowed: ${actionNames.join(', ')}`);
      return;
    }
    const tag = `${label} (${step.action})`;
    for (const r of spec.required) {
      if (step[r] === undefined) {
        const near = Object.keys(step).find((k) => suggest(k, [r]) === r && k !== r);
        err(p, `${tag} needs a "${r}".${near ? ` Found "${near}"; did you mean "${r}"?` : ''}`);
      }
    }
    if (spec.oneOf && !spec.oneOf.some((k) => step[k] !== undefined)) {
      err(p, `${tag} needs a ${spec.oneOf.map((k) => `"${k}"`).join(' or a ')}.`);
    }
    const allowed = [...COMMON, ...spec.fields];
    for (const [key, v] of Object.entries(step)) {
      if (!allowed.includes(key)) {
        const s = suggest(key, allowed);
        warn(`${p}/${key}`, `${tag}: unknown field "${key}" is ignored${s ? `; did you mean "${s}"?` : ''}.`);
        continue;
      }
      const problem = checkField(STEP_FIELDS[key], v);
      if (problem) err(`${p}/${key}`, sentence(`${tag}: "${key}" ${problem}`));
    }
    if (step.action === 'goto' && typeof step.url === 'string') {
      if (/^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(:\d+)?(\/|$)/i.test(step.url)) {
        err(`${p}/url`, `${tag}: "url" needs a scheme, e.g. "http://${step.url}".`);
      } else if (step.url.startsWith('/') && !step.url.startsWith('//') && !script.baseUrl) {
        warn(`${p}/url`, `${tag}: "${step.url}" is a path; set "baseUrl" (or pass --base-url), or it is read as a file path.`);
      }
    }
  });

  if (script.steps[0]?.action !== 'goto' && script.steps.every((s) => s?.action !== 'goto')) {
    warn('steps', 'No "goto" step: the recording will show a blank page.');
  } else if (script.steps[0]?.action !== 'goto' && ACTIONS[script.steps[0]?.action]) {
    warn('steps/0', 'The first step is not "goto", so it runs on a blank page.');
  }
  return { errors, warnings };
}

function withPositions(problems, positions) {
  if (!positions) return problems;
  return problems.map((pr) => {
    let at = positions.get(pr.path);
    // fall back to the nearest enclosing value that has a position
    for (let p = pr.path; !at && p.includes('/'); ) {
      p = p.slice(0, p.lastIndexOf('/'));
      at = positions.get(p);
    }
    return { ...pr, ...(at || {}) };
  });
}

/** Throws a ScriptError listing every problem; returns true for a valid script (warnings are ignored). */
export function validateScript(script, { source, file } = {}) {
  const { errors } = lintScript(script);
  if (errors.length) {
    let positions = null;
    try { positions = source ? locateJson(source) : null; } catch { /* positions are best-effort */ }
    throw new ScriptError(withPositions(errors, positions), file);
  }
  return true;
}

/**
 * Read, parse and validate a script file. Returns { script, warnings, positions, file, dir }.
 * Throws ScriptError (with line numbers) on any problem.
 */
export function loadScript(scriptPath) {
  const file = displayPath(scriptPath);
  let source;
  try {
    source = fs.readFileSync(scriptPath, 'utf8');
  } catch (e) {
    throw new ScriptError([{ path: '', message: `Cannot read demo script: ${e.code === 'ENOENT' ? 'file not found' : e.message}` }], file);
  }
  let script;
  try {
    script = JSON.parse(source.replace(/^﻿/, ''));
  } catch (e) {
    const message = describeJsonError(source, e);
    const m = message.match(/line (\d+) column (\d+)/);
    throw new ScriptError([{ path: '', message: `Invalid JSON: ${message}`, ...(m ? { line: +m[1], col: +m[2] } : {}) }], file);
  }
  const positions = locateJson(source.replace(/^﻿/, ''));
  const { errors, warnings } = lintScript(script);
  if (errors.length) throw new ScriptError(withPositions(errors, positions), file, withPositions(warnings, positions));
  return { script, warnings: withPositions(warnings, positions), positions, file, dir: path.dirname(path.resolve(scriptPath)) };
}

/** Where step i lives in the file, e.g. "demo.json:12". */
export function stepLocation(loaded, i) {
  const at = loaded?.positions?.get(`steps/${i}`);
  return at ? `${loaded.file}:${at.line}` : loaded?.file || '';
}

/** Resolve a goto URL: absolute URLs pass through, "/path" joins baseUrl, anything else is a file next to the script. */
export function resolveUrl(url, { baseUrl, dir = process.cwd() } = {}) {
  if (SCHEME.test(url) && !/^[a-z]:\\/i.test(url)) return url;
  if (url.startsWith('//')) return `http:${url}`;
  if (url.startsWith('/') && baseUrl) return baseUrl.replace(/\/+$/, '') + url;
  const file = path.resolve(dir, url);
  if (!fs.existsSync(file)) {
    throw new Error(`"${url}" is neither a URL nor an existing file (looked for ${displayPath(file)}).`);
  }
  return pathToFileURL(file).href;
}

// ---------------------------------------------------------------------------
// JSON Schema, generated from the tables above (see scripts/build-schema.mjs).
// ---------------------------------------------------------------------------

function fieldSchema(spec) {
  const s = {};
  if (spec.type === 'zoom') {
    return { description: spec.description, anyOf: [{ type: 'boolean' }, { type: 'number', minimum: spec.min, maximum: spec.max }] };
  }
  s.type = spec.type;
  if (spec.description) s.description = spec.description;
  if (spec.enum) s.enum = spec.enum;
  if (spec.minLength) s.minLength = spec.minLength;
  if (spec.pattern) s.pattern = spec.pattern;
  if (spec.min !== undefined) { s.minimum = spec.min; s.maximum = spec.max; }
  return s;
}

export const SCHEMA_ID = 'https://unpkg.com/@glassboxlab/demo-director/schema/demo-script.schema.json';

export function buildSchema() {
  const definitions = {};
  for (const [k, spec] of Object.entries(STEP_FIELDS)) if (k !== 'action') definitions[k] = fieldSchema(spec);
  const stepVariants = Object.entries(ACTIONS).map(([name, spec]) => {
    const properties = { action: { const: name } };
    for (const f of [...COMMON, ...spec.fields]) if (f !== 'action') properties[f] = { $ref: `#/definitions/${f}` };
    const v = {
      if: { properties: { action: { const: name } }, required: ['action'] },
      then: {
        description: `${spec.summary} Holds ${DEFAULT_HOLD[name]} ms afterwards unless \`ms\` is set.`,
        properties,
        required: ['action', ...spec.required],
        additionalProperties: false,
      },
    };
    if (spec.oneOf) v.then.anyOf = spec.oneOf.map((k) => ({ required: [k] }));
    return v;
  });
  const properties = {};
  for (const [k, spec] of Object.entries(SCRIPT_FIELDS)) {
    properties[k] = k === 'steps'
      ? {
          type: 'array',
          description: spec.description,
          minItems: 1,
          items: {
            type: 'object',
            required: ['action'],
            properties: { action: { enum: Object.keys(ACTIONS), description: STEP_FIELDS.action.description } },
            allOf: stepVariants,
          },
        }
      : fieldSchema(spec);
  }
  return {
    $schema: 'http://json-schema.org/draft-07/schema#',
    $id: SCHEMA_ID,
    title: 'demo-director script',
    description: 'A scripted browser demo recorded by demo-director. Steps run in order; each holds for `ms` milliseconds afterwards.',
    type: 'object',
    required: ['steps'],
    properties,
    additionalProperties: false,
    definitions,
  };
}
