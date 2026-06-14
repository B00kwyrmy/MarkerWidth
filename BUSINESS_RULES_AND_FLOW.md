# MarkerSize — Business Rules & Process Flow

## Purpose
MarkerSize lets the user draw the Supernote **marker** pen at a **smaller (or native) width**. The chosen width is applied **in the export** (PDF/PNG produced by ExportColorPDF), not by changing the strokes on the device. On the grayscale e‑ink screen the marker still looks native‑width; the size appears when the document is exported.

It is one of three cooperating plugins:
- **MarkerSize** — records each marker's *size*.
- **CustomColorPalette (CCP)** — records each stroke's *colour*.
- **ExportColorPDF (ECP)** — reads both sidecars and renders the final coloured + sized export.

---

## Business Rules

1. **Markers only.** Only marker strokes (`penType == 11`) are recorded. All other pen types are ignored.
2. **No stroke mutation — ever.** The plugin never calls `modifyElements` / changes the note. It only writes a sidecar file. (This is deliberate: mutating committed strokes shifted them and broke CCP's colour matching. See project history.)
3. **Sticky size.** Once a size is picked it stays in effect for **every** marker — across colour changes, pen switches, and notes — until the user picks a different size or **"Native size"** in the plugin. There is no auto‑drop on pen/colour change.
4. **"Native size" = no record.** Picking "Native size" clears the armed size; subsequent markers are not recorded and therefore export at full native width.
5. **Per‑stroke recording, two keys.** Each recorded marker is stored under:
   - a **geometry fingerprint** (`byGeom`) — durable across note editing (insert/erase of *other* strokes), and
   - a **position key** (`byIndex` = `"page_numInPage"`) — orientation‑independent fallback.
   This mirrors CCP exactly, so ECP resolves size with the same geom→position logic it uses for colour (which is what makes both survive a landscape→portrait export).
6. **Geometry key must match ECP byte‑for‑byte.** `_strokeGeomKey` is identical to ExportColorPDF's `strokeGeomKey` and CCP's `_strokeGeomKey`. Changing one requires changing all three.
7. **Sidecar is durable and external.** Sizes are written to `{EXPORT}/.msz/{base}_sizes.json`, in shared storage (not the plugin's private dir), so they survive reinstalls, host restarts, and device sleep.
8. **Orthogonal to colour.** Size (MarkerSize) and colour (CCP) are independent. A marker can be both recoloured and resized; neither plugin disturbs the other.
9. **Sizes are tunable labels.** The menu values (`1.0 / 1.5 / 2.0 / 2.5 / 3.0`) map to internal `thickness` values (× 1000). Native marker thickness ≈ 3800. ExportColorPDF maps thickness → export pixel width at render time.
10. **Stale sizes are pruned on entry ("reconcile" / dead‑wood clearing).** Mirrors CCP exactly: when a note is opened — and when the **Marker Size** button is pressed — MarkerSize drops any `byIndex` size entry whose marker stroke no longer exists (sizes orphaned by **erased** markers). It runs *before* new ink is drawn, while the erased slot is still empty, so a new marker that reuses an erased one's position can't inherit a ghost size at export. **Orientation‑safe** (a merely‑rotated stroke is still live and is kept); `byGeom` is left untouched. Without this, ECP could hand a recycled position a leftover size — the size‑sidecar twin of CCP's "rainbow word."

---

## Data Written
`{EXPORT}/.msz/{base}_sizes.json`
```json
{
  "byGeom":  { "<geomKey>": <thickness>, ... },
  "byIndex": { "<page>_<numInPage>": <thickness>, ... }
}
```
- `base` is the note/doc filename, sanitised (must match ECP's `deriveBaseName`).
- `thickness` is the recorded size value (e.g. 1000 for size 1.0). Native marker is never recorded.

---

## Process Flow

### A. Pick a size
```
User taps "Marker Size" button
        │
        ▼
Full-screen picker (App.tsx): 1.0 / 1.5 / 2.0 / 2.5 / 3.0 / Native size
        │
        ▼
setMarkerSize(thickness)   ← arms the sticky size (in memory)
   (or clearMarkerSize() for "Native size")
        │
        ▼
User closes the panel and writes
```

### B. Write markers (recording)
```
Pen lifts (event_pen_up)  ──►  _capture(elements)   [synchronous]
        │                         • for each MARKER stroke, while a size is armed:
        │                           compute the geometry fingerprint (before recycle)
        ▼
_enqueue(() => _record(job))  [serialized, one at a time]
        │
        ▼
_record(job):
        • resolve current note path + page
        • _ensureNote(notePath)   ← load that note's size sidecar
        • for each marker stroke:
              byGeom[geomKey]          = thickness
              byIndex["page_num"]      = thickness
        • _saveNote()  ← write {EXPORT}/.msz/{base}_sizes.json
```
- If no size is armed (Native), `_capture` returns nothing → nothing recorded.
- Non‑marker strokes are ignored.

### C. Export (handled by ExportColorPDF)
```
User runs ExportColorPDF
        │
        ▼
ECP reads {EXPORT}/.msz/{base}_sizes.json
        │
        ▼
For each marker stroke, ECP resolves its recorded size (geom → byIndex)
and draws the marker at that width — MarkerSize itself does nothing here.
```

### D. Reconcile (dead‑wood clearing) — on note entry
```
Note opens / "Marker Size" button  ──►  _reconcileSidecar(notePath)
        • list the live stroke positions across every page
        • drop byIndex size entries (and records) whose position
          has no live stroke  ← sizes left by ERASED markers
        • byGeom left untouched; runs BEFORE new ink, so a reused
          position can't inherit a ghost size at export
        • save the pruned sidecar (only if something was removed)
```

---

## What MarkerSize does **not** do
- It does not change anything on the device screen (the marker looks native‑width while writing).
- It does not modify, delete, or re‑order strokes.
- It does not touch CustomColorPalette's data.
- It does not render the export (ExportColorPDF does).

## Buttons
- **"Marker Size"** (sidebar, NOTE + DOC) — opens the size picker. This is the only button (the earlier "Redraw to Size" button was removed when the plugin moved to the record‑only / export‑render model).
