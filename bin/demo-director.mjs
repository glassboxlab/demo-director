#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { recordDemo } from '../src/recorder.mjs';
import { PRESETS } from '../src/exporter.mjs';

const args = process.argv.slice(2);
const cmd = args[0];

if (!cmd || cmd === '--help' || cmd === '-h') {
  console.log(`
demo-director — Open-source Screen Studio for AI agents & GitHub READMEs

Usage:
  npx @glassboxlab/demo-director init [demo.json]     Create a starter demo script
  npx @glassboxlab/demo-director record <demo.json> [options]  Record & export MP4 + README GIF

Options:
  --preset landscape|vertical|square   Video aspect ratio (default: landscape 16:9)
  --out <dir>                          Output directory (default: ./demo-output)
  --headed                             Show Chromium window while recording

Presets:
${Object.entries(PRESETS)
  .map(([k, v]) => `  ${k.padEnd(10)} ${v.width}x${v.height}  ${v.label}`)
  .join('\n')}
`);
  process.exit(0);
}

if (cmd === 'init') {
  const target = path.resolve(args[1] || 'demo.json');
  if (fs.existsSync(target)) {
    console.error(`Error: ${target} already exists; pass another file name.`);
    process.exit(1);
  }
  const starter = {
    name: 'product-demo',
    preset: 'landscape',
    fps: 15,
    steps: [
      { action: 'goto', url: 'http://127.0.0.1:4319', delay: 800 },
      { action: 'caption', text: '1. Instant overview of your app', ms: 1200 },
      { action: 'spotlight', selector: '.kpi-grid', ms: 1400 },
      { action: 'clearSpotlight' },
      { action: 'click', selector: '.ev-block', zoom: 1.3, ms: 1200 },
      { action: 'resetZoom', ms: 700 },
      { action: 'caption', text: 'Open source · MIT License', ms: 1200 },
    ],
  };
  fs.writeFileSync(target, JSON.stringify(starter, null, 2) + '\n');
  console.log(`Created starter demo script at ${target}`);
  process.exit(0);
}

if (cmd === 'record') {
  const scriptPath = args[1];
  if (!scriptPath || !fs.existsSync(scriptPath)) {
    console.error(`Error: Demo script not found: ${scriptPath || '(missing path)'}`);
    process.exit(1);
  }
  const options = {
    headed: args.includes('--headed'),
    preset: null,
    outDir: null,
  };
  for (let i = 2; i < args.length; i++) {
    if (args[i] === '--preset' && args[i + 1]) options.preset = args[i + 1];
    if (args[i] === '--out' && args[i + 1]) options.outDir = args[i + 1];
  }

  console.log(`Recording demo from ${scriptPath}...`);
  recordDemo(scriptPath, options)
    .then((res) => {
      console.log('\nExport complete:');
      console.log(`  WEBM: ${res.webmPath}`);
      if (res.mp4Path) console.log(`  MP4:  ${res.mp4Path}`);
      if (res.gifPath) console.log(`  GIF:  ${res.gifPath}`);
      if (res.warning) console.log(`\nNote: ${res.warning}`);
    })
    .catch((err) => {
      console.error(`Error: ${err.message}`);
      process.exit(1);
    });
} else {
  console.error(`Unknown command: ${cmd}. Run with --help for usage.`);
  process.exit(1);
}
