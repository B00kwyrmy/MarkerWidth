import { AppRegistry, Image, NativeModules } from 'react-native';
import App from './src/App';
import { name as appName } from './app.json';
import { FileUtils, PluginCommAPI, PluginFileAPI, PluginManager } from 'sn-plugin-lib';

// ─── 1. Register component ────────────────────────────────────────────────────
AppRegistry.registerComponent(appName, () => App);

// Build marker — confirm the running build via `adb logcat | grep MSP_BUILD`.
console.log('MSP_BUILD v1.0.0');

// The native pen type for the marker (see CustomColorPalette / ExportColorPDF).
const MARKER_PEN_TYPE = 11;

// ─── 2. Size menu (TUNABLE) ───────────────────────────────────────────────────
// `label` = what the user sees; `thickness` = the size value recorded for the
// stroke. Native marker thickness ≈ 3800 (from logcat). ExportColorPDF maps this
// thickness to an export pixel width at render time (its own tunable).
export const MARKER_SIZES = [
  { label: '1.0', thickness: 1000 },
  { label: '1.5', thickness: 1500 },
  { label: '2.0', thickness: 2000 },
  { label: '2.5', thickness: 2500 },
  { label: '3.0', thickness: 3000 },
];

// ─── 3. Armed size (STICKY) ───────────────────────────────────────────────────
// Once a size is picked it stays in effect for EVERY marker stroke — across
// colour changes, pen switches, notes — until the user picks a different size (or
// "Native size") in the plugin. No signature anchor, no auto-drop.
//
// PATH B: this plugin NEVER modifies strokes. It only RECORDS each marker's chosen
// size into a per-note sidecar; ExportColorPDF reads that sidecar and renders the
// marker at the recorded size in the PDF/PNG. So: no dropped strokes, no position
// shift, and CustomColorPalette's colours are never disturbed.
let _markerSize = null;

export function getMarkerSize()   { return _markerSize; }
export function clearMarkerSize() { _markerSize = null; }   // "Native size"
export function setMarkerSize(thickness) { _markerSize = thickness; }

// ─── 4. Durable per-note size sidecar ─────────────────────────────────────────
// {export}/.msz/{base}_sizes.json = { byGeom: {geomKey: thickness},
//                                     byIndex: {"page_num": thickness} }
// Mirrors CustomColorPalette's colour sidecar exactly, so ExportColorPDF resolves
// a marker's size with the SAME geom→numInPage fallback it uses for colour (which
// is what makes colour land correctly in landscape — size now rides the same path).
const SizeStorage = NativeModules.SizeStorage;

let _exportDir = null;
async function _getExportDir() {
  if (!_exportDir) {
    const p = await FileUtils.getExportPath();
    _exportDir = (p || '').replace(/\/+$/, '');
  }
  return _exportDir;
}

// Same sanitisation as ExportColorPDF's deriveBaseName — must stay in sync.
function _baseName(notePath) {
  const noExt = notePath.split('/').pop().replace(/\.[^.]+$/, '');
  return noExt.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_+|_+$/g, '') || 'note';
}
async function _sizesPath(base) { return `${await _getExportDir()}/.msz/${base}_sizes.json`; }

// byGeom/byIndex (geom/position → thickness) stay the matching data ExportColorPDF
// reads (unchanged). `strokes` is an ADDITIVE per-stroke record block for tracing +
// pruning; `_idxId` indexes position→id; nextId is the unique-id counter.
let _note = { path: null, base: null, byGeom: {}, byIndex: {}, strokes: {}, _idxId: {}, nextId: 1 };

