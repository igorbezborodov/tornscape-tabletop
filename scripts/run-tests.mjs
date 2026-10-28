#!/usr/bin/env node
/**
 * Smoke-test runner: последовательно запускает все `tests/*-smoke.ts`.
 *
 * Можно ограничить набор:
 *   node scripts/run-tests.mjs abilities
 *   node scripts/run-tests.mjs reactions equipment
 */
import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';

const root = process.cwd();
const filters = process.argv.slice(2).map(value => value.toLowerCase());
const files = readdirSync(path.join(root, 'tests'))
  .filter(file => file.endsWith('-smoke.ts'))
  .filter(file =>
    filters.length === 0
      ? true
      : filters.some(filter => file.toLowerCase().includes(filter)),
  )
  .sort();

if (files.length === 0) {
  console.error('Не найдено smoke-тестов по фильтру:', filters.join(', '));
  process.exit(1);
}

const require = createRequire(import.meta.url);
const tsxCli = require.resolve('tsx/cli');
let failed = 0;

for (const file of files) {
  const started = Date.now();
  const result = spawnSync(
    process.execPath,
    [tsxCli, path.join('tests', file)],
    {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, FORCE_COLOR: '0' },
    },
  );
  const elapsed = ((Date.now() - started) / 1000).toFixed(1);
  if (result.status === 0) {
    console.log(`PASS ${file} (${elapsed}s)`);
    continue;
  }
  failed += 1;
  console.error(`FAIL ${file} (${elapsed}s)`);
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`.trim();
  if (output) console.error(output.split('\n').slice(-25).join('\n'));
}

console.log(`\nSmoke: ${files.length - failed}/${files.length} прошли.`);
if (failed > 0) process.exit(1);
