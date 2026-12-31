import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
await build({ entryPoints: ['test/core.test.ts'], bundle: true, platform: 'node', format: 'esm', outfile: '.tmp/test.mjs', logLevel: 'warning' });
process.exit(spawnSync(process.execPath, ['--test', '.tmp/test.mjs'], { stdio: 'inherit' }).status ?? 1);
