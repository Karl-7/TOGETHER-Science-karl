// Writes a board variant of the Lab Base firmware: <dir>/project.yaml = <dir>/head.yaml (name, board, modules)
// + firmware/labbase's code, with <dir>/stand-ins.cpp put first in its globals (stand-ins for the parts the
// variant's board does not carry). The code itself is never copied by hand, so a variant cannot drift.
//
//   node scripts/labbase-variant.mjs firmware/labbase-10port
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const [dirArg, baseArg = 'firmware/labbase'] = process.argv.slice(2);
if (!dirArg) throw new Error('usage: node scripts/labbase-variant.mjs <variant dir> [base dir]');
const dir = resolve(dirArg);
const base = readFileSync(join(resolve(baseArg), 'project.yaml'), 'utf8');
const MARK = '\ncode:\n  globals: |\n';
const at = base.indexOf(MARK);
if (at < 0) throw new Error(`no "code: globals: |" section in ${baseArg}/project.yaml`);
const head = readFileSync(join(dir, 'head.yaml'), 'utf8').trimEnd();
const stubs = readFileSync(join(dir, 'stand-ins.cpp'), 'utf8').trimEnd().split('\n').map((l) => (l ? `    ${l}` : '')).join('\n');
writeFileSync(join(dir, 'project.yaml'), `${head}${MARK}${stubs}\n\n${base.slice(at + MARK.length)}`);
console.log(`${join(dir, 'project.yaml')} written`);
