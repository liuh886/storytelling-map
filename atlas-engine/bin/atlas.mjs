#!/usr/bin/env node
import { runCli } from '../src/cli.mjs';

try {
  process.exitCode = await runCli(process.argv.slice(2));
} catch (error) {
  console.error(`atlas: ${error && error.stack ? error.stack : error}`);
  process.exitCode = 2;
}