async function _loadNote(notePath) {
  const base = _baseName(notePath);
  let data = null;
  try {
    const raw = await SizeStorage.readFile(await _sizesPath(base));
    if (raw) data = JSON.parse(raw);
  } catch {}
  const strokes = (data && typeof data.strokes === 'object' && data.strokes) ? data.strokes : {};
  const _idxId = {}; let nextId = 1;
  for (const id of Object.keys(strokes)) {
    const r = strokes[id]; if (r && r.idx) _idxId[r.idx] = id;
    const n = parseInt(String(id).replace(/^k/, ''), 10); if (Number.isFinite(n) && n >= nextId) nextId = n + 1;
  }
  _note = {
    path: notePath, base,
    byGeom:  (data && typeof data.byGeom  === 'object' && data.byGeom)  ? data.byGeom  : {},
    byIndex: (data && typeof data.byIndex === 'object' && data.byIndex) ? data.byIndex : {},
    strokes, _idxId, nextId,
  };
}
// Upsert the per-stroke size record (one per position, keyed by a unique id).
function _putRecord(idxKey, thickness, geom) {
  let id = _note._idxId[idxKey];
  if (!id) { id = 'k' + (_note.nextId++); _note._idxId[idxKey] = id; }
  _note.strokes[id] = { size: thickness, geom: geom || '', idx: idxKey };
}
async function _saveNote() {
  if (!_note.base) return;
  try {
    await SizeStorage.writeFile(
      await _sizesPath(_note.base),
      JSON.stringify({ v: 2, byGeom: _note.byGeom, byIndex: _note.byIndex, strokes: _note.strokes }),
    );
  } catch {}
}
async function _ensureNote(notePath) { if (_note.path !== notePath) await _loadNote(notePath); }

