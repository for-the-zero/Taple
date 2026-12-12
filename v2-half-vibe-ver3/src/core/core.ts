import {
    applyOps as modelApplyOps, cloneDoc, getRef, isolate, insertCol, insertRow, mergeSel,
    moveRegions, normalize, removeCol, removeRow, selIds, setRefId, slotsOfSel, splitIds, uid, validateImportDoc,
    type Op,
} from './model';
import { computeLayout, drawLayout, type Layout } from './render';
import {
    cpsLen, formatRange, hitIndex, insertText, plainOf, setMeasurer, styleAt,
} from './text';
import type {
    Corner, ID, Measurer, Mode, Rect, Ref, RichTextRun, RunStyle, Sel, Side, TableDoc, Zone,
} from './types';

export type { Layout };
export type CoreEvent = 'change' | 'select' | 'edit' | 'hover' | 'error' | 'view' | 'formatGlobal' | 'saveRequest';
export type { Op };

export interface HitResult { ref: Ref; edge?: { kind: 'col' | 'row'; idx: number }; }

export interface CreateOptions {
    mode?: Mode;
    doc: TableDoc;
    measurer?: Measurer;
    onError?: (e: Error) => void;
}

export interface TableCore {
    mode(): Mode;
    setMode(m: Mode): void;
    doc(): TableDoc;
    layout(): Layout;
    subscribe(fn: (doc: TableDoc) => void): () => void;
    on(ev: CoreEvent, fn: (payload: never) => void): () => void;
    transact(label: string, fn: (doc: TableDoc) => void): boolean;
    undo(): void;
    redo(): void;
    canUndo(): boolean;
    canRedo(): boolean;
    setDoc(doc: TableDoc, label?: string): void;
    selection(): Sel | null;
    setSelection(sel: Sel | null): void;
    editing(): Ref | null;
    editRange(): [number, number];
    beginEdit(ref: Ref, caret?: number): boolean;
    commitEdit(): void;
    cancelEdit(): void;
    applyEditRuns(runs: RichTextRun[]): void;
    registerEditSync(fn: (() => void) | null): void;
    applyOps(ops: Op[]): boolean;
    mergeSelection(): boolean;
    splitSelection(): boolean;
    isolateAt(r: number, c: number): boolean;
    insertRowAt(at: number): boolean;
    insertColAt(at: number): boolean;
    deleteRowAt(r: number): boolean;
    deleteColAt(c: number): boolean;
    clearCells(ids: ID[]): boolean;
    hitTest(clientX: number, clientY: number): HitResult | null;
    mount(el: HTMLElement): () => void;
    dispose(): void;
    view(): { x: number; y: number; zoom: number };
    setZoom(z: number, anchorClient?: { x: number; y: number }): void;
    zoomBy(f: number): void;
    resetView(): void;
    fitView(): void;
    drawStatic(doc?: TableDoc, scale?: number): HTMLCanvasElement;
}

const MODE_RANK: Record<Mode, number> = { render: 0, reactive: 1, editable: 2, draggable: 3 };
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export function describeRef(ref: Ref, doc?: TableDoc): string {
    const z = ref.zone;
    if (z === 'body') return `正文 (${ref.r},${ref.c})`;
    if (z === 'corner') return `角落 ${ref.corner ?? ''} (${ref.r},${ref.c})`;
    if (z === 'top' || z === 'bottom') return `${z === 'top' ? '上' : '下'}表头·轨道${ref.track} (${ref.c})`;
    return `${z === 'left' ? '左' : '右'}表头·轨道${ref.track} (${ref.r})`;
}

