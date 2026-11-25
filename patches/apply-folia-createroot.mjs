#!/usr/bin/env node
/* Apply the single-line Folia createRoot exposure used by BiliPlayer.
   Usage: node patches/apply-folia-createroot.mjs <path-to-noLyricLines.js>
   Target: Folia 0.7.29 assets/noLyricLines-Dn3DI4dd.js */
import fs from 'node:fs';

const file = process.argv[2];
if (!file) {
  console.error('usage: node patches/apply-folia-createroot.mjs <path-to-noLyricLines.js>');
  process.exit(1);
}

let src = fs.readFileSync(file, 'utf8');
if (src.includes('globalThis.__FoliaCreateRoot')) {
  console.log('already patched');
  process.exit(0);
}

const marker = 'e.hydrateRoot=function';
if (!src.includes(marker)) {
  console.error('marker not found; this patch is specific to Folia 0.7.29 noLyricLines bundle');
  process.exit(2);
}

src = src.replace(marker, 'globalThis.__FoliaCreateRoot=e.createRoot,' + marker);
fs.writeFileSync(file, src);
console.log('patched:', file);