// ─── 5. Durable shape fingerprint ─────────────────────────────────────────────
// MUST be byte-identical to ExportColorPDF's strokeGeomKey (and CustomColorPalette's
// _strokeGeomKey) so ECP can look up this sidecar's byGeom keys. Keep the three in
// sync. Reads sample points async via the accessor; recompute before recycle().
async function _strokeGeomKey(el) {
  const st = el.stroke || {};
  const pc = st.penColor ?? 0, pt = st.penType ?? 0;
  const pts = st.points;
  let n = 0;
  try { n = (pts && pts.size) ? await pts.size() : 0; } catch {}
  if (n <= 0) return `${pc}_${pt}|0`;
  const STEPS = Math.min(9, n);
  const idxs = [];
  for (let k = 0; k < STEPS; k++) idxs.push(Math.round(k * (n - 1) / (STEPS - 1 || 1)));
  const coords = [];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  let last = -1;
  for (const i of idxs) {
    if (i === last) continue; last = i;
    try {
      const p = await pts.get(i);
      if (p) {
        const x = Math.round(p.x), y = Math.round(p.y);
        coords.push(`${x},${y}`);
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
    } catch {}
  }
  return `${pc}_${pt}|${n}|${coords.join(';')}|${minX},${minY},${maxX},${maxY}`;
}

// ─── 6. pen_up → record marker sizes (serialized) ─────────────────────────────
let _chain = Promise.resolve();
function _enqueue(fn) {
  _chain = _chain.then(fn).catch((e) => console.log('MSP error', e && e.message ? e.message : e));
  return _chain;
}

// SYNC-then-async capture: read each marker stroke's fingerprint BEFORE recycle()
// (only when a size is armed — don't read points for nothing). Returns the job or
// null.
async function _capture(elements) {
  const armed  = _markerSize != null;
  const target = _markerSize;
  const strokes = [];   // { num, geom }
  for (const el of elements) {
    if (el.type === 0 && el.stroke && el.numInPage != null && el.stroke.penType === MARKER_PEN_TYPE) {
      if (armed) {
        let geom = '';
        try { geom = await _strokeGeomKey(el); } catch {}
        strokes.push({ num: el.numInPage, geom });
      }
    }
    el.recycle?.();
  }
  if (!armed || strokes.length === 0) return null;
  return { target, strokes };
}

async function _record({ target, strokes }) {
  const [f, p] = await Promise.all([
    PluginCommAPI.getCurrentFilePath(),
    PluginCommAPI.getCurrentPageNum(),
  ]);
  if (!f.success || !f.result) return;
  const notePath = f.result;
  const page = (p.success && p.result != null) ? p.result : 0;
  await _ensureNote(notePath);

  let wrote = 0;
  for (const s of strokes) {
    const idxKey = `${page}_${s.num}`;
    if (s.geom) _note.byGeom[s.geom] = target;     // durable; survives note editing
    _note.byIndex[idxKey] = target;                // orientation-independent fallback
    _putRecord(idxKey, target, s.geom);            // additive per-stroke size record
    wrote++;
  }
  if (wrote > 0) {
    await _saveNote();
  }
}

// ─── Reconcile: drop size data for strokes that no longer exist ───────────────
// Mirrors CustomColorPalette's reconcile. Runs on MarkerSize ENTRY (note-load +
// "Marker Size" button press), BEFORE new strokes are drawn, so erased slots are
// still empty → orientation-safe "is there a live stroke at this position?" check.
// Keeps the size sidecar from handing a recycled slot a ghost size at export.
let _reconcileBusy = false;
async function _reconcileSidecar(notePath) {
  if (_reconcileBusy) return;
  _reconcileBusy = true;
  try {
    await _ensureNote(notePath);
    if (!_note.base) return;
    const totalResp = await PluginFileAPI.getNoteTotalPageNum(notePath);
    const total = (totalResp && totalResp.success && totalResp.result) ? totalResp.result : 0;
    if (!total) return;
    // Live POSITIONS only — cheap, no stroke-point reads. byGeom left alone (inert).
    const liveIdx = new Set();
    for (let p = 0; p < total; p++) {
      const r = await PluginFileAPI.getElements(p, notePath);
      const els = (r && r.success && Array.isArray(r.result)) ? r.result : [];
      for (const el of els) {
        if (el.type === 0 && el.stroke && el.numInPage != null) liveIdx.add(`${p}_${el.numInPage}`);
        el.recycle?.();
      }
    }
    let pIdx = 0, pRec = 0;
    for (const k of Object.keys(_note.byIndex)) if (!liveIdx.has(k))  { delete _note.byIndex[k]; pIdx++; }
    for (const id of Object.keys(_note.strokes)) {
      const rec = _note.strokes[id];
      if (!rec || !liveIdx.has(rec.idx)) { delete _note.strokes[id]; if (rec) delete _note._idxId[rec.idx]; pRec++; }
    }
    if (pIdx || pRec) await _saveNote();
  } catch {} finally { _reconcileBusy = false; }
}

// ─── 7. Init ──────────────────────────────────────────────────────────────────
PluginManager.init().then(() => {
  PluginManager.registerEventListener('event_pen_up', 1, {
    onMsg: (elements) => {
      if (!elements?.length) return;
      _capture(elements).then((job) => { if (job) _enqueue(() => _record(job)); }).catch(() => {});
    },
  });
  // Reconcile the size sidecar on entry: drop sizes for strokes erased since last time.
  PluginManager.registerButtonListener({
    onButtonPress: () => {
      PluginCommAPI.getCurrentFilePath()
        .then((r) => { if (r.success && r.result) _reconcileSidecar(r.result).catch(() => {}); })
        .catch(() => {});
    },
  });
  (async () => {
    const r = await PluginCommAPI.getCurrentFilePath();
    if (r.success && r.result) {
      await _loadNote(r.result);
      _reconcileSidecar(r.result).catch(() => {});   // clean stale sizes on entry
    }
  })().catch(() => {});
}).catch(() => {});

// ─── 8. Button: the size picker ───────────────────────────────────────────────
PluginManager.registerButton(1, ['NOTE', 'DOC'], {
  id: 10, name: 'Marker Size',
  icon: Image.resolveAssetSource(require('./assets/icon.png')).uri,
  showType: 1,
});
