#!/usr/bin/env node
import { runPixelCli } from "./cli.ts";

const res = await runPixelCli(process.argv.slice(2));
if (res.stdout) process.stdout.write(res.stdout);
if (res.stderr) process.stderr.write(res.stderr);
process.exitCode = res.exitCode;
