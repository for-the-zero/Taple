import { components, connected, regionSlots, type Slots } from './geometry';
import { plainOf } from './text';
import {
    DEFAULT_STYLE, SIDES,
    type Cell, type CellStyle, type Corner, type GlobalStyle, type HeaderConfig,
    type ID, type Ref, type RichTextRun, type RunStyle, type Sel, type Side, type TableDoc, type Zone,
} from './types';

let counter = 1;
export function uid(prefix = 'c'): ID {
    return prefix + Date.now().toString(36) + (counter++).toString(36) + Math.floor(Math.random() * 1e6).toString(36);
}

export const cloneDoc = (d: TableDoc): TableDoc =>
    (typeof structuredClone === 'function' ? structuredClone(d) : JSON.parse(JSON.stringify(d)) as TableDoc);

export function mkCell(runs?: RichTextRun[]): Cell {
    return { runs: runs ? runs.map(r => ({ text: r.text, style: r.style ? { ...r.style } : undefined })) : [] };
}

export function axisLen(doc: TableDoc, side: Side): number {
    return side === 'top' || side === 'bottom' ? doc.cols : doc.rows;
}

function newHeader(doc: TableDoc, side: Side): HeaderConfig {
    const len = axisLen(doc, side);
    return { enabled: false, tracks: [Array.from({ length: len }, () => null)] };
}

export function mkDoc(rows = 3, cols = 3, style?: Partial<GlobalStyle>): TableDoc {
    const doc: TableDoc = {
        version: 2, rows, cols,
        colWidths: Array.from({ length: cols }, () => style?.colWidth ?? DEFAULT_STYLE.colWidth),
        rowHeights: Array.from({ length: rows }, () => style?.rowHeight ?? DEFAULT_STYLE.rowHeight),
        grid: [], cells: {},
        headers: {} as TableDoc['headers'],
        style: { ...DEFAULT_STYLE, ...style },
    };
    for (const s of SIDES) doc.headers[s] = newHeader(doc, s);
    for (let r = 0; r < rows; r++) {
        doc.grid.push([]);
        for (let c = 0; c < cols; c++) {
            const id = uid();
            doc.grid[r]!.push(id);
            doc.cells[id] = mkCell();
        }
    }
    return doc;
}

/** Perpendicular sides each band may extend toward (corner sources). */
export const CORNER_PERP: Record<Side, Side[]> = {
    left: ['top', 'bottom'], right: ['top', 'bottom'],
    top: ['left', 'right'], bottom: ['left', 'right'],
};

export function ensureExt(doc: TableDoc, side: Side): void {
    const h = doc.headers[side];
    if (!h.ext) h.ext = {};
    const own = Math.max(1, h.tracks.length);
    for (const perp of CORNER_PERP[side]) {
        const rows = Math.max(1, doc.headers[perp].tracks.length);
        const old = h.ext[perp];
        let grid = Array.from({ length: rows }, (_, i) =>
            Array.from({ length: own }, (_, j) => old?.[i]?.[j] ?? null));
        if (!doc.headers[perp].enabled || !h.enabled)
            grid = grid.map(row => row.map(() => null));
        h.ext[perp] = grid;
    }
}

function ensureCell(doc: TableDoc, id: ID): void {
    if (Object.prototype.hasOwnProperty.call(doc.cells, id)) return;
    const cell = mkCell();
    if (id === '__proto__') Object.defineProperty(doc.cells, id, { value: cell, enumerable: true, writable: true, configurable: true });
    else doc.cells[id] = cell;
}

/* Sanitize helpers: normalize() must survive arbitrary imported JSON. */
const numField = (v: unknown, def: number, min: number, max: number): number =>
    (typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : def);