export function createTable(opts: CreateOptions): TableCore {
    if (opts.measurer) setMeasurer(opts.measurer);
    let doc: TableDoc = normalize(cloneDoc(opts.doc));
    let mode: Mode = opts.mode ?? 'editable';
    let version = 0;
    let cached: Layout | null = null;
    let cachedVer = -1;
    const past: TableDoc[] = [];
    const future: TableDoc[] = [];
    let lastLabel = '';
    let lastTime = 0;
    let sel: Sel | null = null;
    let editRef: Ref | null = null;
    let editSnap: TableDoc | null = null;
    let editRng: [number, number] = [0, 0];
    let hover: Ref | null = null;

    const listeners = new Map<CoreEvent, Set<(p: never) => void>>();
    const emit = (ev: CoreEvent, payload?: unknown) => {
        listeners.get(ev)?.forEach(fn => { try { (fn as (p: unknown) => void)(payload); } catch { /* listener errors isolated */ } });
    };
    const emitError = (e: unknown) => {
        const err = e instanceof Error ? e : new Error(String(e));
        if (opts.onError) { try { opts.onError(err); } catch { /* ignore */ } }
        emit('error', err);
    };

    /* ---------- mount state ---------- */
    interface MountState {
        host: HTMLElement;
        canvas: HTMLCanvasElement;
        ctx: CanvasRenderingContext2D;
        ro: ResizeObserver | null;
        raf: number;
        dirty: boolean;
        cleanups: Array<() => void>;
        pointers: Map<number, { x: number; y: number }>;
        pinch: { dist: number; cx: number; cy: number } | null;
        drag: DragState | null;
        spacePan: boolean;
        lastTap: { t: number; x: number; y: number };
        longPress: number | null;
    }
    type DragState =
        | { kind: 'pan'; sx: number; sy: number; vx: number; vy: number; moved: boolean }
        | { kind: 'box'; sx: number; sy: number; sdx: number; sdy: number; moved: boolean; startRef: Ref | null; anchor?: Sel | null }
        | { kind: 'brush'; sx: number; sy: number; moved: boolean; startRef: Ref; visited: Set<string>; lastR: number; lastC: number }
        | { kind: 'move'; sx: number; sy: number; ref: Ref; moved: boolean; longPress?: boolean; selAtStart?: Sel | null }
        | { kind: 'resize'; edgeKind: 'col' | 'row'; idx: number; start: number; snap: TableDoc; moved: boolean; sx: number; sy: number };
    let M: MountState | null = null;
    const viewState = { x: 0, y: 0, zoom: 1 };

    const layout = (): Layout => {
        if (!cached || cachedVer !== version) {
            cached = computeLayout(doc);
            cachedVer = version;
        }
        return cached;
    };
    const changed = () => {
        version++;
        emit('change', doc);
        scheduleDraw();
    };

    function pushHistory(label: string, force = false): void {
        const now = Date.now();
        const coalesce = !force && label && label === lastLabel && now - lastTime < 900;
        if (!coalesce) {
            past.push(cloneDoc(doc));
            if (past.length > 80) past.shift();
        }
        future.length = 0;
        lastLabel = label;
        lastTime = now;
    }

    function transact(label: string, fn: (d: TableDoc) => void): boolean {
        const snap = cloneDoc(doc);
        const savedPastLen = past.length;
        const savedFuture = future.slice();
        const savedLabel = lastLabel, savedTime = lastTime;
        pushHistory(label);
        try {
            fn(doc);
            normalize(doc);
        } catch (e) {
            doc = snap;
            // Roll back history side effects too: a failed op must not eat the redo stack or add a phantom undo step.
            past.length = savedPastLen;
            future.splice(0, future.length, ...savedFuture);
            lastLabel = savedLabel;
            lastTime = savedTime;
            emitError(e);
            changed();
            return false;
        }
        changed();
        return true;
    }

    function endEditSilently(restoreSnap: boolean): void {
        if (restoreSnap && editSnap) {
            // Cancel restores ONLY the edited cell's runs: toolbar transacts made during
            // the edit session (align etc. on the live doc, incl. this cell's style)
            // must survive a cancel — the popup only ever edits runs.
            const eid = editRef?.id;
            if (eid) {
                const src = editSnap.cells[eid];
                if (src) doc.cells[eid] = { runs: src.runs.map(r => ({ text: r.text, style: r.style ? { ...r.style } : undefined })), style: doc.cells[eid]?.style };
                else delete doc.cells[eid];
            } else {
                doc = editSnap;
            }
            version++;
            emit('change', doc);
        }
        editRef = null;
        editSnap = null;
        editRng = [0, 0];
        emit('edit', null);
        scheduleDraw();
    }

    /* ---------- selection helpers ---------- */
    const selFromRef = (ref: Ref): Sel => {
        if (ref.zone === 'body') return { zone: 'body', track: -1, a: [ref.r, ref.c], b: [ref.r, ref.c], extra: [] };
        if (ref.zone === 'top' || ref.zone === 'bottom') return { zone: ref.zone, track: ref.track, a: [ref.track, ref.c], b: [ref.track, ref.c], extra: [] };
        if (ref.zone === 'left' || ref.zone === 'right') return { zone: ref.zone, track: ref.track, a: [ref.r, ref.track], b: [ref.r, ref.track], extra: [] };
        return { zone: 'corner', track: -1, corner: ref.corner, a: [ref.r, ref.c], b: [ref.r, ref.c], extra: [] };
    };

    /** For continuous adjacent selection: when a box drag starts inside (or right next to)
     *  the current selection, keep the original anchor so the selection grows from it. */
    function captureAnchor(ref: Ref | null): Sel | null {
        if (!ref || !sel) return null;
        const inRange = (v: number, x: number, y: number) => v >= Math.min(x, y) - 1 && v <= Math.max(x, y) + 1;
        if (ref.zone === 'body' && sel.zone === 'body')
            return inRange(ref.r, sel.a[0], sel.b[0]) && inRange(ref.c, sel.a[1], sel.b[1]) ? { ...sel, a: [...sel.a] as [number, number], b: [...sel.b] as [number, number], extra: [...sel.extra] } : null;
        if ((ref.zone === 'top' || ref.zone === 'bottom') && sel.zone === ref.zone && sel.track === ref.track)
            return inRange(ref.c, sel.a[1], sel.b[1]) ? { ...sel, a: [...sel.a] as [number, number], b: [...sel.b] as [number, number], extra: [...sel.extra] } : null;
        if ((ref.zone === 'left' || ref.zone === 'right') && sel.zone === ref.zone && sel.track === ref.track)
            return inRange(ref.r, sel.a[0], sel.b[0]) ? { ...sel, a: [...sel.a] as [number, number], b: [...sel.b] as [number, number], extra: [...sel.extra] } : null;
        return null;
    }

    /** Brush visited-key for a ref: slot coords for body/corner, axis position for headers. */
    const brushKey = (ref: Ref): string =>
        ref.zone === 'top' || ref.zone === 'bottom' ? String(ref.c)
        : ref.zone === 'left' || ref.zone === 'right' ? String(ref.r)
        : ref.r + ',' + ref.c;

    function setSelection(s: Sel | null): void {
        sel = s;
        emit('select', sel);
        scheduleDraw();
    }

    function anchorRef(): Ref | null {
        if (!sel) return null;
        if (sel.zone === 'body') return getRef(doc, 'body', -1, sel.a[0], sel.a[1]);
        if (sel.zone === 'top' || sel.zone === 'bottom') return getRef(doc, sel.zone, sel.track, sel.track, sel.a[1]);
        if (sel.zone === 'left' || sel.zone === 'right') return getRef(doc, sel.zone, sel.track, sel.a[0], sel.track);
        return getRef(doc, 'corner', -1, sel.a[0], sel.a[1], sel.corner);
    }

    /* ---------- editing ---------- */
    function resolveEditCell(ref: Ref): Ref | null {
        const fresh = getRef(doc, ref.zone, ref.track, ref.r, ref.c, ref.corner);
        if (fresh.id && Object.prototype.hasOwnProperty.call(doc.cells, fresh.id)) return fresh;
        if (fresh.zone === 'body') return null; // body slots always have cells normally
        // header/corner empty slot: create a cell for it
        const id = uid();
        doc.cells[id] = { runs: [] };
        setRefId(doc, fresh, id);
        return getRef(doc, fresh.zone, fresh.track, fresh.r, fresh.c, fresh.corner);
    }

    function beginEdit(ref: Ref, caretPos?: number): boolean {
        if (MODE_RANK[mode] < 2) return false;
        if (editRef) commitEdit();
        // History is pushed at commitEdit only when the text actually changed:
        // pushing here destroyed the redo stack on a mere peek-and-cancel.
        // Snapshot AFTER resolving: a cell minted for an empty header slot is part
        // of the snapshot, so confirming it untouched burns no phantom undo step.
        const resolved = resolveEditCell(ref);
        if (!resolved?.id) return false;
        editSnap = cloneDoc(doc);
        editRef = resolved;
        const plain = plainOf(doc.cells[resolved.id]!.runs);
        const len = cpsLen(plain);
        const at = caretPos !== undefined ? clamp(caretPos, 0, len) : len;
        editRng = [at, at];
        emit('edit', { ref: editRef, range: editRng });
        changed();
        return true;
    }

    let editSyncFn: (() => void) | null = null;
    function syncEditFromHost(): void {
        if (!editRef || !editSyncFn) return;
        try { editSyncFn(); } catch { /* host sync is best-effort */ }
    }

    function commitEdit(): void {
        if (!editRef) return;
        // The host popup owns the in-progress text; pull it in first so mode switches,
        // double-clicks on another cell, F2 re-entry and undo never silently drop typing.
        syncEditFromHost();
        if (editSnap && JSON.stringify(doc) !== JSON.stringify(editSnap)) {
            past.push(editSnap);
            if (past.length > 80) past.shift();
            future.length = 0;
            lastLabel = '';
            lastTime = Date.now();
            // applyEditRuns emitted 'change' BEFORE this push; emit again so hosts
            // refreshing undo/redo availability on 'change' don't show stale buttons.
            version++;
            emit('change', doc);
        }
        endEditSilently(false);
    }

    function cancelEdit(): void {
        if (!editRef) return;
        endEditSilently(true);
    }

    function utf16At(s: string, cpIndex: number): number {
        const chars = [...s];
        return chars.slice(0, cpIndex).join('').length;
    }
    function cpAt(s: string, utf16Index: number): number {
        return [...s.slice(0, utf16Index)].length;
    }

    /** Popup editor (App-owned DOM) pushes its parsed runs here; commitEdit owns history. */
    function applyEditRuns(runs: RichTextRun[]): void {
        if (!editRef?.id) return;
        const cell = doc.cells[editRef.id];
        if (!cell) return;
        cell.runs = runs.map(r => ({ text: r.text, style: r.style ? { ...r.style } : undefined }));
        const len = cpsLen(plainOf(cell.runs));
        editRng = [clamp(editRng[0], 0, len), clamp(editRng[1], 0, len)];
        version++;
        emit('change', doc);
        emit('edit', { ref: editRef, range: editRng });
        scheduleDraw();
    }






    /* ---------- drawing ---------- */
    function scheduleDraw(): void {
        if (!M || M.raf) return;
        M.raf = requestAnimationFrame(() => {
            if (!M) return;
            M.raf = 0;
            draw();
            // ongoing drag keeps the loop alive (edit panel caret is native DOM)
            if (M.drag) scheduleDraw();
        });
    }

    function draw(): void {
        if (!M) return;
        const { canvas, ctx, host } = M;
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const w = host.clientWidth, h = host.clientHeight;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = '#ece7db'; // neutral host around the doc rect (bg fills only the table area)
        ctx.fillRect(0, 0, w, h);
        const L = layout();
        const z = viewState.zoom;
        const squeeze = viewState;
        // ghost for move-drag
        let ghostRects: Rect[] | undefined;
        if (M.drag?.kind === 'move' && M.drag.moved) {
            const mv = M.drag;
            const last = Array.from(M.pointers.values()).pop();
            if (last && mv.ref.id) {
                const dx = (last.x - mv.sx) / z, dy = (last.y - mv.sy) / z;
                ghostRects = [];
                const ghostIds = mv.selAtStart ? new Set(selIds(doc, mv.selAtStart)) : null;
                for (const c of L.cells) if (ghostIds ? ghostIds.has(c.id) : c.id === mv.ref.id)
                    for (const r of c.rects) ghostRects.push({ x: r.x + dx, y: r.y + dy, w: r.w, h: r.h });
            }
        }
        ctx.setTransform(dpr * z, 0, 0, dpr * z, dpr * squeeze.x, dpr * squeeze.y);
        const selSet = MODE_RANK[mode] >= 1 && sel ? new Set(selIds(doc, sel)) : undefined;
        drawLayout(ctx, L, {
            selected: selSet,
            hoverId: MODE_RANK[mode] >= 1 ? hover?.id ?? null : null,
            ghostRects,
            skipCellId: editRef?.id ?? null,
        });
    }

    /* ---------- hit test ---------- */
    function docPoint(clientX: number, clientY: number): { x: number; y: number } {
        if (M) {
            const rect = M.canvas.getBoundingClientRect();
            return {
                x: (clientX - rect.left - viewState.x) / viewState.zoom,
                y: (clientY - rect.top - viewState.y) / viewState.zoom,
            };
        }
        return { x: clientX, y: clientY };
    }

    function hitTest(clientX: number, clientY: number): HitResult | null {
        const L = layout();
        const { x, y } = docPoint(clientX, clientY);
        const st = doc.style;
        const hb = st.headerBreadth;
        const inBodyX = x >= L.bx && x < L.bx + L.bodyW;
        const inBodyY = y >= L.by && y < L.by + L.bodyH;
        // edge resize (body internal boundaries only)
        if (MODE_RANK[mode] >= 2 && inBodyX && inBodyY) {
            const th = Math.max(3, 5 / viewState.zoom);
            for (let c = 1; c < doc.cols; c++) {
                if (Math.abs(x - L.X[c]!) <= th)
                    return { ref: getRef(doc, 'body', -1, rowAt(L, y), c - 1), edge: { kind: 'col', idx: c } };
            }
            for (let r = 1; r < doc.rows; r++) {
                if (Math.abs(y - L.Y[r]!) <= th)
                    return { ref: getRef(doc, 'body', -1, r - 1, colAt(L, x)), edge: { kind: 'row', idx: r } };
            }
        }
        const rowIdx = rowAt(L, y), colIdx = colAt(L, x);
        const leftOn = doc.headers.left.enabled, rightOn = doc.headers.right.enabled;
        const topOn = doc.headers.top.enabled, botOn = doc.headers.bottom.enabled;
        const xSide = leftOn && x >= st.padding && x < st.padding + L.leftW ? 'left'
            : rightOn && x >= L.bx + L.bodyW && x < L.bx + L.bodyW + L.rightW ? 'right' : null;
        const ySide = topOn && y >= st.padding && y < st.padding + L.topH ? 'top'
            : botOn && y >= L.by + L.bodyH && y < L.by + L.bodyH + L.bottomH ? 'bottom' : null;
        if (xSide && ySide) {
            const nOwn = doc.headers[xSide].tracks.length;
            const own = xSide === 'left' ? Math.floor((x - st.padding) / hb)
                : nOwn - 1 - Math.floor((x - (L.bx + L.bodyW)) / hb);
            const nPerp = doc.headers[ySide].tracks.length;
            const perp = ySide === 'top' ? Math.floor((y - st.padding) / hb)
                : nPerp - 1 - Math.floor((y - (L.by + L.bodyH)) / hb);
            const corner: Corner = xSide === 'left' ? (ySide === 'top' ? 'tl' : 'bl') : (ySide === 'top' ? 'tr' : 'br');
            return { ref: getRef(doc, 'corner', -1, clamp(perp, 0, 999), clamp(own, 0, 999), corner) };
        }
        if (ySide === 'top' && inBodyX) {
            const t = clamp(Math.floor((y - st.padding) / hb), 0, doc.headers.top.tracks.length - 1);
            return { ref: getRef(doc, 'top', t, t, colIdx) };
        }
        if (ySide === 'bottom' && inBodyX) {
            const n = doc.headers.bottom.tracks.length;
            const t = n - 1 - clamp(Math.floor((y - (L.by + L.bodyH)) / hb), 0, n - 1);
            return { ref: getRef(doc, 'bottom', t, t, colIdx) };
        }
        if (xSide === 'left' && inBodyY) {
            const t = clamp(Math.floor((x - st.padding) / hb), 0, doc.headers.left.tracks.length - 1);
            return { ref: getRef(doc, 'left', t, rowIdx, t) };
        }
        if (xSide === 'right' && inBodyY) {
            const n = doc.headers.right.tracks.length;
            const t = n - 1 - clamp(Math.floor((x - (L.bx + L.bodyW)) / hb), 0, n - 1);
            return { ref: getRef(doc, 'right', t, rowIdx, t) };
        }
        if (inBodyX && inBodyY) return { ref: getRef(doc, 'body', -1, rowIdx, colIdx) };
        return null;
    }

    function rowAt(L: Layout, y: number): number {
        for (let r = 0; r < doc.rows; r++) if (y >= L.Y[r]! && y < L.Y[r + 1]!) return r;
        return y < (L.Y[0] ?? 0) ? 0 : doc.rows - 1;
    }
    function colAt(L: Layout, x: number): number {
        for (let c = 0; c < doc.cols; c++) if (x >= L.X[c]! && x < L.X[c + 1]!) return c;
        return x < (L.X[0] ?? 0) ? 0 : doc.cols - 1;
    }

    /* ---------- mount ---------- */
    function mount(el: HTMLElement): () => void {
        dispose();
        const host = el;
        if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
        const canvas = document.createElement('canvas');
        canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none;';
        host.appendChild(canvas);
        const ctx = canvas.getContext('2d')!;
        const state: MountState = {
            host, canvas, ctx, ro: null, raf: 0, dirty: true, cleanups: [],
            pointers: new Map(), pinch: null, drag: null, spacePan: false,
            lastTap: { t: 0, x: 0, y: 0 }, longPress: null,
        };
        M = state;
        const on = <K extends keyof HTMLElementEventMap>(target: HTMLElement | Window, type: string, fn: (e: never) => void, opts?: AddEventListenerOptions) => {
            (target as HTMLElement).addEventListener(type, fn as EventListener, opts);
            state.cleanups.push(() => (target as HTMLElement).removeEventListener(type, fn as EventListener, opts));
        };

        const resize = () => {
            const dpr = Math.min(2, window.devicePixelRatio || 1);
            canvas.width = Math.max(1, Math.round(host.clientWidth * dpr));
            canvas.height = Math.max(1, Math.round(host.clientHeight * dpr));
            scheduleDraw();
        };
        if (typeof ResizeObserver !== 'undefined') {
            state.ro = new ResizeObserver(resize);
            state.ro.observe(host);
        }
        resize();

        /* pointer */
        canvas.addEventListener('pointerdown', (ev: PointerEvent) => {
            try { canvas.setPointerCapture(ev.pointerId); } catch { /* pointer capture optional */ }
            state.pointers.set(ev.pointerId, { x: ev.offsetX, y: ev.offsetY });
            if (state.pointers.size === 2) {
                const [p1, p2] = [...state.pointers.values()] as [{ x: number; y: number }, { x: number; y: number }];
                state.pinch = { dist: Math.hypot(p1.x - p2.x, p1.y - p2.y), cx: (p1.x + p2.x) / 2, cy: (p1.y + p2.y) / 2 };
                state.drag = null;
                return;
            }
            const dpt = docPoint(ev.clientX, ev.clientY);
            const screenPt = { x: ev.offsetX, y: ev.offsetY };
            // double-tap (touch)
            if (ev.pointerType !== 'mouse') {
                const now = performance.now();
                if (now - state.lastTap.t < 320 && Math.hypot(screenPt.x - state.lastTap.x, screenPt.y - state.lastTap.y) < 28 && MODE_RANK[mode] >= 2) {
                    const hit = hitTest(ev.clientX, ev.clientY);
                    if (hit?.ref) { beginEdit(hit.ref); state.lastTap.t = 0; return; }
                }
                state.lastTap = { t: now, x: screenPt.x, y: screenPt.y };
            }
            if (mode === 'render' || ev.button === 1 || state.spacePan) {
                state.drag = { kind: 'pan', sx: screenPt.x, sy: screenPt.y, vx: viewState.x, vy: viewState.y, moved: false };
                canvas.style.cursor = 'grabbing';
                return;
            }
            const hit = hitTest(ev.clientX, ev.clientY);
            if (editRef && (!hit?.ref?.id || hit.ref.id !== editRef.id)) commitEdit(); // clicking elsewhere confirms the popup edit first (syncs host text)
            if (!hit?.ref && MODE_RANK[mode] >= 1) setSelection(null); // click empty space: toolbar back to global scope
            if (MODE_RANK[mode] >= 2 && hit?.edge) {
                state.drag = {
                    kind: 'resize',
                    edgeKind: hit.edge.kind, idx: hit.edge.idx,
                    start: hit.edge.kind === 'col' ? dpt.x : dpt.y,
                    snap: cloneDoc(doc), moved: false, sx: screenPt.x, sy: screenPt.y,
                };
                return;
            }
            if (MODE_RANK[mode] >= 2 && ev.altKey && hit && hit.ref.zone === 'body' && ev.pointerType === 'mouse') {
                isolateAt(hit.ref.r, hit.ref.c);
                return;
            }
            // selection on press (capture pre-press selection first: brush-vs-move depends on it)
            const selBefore = sel;
            if (hit?.ref && MODE_RANK[mode] >= 1) {
                const ref = hit.ref;
                if ((ev.ctrlKey || ev.metaKey) && MODE_RANK[mode] >= 1 && ref.zone === 'body' && sel?.zone === 'body') {
                    const key = ref.r + ',' + ref.c;
                    const extra = sel.extra.includes(key) ? sel.extra.filter(k => k !== key) : [...sel.extra, key];
                    setSelection({ ...sel, extra });
                } else if (ev.shiftKey && sel && sel.zone === ref.zone && MODE_RANK[mode] >= 1) {
                    const b: [number, number] = ref.zone === 'body' ? [ref.r, ref.c]
                        : ref.zone === 'top' || ref.zone === 'bottom' ? [ref.track, ref.c]
                        : ref.zone === 'left' || ref.zone === 'right' ? [ref.r, ref.track]
                        : [ref.r, ref.c];
                    setSelection({ ...sel, b });
                } else {
                    // Draggable: grabbing a cell inside an existing multi-selection keeps the group (move drags all).
                    const keepGroup = (mode === 'draggable' || mode === 'reactive') && ref.zone === 'body' && !!sel && sel.zone === 'body' && !!ref.id && selIds(doc, sel).includes(ref.id);
                    if (!keepGroup) setSelection(selFromRef(ref));
                }
            }
            // Drag roles by mode: reactive brushes over cells (drag inside the current
            // selection moves it); draggable moves cells; editable is text-only (no drag).
            if (mode === 'draggable' && hit?.ref?.id && hit.ref.zone === 'body' && !ev.shiftKey) {
                state.drag = { kind: 'move', sx: screenPt.x, sy: screenPt.y, ref: hit.ref, moved: false, selAtStart: selBefore && selBefore.zone === 'body' && hit.ref.id && selIds(doc, selBefore).includes(hit.ref.id) ? selBefore : null };
                if (ev.pointerType !== 'mouse') {
                    state.longPress = window.setTimeout(() => {
                        if (state.drag?.kind === 'move') {
                            (state.drag as Extract<DragState, { kind: 'move' }>).longPress = true;
                            (state.drag as Extract<DragState, { kind: 'move' }>).moved = true;
                            scheduleDraw();
                        }
                    }, 380);
                }
            } else if (mode === 'reactive' && hit?.ref && !ev.shiftKey && !ev.ctrlKey && !ev.metaKey) {
                if (selBefore && selBefore.zone === 'body' && hit.ref.zone === 'body' && hit.ref.id && selIds(doc, selBefore).includes(hit.ref.id))
                    state.drag = { kind: 'move', sx: screenPt.x, sy: screenPt.y, ref: hit.ref, moved: false, selAtStart: selBefore };
                else
                    state.drag = { kind: 'brush', sx: screenPt.x, sy: screenPt.y, moved: false, startRef: hit.ref, visited: new Set([brushKey(hit.ref)]), lastR: hit.ref.r, lastC: hit.ref.c };
            } else if (mode === 'reactive' && !hit?.ref) {
                state.drag = { kind: 'pan', sx: screenPt.x, sy: screenPt.y, vx: viewState.x, vy: viewState.y, moved: false };
            } else if (mode === 'draggable') {
                state.drag = { kind: 'box', sx: screenPt.x, sy: screenPt.y, sdx: dpt.x, sdy: dpt.y, moved: false, startRef: hit?.ref ?? null, anchor: captureAnchor(hit?.ref ?? null) };
            }
        });

        canvas.addEventListener('pointermove', (ev: PointerEvent) => {
            if (state.pointers.has(ev.pointerId)) state.pointers.set(ev.pointerId, { x: ev.offsetX, y: ev.offsetY });
            if (state.pinch && state.pointers.size >= 2) {
                const [p1, p2] = [...state.pointers.values()] as [{ x: number; y: number }, { x: number; y: number }];
                const dist = Math.hypot(p1.x - p2.x, p1.y - p2.y);
                const cx = (p1.x + p2.x) / 2, cy = (p1.y + p2.y) / 2;
                if (state.pinch.dist > 0) {
                    setZoom(viewState.zoom * (dist / state.pinch.dist), { x: cx, y: cy });
                }
                viewState.x += cx - state.pinch.cx;
                viewState.y += cy - state.pinch.cy;
                state.pinch = { dist, cx, cy };
                emit('view', { ...viewState });
                scheduleDraw();
                return;
            }
            const drag = state.drag;
            if (!drag) {
                if (MODE_RANK[mode] >= 1 && ev.pointerType === 'mouse') {
                    const hit = hitTest(ev.clientX, ev.clientY);
                    const href = hit?.ref ?? null;
                    if (JSON.stringify(href) !== JSON.stringify(hover)) {
                        hover = href;
                        emit('hover', hover);
                    }
                    canvas.style.cursor = hit?.edge ? (hit.edge.kind === 'col' ? 'ew-resize' : 'ns-resize')
                        : mode === 'render' ? 'grab' : 'default';
                    scheduleDraw();
                }
                return;
            }
            const dx = ev.offsetX - drag.sx, dy = ev.offsetY - drag.sy;
            if (Math.hypot(dx, dy) > 4) {
                if (state.longPress) { clearTimeout(state.longPress); state.longPress = null; }
                drag.moved = true;
            }
            if (!drag.moved) return;
            if (drag.kind === 'pan') {
                viewState.x = drag.vx + dx;
                viewState.y = drag.vy + dy;
                emit('view', { ...viewState });
                scheduleDraw();
            } else if (drag.kind === 'brush') {
                // Paint selection: every slot the pointer passes over joins the selection
                // (body via extra keys; headers along their axis within the start track).
                const hit2 = hitTest(ev.clientX, ev.clientY);
                const sr = drag.startRef;
                // Excursion through another zone: restart interpolation at re-entry instead of stitching across it.
                if (hit2?.ref && hit2.ref.zone !== sr.zone) { drag.lastR = hit2.ref.r; drag.lastC = hit2.ref.c; }
                if (hit2?.ref && hit2.ref.zone === sr.zone && (sr.zone === 'body' || sr.zone === 'corner' || hit2.ref.track === sr.track)) {
                    let changed = false;
                    if (sr.zone === 'body' || sr.zone === 'corner') {
                        // Interpolate the walk from the last painted slot: coalesced
                        // pointermove events on fast flicks would otherwise leave holes.
                        let cr = drag.lastR, cc = drag.lastC;
                        const tr = hit2.ref.r, tc = hit2.ref.c;
                        while (cr !== tr) { cr += Math.sign(tr - cr); const kk = cr + ',' + cc; if (!drag.visited.has(kk)) { drag.visited.add(kk); changed = true; } }
                        while (cc !== tc) { cc += Math.sign(tc - cc); const kk = cr + ',' + cc; if (!drag.visited.has(kk)) { drag.visited.add(kk); changed = true; } }
                        drag.lastR = tr; drag.lastC = tc;
                    } else {
                        const k = brushKey(hit2.ref);
                        if (!drag.visited.has(k)) { drag.visited.add(k); changed = true; }
                    }
                    if (changed) {
                        if (sr.zone === 'body' || sr.zone === 'corner')
                            setSelection({ zone: sr.zone, track: -1, corner: sr.corner, a: [sr.r, sr.c], b: [sr.r, sr.c], extra: [...drag.visited] });
                        else if (sr.zone === 'top' || sr.zone === 'bottom') {
                            const cols = [...drag.visited].map(Number);
                            setSelection({ zone: sr.zone, track: sr.track, a: [sr.track, Math.min(...cols)], b: [sr.track, Math.max(...cols)], extra: [] });
                        } else {
                            const rows = [...drag.visited].map(Number);
                            setSelection({ zone: sr.zone, track: sr.track, a: [Math.min(...rows), sr.track], b: [Math.max(...rows), sr.track], extra: [] });
                        }
                    }
                }
            } else if (drag.kind === 'box') {
                const dpt = docPoint(ev.clientX, ev.clientY);
                const L = layout();
                const r0 = clamp(rowAt(L, Math.min(drag.sdy, dpt.y)), 0, doc.rows - 1);
                const r1 = clamp(rowAt(L, Math.max(drag.sdy, dpt.y)), 0, doc.rows - 1);
                const c0 = clamp(colAt(L, Math.min(drag.sdx, dpt.x)), 0, doc.cols - 1);
                const c1 = clamp(colAt(L, Math.max(drag.sdx, dpt.x)), 0, doc.cols - 1);
                // Continuous adjacent selection: drag started inside/near the current selection
                // keeps the original anchor and grows the selection from there.
                if (drag.anchor) {
                    const anc = drag.anchor;
                    if (anc.zone === 'body')
                        setSelection({ ...anc, b: [clamp(rowAt(L, dpt.y), 0, doc.rows - 1), clamp(colAt(L, dpt.x), 0, doc.cols - 1)] });
                    else if (anc.zone === 'top' || anc.zone === 'bottom')
                        setSelection({ ...anc, b: [anc.track, clamp(colAt(L, dpt.x), 0, doc.cols - 1)] });
                    else if (anc.zone === 'left' || anc.zone === 'right')
                        setSelection({ ...anc, b: [clamp(rowAt(L, dpt.y), 0, doc.rows - 1), anc.track] });
                    return;
                }
                // Box-select stays in the zone where the drag started (header bands select along their axis).
                const sr = drag.startRef;
                if (sr && (sr.zone === 'top' || sr.zone === 'bottom'))
                    setSelection({ zone: sr.zone, track: sr.track, a: [sr.track, Math.min(sr.c, c0)], b: [sr.track, Math.max(sr.c, c1)], extra: [] });
                else if (sr && (sr.zone === 'left' || sr.zone === 'right'))
                    setSelection({ zone: sr.zone, track: sr.track, a: [Math.min(sr.r, r0), sr.track], b: [Math.max(sr.r, r1), sr.track], extra: [] });
                else
                    setSelection({ zone: 'body', track: -1, a: [r0, c0], b: [r1, c1], extra: [] });
            } else if (drag.kind === 'move') {
                scheduleDraw(); // ghost drawn from pointer pos
            } else if (drag.kind === 'resize') {
                const dpt = docPoint(ev.clientX, ev.clientY);
                const delta = (drag.edgeKind === 'col' ? dpt.x : dpt.y) - drag.start;
                const snap = drag.snap;
                doc = cloneDoc(snap);
                // Only the dragged column/row changes size; the neighbor keeps its size
                // and the rest of the table is pushed (the table grows/shrinks).
                if (drag.edgeKind === 'col') {
                    const i = drag.idx;
                    doc.colWidths[i - 1] = clamp(snap.colWidths[i - 1]! + delta, 24, 800);
                } else {
                    const i = drag.idx;
                    doc.rowHeights[i - 1] = clamp(snap.rowHeights[i - 1]! + delta, 18, 800);
                }
                version++;
                emit('change', doc);
                scheduleDraw();
            }
        });

        const endPointer = (ev: PointerEvent, cancelled = false) => {
            state.pointers.delete(ev.pointerId);
            if (state.pointers.size < 2) state.pinch = null;
            if (state.longPress) { clearTimeout(state.longPress); state.longPress = null; }
            const drag = state.drag;
            state.drag = null;
            canvas.style.cursor = mode === 'render' ? 'grab' : 'default';
            if (!drag) return;
            if (cancelled) {
                // System-cancelled gesture (palm rejection etc.): discard move/resize instead of committing.
                if (drag.kind === 'resize') { doc = cloneDoc(drag.snap); version++; emit('change', doc); scheduleDraw(); }
                return;
            }
            if (drag.kind === 'move' && drag.moved && drag.ref.id && drag.ref.zone === 'body') {
                const dxDoc = (ev.offsetX - drag.sx) / viewState.zoom;
                const dyDoc = (ev.offsetY - drag.sy) / viewState.zoom;
                const L = layout();
                const anchorR = drag.ref.r;
                const anchorC = drag.ref.c;
                const tr = clamp(rowAt(L, (L.Y[anchorR] ?? 0) + dyDoc + (doc.rowHeights[anchorR] ?? 0) / 2), 0, doc.rows - 1);
                const tc = clamp(colAt(L, (L.X[anchorC] ?? 0) + dxDoc + (doc.colWidths[anchorC] ?? 0) / 2), 0, doc.cols - 1);
                const dr = tr - anchorR, dc = tc - anchorC;
                if ((dr !== 0 || dc !== 0) && (MODE_RANK[mode] >= 3 || drag.selAtStart)) {
                    const ids = drag.selAtStart ? selIds(doc, drag.selAtStart) : sel && selIds(doc, sel).length ? selIds(doc, sel) : [drag.ref.id];
                    transact('move', d => moveRegions(d, ids.filter(id => d.cells[id]), dr, dc));
                }
            }
            if (drag.kind === 'resize' && drag.moved && JSON.stringify(doc) !== JSON.stringify(drag.snap)) {
                past.push(drag.snap);
                if (past.length > 80) past.shift();
                future.length = 0;
                lastLabel = 'resize';
                lastTime = Date.now();
                emit('change', doc);
            }
        };
        canvas.addEventListener('pointerup', ev => endPointer(ev, false));
        canvas.addEventListener('pointercancel', ev => endPointer(ev, true));
        canvas.addEventListener('dblclick', (ev: MouseEvent) => {
            if (MODE_RANK[mode] < 2) return;
            const hit = hitTest(ev.clientX, ev.clientY);
            if (hit?.ref) {
                const laid = hit.ref.id ? layout().cells.find(c => c.id === hit.ref.id) : undefined;
                const dpt = docPoint(ev.clientX, ev.clientY);
                beginEdit(hit.ref, laid ? hitIndex(laid.textLayout, dpt.x, dpt.y) : undefined);
            }
        });
        canvas.addEventListener('wheel', (ev: WheelEvent) => {
            ev.preventDefault();
            const unit = ev.deltaMode === 1 ? 16 : ev.deltaMode === 2 ? canvas.clientHeight : 1;
            const dy = ev.deltaY * unit, dx = ev.deltaX * unit;
            if (ev.ctrlKey || ev.metaKey) {
                const f = Math.exp(-dy * 0.0015);
                setZoom(viewState.zoom * f, { x: ev.offsetX, y: ev.offsetY });
            } else if (ev.shiftKey && Math.abs(dy) > Math.abs(dx)) {
                viewState.x -= dy;
                emit('view', { ...viewState });
                scheduleDraw();
            } else {
                viewState.x -= dx;
                viewState.y -= dy;
                emit('view', { ...viewState });
                scheduleDraw();
            }
        }, { passive: false });

        /* keyboard */
        const onKeyDown = (e: KeyboardEvent) => {
            const t = e.target as HTMLElement | null;
            const inField = !!t?.closest?.('input,textarea,select,[contenteditable="true"]');
            if (inField) return; // edit panel (contenteditable) has its own handler
            if (e.key === ' ' && !e.repeat) { state.spacePan = true; }
            if (MODE_RANK[mode] === 0) return;
            const mod = e.ctrlKey || e.metaKey;
            const k = e.key;
            if (mod && !e.altKey) {
                const lk = k.toLowerCase();
                if (lk === 'z' && !e.shiftKey) { e.preventDefault(); undo(); return; }
                if ((lk === 'z' && e.shiftKey) || lk === 'y') { e.preventDefault(); redo(); return; }
                if (editRef) return; // editing handled by textarea / browser
                if (lk === 'm') {
                    e.preventDefault();
                    if (e.shiftKey) splitSelection(); else mergeSelection();
                    return;
                }
                if (lk === 'a') {
                    e.preventDefault();
                    setSelection({ zone: 'body', track: -1, a: [0, 0], b: [doc.rows - 1, doc.cols - 1], extra: [] });
                    return;
                }
                if (lk === 'c' || lk === 'x') {
                    e.preventDefault();
                    copyDocJson();
                    if (lk === 'x' && sel) clearCells(selIds(doc, sel));
                    return;
                }
                if (lk === 'v') {
                    e.preventDefault();
                    void pasteDocJson();
                    return;
                }
                if (lk === 's') { e.preventDefault(); emit('saveRequest', null); return; }
                if (lk === 'b' || lk === 'i' || lk === 'u') {
                    e.preventDefault();
                    const patch: RunStyle = lk === 'b' ? { bold: true } : lk === 'i' ? { italic: true } : { underline: true };
                    if (sel) {
                        const ids = selIds(doc, sel);
                        const cur = ids[0] ? styleAt(doc.cells[ids[0]]?.runs ?? [], 0) : {};
                        const p2: RunStyle = lk === 'b' ? { bold: !(cur.bold ?? false) } : lk === 'i' ? { italic: !(cur.italic ?? false) } : { underline: !(cur.underline ?? false) };
                        void patch;
                        transact('format', d => {
                            for (const id of ids) {
                                const cell = d.cells[id];
                                if (cell && cell.runs.length) cell.runs = formatRange(cell.runs, 0, cpsLen(plainOf(cell.runs)), p2);
                            }
                        });
                    } else {
                        emit('formatGlobal', patch);
                    }
                    return;
                }
                return;
            }
            if (e.altKey) return;
            if (k.startsWith('Arrow')) {
                e.preventDefault();
                nav(k, e.shiftKey, e.ctrlKey || e.metaKey);
                return;
            }
            if (MODE_RANK[mode] < 2) return;
            if (k === 'Escape') { if (editRef) cancelEdit(); else setSelection(null); return; }
            if ((k === 'Enter' || k === 'F2')) {
                e.preventDefault();
                const ref = anchorRef();
                if (ref) beginEdit(ref);
                return;
            }
            if (editRef) return;
            if ((k === 'Delete' || k === 'Backspace') && sel) {
                e.preventDefault();
                clearCells(selIds(doc, sel));
                return;
            }
            if (k.length === 1 && !mod && sel) {
                // start editing, keep text, append the typed char
                e.preventDefault();
                const ref = anchorRef();
                if (ref && beginEdit(ref)) {
                    const eref = editRef as Ref | null;
                    const id = eref?.id;
                    if (eref && id && doc.cells[id] && M) {
                        const cell = doc.cells[id]!;
                        const end = cpsLen(plainOf(cell.runs));
                        cell.runs = insertText(cell.runs, end, k);
                        version++;
                        emit('change', doc);
                        editRng = [end + 1, end + 1];
                        emit('edit', { ref: eref, range: editRng });
                        scheduleDraw();
                    }
                }
            }
        };
        const onKeyUp = (e: KeyboardEvent) => { if (e.key === ' ') state.spacePan = false; };
        on(window, 'keydown', onKeyDown);
        on(window, 'keyup', onKeyUp);

        scheduleDraw();
        emit('view', { ...viewState });

        return () => { if (M === state) dispose(); };
    }

    function copyDocJson(): void {
        try {
            const text = JSON.stringify(doc);
            navigator.clipboard?.writeText(text).catch(() => emitError(new Error('复制失败：剪贴板不可用')));
        } catch (e) { emitError(e); }
    }

    async function pasteDocJson(): Promise<void> {
        try {
            const text = await navigator.clipboard.readText();
            if (!text) { emitError(new Error('剪贴板为空')); return; }
            const res = validateImportDoc(JSON.parse(text) as unknown);
            if (!res.doc) { emitError(new Error(res.errors.join('；') || '文档校验失败')); return; }
            setDoc(res.doc, 'paste');
        } catch (e) { emitError(e); }
    }

    function nav(key: string, extend: boolean, jump: boolean): void {
        if (!sel) {
            setSelection({ zone: 'body', track: -1, a: [0, 0], b: [0, 0], extra: [] });
            hover = anchorRef();
            emit('hover', hover);
            return;
        }
        const s: Sel = { ...sel, a: [...sel.a] as [number, number], b: [...sel.b] as [number, number], extra: [...sel.extra] };
        const isB = extend;
        const cur: [number, number] = isB ? s.b : s.a;
        let [r, c] = cur;
        const dr = key === 'ArrowDown' ? 1 : key === 'ArrowUp' ? -1 : 0;
        const dc = key === 'ArrowRight' ? 1 : key === 'ArrowLeft' ? -1 : 0;
        if (s.zone === 'body') {
            if (jump) {
                r = dr > 0 ? doc.rows - 1 : dr < 0 ? 0 : r;
                c = dc > 0 ? doc.cols - 1 : dc < 0 ? 0 : c;
            } else { r = clamp(r + dr, 0, doc.rows - 1); c = clamp(c + dc, 0, doc.cols - 1); }
        } else if (s.zone === 'top' || s.zone === 'bottom') {
            const n = doc.headers[s.zone].tracks.length;
            if (jump && dr !== 0) s.track = clamp(s.track + dr * (n - 1), 0, n - 1);
            else if (dr !== 0) s.track = clamp(s.track + dr, 0, n - 1);
            if (dc !== 0) c = jump ? (dc > 0 ? doc.cols - 1 : 0) : clamp(c + dc, 0, doc.cols - 1);
            r = s.track;
        } else if (s.zone === 'left' || s.zone === 'right') {
            const n = doc.headers[s.zone].tracks.length;
            if (jump && dc !== 0) s.track = clamp(s.track + dc * (n - 1), 0, n - 1);
            else if (dc !== 0) s.track = clamp(s.track + dc, 0, n - 1);
            if (dr !== 0) r = jump ? (dr > 0 ? doc.rows - 1 : 0) : clamp(r + dr, 0, doc.rows - 1);
            c = s.track;
        } else {
            return; // corner: no nav
        }
        if (isB) s.b = [r, c]; else { s.a = [r, c]; if (!extend) s.b = [r, c]; }
        if (!extend) s.extra = [];
        setSelection(s);
        hover = anchorRef();
        emit('hover', hover);
    }

    function dispose(): void {
        if (!M) return;
        const st = M;
        if (editRef) commitEdit(); // sync host popup text while the DOM still exists
        M = null;
        cancelAnimationFrame(st.raf);
        st.ro?.disconnect();
        if (st.longPress) clearTimeout(st.longPress);
        st.cleanups.forEach(fn => { try { fn(); } catch { /* noop */ } });
        st.canvas.remove();
    }

    /* ---------- view ---------- */
    function setZoom(z: number, anchor?: { x: number; y: number }): void {
        const nz = clamp(z, 0.1, 4);
        const oz = viewState.zoom;
        if (nz === oz) return;
        const host = M?.host;
        const ax = anchor?.x ?? (host ? host.clientWidth / 2 : 0);
        const ay = anchor?.y ?? (host ? host.clientHeight / 2 : 0);
        const dx = (ax - viewState.x) / oz;
        const dy = (ay - viewState.y) / oz;
        viewState.zoom = nz;
        viewState.x = ax - dx * nz;
        viewState.y = ay - dy * nz;
        emit('view', { ...viewState });
        scheduleDraw();

    }

    function fitView(): void {
        if (!M) return;
        const L = layout();
        const w = M.host.clientWidth, h = M.host.clientHeight;
        if (!w || !h) return;
        const z = clamp(Math.min(w / L.w, h / L.h), 0.1, 2);
        viewState.zoom = z;
        viewState.x = (w - L.w * z) / 2;
        viewState.y = (h - L.h * z) / 2;
        emit('view', { ...viewState });
        scheduleDraw();

    }

    function drawStatic(docIn?: TableDoc, scale = 2): HTMLCanvasElement {
        const src = docIn ? normalize(cloneDoc(docIn)) : doc;
        const L = computeLayout(src);
        const cv = document.createElement('canvas');
        cv.width = Math.max(1, Math.round(L.w * scale));
        cv.height = Math.max(1, Math.round(L.h * scale));
        const c = cv.getContext('2d')!;
        c.scale(scale, scale);
        drawLayout(c, L, {});
        return cv;
    }

    function undo(): void {
        if (editRef) commitEdit(); // commit first: it may push the edit's own snapshot, which is then the undo target
        if (!past.length) return;
        future.push(cloneDoc(doc));
        doc = past.pop()!;
        sel = null;
        lastLabel = '';
        emit('select', null);
        changed();
    }
    function redo(): void {
        if (editRef) commitEdit(); // commit first: a changed commit clears `future`, so redo must re-check after it (else doc = undefined)
        if (!future.length) return;
        past.push(cloneDoc(doc));
        doc = future.pop()!;
        sel = null;
        lastLabel = '';
        emit('select', null);
        changed();
    }
    function setDoc(newDoc: TableDoc, label = 'setDoc'): void {
        if (editRef) commitEdit(); // pull pending popup typing in before replacing the document
        pushHistory(label, true);
        doc = normalize(cloneDoc(newDoc));
        sel = null;
        emit('select', null);
        changed();
    }
    function mergeSelection(): boolean {
        if (!sel) return false;
        const s = sel;
        return transact('merge', d => { mergeSel(d, s); });
    }
    function splitSelection(): boolean {
        if (!sel) return false;
        const ids = selIds(doc, sel);
        if (!ids.length) return false;
        return transact('split', d => splitIds(d, ids));
    }
    function isolateAt(r: number, c: number): boolean {
        return transact('isolate', d => { isolate(d, r, c); });
    }
    function clearCells(ids: ID[]): boolean {
        return transact('clear', d => {
            for (const id of ids) if (d.cells[id]) d.cells[id]!.runs = [];
        });
    }

    const api: TableCore = {
        mode: () => mode,
        setMode(m) {
            if (m === mode) return;
            if (MODE_RANK[m] < 2 && editRef) commitEdit();
            mode = m;
            if (M) M.canvas.style.cursor = m === 'render' ? 'grab' : 'default';
            emit('select', sel);
            scheduleDraw();
        },
        doc: () => doc,
        layout,
        subscribe(fn) {
            const wrapped = ((d: TableDoc) => fn(d)) as (p: never) => void;
            if (!listeners.has('change')) listeners.set('change', new Set());
            listeners.get('change')!.add(wrapped);
            return () => listeners.get('change')!.delete(wrapped);
        },
        on(ev, fn) {
            if (!listeners.has(ev)) listeners.set(ev, new Set());
            listeners.get(ev)!.add(fn as (p: never) => void);
            return () => listeners.get(ev)!.delete(fn as (p: never) => void);
        },
        transact,
        undo,
        redo,
        canUndo: () => past.length > 0,
        canRedo: () => future.length > 0,
        setDoc,
        selection: () => sel,
        setSelection,
        editing: () => editRef,
        editRange: () => [...editRng] as [number, number],
        beginEdit,
        commitEdit,
        cancelEdit,
        applyEditRuns,
        registerEditSync(fn) { editSyncFn = fn; },
        applyOps(ops) {
            return transact('ai', d => modelApplyOps(d, ops));
        },
        mergeSelection,
        splitSelection,
        isolateAt,
        insertRowAt(at) { return transact('insertRow', d => insertRow(d, at)); },
        insertColAt(at) { return transact('insertCol', d => insertCol(d, at)); },
        deleteRowAt(r) { return transact('deleteRow', d => removeRow(d, r)); },
        deleteColAt(c) { return transact('deleteCol', d => removeCol(d, c)); },
        clearCells,
        hitTest,
        mount,
        dispose,
        view: () => ({ ...viewState }),
        setZoom,
        zoomBy(f) { setZoom(viewState.zoom * f); },
        resetView() {
            viewState.x = 0; viewState.y = 0; viewState.zoom = 1;
            emit('view', { ...viewState });
            scheduleDraw();
    
        },
        fitView,
        drawStatic,
    };
    return api;
}
