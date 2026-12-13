#!/usr/bin/env node
// Runs the TypeScript CLI directly via tsx (no build step).
import { register } from 'tsx/esm/api';
register();
const { main } = await import('../node/cli.ts');
await main();
