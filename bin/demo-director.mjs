#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { recordDemo } from '../src/recorder.mjs';
import { PRESETS, SCHEMA_ID, buildSchema, displayPath, formatProblem, loadScript } from '../src/script.mjs';

const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const args = process.argv.slice(2);
const cmd = args[0];

const HELP = `
demo-director ${pkg.version} - scripted product demos for READMEs and social video

Usage:
  demo-director init [demo.json] [--url <url>]   Create a starter script for a page
  demo-director check <demo.json> [--live]       Validate a script; --live also runs it in a
                                                 browser at full speed (no recording) to test selectors
  demo-director record <demo.json> [options]     Record and export MP4 + README GIF
  demo-director schema                           Print the JSON Schema of the script format

Record options:
  --preset landscape|vertical|square   Frame size (default: the script's preset, else landscape)
  --out <dir>                          Output directory (default: ./demo-output)
  --base-url <url>                     Prefix for goto URLs that start with "/" (overrides baseUrl)
  --gif-max-mb <n>                     GIF size budget in MB (default 8)
  --no-gif | --no-mp4                  Skip one of the outputs (faster)
  --headed                             Show the Chromium window while recording
  --quiet                              Print only the result

Presets:
${Object.entries(PRESETS).map(([k, v]) => `  ${k.padEnd(10)} ${v.width}x${v.height}  ${v.label}`).join('\n')}

Script format: ${SCHEMA_ID}
`;

function fail(message, code = 1) {
  console.error(message.startsWith('Error') || message.startsWith('Demo script') ? message : `Error: ${message}`);
  process.exit(code);
}

/** Parse "--flag value" and "--flag=value" options; returns [positionals, flags]. */
function parseArgs(list, { valued = [], bool = [] }) {
  const positionals = [];
  const flags = {};
  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    if (!a.startsWith('--')) {
      positionals.push(a);
      continue;
    }
    const [name, inline] = a.slice(2).split(/=(.*)/s);
    if (valued.includes(name)) {
      const v = inline ?? list[++i];
      if (v === undefined || (inline === undefined && v.startsWith('--'))) fail(`--${name} needs a value.`);
      flags[name] = v;
    } else if (bool.includes(name)) {
      flags[name] = true;
    } else {
      fail(`Unknown option --${name}. Run demo-director --help for usage.`);
    }
  }
  return [positionals, flags];
}

if (!cmd || cmd === '--help' || cmd === '-h' || cmd === 'help') {
  console.log(HELP);
  process.exit(0);
}
if (cmd === '--version' || cmd === '-v') {
  console.log(pkg.version);
  process.exit(0);
}

if (cmd === 'init') {
  const [pos, flags] = parseArgs(args.slice(1), { valued: ['url'] });
  const target = path.resolve(pos[0] || 'demo.json');
  if (fs.existsSync(target)) fail(`${target} already exists; pass another file name.`);
  const url = flags.url || 'http://localhost:3000';
  // Only steps that work on any page, so the first recording succeeds; then add click/type steps for your app.
  const starter = {
    $schema: SCHEMA_ID,
    name: path.basename(target, '.json').replace(/\.demo$/, '') || 'demo',
    preset: 'landscape',
    steps: [
      { action: 'goto', url, delay: 800 },
      { action: 'caption', text: 'One sentence on what this app does', ms: 1800 },
      { action: 'move', selector: 'body', ms: 400 },
      { action: 'scroll', y: 400, ms: 1200 },
      { action: 'caption', text: 'Add click / type / spotlight steps for your own UI', ms: 1800 },
      { action: 'scroll', y: -400, ms: 900 },
      { action: 'caption', text: '', ms: 300 },
    ],
  };
  fs.writeFileSync(target, JSON.stringify(starter, null, 2) + '\n');
  console.log(`Created ${path.relative(process.cwd(), target)} for ${url}.`);
  console.log(`Next: demo-director check ${path.relative(process.cwd(), target)} --live, then record it.`);
  process.exit(0);
}

if (cmd === 'schema') {
  console.log(JSON.stringify(buildSchema(), null, 2));
  process.exit(0);
}

if (cmd === 'check' || cmd === 'record') {
  const [pos, flags] = parseArgs(args.slice(1), {
    valued: ['preset', 'out', 'base-url', 'gif-max-mb'],
    bool: ['headed', 'live', 'no-gif', 'no-mp4', 'quiet'],
  });
  const scriptPath = pos[0];
  if (!scriptPath) fail(`Usage: demo-director ${cmd} <demo.json>`);
  if (!fs.existsSync(scriptPath)) fail(`Demo script not found: ${scriptPath}`);
  if (flags.preset && !PRESETS[flags.preset]) fail(`Unknown preset "${flags.preset}". Use one of: ${Object.keys(PRESETS).join(', ')}.`);
  let gifMaxMB;
  if (flags['gif-max-mb'] !== undefined) {
    gifMaxMB = Number(flags['gif-max-mb']);
    if (!(gifMaxMB > 0)) fail('--gif-max-mb must be a positive number.');
  }
  if (flags['no-gif'] && flags['no-mp4']) fail('--no-gif and --no-mp4 together leave nothing to export.');

  const quiet = Boolean(flags.quiet);
  const log = quiet ? () => {} : (line) => console.log(line);

  if (cmd === 'check' && !flags.live) {
    try {
      const { script, warnings, file } = loadScript(scriptPath);
      for (const w of warnings) console.log(`warning: ${formatProblem(w, file)}`);
      console.log(`OK: ${file} is valid (${script.steps.length} steps). Run with --live to test the selectors in a browser.`);
      process.exit(0);
    } catch (err) {
      fail(err.message);
    }
  }

  const options = {
    headed: Boolean(flags.headed),
    preset: flags.preset || null,
    outDir: flags.out || null,
    baseUrl: flags['base-url'],
    gif: !flags['no-gif'],
    mp4: !flags['no-mp4'],
    gifMaxMB,
    dryRun: cmd === 'check',
    log,
  };

  log(cmd === 'check' ? `Checking ${scriptPath} in a browser (no recording)...` : `Recording ${scriptPath}...`);
  recordDemo(scriptPath, options)
    .then((res) => {
      const rel = displayPath;
      if (res.dryRun) {
        console.log(`OK: all ${res.steps} steps ran in ${(res.elapsedMs / 1000).toFixed(1)} s.${res.warnings.length ? ` ${res.warnings.length} warning(s) above.` : ''}`);
        return;
      }
      console.log(`\nDone in ${(res.elapsedMs / 1000).toFixed(1)} s${res.duration ? ` (${res.duration.toFixed(1)} s of video)` : ''}:`);
      if (res.mp4Path) console.log(`  MP4:  ${rel(res.mp4Path)}  ${res.size.width}x${res.size.height}, ${(fs.statSync(res.mp4Path).size / 1048576).toFixed(1)} MB`);
      if (res.gifPath) console.log(`  GIF:  ${rel(res.gifPath)}  ${res.gif.width}px, ${res.gif.fps} fps, ${(res.gifBytes / 1048576).toFixed(1)} MB`);
      if (res.webmPath) console.log(`  WEBM: ${rel(res.webmPath)}`);
      if (res.warning) console.log(`\nNote: ${res.warning}`);
    })
    .catch((err) => fail(err.message));
} else {
  fail(`Unknown command: ${cmd}. Run with --help for usage.`);
}
