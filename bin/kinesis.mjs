#!/usr/bin/env node
// Runs the TypeScript CLI directly via tsx (no build step).
import { spawnSync } from 'node:child_process';
// Node's built-in fetch ignores HTTPS_PROXY unless NODE_USE_ENV_PROXY=1 is set at startup (Node ≥ 22.21).
// Behind a proxy, re-exec once with it so downloads (Whisper models, Google Fonts) work.
const proxied = process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy;
if (proxied && !process.env.NODE_USE_ENV_PROXY) {
  const r = spawnSync(process.execPath, ['--no-warnings=UNDICI-EHPA', ...process.execArgv, ...process.argv.slice(1)], { stdio: 'inherit', env: { ...process.env, NODE_USE_ENV_PROXY: '1' } });
  process.exit(r.status ?? 1);
}
import { register } from 'tsx/esm/api';
register();
const { main } = await import('../node/cli.ts');
await main();