const strField = (v: unknown, def: string): string =>
    (typeof v === 'string' && v.length <= 300 && !/[<>"]/.test(v) ? v : def);
const colorOk = (v: unknown): string | null =>
    (typeof v === 'string' && /^(#[0-9a-fA-F]{3,8}|rgba?\([\d\s.,%]+\)|hsla?\([\d\s.,%]+\)|[a-zA-Z]{1,30})$/.test(v.trim()) ? v : null);
const cleanFont = (v: unknown): string | null =>
    (typeof v === 'string' && v.length <= 300 && !/[<>"]/.test(v) ? v : null);

/** Repair a doc in place: dims, missing cells, disconnected regions, header spans, orphans. Returns doc. */
export function normalize(doc: TableDoc): TableDoc {
    doc.version = 2;
    doc.style = { ...DEFAULT_STYLE, ...doc.style };
    const st = doc.style;
    st.size = numField(st.size, DEFAULT_STYLE.size, 6, 96);
    st.lineWidth = numField(st.lineWidth, DEFAULT_STYLE.lineWidth, 0.5, 8);
    st.tick = numField(st.tick, DEFAULT_STYLE.tick, 0, 80);
    st.gap = numField(st.gap, DEFAULT_STYLE.gap, 0, 60);
    st.padding = numField(st.padding, DEFAULT_STYLE.padding, 0, 400);
    st.cellPadding = numField(st.cellPadding, DEFAULT_STYLE.cellPadding, 0, 60);
    st.headerBreadth = numField(st.headerBreadth, DEFAULT_STYLE.headerBreadth, 8, 160);
    st.headerSize = numField(st.headerSize, DEFAULT_STYLE.headerSize, 6, 72);
    st.rowHeight = numField(st.rowHeight, DEFAULT_STYLE.rowHeight, 18, 800);
    st.colWidth = numField(st.colWidth, DEFAULT_STYLE.colWidth, 24, 800);
    st.color = colorOk(st.color) ?? DEFAULT_STYLE.color;
    st.bg = colorOk(st.bg) ?? DEFAULT_STYLE.bg;
    st.lineColor = colorOk(st.lineColor) ?? DEFAULT_STYLE.lineColor;
    st.headerBg = colorOk(st.headerBg) ?? DEFAULT_STYLE.headerBg;
    st.headerColor = colorOk(st.headerColor) ?? DEFAULT_STYLE.headerColor;
    st.accent = colorOk(st.accent) ?? DEFAULT_STYLE.accent;
    st.font = cleanFont(st.font) ?? DEFAULT_STYLE.font;
    st.align = st.align === 'center' || st.align === 'right' ? st.align : 'left';
    st.valign = st.valign === 'top' || st.valign === 'bottom' ? st.valign : 'middle';
    st.tickEnabled = Boolean(st.tickEnabled);
    st.defaultBold = Boolean(st.defaultBold);
    st.defaultItalic = Boolean(st.defaultItalic);
    doc.rows = Math.max(1, Math.min(200, Math.floor(doc.rows || 1)));
    doc.cols = Math.max(1, Math.min(60, Math.floor(doc.cols || 1)));
    if (!Array.isArray(doc.colWidths)) doc.colWidths = [];
    if (!Array.isArray(doc.rowHeights)) doc.rowHeights = [];
    doc.colWidths = Array.from({ length: doc.cols }, (_, i) =>
        Math.max(24, Math.min(800, typeof doc.colWidths[i] === 'number' ? doc.colWidths[i]! : st.colWidth)));
    doc.rowHeights = Array.from({ length: doc.rows }, (_, i) =>
        Math.max(18, Math.min(800, typeof doc.rowHeights[i] === 'number' ? doc.rowHeights[i]! : st.rowHeight)));
    if (!doc.cells || typeof doc.cells !== 'object') doc.cells = {};
    if (!Array.isArray(doc.grid)) doc.grid = [];
    // grid shape + cells
    for (let r = 0; r < doc.rows; r++) {
        if (!Array.isArray(doc.grid[r])) doc.grid[r] = [];
        for (let c = 0; c < doc.cols; c++) {
            const cur = doc.grid[r]![c];
            if (typeof cur !== 'string' || !cur) {
                const id = uid();
                doc.grid[r]![c] = id;
                doc.cells[id] = mkCell();
            } else ensureCell(doc, cur);
        }
        doc.grid[r]!.length = doc.cols;
    }
    doc.grid.length = doc.rows;
    // headers shape
    if (!doc.headers) doc.headers = {} as TableDoc['headers'];
    for (const s of SIDES) {
        if (!doc.headers[s]) doc.headers[s] = newHeader(doc, s);
        const h = doc.headers[s];
        if (!Array.isArray(h.tracks) || !h.tracks.length) h.tracks = [Array.from({ length: axisLen(doc, s) }, () => null)];
        const len = axisLen(doc, s);
        h.tracks = h.tracks.map(t => {
            const row = Array.isArray(t) ? t.slice(0, len) : [];
            while (row.length < len) row.push(null);
            return row.map(v => (typeof v === 'string' && v ? v : null));
        });
        for (const row of h.tracks) for (const id of row) if (id) ensureCell(doc, id);
    }
    // header repeats: non-contiguous within a track, or reuse in a later track of the
    // same side -> new empty cell for the later segment (ext sharing is by design, excluded)
    for (const s of SIDES) {
        const seen = new Set<ID>();
        for (const row of doc.headers[s].tracks) {
            let prev: ID | null = null;
            for (let i = 0; i < row.length; i++) {
                const id = row[i]!;
                if (!id) { prev = null; continue; }
                if (id !== prev && seen.has(id)) {
                    const nid = uid();
                    doc.cells[nid] = mkCell();
                    row[i] = nid;
                    seen.add(nid);
                    prev = nid;
                } else { seen.add(id); prev = id; }
            }
        }
    }
    // extensions (all sides, dual corner sources)
    for (const s of SIDES) ensureExt(doc, s);
    for (const s of SIDES)
        for (const v of CORNER_PERP[s])
            for (const row of doc.headers[s].ext![v]!) for (const id of row) if (id) ensureCell(doc, id);
    // disconnected body regions: first component keeps the cell (and its runs), the rest become new empty cells
    const byId = new Map<ID, Slots>();
    for (let r = 0; r < doc.rows; r++) for (let c = 0; c < doc.cols; c++) {
        const id = doc.grid[r]![c]!;
        const a = byId.get(id);
        if (a) a.push([r, c]); else byId.set(id, [[r, c]]);
    }
    for (const [id, slots] of byId) {
        const comps = components(slots);
        for (let i = 1; i < comps.length; i++) {
            const nid = uid();
            doc.cells[nid] = mkCell();
            for (const [r, c] of comps[i]!) doc.grid[r]![c] = nid;
        }
    }
    // orphan cleanup
    const used = new Set<ID>();
    for (const row of doc.grid) for (const id of row) used.add(id);
    for (const s of SIDES) {
        for (const row of doc.headers[s].tracks) for (const id of row) if (id) used.add(id);
    }
    for (const s of SIDES)
        for (const v of CORNER_PERP[s])
            for (const row of doc.headers[s].ext![v]!) for (const id of row) if (id) used.add(id);
    for (const id of Object.keys(doc.cells)) if (!used.has(id)) delete doc.cells[id];
    // cells: rebuild runs/styles field by field (imported JSON may carry anything)
    for (const cid of Object.keys(doc.cells)) {
        const rawCell = doc.cells[cid];
        if (!rawCell || typeof rawCell !== 'object') { delete doc.cells[cid]; ensureCell(doc, cid); }
        const cell = doc.cells[cid]!;
        const rawRuns = Array.isArray(cell.runs) ? cell.runs : [];
        const cleanRuns: RichTextRun[] = [];
        for (const r of rawRuns) {
            if (!r || typeof r !== 'object') continue;
            const text = typeof (r as RichTextRun).text === 'string' ? (r as RichTextRun).text.slice(0, 100000) : '';
            if (!text) continue;
            const ss: RunStyle = {};
            const rs = (r as RichTextRun).style;
            if (rs && typeof rs === 'object') {
                if (typeof rs.bold === 'boolean') ss.bold = rs.bold;
                if (typeof rs.italic === 'boolean') ss.italic = rs.italic;
                if (typeof rs.underline === 'boolean') ss.underline = rs.underline;
                if (typeof rs.strike === 'boolean') ss.strike = rs.strike;
                const col = colorOk(rs.color); if (col) ss.color = col;
                const bgc = colorOk(rs.bg); if (bgc) ss.bg = bgc;
                if (typeof rs.size === 'number' && Number.isFinite(rs.size)) ss.size = Math.max(6, Math.min(96, rs.size));
                const fn = cleanFont(rs.font); if (fn) ss.font = fn;
            }
            cleanRuns.push(Object.keys(ss).length ? { text, style: ss } : { text });
        }
        cell.runs = cleanRuns;
        if (cell.style && typeof cell.style === 'object') {
            const cs: CellStyle = {};
            if (cell.style.align === 'center' || cell.style.align === 'right' || cell.style.align === 'left') cs.align = cell.style.align;
            if (cell.style.valign === 'top' || cell.style.valign === 'bottom' || cell.style.valign === 'middle') cs.valign = cell.style.valign;
            const bgc2 = colorOk(cell.style.bg); if (bgc2) cs.bg = bgc2;
            if (typeof cell.style.padding === 'number' && Number.isFinite(cell.style.padding)) cs.padding = Math.max(0, Math.min(60, cell.style.padding));
            cell.style = Object.keys(cs).length ? cs : undefined;
        } else cell.style = undefined;
    }
    return doc;
}

/** Split a disconnected body cell: content stays with the first component (reading order). */
export function splitComponents(doc: TableDoc, id: ID): ID[] {
    const slots = regionSlots(doc.grid, id);
    const comps = components(slots);
    const out: ID[] = [id];
    for (let i = 1; i < comps.length; i++) {
        const nid = uid();
        doc.cells[nid] = mkCell();
        for (const [r, c] of comps[i]!) doc.grid[r]![c] = nid;
        out.push(nid);
    }
    return out;
}

export function slotsOfSel(doc: TableDoc, sel: Sel): Slots {
    const [r0, c0] = [Math.min(sel.a[0], sel.b[0]), Math.min(sel.a[1], sel.b[1])];
    const [r1, c1] = [Math.max(sel.a[0], sel.b[0]), Math.max(sel.a[1], sel.b[1])];
    switch (sel.zone) {
        case 'body': {
            const out: Slots = [];
            const rr0 = Math.max(0, r0), cc0 = Math.max(0, c0);
            const rr1 = Math.min(doc.rows - 1, r1), cc1 = Math.min(doc.cols - 1, c1);
            for (let r = rr0; r <= rr1; r++) for (let c = cc0; c <= cc1; c++) out.push([r, c]);
            return out;
        }
        case 'top': case 'bottom': {
            const out: Slots = [];
            const cc0 = Math.max(0, c0), cc1 = Math.min(doc.cols - 1, c1);
            for (let c = cc0; c <= cc1; c++) out.push([sel.track, c]);
            return out;
        }
        case 'left': case 'right': {
            const out: Slots = [];
            const rr0 = Math.max(0, r0), rr1 = Math.min(doc.rows - 1, r1);
            for (let r = rr0; r <= rr1; r++) out.push([r, sel.track]);
            return out;
        }
        case 'corner': return [[sel.a[0], sel.a[1]]];
    }
}

export function cornerOf(side: 'left' | 'right', v: 'top' | 'bottom'): Corner {
    return side === 'left' ? (v === 'top' ? 'tl' : 'bl') : (v === 'top' ? 'tr' : 'br');
}

export function cornerId(doc: TableDoc, corner: Corner, perp: number, own: number): ID | null {
    const side = corner === 'tl' || corner === 'bl' ? 'left' : 'right';
    const v = corner === 'tl' || corner === 'tr' ? 'top' : 'bottom';
    ensureExt(doc, side);
    ensureExt(doc, v);
    // Dual source: left/right band's ext[v] wins, else top/bottom band's ext[side].
    return doc.headers[side].ext![v]![perp]?.[own]
        ?? doc.headers[v].ext![side]![own]?.[perp] ?? null;
}

export function setCornerId(doc: TableDoc, corner: Corner, perp: number, own: number, id: ID | null): void {
    const side = corner === 'tl' || corner === 'bl' ? 'left' : 'right';
    const v = corner === 'tl' || corner === 'tr' ? 'top' : 'bottom';
    ensureExt(doc, side);
    ensureExt(doc, v);
    const grid = doc.headers[side].ext![v]!;
    if (grid[perp]) grid[perp]![own] = id;
    // Canonical write clears the alternate source at the same slot.
    const opp = doc.headers[v].ext![side]!;
    if (opp[own]) opp[own]![perp] = null;
}

/** Resolve a ref. For header zones r/c mean: top/bottom -> r=track, c=axis; left/right -> r=axis row, c=track. Corner -> r=perp, c=own. */
export function getRef(doc: TableDoc, zone: Zone, track: number, r: number, c: number, corner?: Corner): Ref {
    let id: ID | null = null;
    switch (zone) {
        case 'body': id = doc.grid[r]?.[c] ?? null; break;
        case 'top': case 'bottom': id = doc.headers[zone].tracks[track]?.[c] ?? null; r = track; break;
        case 'left': case 'right': id = doc.headers[zone].tracks[track]?.[r] ?? null; c = track; break;
        case 'corner': id = corner ? cornerId(doc, corner, r, c) : null; track = -1; break;
    }
    return { zone, track, r, c, id, corner };
}

export function setRefId(doc: TableDoc, ref: Ref, id: ID | null): void {
    switch (ref.zone) {
        case 'body': if (doc.grid[ref.r]) doc.grid[ref.r]![ref.c] = id ?? ''; break;
        case 'top': case 'bottom': if (doc.headers[ref.zone].tracks[ref.track]) doc.headers[ref.zone].tracks[ref.track]![ref.c] = id; break;
        case 'left': case 'right': if (doc.headers[ref.zone].tracks[ref.track]) doc.headers[ref.zone].tracks[ref.track]![ref.r] = id; break;
        case 'corner': if (ref.corner) setCornerId(doc, ref.corner, ref.r, ref.c, id); break;
    }
}

export function selIds(doc: TableDoc, sel: Sel): ID[] {
    const out: ID[] = [];
    const seen = new Set<ID>();
    const push = (id: ID | null) => { if (id && !seen.has(id)) { seen.add(id); out.push(id); } };
    for (const [r, c] of slotsOfSel(doc, sel)) {
        if (sel.zone === 'body') push(doc.grid[r]?.[c] ?? null);
        else if (sel.zone === 'top' || sel.zone === 'bottom') push(doc.headers[sel.zone].tracks[sel.track]?.[c] ?? null);
        else if (sel.zone === 'left' || sel.zone === 'right') push(doc.headers[sel.zone].tracks[sel.track]?.[r] ?? null);
        else if (sel.zone === 'corner' && sel.corner) push(cornerId(doc, sel.corner, r, c));
    }
    for (const k of sel.extra) {
        const [r, c] = k.split(',').map(Number) as [number, number];
        if (sel.zone === 'body') push(doc.grid[r]?.[c] ?? null);
        else if (sel.zone === 'corner' && sel.corner) push(cornerId(doc, sel.corner, r, c));
    }
    return out;
}

function concatRuns(doc: TableDoc, idsInOrder: ID[]): RichTextRun[] {
    const runs: RichTextRun[] = [];
    for (const id of idsInOrder) {
        const cell = doc.cells[id];
        if (!cell || !plainOf(cell.runs)) continue;
        if (runs.length) runs.push({ text: ' ' });
        for (const r of cell.runs) runs.push({ text: r.text, style: r.style ? { ...r.style } : undefined });
    }
    return runs;
}

export function mergeSel(doc: TableDoc, sel: Sel): ID {
    if (sel.zone === 'corner') throw new Error('角落单元格不能合并');
    if (sel.zone === 'body') {
        const rect = slotsOfSel(doc, sel);
        const rectSet = new Set(rect.map(([r, c]) => r + ',' + c));
        const picked: Slots = rect.slice();
        for (const k of sel.extra) {
            const [r, c] = k.split(',').map(Number) as [number, number];
            if (doc.grid[r]?.[c] !== undefined && !rectSet.has(k)) picked.push([r, c]);
        }
        picked.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
        const idsOrder: ID[] = [];
        const seen = new Set<ID>();
        for (const [r, c] of picked) {
            const id = doc.grid[r]![c]!;
            if (!seen.has(id)) { seen.add(id); idsOrder.push(id); }
        }
        const all: Slots = [];
        for (const id of idsOrder) all.push(...regionSlots(doc.grid, id));
        if (!connected(all)) throw new Error('合并后的区域不连通（4-连通），无法合并');
        const keep = idsOrder[0]!;
        doc.cells[keep]!.runs = concatRuns(doc, idsOrder);
        for (const [r, c] of all) doc.grid[r]![c] = keep;
        for (const id of idsOrder) if (id !== keep) delete doc.cells[id];
        normalize(doc);
        return keep;
    }
    // header zone
    const slots = slotsOfSel(doc, sel);
    const idsOrder: ID[] = [];
    const seen = new Set<ID>();
    let target: ID | null = null;
    for (const [a, b] of slots) {
        const id = sel.zone === 'top' || sel.zone === 'bottom'
            ? doc.headers[sel.zone].tracks[sel.track]![b]!
            : doc.headers[sel.zone].tracks[sel.track]![a]!;
        if (id) {
            if (!target) target = id;
            if (!seen.has(id)) { seen.add(id); idsOrder.push(id); }
        }
    }
    if (!target) { target = uid(); doc.cells[target] = mkCell(); }
    doc.cells[target]!.runs = concatRuns(doc, idsOrder);
    for (const [a, b] of slots) {
        if (sel.zone === 'top' || sel.zone === 'bottom') doc.headers[sel.zone].tracks[sel.track]![b] = target;
        else doc.headers[sel.zone].tracks[sel.track]![a] = target;
    }
    normalize(doc);
    return target;
}

export function splitIds(doc: TableDoc, ids: ID[]): void {
    for (const id of ids) {
        // One shared "kept" flag across body -> tracks -> ext, so an id shared with a
        // corner extension detaches everywhere except the very first occurrence.
        let kept = false;
        const fresh = () => { const nid = uid(); doc.cells[nid] = mkCell(); return nid; };
        const slots = regionSlots(doc.grid, id);
        if (slots.length) kept = true;
        for (let i = 1; i < slots.length; i++) doc.grid[slots[i]![0]]![slots[i]![1]] = fresh();
        for (const s of SIDES) {
            const h = doc.headers[s];
            for (const row of h.tracks) {
                for (let i = 0; i < row.length; i++) {
                    if (row[i] !== id) continue;
                    if (kept) row[i] = fresh(); else kept = true;
                }
            }
        }
        for (const s of SIDES) {
            const h = doc.headers[s];
            if (!h.ext) continue;
            for (const v of CORNER_PERP[s]) {
                const grid = h.ext[v];
                if (!grid) continue;
                for (const row of grid) for (let i = 0; i < row.length; i++) {
                    if (row[i] !== id) continue;
                    if (kept) row[i] = fresh(); else kept = true;
                }
            }
        }
    }
    normalize(doc);
}

/** Turn one slot into its own (empty) cell; the remainder keeps the old cell, re-split if it fell apart. */
export function isolate(doc: TableDoc, r: number, c: number): ID {
    const old = doc.grid[r]![c]!;
    const rest = regionSlots(doc.grid, old).filter(([rr, cc]) => !(rr === r && cc === c));
    if (!rest.length) return old;
    const nid = uid();
    doc.cells[nid] = mkCell();
    doc.grid[r]![c] = nid;
    if (!connected(rest)) splitComponents(doc, old);
    normalize(doc);
    return nid;
}

export function insertRow(doc: TableDoc, at: number): void {
    if (doc.rows >= 200) throw new Error('已达最大行数 200');
    at = Math.max(0, Math.min(doc.rows, at));
    const old = doc.grid;
    const prev = at > 0 ? old[at - 1]! : null;
    const next = at < doc.rows ? old[at]! : null;
    const fresh: ID[] = [];
    for (let c = 0; c < doc.cols; c++) {
        if (prev && next && prev[c] === next[c]) fresh.push(prev[c]!);
        else { const id = uid(); doc.cells[id] = mkCell(); fresh.push(id); }
    }
    doc.grid = [...old.slice(0, at), fresh, ...old.slice(at)];
    doc.rows++;
    doc.rowHeights.splice(at, 0, doc.style.rowHeight);
    for (const s of ['left', 'right'] as const) {
        for (const row of doc.headers[s].tracks) {
            const a = at > 0 ? row[at - 1] : undefined;
            const b = at <= doc.rows - 2 ? row[at] : undefined;
            let v: ID | null;
            if (a !== undefined && a === b) v = a;
            else if (a === undefined || b === undefined) v = null;
            else v = null;
            row.splice(at, 0, v);
        }
    }
    normalize(doc);
}

export function insertCol(doc: TableDoc, at: number): void {
    if (doc.cols >= 60) throw new Error('已达最大列数 60');
    at = Math.max(0, Math.min(doc.cols, at));
    for (let r = 0; r < doc.rows; r++) {
        const row = doc.grid[r]!;
        const a = at > 0 ? row[at - 1] : undefined;
        const b = at < doc.cols ? row[at] : undefined;
        let v: ID;
        if (a !== undefined && a === b) v = a!;
        else { v = uid(); doc.cells[v] = mkCell(); }
        row.splice(at, 0, v);
    }
    doc.cols++;
    doc.colWidths.splice(at, 0, doc.style.colWidth);
    for (const s of ['top', 'bottom'] as const) {
        for (const row of doc.headers[s].tracks) {
            const a = at > 0 ? row[at - 1] : undefined;
            const b = at <= doc.cols - 2 ? row[at] : undefined;
            let v: ID | null;
            if (a !== undefined && a === b) v = a;
            else if (a === undefined || b === undefined) v = null;
            else v = null;
            row.splice(at, 0, v);
        }
    }
    normalize(doc);
}

export function removeRow(doc: TableDoc, r: number): void {
    if (doc.rows <= 1) throw new Error('至少保留一行');
    if (r < 0 || r >= doc.rows) throw new Error('行下标越界');
    doc.grid.splice(r, 1);
    doc.rowHeights.splice(r, 1);
    doc.rows--;
    for (const s of ['left', 'right'] as const)
        for (const row of doc.headers[s].tracks) row.splice(r, 1);
    normalize(doc);
}

export function removeCol(doc: TableDoc, c: number): void {
    if (doc.cols <= 1) throw new Error('至少保留一列');
    if (c < 0 || c >= doc.cols) throw new Error('列下标越界');
    for (const row of doc.grid) row.splice(c, 1);
    doc.colWidths.splice(c, 1);
    doc.cols--;
    for (const s of ['top', 'bottom'] as const)
        for (const row of doc.headers[s].tracks) row.splice(c, 1);
    normalize(doc);
}

/**
 * Move whole cells (drag). Destination cells displaced by the move are
 * relocated into the vacated slots: a displaced cell fills a vacated
 * connected component whole when sizes match, otherwise its content goes
 * to the first filled slot and the rest become new empty cells.
 */
export function moveRegions(doc: TableDoc, ids: ID[], dr: number, dc: number): void {
    const srcSlots: Slots = [];
    for (const id of ids) srcSlots.push(...regionSlots(doc.grid, id));
    if (!srcSlots.length) return;
    for (const [r, c] of srcSlots) {
        if (r + dr < 0 || c + dc < 0 || r + dr >= doc.rows || c + dc >= doc.cols)
            throw new Error('拖放目标超出表格边界');
    }
    const srcSet = new Set(ids);
    interface Snap { id: ID; slots: Slots; cell: Cell; }
    const snaps: Snap[] = ids.map(id => ({
        id,
        slots: regionSlots(doc.grid, id).map(([r, c]) => [r + dr, c + dc] as [number, number]),
        cell: doc.cells[id] ? { runs: doc.cells[id]!.runs.map(x => ({ text: x.text, style: x.style ? { ...x.style } : undefined })), style: doc.cells[id]!.style ? { ...doc.cells[id]!.style } : undefined } : mkCell(),
    }));
    const displacedOrder: ID[] = [];
    const displacedCells = new Map<ID, { slots: Slots; cell: Cell }>();
    for (const s of snaps) for (const [r, c] of s.slots) {
        const occ = doc.grid[r]![c]!;
        if (!srcSet.has(occ) && !displacedCells.has(occ)) {
            displacedCells.set(occ, {
                slots: regionSlots(doc.grid, occ),
                cell: doc.cells[occ] ?? mkCell(),
            });
            displacedOrder.push(occ);
        }
    }
    const grid = doc.grid as unknown as (ID | null)[][];
    for (const s of srcSlots) grid[s[0]]![s[1]] = null;
    for (const occ of displacedOrder) delete doc.cells[occ];
    for (const s of snaps) {
        doc.cells[s.id] = s.cell;
        for (const [r, c] of s.slots) grid[r]![c] = s.id;
    }
    const empty: Slots = [];
    for (let r = 0; r < doc.rows; r++) for (let c = 0; c < doc.cols; c++)
        if (!grid[r]![c]) empty.push([r, c]);
    const usedDisplaced = new Set<ID>();
    let firstFilled: ID | null = null;
    let di = 0;
    const nextDisplaced = () => {
        while (di < displacedOrder.length && usedDisplaced.has(displacedOrder[di]!)) di++;
        return di < displacedOrder.length ? displacedOrder[di]! : null;
    };
    for (const comp of components(empty)) {
        let placed = false;
        for (const occ of displacedOrder) {
            if (usedDisplaced.has(occ)) continue;
            if (displacedCells.get(occ)!.slots.length === comp.length) {
                usedDisplaced.add(occ);
                const cell = displacedCells.get(occ)!.cell;
                const nid = uid();
                doc.cells[nid] = cell;
                for (const [r, c] of comp) grid[r]![c] = nid;
                if (!firstFilled) firstFilled = nid;
                placed = true;
                break;
            }
        }
        if (placed) continue;
        const occ = nextDisplaced();
        comp.forEach(([r, c], i) => {
            const nid = uid();
            doc.cells[nid] = i === 0 && occ ? displacedCells.get(occ)!.cell : mkCell();
            grid[r]![c] = nid;
            if (i === 0 && !firstFilled) firstFilled = nid;
        });
        if (occ) usedDisplaced.add(occ);
    }
    // Displaced cells that got no vacated slot: keep their text in the first filled cell (space-joined, like merge).
    for (const occ of displacedOrder) {
        if (usedDisplaced.has(occ)) continue;
        const runs = displacedCells.get(occ)!.cell.runs;
        if (firstFilled && runs.length) {
            const target = doc.cells[firstFilled] ?? (doc.cells[firstFilled] = mkCell());
            if (plainOf(target.runs).trim()) target.runs.push({ text: ' ' });
            for (const r of runs) target.runs.push({ text: r.text, style: r.style ? { ...r.style } : undefined });
        }
    }
    normalize(doc);
}

/* ---------- header structural ops ---------- */

export function setHeaderEnabled(doc: TableDoc, side: Side, enabled: boolean): void {
    doc.headers[side].enabled = enabled;
    // normalize -> ensureExt clears this side's ext and perpendicular sides' ext toward it.
    normalize(doc);
}

export function addHeaderTrack(doc: TableDoc, side: Side): void {
    doc.headers[side].tracks.unshift(Array.from({ length: axisLen(doc, side) }, () => null));
    // Keep corner ext aligned: new track is outermost (index 0), shift ext the same way.
    // (1) own ext columns: new own track at index 0.
    ensureExt(doc, side);
    for (const perp of CORNER_PERP[side])
        for (const row of doc.headers[side].ext![perp]!) row.unshift(null);
    // (2) perpendicular sides' ext[side] rows: new perp track at index 0.
    for (const pSide of CORNER_PERP[side]) {
        const ext = doc.headers[pSide].ext;
        if (ext?.[side]) ext[side]!.unshift(Array.from({ length: doc.headers[pSide].tracks.length }, () => null));
    }
    normalize(doc);
}

export function removeHeaderTrack(doc: TableDoc, side: Side, track = 0): void {
    const h = doc.headers[side];
    if (h.tracks.length > 1) {
        const t = Math.max(0, Math.min(h.tracks.length - 1, track));
        h.tracks.splice(t, 1);
        // Splice ext on the OLD grids first; normalize's ensureExt would otherwise
        // left-align-copy and misalign columns when t > 0.
        for (const perp of CORNER_PERP[side])
            for (const row of doc.headers[side].ext?.[perp] ?? []) if (t < row.length) row.splice(t, 1);
        for (const pSide of CORNER_PERP[side]) {
            const ext = doc.headers[pSide].ext;
            if (ext?.[side] && t < ext[side]!.length) ext[side]!.splice(t, 1);
        }
    }
    normalize(doc);
}

/* ---------- corner extension (either band extends into their shared corner) ---------- */

/**
 * Open/close a corner extension from `side` toward perpendicular side `perp`.
 * On: at each own track, the first non-null header cell id in that track
 * fills every perp row (it reuses the existing cell — the corner is an
 * extension of that header cell, not a new independent cell) and clears the
 * opposite source at the same slots (a slot has at most one source).
 * Off: this side's ext toward `perp` is cleared.
 */
export function setCornerExt(doc: TableDoc, side: Side, perp: Side, on: boolean): void {
    ensureExt(doc, side);
    ensureExt(doc, perp);
    const h = doc.headers[side];
    const grid = h.ext![perp]!;
    const nOwn = h.tracks.length;
    const nPerp = doc.headers[perp].tracks.length;
    if (on) {
        const opp = doc.headers[perp].ext?.[side];
        for (let o = 0; o < nOwn; o++) {
            const id = h.tracks[o]?.find(x => x !== null) ?? null;
            for (let p = 0; p < nPerp; p++) {
                grid[p]![o] = id;
                // Only evict the opposite source when this side actually fills
                // the slot. Turning on from an all-null track must not erase
                // the other band's extension and leave the corner empty.
                if (id && opp?.[o]?.[p] !== undefined) opp[o]![p] = null;
            }
        }
    } else {
        for (const row of grid) row.fill(null);
    }
    normalize(doc);
}

export function validateExtensions(doc: TableDoc): string[] {
    const errs: string[] = [];
    for (const s of SIDES) {
        for (const p of CORNER_PERP[s]) {
            if (!doc.headers[p].enabled || !doc.headers[s].enabled) {
                const any = (doc.headers[s].ext?.[p] ?? []).some(row => row.some(Boolean));
                if (any) errs.push(`${s} 表头的角扩展在自身或 ${p} 表头未启用时存在`);
            }
        }
    }
    // Dual-source conflict: same corner slot filled from both bands.
    for (const sx of ['left', 'right'] as const) {
        for (const sy of ['top', 'bottom'] as const) {
            const A = doc.headers[sx].ext?.[sy];
            const B = doc.headers[sy].ext?.[sx];
            if (!A || !B) continue;
            for (let p = 0; p < (A?.length ?? 0); p++)
                for (let o = 0; o < (A[p]?.length ?? 0); o++)
                    if (A[p]![o] && B[o]?.[p]) errs.push(`${sx}/${sy} 角落同一槽位有双来源扩展`);
        }
    }
    return errs;
}

/* ---------- import validation + AI ops ---------- */

export interface ImportResult { doc?: TableDoc; errors: string[]; }

/** Report lossy repairs normalize() would silently make, so importers/AI can react instead of losing text quietly. */
function importPrecheck(o: Record<string, unknown>): string[] {
    const errs: string[] = [];
    const push = (m: string) => { if (!errs.includes(m)) errs.push(m); };
    const rows = o.rows as number, cols = o.cols as number;
    const grid = o.grid as unknown[][];
    if (Array.isArray(grid)) {
        if (grid.length !== rows || grid.some(r => !Array.isArray(r) || (r as unknown[]).length !== cols))
            push('grid 尺寸与 rows/cols 不一致，导入会补齐空白格或截断超出部分');
        const byId = new Map<ID, Slots>();
        grid.forEach((row, r) => {
            if (!Array.isArray(row)) return;
            row.forEach((id, c) => {
                if (typeof id !== 'string' || !id) return;
                const a = byId.get(id);
                if (a) a.push([r, c]); else byId.set(id, [[r, c]]);
            });
        });
        for (const [id, slots] of byId)
            if (slots.length > 1 && !connected(slots)) push(`正文单元格 ${id} 的槽位不连通（对角/分离出现），导入只会保留第一块的文本`);
    }
    const zoneOf = new Map<string, string>();
    const noteUse = (id: unknown, zone: string) => {
        if (typeof id !== 'string' || !id) return;
        const prev = zoneOf.get(id);
        if (prev && prev !== zone) push(`单元格 ID ${id} 同时出现在「${prev}」与「${zone}」，导入后副本会变成空白格`);
        else zoneOf.set(id, zone);
    };
    if (Array.isArray(grid)) grid.forEach(row => { if (Array.isArray(row)) row.forEach(id => noteUse(id, '正文')); });
    const headers = o.headers as Record<string, { enabled?: unknown; tracks?: unknown; ext?: Record<string, unknown> } | undefined> | undefined;
    if (headers) {
        for (const s of SIDES) {
            const h = headers[s];
            if (!h) continue;
            const zoneName = s === 'top' ? '上表头' : s === 'bottom' ? '下表头' : s === 'left' ? '左表头' : '右表头';
            if (Array.isArray(h.tracks)) {
                if (h.tracks.length > 6) push(`${zoneName}轨道数量 ${h.tracks.length} 超过上限 6`);
                const axisLen = (s === 'top' || s === 'bottom') ? Number(o.cols) : Number(o.rows);
                if (Number.isFinite(axisLen))
                    h.tracks.forEach((row, ti) => {
                        if (Array.isArray(row) && row.length !== axisLen)
                            push(`${zoneName}轨道${ti}长度 ${row.length} 与轴长度 ${axisLen} 不一致，导入会截断或补齐`);
                    });
                const seen = new Set<string>();
                for (const row of h.tracks) {
                    if (!Array.isArray(row)) continue;
                    let prev: string | null = null;
                    for (const v of row) {
                        noteUse(v, zoneName);
                        if (typeof v !== 'string' || !v) { prev = null; continue; }
                        if (v !== prev && seen.has(v)) push(`${zoneName}中单元格 ${v} 在非相邻位置重复出现，导入会把后面的段变成空白格`);
                        seen.add(v); prev = v;
                    }
                }
            }
            // Corner extensions from this side (either source band). Ext ids are
            // extensions of header cells, so they share this side's zone name.
            for (const v of CORNER_PERP[s]) {
                const perp = headers[v];
                const g = h.ext?.[v];
                if (!Array.isArray(g)) continue;
                const anyNonNull = g.some(r => Array.isArray(r) && r.some(x => typeof x === 'string' && x));
                const perpTracks = Array.isArray(perp?.tracks) ? perp.tracks.length : 0;
                const ownTracks = Array.isArray(h.tracks) ? h.tracks.length : 0;
                if (!Array.isArray(g) || g.length !== perpTracks || !g.every(r => Array.isArray(r) && r.length === ownTracks))
                    push(`${zoneName}的角扩展（${v}）尺寸应为 ${perpTracks}×${ownTracks}，导入会重排`);
                if (anyNonNull && (!perp || perp.enabled !== true || h.enabled !== true))
                    push(`${zoneName}的角扩展在自身或 ${v} 表头未启用时存在，导入会清空`);
                g.forEach(r => { if (Array.isArray(r)) r.forEach(id => noteUse(id, zoneName)); });
            }
        }
    }
    // Dual-source corner conflict: same slot filled from both bands.
    if (headers) {
        const extGrid = (s: string, v: string): unknown[][] | null => {
            const g = headers[s]?.ext?.[v];
            return Array.isArray(g) ? (g as unknown[][]) : null;
        };
        for (const sx of ['left', 'right'] as const) {
            for (const sy of ['top', 'bottom'] as const) {
                const A = extGrid(sx, sy), B = extGrid(sy, sx);
                if (!A || !B) continue;
                for (let p = 0; p < A.length; p++) {
                    if (!Array.isArray(A[p])) continue;
                    for (let oo = 0; oo < A[p]!.length; oo++) {
                        const a = A[p]![oo];
                        const b = Array.isArray(B[oo]) ? B[oo]![p] : undefined;
                        if (typeof a === 'string' && a && typeof b === 'string' && b)
                            push(`${sx}/${sy} 角落同一槽位有双来源扩展，导入只能保留一侧`);
                    }
                }
            }
        }
    }
    return errs.slice(0, 20);
}

export function validateImportDoc(input: unknown): ImportResult {
    const errors: string[] = [];
    if (!input || typeof input !== 'object') return { errors: ['文档不是 JSON 对象'] };
    const o = input as Record<string, unknown>;
    if (o.version !== 2) errors.push('version 必须为 2（旧版数据不兼容）');
    if (typeof o.rows !== 'number' || !Number.isInteger(o.rows) || o.rows < 1 || o.rows > 200) errors.push('rows 必须为 1..200 的整数');
    if (typeof o.cols !== 'number' || !Number.isInteger(o.cols) || o.cols < 1 || o.cols > 60) errors.push('cols 必须为 1..60 的整数');
    if (!Array.isArray(o.grid) || !o.grid.every(r => Array.isArray(r))) errors.push('grid 必须是二维数组');
    if (!o.cells || typeof o.cells !== 'object') errors.push('cells 必须是对象');
    if (!o.headers || typeof o.headers !== 'object') errors.push('headers 必须是对象');
    if (errors.length) return { errors };
    errors.push(...importPrecheck(o));
    if (errors.length) return { errors };
    try {
        const doc = cloneDoc(input as TableDoc);
        normalize(doc);
        return { doc, errors: [] };
    } catch (e) {
        return { errors: ['文档修复失败：' + (e instanceof Error ? e.message : String(e))] };
    }
}

export interface Op {
    type: string;
    [k: string]: unknown;
}

function reqInt(op: Op, k: string): number {
    const v = op[k];
    if (typeof v !== 'number' || !Number.isInteger(v)) throw new Error(`缺少整数参数 ${k}`);
    return v;
}

function opBounds(doc: TableDoc, zone: Zone, track: number, r: number, c: number, corner?: Corner): void {
    switch (zone) {
        case 'body':
            if (r < 0 || r >= doc.rows || c < 0 || c >= doc.cols) throw new Error('坐标越界');
            break;
        case 'top': case 'bottom':
            if (track < 0 || track >= doc.headers[zone].tracks.length) throw new Error('track 越界');
            if (c < 0 || c >= doc.cols) throw new Error('列下标越界');
            break;
        case 'left': case 'right':
            if (track < 0 || track >= doc.headers[zone].tracks.length) throw new Error('track 越界');
            if (r < 0 || r >= doc.rows) throw new Error('行下标越界');
            break;
        case 'corner': {
            if (!corner || !['tl', 'tr', 'bl', 'br'].includes(corner)) throw new Error('corner 必须是 tl/tr/bl/br');
            const side = corner === 'tl' || corner === 'bl' ? 'left' : 'right';
            const v = corner === 'tl' || corner === 'tr' ? 'top' : 'bottom';
            const g = doc.headers[side].ext?.[v] ?? [];
            if (r < 0 || r >= g.length || c < 0 || c >= (g[0]?.length ?? 0)) throw new Error('角格坐标越界');
            break;
        }
    }
}

function opRef(doc: TableDoc, op: Op): Ref {
    const zone = (op.zone === undefined ? 'body' : op.zone) as Zone;
    if (!['body', 'top', 'bottom', 'left', 'right', 'corner'].includes(zone)) throw new Error('zone 非法：' + String(op.zone));
    const r = reqInt(op, 'r');
    const c = reqInt(op, 'c');
    const corner = op.corner as Corner | undefined;
    let track = 0;
    if (zone === 'top' || zone === 'bottom' || zone === 'left' || zone === 'right') track = reqInt(op, 'track');
    opBounds(doc, zone, track, r, c, corner);
    return getRef(doc, zone, track, r, c, corner);
}

function ensureRefCell(doc: TableDoc, ref: Ref): ID {
    if (ref.id && doc.cells[ref.id]) return ref.id;
    const id = uid();
    doc.cells[id] = mkCell();
    setRefId(doc, ref, id);
    // refresh ref copy
    const fresh = getRef(doc, ref.zone, ref.track, ref.r, ref.c, ref.corner);
    ref.id = fresh.id;
    return id;
}

function sanitizeRuns(raw: unknown): RichTextRun[] {
    if (!Array.isArray(raw)) throw new Error('runs 必须是数组');
    return raw.map(r => {
        const o = r as Record<string, unknown>;
        const run: RichTextRun = { text: typeof o.text === 'string' ? o.text : '' };
        if (o.style && typeof o.style === 'object') run.style = o.style as RunStyle;
        return run;
    }).filter(r => r.text);
}

export function applyOps(doc: TableDoc, ops: Op[]): void {
    if (!Array.isArray(ops)) throw new Error('ops 必须是数组');
    if (ops.length > 200) throw new Error('ops 最多 200 条');
    const snap = cloneDoc(doc);
    try {
        ops.forEach((op, i) => {
            try {
                if (!op || typeof op !== 'object') throw new Error('op 不是对象');
                switch (op.type) {
                    case 'setText': {
                        const ref = opRef(doc, op);
                        const id = ensureRefCell(doc, ref);
                        if (typeof op.text !== 'string') throw new Error('text 必须是字符串');
                        doc.cells[id]!.runs = op.text ? [{ text: op.text }] : [];
                        break;
                    }
                    case 'setRuns': {
                        const ref = opRef(doc, op);
                        const id = ensureRefCell(doc, ref);
                        doc.cells[id]!.runs = sanitizeRuns(op.runs);
                        break;
                    }
                    case 'merge': {
                        const zone = (op.zone === undefined ? 'body' : op.zone) as Zone;
                        if (!['body', 'top', 'bottom', 'left', 'right', 'corner'].includes(zone)) throw new Error('zone 非法：' + String(op.zone));
                        const pair = (k: string): [number, number] => {
                            const v = op[k];
                            if (!Array.isArray(v) || v.length !== 2 || !v.every(x => typeof x === 'number' && Number.isInteger(x)))
                                throw new Error(`${k} 必须是 [整数, 整数]`);
                            return [v[0] as number, v[1] as number];
                        };
                        const a = pair('a'), b = pair('b');
                        const corner = op.corner as Corner | undefined;
                        let track = 0;
                        if (zone === 'top' || zone === 'bottom' || zone === 'left' || zone === 'right') track = reqInt(op, 'track');
                        opBounds(doc, zone, track, a[0], a[1], corner);
                        opBounds(doc, zone, track, b[0], b[1], corner);
                        const sel: Sel = { zone, track, corner, a, b, extra: [] };
                        mergeSel(doc, sel);
                        break;
                    }
                    case 'split': {
                        const ref = opRef(doc, op);
                        if (!ref.id) throw new Error('该位置没有单元格');
                        splitIds(doc, [ref.id]);
                        break;
                    }
                    case 'isolate': {
                        const r = reqInt(op, 'r'), c = reqInt(op, 'c');
                        if (r < 0 || r >= doc.rows || c < 0 || c >= doc.cols) throw new Error('坐标越界');
                        isolate(doc, r, c);
                        break;
                    }
                    case 'insertRow': {
                        const at = reqInt(op, 'at');
                        if (at < 0 || at > doc.rows) throw new Error('插入位置越界');
                        insertRow(doc, at);
                        break;
                    }
                    case 'insertCol': {
                        const at = reqInt(op, 'at');
                        if (at < 0 || at > doc.cols) throw new Error('插入位置越界');
                        insertCol(doc, at);
                        break;
                    }
                    case 'deleteRow': removeRow(doc, reqInt(op, 'r')); break;
                    case 'deleteCol': removeCol(doc, reqInt(op, 'c')); break;
                    case 'setStyle': {
                        const ref = opRef(doc, op);
                        if (!op.style || typeof op.style !== 'object') throw new Error('style 必须是对象');
                        const id = ensureRefCell(doc, ref);
                        const patch = op.style as CellStyle;
                        doc.cells[id]!.style = { ...doc.cells[id]!.style, ...patch };
                        break;
                    }
                    case 'setHeader': {
                        const side = op.side as Side;
                        if (!SIDES.includes(side)) throw new Error('side 必须是 top/bottom/left/right');
                        if (typeof op.enabled === 'boolean') setHeaderEnabled(doc, side, op.enabled);
                        if (typeof op.tracks === 'number') {
                            const h = doc.headers[side];
                            const want = Math.max(1, Math.min(6, Math.floor(op.tracks)));
                            while (h.tracks.length < want) addHeaderTrack(doc, side);
                            while (h.tracks.length > want) removeHeaderTrack(doc, side, 0);
                        }
                        break;
                    }
                    default: throw new Error('未知操作类型：' + String(op.type));
                }
            } catch (e) {
                throw new Error(`op[${i}] ${String(op.type)} 失败：${e instanceof Error ? e.message : String(e)}`);
            }
            normalize(doc);
        });
    } catch (e) {
        // Atomic: restore the doc in place so callers never see partial edits after a failure.
        for (const k of Object.keys(doc)) delete (doc as unknown as Record<string, unknown>)[k];
        Object.assign(doc, snap);
        throw e;
    }
}

const trunc = (s: string, n: number) => (s.length > n ? s.slice(0, n) + '…' : s);

export function summarizeDoc(doc: TableDoc): Record<string, unknown> {
    const bodyCells: { id: string; slots: [number, number][]; text: string }[] = [];
    const seen = new Set<ID>();
    for (let r = 0; r < doc.rows; r++) for (let c = 0; c < doc.cols; c++) {
        const id = doc.grid[r]![c]!;
        if (seen.has(id)) continue;
        seen.add(id);
        bodyCells.push({ id, slots: regionSlots(doc.grid, id), text: trunc(plainOf(doc.cells[id]?.runs ?? []), 120) });
    }
    const hdText = (side: Side) => doc.headers[side].tracks.map(row =>
        row.map(id => (id ? trunc(plainOf(doc.cells[id]?.runs ?? []), 40) : null)));
    const extText = (side: Side) => Object.fromEntries(CORNER_PERP[side].map(v => [
        v,
        (doc.headers[side].ext?.[v] ?? []).map(row => row.map(id => (id ? trunc(plainOf(doc.cells[id]?.runs ?? []), 40) : null))),
    ]));
    return {
        rows: doc.rows, cols: doc.cols,
        colWidths: doc.colWidths, rowHeights: doc.rowHeights,
        bodyCells,
        headers: {
            top: { enabled: doc.headers.top.enabled, tracks: hdText('top'), ext: extText('top') },
            bottom: { enabled: doc.headers.bottom.enabled, tracks: hdText('bottom'), ext: extText('bottom') },
            left: { enabled: doc.headers.left.enabled, tracks: hdText('left'), ext: extText('left') },
            right: { enabled: doc.headers.right.enabled, tracks: hdText('right'), ext: extText('right') },
        },
        style: {
            font: doc.style.font, size: doc.style.size, color: doc.style.color, bg: doc.style.bg,
            lineColor: doc.style.lineColor, headerBreadth: doc.style.headerBreadth,
        },
    };
}
