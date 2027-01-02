#!/usr/bin/env node
/**
 * Puts the "update WebView" page into the mobile export.
 *
 *   node scripts/write-webview-update.mjs   # in build:mobile, after `next build`
 *
 * native/update-webview.html is what the Android app opens instead of itself
 * on a WebView older than `android.minWebViewVersion`. It is plain HTML kept
 * out of Next, because everything Next builds needs a newer WebView, and out
 * of public/, because the website has no use for it.
 *
 * The version and the file name come from capacitor.config.ts, so the number
 * the native check uses and the one the page shows cannot drift apart.
 *
 * Must run BEFORE scripts/inject-csp.mjs, which gives the page its policy.
 */

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const frontendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.join(frontendDir, "out");

function die(message) {
  console.error(`write-webview-update: ${message}`);
  process.exit(1);
}

const config = readFileSync(path.join(frontendDir, "capacitor.config.ts"), "utf8");
const minVersion = config.match(/^\s*minWebViewVersion:\s*(\d+)/m)?.[1];
const errorPath = config.match(/^\s*errorPath:\s*"([\w-]+\.html)"/m)?.[1];
if (!minVersion) die("no android.minWebViewVersion in capacitor.config.ts");
if (!errorPath) die("no server.errorPath in capacitor.config.ts");
if (!existsSync(outDir)) die(`no mobile export at ${outDir}`);

const source = path.join(frontendDir, "native", errorPath);
if (!existsSync(source)) die(`no page at ${source}`);
const page = readFileSync(source, "utf8").replaceAll("__MIN_WEBVIEW_VERSION__", minVersion);
writeFileSync(path.join(outDir, errorPath), page, "utf8");
console.log(`write-webview-update: out/${errorPath} · WebView ${minVersion} or newer`);
