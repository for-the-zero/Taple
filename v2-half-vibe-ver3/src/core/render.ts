import { bboxOf, fillPath, outlinePath, regionSlots, rowRuns, slotsRect } from './geometry';
import { bandsForRects, layoutText, maxRunSize, plainOf, type Glyph, type TextLayout } from './text';
import type { Cell, ID, Rect, Side, TableDoc, Zone } from './types';

export interface Seg { x1: number; y1: number; x2: number; y2: number; w: number; }

export interface LaidCell {
    id: ID;
    zone: Zone;
    track: number;
    rects: Rect[];
    bbox: Rect;
    outline: string;
    glyphs: Glyph[];
    textLayout: TextLayout;
}

export interface Layout {
    doc: TableDoc;
    w: number; h: number;
    pad: number;
    bx: number; by: number;
    X: number[]; Y: number[];
    leftW: number; topH: number; rightW: number; bottomH: number;
    bodyW: number; bodyH: number;
    cells: LaidCell[];
    lines: Seg[];
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Ticks at body grid points: an arm is drawn only between two real, different cells. */
export function tickSegments(doc: TableDoc, X: number[], Y: number[]): Seg[] {
    const st = doc.style;
    if (!st.tickEnabled) return [];
    const out: Seg[] = [];
    const at = (r: number, c: number): ID | null =>
        r >= 0 && r < doc.rows && c >= 0 && c < doc.cols ? doc.grid[r]![c]! : null;
    for (let r = 0; r <= doc.rows; r++) {
        for (let c = 0; c <= doc.cols; c++) {
            const x = X[c]!, y = Y[r]!;
            const TL = at(r - 1, c - 1), TR = at(r - 1, c), BL = at(r, c - 1), BR = at(r, c);
            const w = st.lineWidth;
            const upLen = r > 0 ? Math.min(st.tick, (Y[r]! - Y[r - 1]!) / 2) : 0;
            const dnLen = r < doc.rows ? Math.min(st.tick, (Y[r + 1]! - Y[r]!) / 2) : 0;
            const lfLen = c > 0 ? Math.min(st.tick, (X[c]! - X[c - 1]!) / 2) : 0;
            const rtLen = c < doc.cols ? Math.min(st.tick, (X[c + 1]! - X[c]!) / 2) : 0;
            if (TL && TR && TL !== TR) out.push({ x1: x, y1: y, x2: x, y2: y - upLen, w });
            if (BL && BR && BL !== BR) out.push({ x1: x, y1: y, x2: x, y2: y + dnLen, w });
            if (TL && BL && TL !== BL) out.push({ x1: x, y1: y, x2: x - lfLen, y2: y, w });
            if (TR && BR && TR !== BR) out.push({ x1: x, y1: y, x2: x + rtLen, y2: y, w });
        }
    }
    return out;
}

function headerBase(doc: TableDoc) {
    return { font: doc.style.font, size: doc.style.headerSize, color: doc.style.headerColor };
}
function bodyBase(doc: TableDoc) {
    return { font: doc.style.font, size: doc.style.size, color: doc.style.color, bold: doc.style.defaultBold, italic: doc.style.defaultItalic };
}

function laidText(doc: TableDoc, cell: Cell | undefined, rects: Rect[], zone: Zone): { glyphs: Glyph[]; textLayout: TextLayout } {
    const runs = cell?.runs ?? [];
    const isHeader = zone !== 'body';
    const base = isHeader ? headerBase(doc) : bodyBase(doc);
    const lineH = maxRunSize(runs, base.size) * 1.35;
    const pc = cell?.style?.padding ?? doc.style.cellPadding;
    const bands = bandsForRects(rects, lineH, pc);
    const align = cell?.style?.align ?? (isHeader ? 'center' : doc.style.align);
    const valign = cell?.style?.valign ?? 'middle';
    const textLayout = layoutText(runs, bands, base, align, valign);
    return { glyphs: textLayout.glyphs, textLayout };
}

export function computeLayout(doc: TableDoc): Layout {
    const st = doc.style;
    const hb = st.headerBreadth;
    const pad = st.padding;
    const topH = doc.headers.top.enabled ? hb * doc.headers.top.tracks.length : 0;
    const botH = doc.headers.bottom.enabled ? hb * doc.headers.bottom.tracks.length : 0;
    const leftW = doc.headers.left.enabled ? hb * doc.headers.left.tracks.length : 0;
    const rightW = doc.headers.right.enabled ? hb * doc.headers.right.tracks.length : 0;
    const bx = pad + leftW, by = pad + topH;
    const X = [bx];
    for (const w of doc.colWidths) X.push(X[X.length - 1]! + w);
    const Y = [by];
    for (const h of doc.rowHeights) Y.push(Y[Y.length - 1]! + h);
    const bodyW = X[doc.cols]! - bx, bodyH = Y[doc.rows]! - by;
    const w = pad + leftW + bodyW + rightW + pad;
    const h = pad + topH + bodyH + botH + pad;

    const cells: LaidCell[] = [];

    // body regions
    const regions = new Map<ID, [number, number][]>();
    for (let r = 0; r < doc.rows; r++) for (let c = 0; c < doc.cols; c++) {
        const id = doc.grid[r]![c]!;
        const a = regions.get(id);
        if (a) a.push([r, c]); else regions.set(id, [[r, c]]);
    }
    for (const [id, slots] of regions) {
        const rects = slotsRect(slots, X, Y);
        const cell = doc.cells[id];
        const { glyphs, textLayout } = laidText(doc, cell, rects, 'body');
        cells.push({
            id, zone: 'body', track: -1, rects,
            bbox: bboxOf(rects), outline: outlinePath(slots, X, Y),
            glyphs, textLayout,
        });
    }

    // header bands
    const addHeaderSide = (side: Side) => {
        const hd = doc.headers[side];
        if (!hd.enabled) return;
        const n = hd.tracks.length;
        hd.tracks.forEach((row, t) => {
            let c0 = 0;
            while (c0 < row.length) {
                const id0 = row[c0];
                if (!id0) { c0++; continue; }
                let c1 = c0 + 1;
                while (c1 < row.length && row[c1] === id0) c1++;
                let rect: Rect;
                if (side === 'top') rect = { x: X[c0]!, y: pad + t * hb, w: X[c1]! - X[c0]!, h: hb };
                else if (side === 'bottom') rect = { x: X[c0]!, y: by + bodyH + (n - 1 - t) * hb, w: X[c1]! - X[c0]!, h: hb };
                else if (side === 'left') rect = { x: pad + t * hb, y: Y[c0]!, w: hb, h: Y[c1]! - Y[c0]! };
                else rect = { x: bx + bodyW + (n - 1 - t) * hb, y: Y[c0]!, w: hb, h: Y[c1]! - Y[c0]! };
                const cell = doc.cells[id0];
                const { glyphs, textLayout } = laidText(doc, cell, [rect], side);
                cells.push({
                    id: id0, zone: side, track: t, rects: [rect], bbox: rect,
                    outline: rectPath(rect), glyphs, textLayout,
                });
                c0 = c1;
            }
        });
    };
    (['top', 'bottom', 'left', 'right'] as Side[]).forEach(addHeaderSide);

    // Corner extensions: unified per-quadrant grid. A slot's id is either the
    // left/right band's cell extended into the corner, or the top/bottom band's
    // cell extended horizontally — the corner rect merges into that existing
    // cell's LaidCell entry (never an independent corner cell when the id is known).
    const cornerGrid = (sx: 'left' | 'right', sy: 'top' | 'bottom'): (ID | null)[][] => {
        const nPerp = doc.headers[sy].tracks.length;
        const nOwn = doc.headers[sx].tracks.length;
        const A = doc.headers[sx].ext?.[sy];
        const B = doc.headers[sy].ext?.[sx];
        return Array.from({ length: nPerp }, (_, p) =>
            Array.from({ length: nOwn }, (_, o) => A?.[p]?.[o] ?? B?.[o]?.[p] ?? null));
    };
    const addCorners = (sx: 'left' | 'right', sy: 'top' | 'bottom') => {
        if (!doc.headers[sx].enabled || !doc.headers[sy].enabled) return;
        const nOwn = doc.headers[sx].tracks.length;
        const nPerp = doc.headers[sy].tracks.length;
        cornerGrid(sx, sy).forEach((row, p) => {
            let o0 = 0;
            while (o0 < row.length) {
                const id0 = row[o0];
                if (!id0) { o0++; continue; }
                let o1 = o0 + 1;
                while (o1 < row.length && row[o1] === id0) o1++;
                const y = sy === 'top' ? pad + p * hb : by + bodyH + (nPerp - 1 - p) * hb;
                const x = sx === 'left' ? pad + o0 * hb : bx + bodyW + (nOwn - o1) * hb;
                const rect: Rect = { x, y, w: (o1 - o0) * hb, h: hb };
                const existing = cells.find(c => c.id === id0);
                if (existing) {
                    existing.rects.push(rect);
                    existing.bbox = bboxOf(existing.rects);
                    const cell = doc.cells[id0];
                    const { glyphs, textLayout } = laidText(doc, cell, existing.rects, existing.zone);
                    existing.glyphs = glyphs;
                    existing.textLayout = textLayout;
                    // A bbox outline would stroke/fill over intervening cells when
                    // the extension rects don't tile a single rectangle (e.g. a
                    // track with empty slots between the band cell and corner).
                    const area = existing.rects.reduce((a, r) => a + r.w * r.h, 0);
                    existing.outline = area >= existing.bbox.w * existing.bbox.h - 0.5
                        ? rectPath(existing.bbox)
                        : existing.rects.map(rectPath).join('');
                } else {
                    const cell = doc.cells[id0];
                    const { glyphs, textLayout } = laidText(doc, cell, [rect], 'corner');
                    cells.push({
                        id: id0, zone: 'corner', track: o0, rects: [rect], bbox: rect,
                        outline: rectPath(rect), glyphs, textLayout,
                    });
                }
                o0 = o1;
            }
        });
    };
    addCorners('left', 'top'); addCorners('left', 'bottom');
    addCorners('right', 'top'); addCorners('right', 'bottom');

    // lines
    const lines: Seg[] = [...tickSegments(doc, X, Y)];
    const lw = st.lineWidth;
    // straight separators between header bands and body — body width only.
    // Corner areas get their own boundary segments in cornerLines below:
    // where a corner cell is the extension of the perpendicular band itself,
    // the separator breaks instead of running straight through.
    if (doc.headers.top.enabled) lines.push({ x1: bx, y1: by, x2: bx + bodyW, y2: by, w: lw });
    if (doc.headers.bottom.enabled) lines.push({ x1: bx, y1: by + bodyH, x2: bx + bodyW, y2: by + bodyH, w: lw });
    if (doc.headers.left.enabled) lines.push({ x1: bx, y1: by, x2: bx, y2: by + bodyH, w: lw });
    if (doc.headers.right.enabled) lines.push({ x1: bx + bodyW, y1: by, x2: bx + bodyW, y2: by + bodyH, w: lw });

    // header internal lines: segment on outer track's spans (gap at span ends),
    // tick inward into inner track at its cell boundaries inside a segment.
    const gap = st.gap, tick = Math.min(st.tick, hb);
    const showTicks = st.tickEnabled; // tick switches off ALL ticks (body + header + corner); lengths still used for trim math
    const hRuns = (row: (ID | null)[]) => {
        const runs: { id: ID; a: number; b: number }[] = [];
        let i = 0;
        while (i < row.length) {
            const id = row[i];
            if (!id) { i++; continue; }
            let j = i + 1;
            while (j < row.length && row[j] === id) j++;
            runs.push({ id, a: i, b: j });
            i = j;
        }
        return runs;
    };
    const inside = (v: number, spans: [number, number][]) => spans.some(([a, b]) => v > a && v < b);

    // Perp-band internal lines stop short of an active corner extension by
    // tick*2+gap (unless the corner slot is that band's own cell continuing).
    const cornerTrim = tick * 2 + gap;
    const trimEnds = (lo: number, hi: number, trimLo: boolean, trimHi: boolean): [number, number] => {
        const t = Math.min(cornerTrim, Math.max(0, (hi - lo) / 2));
        return [trimLo ? lo + t : lo, trimHi ? hi - t : hi];
    };
    const edgeCell = (sx: 'left' | 'right', sy: 'top' | 'bottom', p: number): ID | null => {
        const G = cornerGrid(sx, sy);
        const ownEdge = G[0]!.length - 1;
        return G[p]?.[ownEdge] ?? null;
    };
    const ownCellAt = (sx: 'left' | 'right', sy: 'top' | 'bottom', o: number): ID | null => {
        // Touching slot = innermost perp row (edgeP = nPerp-1 in cornerLines).
        const G = cornerGrid(sx, sy);
        return G[G.length - 1]?.[o] ?? null;
    };

    // top
    if (doc.headers.top.enabled) {
        const tr = doc.headers.top.tracks;
        for (let t = 0; t + 1 < tr.length; t++) {
            const y = pad + (t + 1) * hb;
            const spans: [number, number][] = [];
            for (const run of hRuns(tr[t]!)) {
                let x0 = X[run.a]! + (run.a > 0 ? gap / 2 : 0);
                let x1 = X[run.b]! - (run.b < doc.cols ? gap / 2 : 0);
                const eL = edgeCell('left', 'top', t), eR = edgeCell('right', 'top', t);
                [x0, x1] = trimEnds(x0, x1, run.a === 0 && !!eL && eL !== tr[t]![0], run.b === doc.cols && !!eR && eR !== tr[t]![doc.cols - 1]);
                if (x1 <= x0) continue;
                spans.push([x0, x1]);
                lines.push({ x1: x0, y1: y, x2: x1, y2: y, w: lw });
            }
            const inner = tr[t + 1]!;
            for (let c = 1; c < doc.cols; c++) {
                if (inner[c] === inner[c - 1]) continue;
                const x = X[c]!;
                if (showTicks && inside(x, spans)) lines.push({ x1: x, y1: y, x2: x, y2: y + tick, w: lw });
            }
        }
    }
    // bottom (t0 outermost = bottom-most)
    if (doc.headers.bottom.enabled) {
        const tr = doc.headers.bottom.tracks;
        const n = tr.length;
        for (let t = 0; t + 1 < n; t++) {
            const y = by + bodyH + (n - 1 - t) * hb;
            const spans: [number, number][] = [];
            for (const run of hRuns(tr[t]!)) {
                let x0 = X[run.a]! + (run.a > 0 ? gap / 2 : 0);
                let x1 = X[run.b]! - (run.b < doc.cols ? gap / 2 : 0);
                const eL = edgeCell('left', 'bottom', t), eR = edgeCell('right', 'bottom', t);
                [x0, x1] = trimEnds(x0, x1, run.a === 0 && !!eL && eL !== tr[t]![0], run.b === doc.cols && !!eR && eR !== tr[t]![doc.cols - 1]);
                if (x1 <= x0) continue;
                spans.push([x0, x1]);
                lines.push({ x1: x0, y1: y, x2: x1, y2: y, w: lw });
            }
            const inner = tr[t + 1]!;
            for (let c = 1; c < doc.cols; c++) {
                if (inner[c] === inner[c - 1]) continue;
                const x = X[c]!;
                if (showTicks && inside(x, spans)) lines.push({ x1: x, y1: y - tick, x2: x, y2: y, w: lw });
            }
        }
    }
    // left
    if (doc.headers.left.enabled) {
        const tr = doc.headers.left.tracks;
        for (let t = 0; t + 1 < tr.length; t++) {
            const x = pad + (t + 1) * hb;
            const spans: [number, number][] = [];
            for (const run of hRuns(tr[t]!)) {
                let y0 = Y[run.a]! + (run.a > 0 ? gap / 2 : 0);
                let y1 = Y[run.b]! - (run.b < doc.rows ? gap / 2 : 0);
                const eT = ownCellAt('left', 'top', t), eB = ownCellAt('left', 'bottom', t);
                [y0, y1] = trimEnds(y0, y1, run.a === 0 && !!eT && eT !== tr[t]![0], run.b === doc.rows && !!eB && eB !== tr[t]![doc.rows - 1]);
                if (y1 <= y0) continue;
                spans.push([y0, y1]);
                lines.push({ x1: x, y1: y0, x2: x, y2: y1, w: lw });
            }
            const inner = tr[t + 1]!;
            for (let r = 1; r < doc.rows; r++) {
                if (inner[r] === inner[r - 1]) continue;
                const y = Y[r]!;
                if (showTicks && inside(y, spans)) lines.push({ x1: x, y1: y, x2: x + tick, y2: y, w: lw });
            }
        }
    }
    // right (t0 outermost = right-most)
    if (doc.headers.right.enabled) {
        const tr = doc.headers.right.tracks;
        const n = tr.length;
        for (let t = 0; t + 1 < n; t++) {
            const x = bx + bodyW + (n - 1 - t) * hb;
            const spans: [number, number][] = [];
            for (const run of hRuns(tr[t]!)) {
                let y0 = Y[run.a]! + (run.a > 0 ? gap / 2 : 0);
                let y1 = Y[run.b]! - (run.b < doc.rows ? gap / 2 : 0);
                const eT = ownCellAt('right', 'top', t), eB = ownCellAt('right', 'bottom', t);
                [y0, y1] = trimEnds(y0, y1, run.a === 0 && !!eT && eT !== tr[t]![0], run.b === doc.rows && !!eB && eB !== tr[t]![doc.rows - 1]);
                if (y1 <= y0) continue;
                spans.push([y0, y1]);
                lines.push({ x1: x, y1: y0, x2: x, y2: y1, w: lw });
            }
            const inner = tr[t + 1]!;
            for (let r = 1; r < doc.rows; r++) {
                if (inner[r] === inner[r - 1]) continue;
                const y = Y[r]!;
                if (showTicks && inside(y, spans)) lines.push({ x1: x - tick, y1: y, x2: x, y2: y, w: lw });
            }
        }
    }

    // Corner lines over the unified grid G[perp][own] (either source):
    // internal track boundaries use the outer cell's span with gap insets and
    // ticks into the inner track; where the same cell continues across a
    // boundary (an extension), no line runs through it. The two edges facing
    // the body get boundary segments only where the corner cell is NOT the
    // perpendicular band's own extension — so a left band extended upward
    // breaks the top band's line instead of touching it.
    const cornerLines = (sx: 'left' | 'right', sy: 'top' | 'bottom') => {
        if (!doc.headers[sx].enabled || !doc.headers[sy].enabled) return;
        const G = cornerGrid(sx, sy);
        const nPerp = G.length, nOwn = doc.headers[sx].tracks.length;
        if (!nPerp || !nOwn || !G.some(r => r.some(Boolean))) return;
        const colSpan = (o: number): [number, number] => sx === 'left'
            ? [pad + o * hb, pad + (o + 1) * hb]
            : [bx + bodyW + (nOwn - 1 - o) * hb, bx + bodyW + (nOwn - o) * hb];
        const rowSpan = (p: number): [number, number] => sy === 'top'
            ? [pad + p * hb, pad + (p + 1) * hb]
            : [by + bodyH + (nPerp - 1 - p) * hb, by + bodyH + (nPerp - p) * hb];
        // Physical extents of the corner area. On right/bottom quadrants the
        // index order runs opposite to screen order, so group spans must be
        // taken as min/max of the physical edges and gap insets decided by
        // physical position — never by index (s>0 / e<n).
        const rangeX0 = sx === 'left' ? pad : bx + bodyW;
        const rangeX1 = sx === 'left' ? bx : bx + bodyW + rightW;
        const rangeY0 = sy === 'top' ? pad : by + bodyH;
        const rangeY1 = sy === 'top' ? by : by + bodyH + botH;
        // Lines ending near the body junction are trimmed by tick*2+gap so the
        // extension reads as separate from the perpendicular band's lines.
        const trim = tick * 2 + gap;
        const spanLo = (a: [number, number], b: [number, number]) => Math.min(a[0], b[0]);
        const spanHi = (a: [number, number], b: [number, number]) => Math.max(a[1], b[1]);
        // group consecutive indices s..e-1 whose key fn returns the same non-null id
        const groups = (n: number, key: (i: number) => ID | null): [number, number][] => {
            const out: [number, number][] = [];
            let s = -1;
            for (let i = 0; i <= n; i++) {
                const id = i < n ? key(i) : null;
                if (id && s < 0) s = i;
                else if (!id && s >= 0) { out.push([s, i]); s = -1; }
                else if (id && s >= 0 && key(s) !== id) { out.push([s, i]); s = i; }
            }
            return out;
        };
        // internal: horizontal boundaries between perp rows p / p+1 (outer = p)
        for (let p = 0; p + 1 < nPerp; p++) {
            const outerP = p, innerP = p + 1;
            const yEdge = sy === 'top' ? rowSpan(p)[1] : rowSpan(p)[0];
            const spans: [number, number][] = [];
            for (const [s, e] of groups(nOwn, o => {
                const id = G[outerP]![o];
                return id && id !== G[innerP]![o] ? id : null;
            })) {
                let x0 = spanLo(colSpan(s), colSpan(e - 1));
                let x1 = spanHi(colSpan(s), colSpan(e - 1));
                if (x0 > rangeX0) x0 += gap / 2;
                if (x1 < rangeX1) x1 -= gap / 2;
                const atBodyH = sx === 'left' ? e === nOwn : s === 0;
                const t1 = atBodyH ? Math.min(trim, Math.max(0, (x1 - x0) / 2)) : 0;
                if (sx === 'left') x1 -= t1; else x0 += t1;
                if (x1 <= x0) continue;
                spans.push([x0, x1]);
                lines.push({ x1: x0, y1: yEdge, x2: x1, y2: yEdge, w: lw });
            }
            for (let o = 1; o < nOwn; o++) {
                if (G[innerP]![o] === G[innerP]![o - 1]) continue;
                const x = sx === 'left' ? colSpan(o)[0] : colSpan(o)[1];
                if (!inside(x, spans)) continue;
                if (showTicks && sy === 'top') lines.push({ x1: x, y1: yEdge, x2: x, y2: yEdge + tick, w: lw });
                else if (showTicks) lines.push({ x1: x, y1: yEdge - tick, x2: x, y2: yEdge, w: lw });
            }
        }
        // internal: vertical boundaries between own columns o / o+1 (outer = o)
        for (let o = 0; o + 1 < nOwn; o++) {
            const outerO = o, innerO = o + 1;
            const xEdge = sx === 'left' ? colSpan(o)[1] : colSpan(o)[0];
            const spans: [number, number][] = [];
            for (const [s, e] of groups(nPerp, p => {
                const id = G[p]![outerO];
                return id && id !== G[p]![innerO] ? id : null;
            })) {
                let y0 = spanLo(rowSpan(s), rowSpan(e - 1));
                let y1 = spanHi(rowSpan(s), rowSpan(e - 1));
                if (y0 > rangeY0) y0 += gap / 2;
                if (y1 < rangeY1) y1 -= gap / 2;
                const atBodyV = sy === 'top' ? e === nPerp : s === 0;
                const t2 = atBodyV ? Math.min(trim, Math.max(0, (y1 - y0) / 2)) : 0;
                if (sy === 'top') y1 -= t2; else y0 += t2;
                if (y1 <= y0) continue;
                spans.push([y0, y1]);
                lines.push({ x1: xEdge, y1: y0, x2: xEdge, y2: y1, w: lw });
            }
            for (let p = 1; p < nPerp; p++) {
                if (G[p]![innerO] === G[p - 1]![innerO]) continue;
                const y = sy === 'top' ? rowSpan(p)[0] : rowSpan(p - 1)[0];
                if (!inside(y, spans)) continue;
                if (showTicks && sx === 'left') lines.push({ x1: xEdge, y1: y, x2: xEdge + tick, y2: y, w: lw });
                else if (showTicks) lines.push({ x1: xEdge - tick, y1: y, x2: xEdge, y2: y, w: lw });
            }
        }
        // boundary facing the body on the perp axis (vertical edge x = bx / bx+bodyW):
        // one continuous line wherever the corner slot belongs to the own band
        // (not the perp band's own extension), ticks into the perp band at
        // perp-track junctions — matches the reference sketch.
        {
            const x = sx === 'left' ? bx : bx + bodyW;
            const ownEdge = nOwn - 1;
            const perpId = (p: number) => doc.headers[sy].ext?.[sx]?.[ownEdge]?.[p] ?? null;
            const drawn = (p: number) => { const id = G[p]![ownEdge]; return !!id && id !== perpId(p); };
            for (const [s, e] of groups(nPerp, p => drawn(p) ? (G[p]![ownEdge] ?? null) : null)) {
                lines.push({ x1: x, y1: spanLo(rowSpan(s), rowSpan(e - 1)), x2: x, y2: spanHi(rowSpan(s), rowSpan(e - 1)), w: lw });
            }
            for (let p = 1; p < nPerp; p++) {
                if (!drawn(p - 1) && !drawn(p)) continue;
                const y = sy === 'top' ? rowSpan(p)[0] : rowSpan(p - 1)[0];
                if (showTicks && sx === 'left') lines.push({ x1: x, y1: y, x2: x + tick, y2: y, w: lw });
                else if (showTicks) lines.push({ x1: x - tick, y1: y, x2: x, y2: y, w: lw });
            }
        }
        // boundary facing the body on the own axis (horizontal edge y = by / by+bodyH):
        // one continuous line wherever the corner slot belongs to the perp band
        // (not the own band's extension), ticks into the own band at junctions.
        {
            const y = sy === 'top' ? by : by + bodyH;
            const edgeP = nPerp - 1;
            const ownId = (o: number) => doc.headers[sx].ext?.[sy]?.[edgeP]?.[o] ?? null;
            const drawn = (o: number) => { const id = G[edgeP]![o]; return !!id && id !== ownId(o); };
            for (const [s, e] of groups(nOwn, o => drawn(o) ? (G[edgeP]![o] ?? null) : null)) {
                lines.push({ x1: spanLo(colSpan(s), colSpan(e - 1)), y1: y, x2: spanHi(colSpan(s), colSpan(e - 1)), y2: y, w: lw });
            }
            for (let o = 1; o < nOwn; o++) {
                if (!drawn(o - 1) && !drawn(o)) continue;
                const x = sx === 'left' ? colSpan(o)[0] : colSpan(o)[1];
                if (showTicks && sy === 'top') lines.push({ x1: x, y1: y, x2: x, y2: y + tick, w: lw });
                else if (showTicks) lines.push({ x1: x, y1: y - tick, x2: x, y2: y, w: lw });
            }
        }
    };
    cornerLines('left', 'top'); cornerLines('left', 'bottom');
    cornerLines('right', 'top'); cornerLines('right', 'bottom');

    return { doc, w, h, pad, bx, by, X, Y, leftW, topH, rightW, bottomH: botH, bodyW, bodyH, cells, lines };
}

function rectPath(r: Rect): string {
    return `M${r.x} ${r.y}L${r.x + r.w} ${r.y}L${r.x + r.w} ${r.y + r.h}L${r.x} ${r.y + r.h}Z`;
}

export interface DrawOpts {
    selected?: Set<ID>;
    hoverId?: ID | null;
    caret?: { x: number; y: number; h: number } | null;
    ghostRects?: Rect[];
    skipBg?: boolean;
    /** Cell whose glyphs are drawn by an overlay (DOM edit panel) instead of canvas. */
    skipCellId?: ID | null;
}

export function drawLayout(ctx: CanvasRenderingContext2D, layout: Layout, opts: DrawOpts = {}): void {
    const st = layout.doc.style;
    if (!opts.skipBg) {
        ctx.fillStyle = st.bg;
        ctx.fillRect(0, 0, layout.w, layout.h);
    }
    // Cells are transparent: only the document background shows through.
    // run backgrounds + glyphs
    ctx.textBaseline = 'alphabetic';
    for (const c of layout.cells) {
        if (opts.skipCellId != null && c.id === opts.skipCellId) continue;
        for (const g of c.glyphs) {
            if (g.st.bg) {
                ctx.fillStyle = g.st.bg;
                ctx.fillRect(g.x, g.bandY + (g.lineH - g.size) / 2, g.w, g.size * 1.2);
            }
        }
        for (const g of c.glyphs) {
            if (g.st.underline || g.st.strike) {
                ctx.strokeStyle = g.fill;
                ctx.lineWidth = Math.max(1, g.size / 12);
                ctx.beginPath();
                if (g.st.underline) { ctx.moveTo(g.x, g.y + 2); ctx.lineTo(g.x + g.w, g.y + 2); }
                if (g.st.strike) { ctx.moveTo(g.x, g.y - g.size * 0.35); ctx.lineTo(g.x + g.w, g.y - g.size * 0.35); }
                ctx.stroke();
            }
            ctx.font = g.font;
            ctx.fillStyle = g.fill;
            ctx.fillText(g.ch, g.x, g.y);
        }
    }
    // lines
    ctx.strokeStyle = st.lineColor;
    ctx.lineCap = 'round';
    for (const s of layout.lines) {
        ctx.lineWidth = s.w;
        ctx.beginPath();
        ctx.moveTo(s.x1, s.y1);
        ctx.lineTo(s.x2, s.y2);
        ctx.stroke();
    }
    // hover + selection
    if (opts.hoverId != null) {
        ctx.fillStyle = hexA(st.accent, 0.07);
        for (const c of layout.cells) {
            if (c.id !== opts.hoverId) continue;
            const p = fillPath(c.rects);
            if (p) ctx.fill(p);
        }
    }
    if (opts.selected && opts.selected.size) {
        ctx.fillStyle = hexA(st.accent, 0.16);
        ctx.strokeStyle = st.accent;
        ctx.lineWidth = 1.8;
        for (const c of layout.cells) {
            if (!opts.selected.has(c.id)) continue;
            const p = fillPath(c.rects);
            if (p) ctx.fill(p);
            try {
                ctx.stroke(new Path2D(c.outline));
            } catch { /* outline invalid in some envs */ }
        }
    }
    if (opts.ghostRects?.length) {
        ctx.strokeStyle = st.accent;
        ctx.fillStyle = hexA(st.accent, 0.12);
        ctx.lineWidth = 1.8;
        ctx.setLineDash([6, 4]);
        const p = fillPath(opts.ghostRects);
        if (p) { ctx.fill(p); ctx.stroke(p); }
        ctx.setLineDash([]);
    }
    if (opts.caret) {
        ctx.fillStyle = st.accent;
        ctx.fillRect(opts.caret.x, opts.caret.y, 2, opts.caret.h);
    }
}

function hexA(color: string, a: number): string {
    const m = /^#([0-9a-f]{6})$/i.exec(color);
    if (m) {
        const n = parseInt(m[1]!, 16);
        return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
    }
    return color;
}

export function renderSvgString(layout: Layout, opts: { selected?: Set<ID> } = {}): string {
    const st = layout.doc.style;
    const parts: string[] = [];
    parts.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${layout.w} ${layout.h}" width="${layout.w}" height="${layout.h}">`);
    parts.push(`<rect x="0" y="0" width="${layout.w}" height="${layout.h}" fill="${esc(st.bg)}"/>`);
    parts.push('<defs>');
    for (const c of layout.cells) {
        if (c.zone !== 'body') continue;
        parts.push(`<clipPath id="clip-${esc(c.id)}"><path d="${c.outline}"/></clipPath>`);
    }
    parts.push('</defs>');
    // Cells are transparent: only the document background shows through.
    // texts (body clipped to its polyomino)
    for (const c of layout.cells) {
        if (!c.glyphs.length) continue;
        const clip = c.zone === 'body' ? ` clip-path="url(#clip-${esc(c.id)})"` : '';
        const texts = c.glyphs.map(g => {
            const deco = [g.st.underline ? 'underline' : '', g.st.strike ? 'line-through' : ''].filter(Boolean).join(' ');
            const bg = g.st.bg ? `<rect x="${g.x}" y="${g.bandY + (g.lineH - g.size) / 2}" width="${g.w}" height="${g.size * 1.2}" fill="${esc(g.st.bg)}"/>` : '';
            return `${bg}<text x="${g.x}" y="${g.y}" style="font:${esc(g.font)}" fill="${esc(g.fill)}"${deco ? ` text-decoration="${deco}"` : ''}>${esc(g.ch)}</text>`;
        }).join('');
        parts.push(`<g${clip}>${texts}</g>`);
    }
    // lines
    for (const s of layout.lines)
        parts.push(`<line x1="${s.x1}" y1="${s.y1}" x2="${s.x2}" y2="${s.y2}" stroke="${esc(st.lineColor)}" stroke-width="${s.w}" stroke-linecap="round"/>`);
    // selection
    if (opts.selected?.size) {
        for (const c of layout.cells) {
            if (!opts.selected.has(c.id)) continue;
            parts.push(`<path d="${c.outline}" fill="${esc(hexA(st.accent, 0.16))}" stroke="${esc(st.accent)}" stroke-width="1.8"/>`);
        }
    }
    parts.push('</svg>');
    return parts.join('');
}

export { plainOf };
export type { Slots } from './geometry';
export { regionSlots, rowRuns };
