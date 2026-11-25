# Folia runtime provenance

This project is licensed under **AGPL-3.0** (see `LICENSE`). It includes a Folia runtime under the same license.

The Folia maintainer confirmed that public distribution is permitted when the whole integrated
BiliPlayer project is AGPL-3.0 and the corresponding source is provided. This document records
the Folia version, local patch, integration code and build information for that purpose.

Authorization thread: https://github.com/chthollyphile/folia-major/issues/1344

## Version

- Folia version: **0.7.29**
- Upstream repository: https://github.com/chthollyphile/folia-major
- Upstream tag: `v0.7.29`
- Upstream commit: `4c4c3c3befee3f3305832fff958f14167e8d7537`
- Release: https://github.com/chthollyphile/folia-major/releases/tag/v0.7.29

## Where the bundled runtime came from

`public/vendor/folia/` was extracted from the official Folia **0.7.29 Windows desktop build**
(`D:\folia\resources\app.asar`) on **2026-11-19**. The extracted files keep their original
licenses and notices under `public/vendor/folia/licenses/` and `public/vendor/folia/NOTICE.txt`.

The exact upstream source for this runtime is the tag/commit above. If a file hash differs from
a local rebuild, the tag/commit still identifies the source used for this bundle; the one local
patch is documented below.

## Local modification

Only one file is modified:

- `public/vendor/folia/assets/noLyricLines-Dn3DI4dd.js`

Change:

```text
before: ...new Wh(t)},e.hydrateRoot=function...
after:  ...new Wh(t)},globalThis.__FoliaCreateRoot=e.createRoot,e.hydrateRoot=function...
```

The inserted text is:

```js
globalThis.__FoliaCreateRoot=e.createRoot,
```

Purpose: expose the bundled ReactDOM `createRoot` so `public/js/folia-bridge.js` can mount
Folia's React visualizers (Tilt / Claddagh / Cadenza) inside BiliPlayer.

- Modification date: **2026-11-19**
- Patch helper: `patches/apply-folia-createroot.mjs`
- Patch note: `patches/folia-createroot.md`

No Folia code is relicensed. The patch only exposes an existing ReactDOM function on `globalThis`.

## Integration code in BiliPlayer

- `public/js/folia-bridge.js` — loads the Folia entry/runtime and mounts it
- `public/js/lyricmv.js` — Folia style entries, fallback handling, lyric synchronization
- `public/js/app.js` — Folia style list / selection and MV controls
- `public/vendor/folia/*-entry.js` — entry wrappers used by the bridge
- `public/vendor/folia/assets/` — extracted Folia Vite build assets

## Rebuilding Folia

Upstream requires Node.js >= 24.

```bash
git clone https://github.com/chthollyphile/folia-major.git
cd folia-major
git checkout v0.7.29
npm ci
npm run build
```

`npm run build` runs `build:vercel-api` and `vite build` per upstream `package.json`.
The Electron desktop packaging config and release pipeline are in the upstream repository at
the same tag.

## Source availability for each BiliPlayer release

Each BiliPlayer release tag contains:

- the complete BiliPlayer source at that tag;
- this `FOLIA-PROVENANCE.md`;
- the Folia patch under `patches/`;
- the upstream Folia tag/commit above.

Corresponding Folia source:
https://github.com/chthollyphile/folia-major/tree/v0.7.29

## License

- BiliPlayer: AGPL-3.0 (`LICENSE`)
- Folia: AGPL-3.0 (`public/vendor/folia/licenses/`, `public/vendor/folia/NOTICE.txt`)
