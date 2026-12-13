#!/usr/bin/env node
// Regenerates schema/demo-script.schema.json from the tables in src/script.mjs.
// `npm test` fails if the committed schema is out of date.
import fs from 'node:fs';
import { buildSchema } from '../src/script.mjs';

const target = new URL('../schema/demo-script.schema.json', import.meta.url);
fs.writeFileSync(target, JSON.stringify(buildSchema(), null, 2) + '\n');
console.log('Wrote schema/demo-script.schema.json');
