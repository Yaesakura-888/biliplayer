# Folia createRoot patch

Target file (Folia 0.7.29 build):

`public/vendor/folia/assets/noLyricLines-Dn3DI4dd.js`

Only one insertion is made:

```text
before: ...new Wh(t)},e.hydrateRoot=function...
after:  ...new Wh(t)},globalThis.__FoliaCreateRoot=e.createRoot,e.hydrateRoot=function...
```

Inserted text:

```js
globalThis.__FoliaCreateRoot=e.createRoot,
```

Purpose: expose the bundled ReactDOM `createRoot` so BiliPlayer's
`public/js/folia-bridge.js` can mount Folia's React visualizers.

Date: 2026-11-19

Reproduce:

```bash
node patches/apply-folia-createroot.mjs public/vendor/folia/assets/noLyricLines-Dn3DI4dd.js
```

The script is idempotent: if `globalThis.__FoliaCreateRoot` already exists, it exits without
changing the file.
