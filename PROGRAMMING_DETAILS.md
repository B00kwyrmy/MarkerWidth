# MarkerSize — Programming Details

Technical reference: file layout, what each piece of code does, the SDK calls used, and the build.

---

## Project layout
```
MarkerSize/
├── index.js                         ← plugin entry: state, pen_up recording, sidecar I/O, button
├── src/App.tsx                      ← the full-screen size-picker UI
├── app.json                         ← { name: "MarkerSize", displayName: "Marker Size" }
├── PluginConfig.json                ← pluginKey "MarkerSize", pluginID, version, reactPackages
├── buildPlugin.sh                   ← bundles JS + builds native APK → MarkerSize.snplg
├── assets/icon.png                  ← marker icon (both not applicable — single button)
└── android/app/
    ├── src/main/java/com/markersize/
    │   ├── MainApplication.kt        ← registers SizeStoragePackage
    │   ├── MainActivity.kt           ← getMainComponentName() = "MarkerSize"
    │   ├── SizeStorageModule.kt       ← native readFile/writeFile (getName "SizeStorage")
    │   └── SizeStoragePackage.kt      ← ReactPackage wrapping SizeStorageModule
    ├── build.gradle                  ← R8 minify on debug + keep-rules
    └── proguard-rules.pro            ← keep com.markersize.** / com.ratta.** / RN modules
```

---

## `index.js` — what each part does

### Imports / constants
- `NativeModules.SizeStorage` — the native file read/write module (the SDK has no generic text write).
- `FileUtils.getExportPath()` — resolves the `{EXPORT}` directory.
- `MARKER_PEN_TYPE = 11` — the marker pen type.
- `MARKER_SIZES` — exported array `[{label, thickness}]` consumed by the UI. `thickness ≈ label × 1000`.

### Armed-size state (sticky)
- `let _markerSize` — the currently armed thickness, or `null` (= native / no override).
- `getMarkerSize()` / `setMarkerSize(thickness)` / `clearMarkerSize()` — read / arm / clear. Exported for `App.tsx`.
- No signature anchor, no auto-drop: the value persists until the UI changes it.

### Sidecar I/O (per-note size map)
- `_getExportDir()` — caches `FileUtils.getExportPath()`.
- `_baseName(notePath)` — sanitised filename; **must equal ExportColorPDF's `deriveBaseName`**.
- `_sizesPath(base)` → `{EXPORT}/.msz/{base}_sizes.json`.
- `_note = { path, base, byGeom, byIndex }` — the in-memory map for the current note.
- `_loadNote(notePath)` — reads the sidecar via `SizeStorage.readFile`, parses `{byGeom, byIndex}`.
- `_saveNote()` — writes `{byGeom, byIndex}` via `SizeStorage.writeFile`.
- `_ensureNote(notePath)` — reloads when the note changes.

### Geometry fingerprint
- `_strokeGeomKey(el)` — async. Reads stroke sample points (`stroke.points`, an `ElementDataAccessor`) and builds:
  `"{penColor}_{penType}|{n}|{≤9 evenly-spaced sample points}|{bbox of those points}"`.
  Uses up to 9 points with a dedup (`last`) so two short strokes can't collide.
  **Byte-identical to ECP `strokeGeomKey` and CCP `_strokeGeomKey`.** Read async — only done for marker strokes that will be recorded.

### Recording pipeline (pen_up)
- Listener: `PluginManager.registerEventListener('event_pen_up', 1, { onMsg })`.
- `_capture(elements)` — **synchronous-ish, runs in the pen_up callback**. For each MARKER stroke, *if a size is armed*, computes its geom key **before** `el.recycle()` (the native point cache is freed after the callback). Returns `{ target, strokes:[{num, geom}] }` or `null`.
- `_enqueue(fn)` — a single promise chain (`_chain`) so records run **one at a time** (avoids races on the sidecar/state).
- `_record(job)` — resolves note path (`PluginCommAPI.getCurrentFilePath`) + page (`getCurrentPageNum`), `_ensureNote`, writes `byGeom[geom]=thickness` + `byIndex["page_num"]=thickness`, then `_saveNote()`.

### Init
- `PluginManager.init().then(...)` — registers the pen_up listener immediately, then loads the current note's sidecar.

### Button
- `PluginManager.registerButton(1, ['NOTE','DOC'], { id:10, name:'Marker Size', showType:1 })` — sidebar button that opens `App.tsx`.

---

## `src/App.tsx` — the UI
- Pure size picker. Imports `MARKER_SIZES, getMarkerSize, setMarkerSize, clearMarkerSize` from `index.js`.
- `pickSize(thickness,label)` → `setMarkerSize`; `pickNative()` → `clearMarkerSize`.
- Each size row shows a preview bar whose height ∝ the label (illustrative).
- `onClose()` re-commits the shown selection then `PluginManager.closePluginView()`.
- No "Apply/Redraw" logic — the plugin only records; ExportColorPDF renders.

---

## Native module (`SizeStorageModule.kt`)
- `getName() = "SizeStorage"` (so JS sees `NativeModules.SizeStorage`).
- `@ReactMethod writeFile(path, content, promise)` — `File(path).parentFile.mkdirs()` then `writeText`.
- `@ReactMethod readFile(path, promise)` — returns text or `""` if missing.
- Wrapped by `SizeStoragePackage` (a `ReactPackage`), registered in `MainApplication.getPackages()`.
- Exists only because `sn-plugin-lib`'s `FileUtils` has no generic text write.

---

## SDK calls used
| Call | Why |
|---|---|
| `PluginManager.init()` | start the SDK |
| `PluginManager.registerEventListener('event_pen_up', 1, …)` | catch finished strokes |
| `PluginManager.registerButton(1, …)` | the "Marker Size" sidebar button |
| `PluginCommAPI.getCurrentFilePath()` / `getCurrentPageNum()` | which note/page a stroke belongs to |
| `el.stroke.points` (`ElementDataAccessor.size()/get()`) | sample points for the geom key |
| `el.recycle()` | free native element memory |
| `FileUtils.getExportPath()` | locate `{EXPORT}` |
| `NativeModules.SizeStorage.readFile/writeFile` | sidecar persistence |

> Note: `event_pen_up` listeners are armed by the PluginHost as soon as the user enters a NOTE/DOC — the plugin does **not** need to be open for recording to work.

---

## Build & packaging
- `buildPlugin.sh` → bundles `index.js` (Metro) + builds the debug native APK → repackages as `MarkerSize.snplg`.
- **R8 minification is ON** (`minifyEnabled true` + `shrinkResources true` on the *debug* build type), cutting the `.snplg` from ~7 MB to ~3 MB.
- `proguard-rules.pro` keeps:
  - `com.markersize.**` — the PluginHost loads `SizeStoragePackage` by fully-qualified name from `PluginConfig.json`'s `reactPackages`; R8 must not rename/strip it.
  - `com.ratta.**` — the Supernote SDK.
  - `@ReactMethod` members + `@ReactModule` classes.
- The native `.so` libraries are stripped at package time (the PluginHost provides the RN runtime).

---

## Key invariants (don't break)
1. `_strokeGeomKey` ≡ ECP `strokeGeomKey` ≡ CCP `_strokeGeomKey` (byte-for-byte).
2. `_baseName` ≡ ECP `deriveBaseName`.
3. Sidecar shape `{byGeom, byIndex}` and path `{EXPORT}/.msz/{base}_sizes.json` are the contract ECP reads.
4. Never call `modifyElements`/mutate strokes.
5. Keep `com.markersize.**` in the proguard keep-rules.
