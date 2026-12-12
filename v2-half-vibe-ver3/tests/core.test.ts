import { describe, expect, test } from 'bun:test';
import {
    addHeaderTrack, applyOps, cloneDoc, components, connected, createTable, getRef, insertRow, isolate,
    mergeSel, mkDoc, moveRegions, normalize, outlinePath, plainOf, regionSlots, removeCol,
    removeRow, selIds, setCornerExt, setCornerId, setHeaderEnabled, splitIds, summarizeDoc, tickSegments,
    validateExtensions, validateImportDoc,
    type Sel, type TableDoc,
} from '../src/core/index';
import { layoutText } from '../src/core/text';
import { computeLayout } from '../src/core/render';

function setText(doc: TableDoc, r: number, c: number, text: string) {
    const id = doc.grid[r]![c]!;
    doc.cells[id]!.runs = text ? [{ text }] : [];
    return id;
}
function bodySel(a: [number, number], b: [number, number], extra: string[] = []): Sel {
    return { zone: 'body', track: -1, a, b, extra };
}

describe('geometry', () => {
    test('components: L connected, diagonal not', () => {
        expect(connected([[0, 0], [1, 0], [1, 1]])).toBe(true);
        expect(connected([[0, 0], [1, 1]])).toBe(false);
        expect(components([[0, 0], [0, 1], [2, 2]]).length).toBe(2);
    });
    test('outlinePath: O-ring has a hole subpath, L is one loop', () => {
        const X = [0, 10, 20, 30], Y = [0, 10, 20, 30];
        const ring: [number, number][] = [];
        for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) if (!(r === 1 && c === 1)) ring.push([r, c]);
        const d = outlinePath(ring, X, Y);
        expect((d.match(/M/g) ?? []).length).toBe(2);
        const dl = outlinePath([[0, 0], [1, 0], [1, 1]], X, Y);
        expect((dl.match(/M/g) ?? []).length).toBe(1);
        expect(dl.endsWith('Z')).toBe(true);
    });
});

describe('merge / split / isolate', () => {
    test('merge L-shape concatenates content in reading order', () => {
        const doc = mkDoc(3, 3);
        setText(doc, 0, 0, '甲'); setText(doc, 0, 1, '乙'); setText(doc, 1, 0, '丙'); setText(doc, 1, 1, '丁');
        mergeSel(doc, bodySel([0, 0], [1, 1]));
        const id = doc.grid[0]![0]!;
        expect(regionSlots(doc.grid, id).length).toBe(4);
        expect(plainOf(doc.cells[id]!.runs)).toBe('甲 乙 丙 丁');
    });
    test('merge disconnected picks throws', () => {
        const doc = mkDoc(3, 3);
        expect(() => mergeSel(doc, bodySel([0, 0], [0, 0], ['2,2']))).toThrow();
    });
    test('isolate bridge cell splits remainder, content stays first', () => {
        const doc = mkDoc(1, 3);
        const a = doc.grid[0]![0]!;
        const victim = doc.grid[0]![1]!;
        doc.grid[0]![1] = a; doc.grid[0]![2] = a;
        doc.cells[a]!.runs = [{ text: '桥' }];
        delete doc.cells[victim];
        const nid = isolate(doc, 0, 1);
        expect(doc.grid[0]![1]).toBe(nid);
        expect(plainOf(doc.cells[nid]!.runs)).toBe('');
        expect(plainOf(doc.cells[doc.grid[0]![0]!]!.runs)).toBe('桥');
        expect(doc.grid[0]![2]).not.toBe(doc.grid[0]![0]);
        expect(plainOf(doc.cells[doc.grid[0]![2]!]!.runs)).toBe('');
    });
    test('splitIds splits merged cell to singles keeping first content', () => {
        const doc = mkDoc(2, 2);
        const a = doc.grid[0]![0]!; doc.grid[0]![1] = a; doc.grid[1]![0] = a; doc.grid[1]![1] = a;
        doc.cells[a]!.runs = [{ text: '全部' }];
        splitIds(doc, [a]);
        const ids = new Set([doc.grid[0]![0], doc.grid[0]![1], doc.grid[1]![0], doc.grid[1]![1]]);
        expect(ids.size).toBe(4);
        expect(plainOf(doc.cells[doc.grid[0]![0]!]!.runs)).toBe('全部');
    });
});

describe('row/col ops', () => {
    test('insertRow stretches a crossing merged cell', () => {
        const doc = mkDoc(2, 2);
        const a = doc.grid[0]![0]!; doc.grid[1]![0] = a;
        const { } = doc;
        applyOps(doc, [{ type: 'insertRow', at: 1 }]);
        expect(doc.rows).toBe(3);
        expect(doc.grid[1]![0]).toBe(a);
        expect(doc.grid[1]![1]).not.toBe(doc.grid[0]![1]);
    });
    test('deleteRow disconnecting a U splits it, content first', () => {
        const doc = mkDoc(2, 3);
        const u = doc.grid[0]![0]!;
        doc.grid[0]![1] = u; doc.grid[0]![2] = u; doc.grid[1]![0] = u; doc.grid[1]![2] = u;
        doc.cells[u]!.runs = [{ text: 'U' }];
        removeRow(doc, 0);
        expect(doc.grid[0]![0]).toBe(u);
        expect(plainOf(doc.cells[u]!.runs)).toBe('U');
        expect(doc.grid[0]![2]).not.toBe(u);
        expect(plainOf(doc.cells[doc.grid[0]![2]!]!.runs)).toBe('');
    });
    test('removeCol last column throws', () => {
        const doc = mkDoc(2, 1);
        expect(() => removeCol(doc, 0)).toThrow();
        expect(() => removeRow(mkDoc(1, 2), 0)).toThrow();
    });
});

describe('normalize / import', () => {
    test('disconnected import region is split without copying runs', () => {
        const doc = mkDoc(2, 3);
        const a = doc.grid[0]![0]!;
        doc.grid[0]![2] = a;
        doc.grid[1]![0] = doc.grid[1]![2]!; // unrelated noise keeps shape valid-ish
        doc.cells[a]!.runs = [{ text: '原' }];
        normalize(doc);
        expect(doc.grid[0]![2]).not.toBe(a);
        expect(plainOf(doc.cells[a]!.runs)).toBe('原');
        expect(plainOf(doc.cells[doc.grid[0]![2]!]!.runs)).toBe('');
    });
    test('header non-contiguous repeat gets a new empty cell; orphans removed', () => {
        const doc = mkDoc(2, 3);
        const h = { id: 'hx' };
        doc.headers.top.enabled = true;
        doc.headers.top.tracks = [[h.id, null, h.id]];
        doc.cells[h.id] = { runs: [{ text: 'H' }] };
        doc.cells['orphan'] = { runs: [{ text: 'x' }] };
        normalize(doc);
        expect(doc.headers.top.tracks[0]![2]).not.toBe(h.id);
        expect(plainOf(doc.cells[doc.headers.top.tracks[0]![2]!]!.runs)).toBe('');
        expect(doc.cells['orphan']).toBeUndefined();
    });
    test('validateImportDoc rejects bad shapes, accepts and repairs good ones', () => {
        expect(validateImportDoc({ version: 1 }).errors.length).toBeGreaterThan(0);
        expect(validateImportDoc(42).errors.length).toBeGreaterThan(0);
        const good = mkDoc(2, 2);
        const res = validateImportDoc(cloneDoc(good));
        expect(res.errors).toEqual([]);
        expect(res.doc?.rows).toBe(2);
    });
});

describe('text layout inside polyominoes', () => {
    test('L-shape: glyphs stay in row intervals, never in the notch', () => {
        const doc = mkDoc(3, 3);
        doc.colWidths = [50, 50, 50]; doc.rowHeights = [30, 30, 30];
        const id = doc.grid[0]![0]!;
        // L rotated: (0,0)(0,1)(0,2)(1,2)(2,2)
        for (const [r, c] of [[0, 1], [0, 2], [1, 2], [2, 2]] as [number, number][]) {
            doc.grid[r]![c] = id;
        }
        doc.cells[id]!.runs = [{ text: '甲乙丙丁戊己庚辛壬癸'.repeat(3) }];
        normalize(doc);
        const core = createTable({ mode: 'render', doc });
        const L = core.layout();
        const laid = L.cells.find(c => c.id === id)!;
        expect(laid).toBeTruthy();
        for (const g of laid.glyphs) {
            const r = Math.floor((g.bandY - L.by) / 30);
            if (r === 1 || r === 2) expect(g.x).toBeGreaterThanOrEqual(L.X[2]! + 7);
            expect(g.x + g.w).toBeLessThanOrEqual(L.bx + 150);
        }
        expect(laid.glyphs.length).toBeGreaterThan(10);
    });
    test('O-ring: glyphs avoid the center hole', () => {
        const doc = mkDoc(3, 3);
        doc.colWidths = [60, 60, 60]; doc.rowHeights = [40, 40, 40];
        const id = doc.grid[0]![0]!;
        for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++)
            if (!(r === 1 && c === 1)) doc.grid[r]![c] = id;
        doc.cells[id]!.runs = [{ text: '环绕文字环绕文字环绕文字环绕' }];
        normalize(doc);
        const core = createTable({ mode: 'render', doc });
        const L = core.layout();
        const laid = L.cells.find(c => c.id === id)!;
        const hole = { x0: L.X[1]!, x1: L.X[2]!, y0: L.Y[1]!, y1: L.Y[2]! };
        for (const g of laid.glyphs) {
            const cx = g.x + g.w / 2, cy = g.bandY + g.lineH / 2;
            const inHole = cx > hole.x0 && cx < hole.x1 && cy > hole.y0 && cy < hole.y1;
            expect(inHole).toBe(false);
        }
    });
    test('long latin word wraps across lines; tiny cell overflows with ellipsis', () => {
        const doc = mkDoc(1, 1);
        doc.colWidths = [48]; doc.rowHeights = [80];
        const id = doc.grid[0]![0]!;
        doc.cells[id]!.runs = [{ text: 'supercalifragilisticexpialidocious and more text here' }];
        const core = createTable({ mode: 'render', doc });
        const laid = core.layout().cells.find(c => c.id === id)!;
        expect(new Set(laid.glyphs.map(g => g.bandY)).size).toBeGreaterThan(1);

        const tiny = mkDoc(1, 1);
        tiny.colWidths = [30]; tiny.rowHeights = [20];
        const tid = tiny.grid[0]![0]!;
        tiny.cells[tid]!.runs = [{ text: '这是一个放不下的长文本内容溢出测试字符串' }];
        const tcore = createTable({ mode: 'render', doc: tiny });
        const tlaid = tcore.layout().cells.find(c => c.id === tid)!;
        expect(tlaid.textLayout.overflow).toBe(true);
        expect(tlaid.glyphs[tlaid.glyphs.length - 1]!.ch).toBe('…');
    });
});

describe('ticks and header lines', () => {
    test('tickSegments: no arms inside same cell, arms between different cells, none at outer corner', () => {
        const doc = mkDoc(2, 2);
        const a = doc.grid[0]![0]!; doc.grid[0]![1] = a; // top row merged
        const X = [0, 50, 100], Y = [0, 40, 80];
        const segs = tickSegments(doc, X, Y);
        // interior point (50,40): above cells same (A|A) -> no up arm; below B|C differ -> down arm
        expect(segs.some(s => s.x1 === 50 && s.y1 === 40 && s.x2 === 50 && s.y2 > 40)).toBe(true);
        expect(segs.some(s => s.x1 === 50 && s.y1 === 40 && s.y2 < 40)).toBe(false);
        // top-edge point (50,0): no down arm because BL==BR (merged)
        expect(segs.some(s => s.x1 === 50 && s.y1 === 0)).toBe(false);
        // outer corner
        expect(segs.some(s => s.x1 === 0 && s.y1 === 0)).toBe(false);
        // left/right arms at interior point across A|B horizontally: point (50,40) TL=A BL=C differ -> left arm
        expect(segs.some(s => s.x1 === 50 && s.y1 === 40 && s.x2 < 50)).toBe(true);
    });
    test('header internal lines: segment with gap + inward tick only inside outer span', () => {
        const doc = mkDoc(2, 4);
        doc.headers.top.enabled = true;
        const A = 'hA', B = 'hB', C = 'hC', D = 'hD', E = 'hE';
        for (const id of [A, B, C, D, E]) doc.cells[id] = { runs: [{ text: id }] };
        doc.headers.top.tracks = [[A, A, null, null], [B, C, D, E]];
        normalize(doc);
        const core = createTable({ mode: 'render', doc });
        const L = core.layout();
        const y = doc.style.padding + doc.style.headerBreadth;
        const seg = L.lines.find(s => s.y1 === y && s.y2 === y);
        expect(seg).toBeTruthy();
        // ends before X[2] (gap), starts at bx (no leading gap)
        expect(seg!.x1).toBe(L.bx);
        expect(seg!.x2).toBeLessThan(L.X[2]!);
        // tick down at X[1] (B|C boundary inside segment)
        expect(L.lines.some(s => s.x1 === L.X[1] && s.y1 === y && s.y2 === y + Math.min(doc.style.tick, doc.style.headerBreadth))).toBe(true);
        // no tick at X[3] since outer track has no segment there
        expect(L.lines.some(s => s.x1 === L.X[3] && s.y1 === y)).toBe(false);
    });
    test('extension validation + clearing on disable', () => {
        const doc = mkDoc(2, 2);
        doc.headers.left.enabled = true;
        doc.headers.left.tracks = [[null, null]];
        doc.headers.top.enabled = true;
        doc.headers.top.tracks = [[null, null]];
        normalize(doc);
        setCornerId(doc, 'tl', 0, 0, 'cornerX');
        doc.cells['cornerX'] = { runs: [{ text: '角' }] };
        normalize(doc);
        expect(validateExtensions(doc)).toEqual([]);
        setHeaderEnabled(doc, 'top', false);
        expect(validateExtensions(doc)).toEqual([]);
        expect(doc.headers.left.ext!.top!.flat().every(v => v === null)).toBe(true);
        // manually re-add while disabled -> validation catches it before normalize
        doc.headers.left.ext!.top![0]![0] = 'cornerX';
        expect(validateExtensions(doc).length).toBe(1);
    });

    test('dual-source corners: top/bottom extend sideways, conflict last-wins, disable clears', () => {
        const doc = mkDoc(2, 2);
        doc.headers.top.enabled = true;
        doc.headers.top.tracks = [['ta', 'tb']];
        doc.headers.left.enabled = true;
        doc.headers.left.tracks = [['la', null]];
        doc.headers.right.enabled = true;
        doc.headers.right.tracks = [[null, null]];
        doc.headers.bottom.enabled = true;
        doc.headers.bottom.tracks = [[null, null]];
        doc.cells['ta'] = { runs: [{ text: 'TA' }] };
        doc.cells['tb'] = { runs: [{ text: 'TB' }] };
        doc.cells['la'] = { runs: [{ text: 'LA' }] };
        normalize(doc);
        // top header extends left: the tl corner shows top track 0's first cell 'ta'
        setCornerExt(doc, 'top', 'left', true);
        expect(doc.headers.top.ext!.left![0]![0]).toBe('ta');
        expect(validateExtensions(doc)).toEqual([]);
        expect(() => computeLayout(doc)).not.toThrow();
        // left header extends up instead: evicts the top source at the same corner
        setCornerExt(doc, 'left', 'top', true);
        expect(doc.headers.left.ext!.top![0]![0]).toBe('la');
        expect(doc.headers.top.ext!.left![0]![0]).toBeNull();
        expect(validateExtensions(doc)).toEqual([]);
        expect(() => computeLayout(doc)).not.toThrow();
        // disabling the perpendicular (left) header clears the top extension too
        setCornerExt(doc, 'top', 'left', true);
        setHeaderEnabled(doc, 'left', false);
        expect(doc.headers.top.ext!.left!.flat().every(v => v === null)).toBe(true);
        expect(validateExtensions(doc)).toEqual([]);
    });

    test('corner lines stay physical on bottom/right quadrants (span min/max pin)', () => {
        // left band extends down across BOTH bottom perp rows: the boundary segment at
        // x=bx must span the full corner height. Pre-fix index-ordered endpoints
        // collapsed to y1<=y0 and the segment vanished entirely.
        const doc = mkDoc(2, 2);
        doc.headers.bottom.enabled = true;
        doc.headers.bottom.tracks = [[null, null], ['ba', 'bb']];
        doc.headers.left.enabled = true;
        doc.headers.left.tracks = [['la', null]];
        doc.cells['ba'] = { runs: [{ text: 'BA' }] };
        doc.cells['bb'] = { runs: [{ text: 'BB' }] };
        doc.cells['la'] = { runs: [{ text: 'LA' }] };
        normalize(doc);
        setCornerExt(doc, 'left', 'bottom', true);
        const L = computeLayout(doc);
        const hb = doc.style.headerBreadth; // 36
        const bx = doc.style.padding + hb; // left 1 track
        const yBot = L.by + L.bodyH;
        // boundary line is continuous (no gap insets/trim) across both perp rows
        const seg = L.lines.find(s => s.x1 === bx && s.x2 === bx && Math.abs(s.y1 - yBot) < 0.001 && Math.abs(s.y2 - (yBot + 2 * hb)) < 0.001);
        expect(seg, 'bottom-left vertical boundary segment spans both perp rows continuously').toBeDefined();
        // junction tick protrudes into the perp (bottom) band at the track junction
        const tickSeg = L.lines.find(s => s.x1 === bx && s.y1 === s.y2 && Math.abs(s.y1 - (yBot + hb)) < 0.001 && Math.abs(s.x2 - (bx + 12)) < 0.001);
        expect(tickSeg, 'junction tick into perp band').toBeDefined();
        // every drawn segment is axis-aligned and non-degenerate
        for (const s of L.lines) {
            expect(s.x1 === s.x2 || s.y1 === s.y2).toBe(true);
            expect(Math.hypot(s.x2 - s.x1, s.y2 - s.y1) > 0).toBe(true);
        }
    });

    test('top internal line trimmed next to left corner extension', () => {
        const doc = mkDoc(2, 2);
        doc.headers.top.enabled = true;
        doc.headers.top.tracks = [['ta', 'tb'], ['tc', 'td']];
        doc.headers.left.enabled = true;
        doc.headers.left.tracks = [['la', 'lb']];
        for (const id of ['ta', 'tb', 'tc', 'td']) doc.cells[id] = { runs: [{ text: id }] };
        doc.cells['la'] = { runs: [{ text: 'LA' }] };
        doc.cells['lb'] = { runs: [{ text: 'LB' }] };
        normalize(doc);
        setCornerExt(doc, 'left', 'top', true);
        const L = computeLayout(doc);
        const hb = doc.style.headerBreadth;
        const bx = doc.style.padding + hb;
        const y = doc.style.padding + hb; // internal line between top tracks
        const seg = L.lines.find(s => s.y1 === y && s.y2 === y && s.x1 >= bx - 0.001 && s.x1 < bx + 400);
        expect(seg, 'top internal segment exists').toBeDefined();
        expect(seg!.x1).toBeGreaterThanOrEqual(bx + 34 - 0.001); // trim = tick*2+gap = 34
    });

    test('normalize caps col/row sizes at 800 (matches resize drag clamp)', () => {
        const doc = mkDoc(1, 2);
        doc.colWidths = [1200, 132];
        doc.rowHeights = [1200];
        normalize(doc);
        expect(doc.colWidths[0]).toBe(800);
        expect(doc.rowHeights[0]).toBe(800);
    });

    test('splitIds detaches ALL later occurrences incl corner ext (shared kept flag)', () => {
        const doc = mkDoc(2, 2);
        doc.headers.top.enabled = true;
        doc.headers.top.tracks = [['ta', 'tb'], ['tc', 'td']];
        doc.headers.left.enabled = true;
        doc.headers.left.tracks = [['la', 'lb']];
        for (const id of ['ta', 'tb', 'tc', 'td']) doc.cells[id] = { runs: [{ text: id }] };
        doc.cells['la'] = { runs: [{ text: 'LA' }] };
        doc.cells['lb'] = { runs: [{ text: 'LB' }] };
        normalize(doc);
        setCornerExt(doc, 'left', 'top', true); // ext.top = [['la','lb'],['la','lb']] (2 perp rows, same own id)
        expect(doc.headers.left.ext!.top![1]![0]).toBe('la');
        splitIds(doc, ['la']);
        // second own-track occurrence in ext must be a fresh EMPTY cell, not 'la'
        expect(doc.headers.left.ext!.top![0]![0]).not.toBe('la');
        expect(doc.headers.left.ext!.top![1]![0]).not.toBe('la');
        expect(plainOf(doc.cells[doc.headers.left.ext!.top![0]![0]!]!.runs)).toBe('');
        expect(plainOf(doc.cells['la']!.runs)).toBe('LA');
    });

    test('normalize: header id repeated across tracks mints new empty cell', () => {
        const doc = mkDoc(2, 2);
        doc.headers.top.enabled = true;
        doc.headers.top.tracks = [['h', null], ['h', null]];
        doc.cells['h'] = { runs: [{ text: 'H' }] };
        normalize(doc);
        expect(doc.headers.top.tracks[0]![0]).toBe('h');
        expect(doc.headers.top.tracks[1]![0]).not.toBe('h');
        expect(plainOf(doc.cells[doc.headers.top.tracks[1]![0]!]!.runs)).toBe('');
    });

    test('trailing hard breaks alone do not overflow into ellipsis', () => {
        const bands = [0, 1, 2, 3].map(i => ({ y: i * 20, h: 20, intervals: [{ x0: 0, x1: 200 }] }));
        const tl = layoutText([{ text: 'A\n\n\n\n' }], bands, { font: 'sans-serif', size: 12, color: '#000' }, 'left', 'top');
        expect(tl.overflow).toBe(false);
        expect(tl.glyphs.some(g => g.ch === '…')).toBe(false);
        expect(tl.glyphs.map(g => g.ch).join('')).toBe('A');
    });

    test('validateImportDoc repairs null cell entry instead of dropping whole doc', () => {
        const doc = mkDoc(2, 2);
        const id = doc.grid[0]![0]!;
        doc.cells[id] = null as never;
        const res = validateImportDoc(doc);
        expect(res.doc).toBeDefined();
        expect(res.doc!.cells[id]).toBeDefined();
        expect(Array.isArray(res.doc!.cells[id]!.runs)).toBe(true);
    });

    test('validateImportDoc flags cross-track header id reuse', () => {
        const doc = mkDoc(2, 2);
        doc.headers.top.enabled = true;
        doc.headers.top.tracks = [['h', null], ['h', null]];
        doc.cells['h'] = { runs: [{ text: 'H' }] };
        const res = validateImportDoc(doc);
        expect(res.errors.some(e => e.includes('重复'))).toBe(true);
    });
});

describe('moveRegions', () => {
    test('swap-like move fills vacated slots, no overlap, content preserved once', () => {
        const doc = mkDoc(2, 2);
        setText(doc, 0, 0, 'A'); setText(doc, 0, 1, 'B'); setText(doc, 1, 0, 'C'); setText(doc, 1, 1, 'D');
        const a = doc.grid[0]![0]!;
        moveRegions(doc, [a], 0, 1);
        expect(doc.grid[0]![1]).toBe(a);
        const texts = [doc.grid[0]![0], doc.grid[0]![1], doc.grid[1]![0], doc.grid[1]![1]]
            .map(id => plainOf(doc.cells[id!]!.runs)).sort();
        expect(texts).toEqual(['A', 'B', 'C', 'D']);
        expect(() => moveRegions(doc, [doc.grid[0]![0]!], -1, 0)).toThrow();
    });
    test('merged 1x2 moving right displaces single cell into vacated slot', () => {
        const doc = mkDoc(1, 3);
        const m = doc.grid[0]![0]!; doc.grid[0]![1] = m;
        doc.cells[m]!.runs = [{ text: 'M' }];
        const c = doc.grid[0]![2]!; doc.cells[c]!.runs = [{ text: 'C' }];
        moveRegions(doc, [m], 0, 1);
        expect(doc.grid[0]![1]).toBe(m);
        expect(doc.grid[0]![2]).toBe(m);
        expect(plainOf(doc.cells[doc.grid[0]![0]!]!.runs)).toBe('C');
    });
});

describe('core controller (headless)', () => {
    test('transact + undo/redo + rollback on throw', () => {
        const doc = mkDoc(2, 2);
        const core = createTable({ mode: 'render', doc });
        let errors = 0;
        core.on('error', () => { errors++; });
        expect(core.transact('t', d => { d.cells[d.grid[0]![0]!]!.runs = [{ text: 'hi' }]; })).toBe(true);
        expect(core.doc().cells[core.doc().grid[0]![0]!]!.runs[0]!.text).toBe('hi');
        expect(core.canUndo()).toBe(true);
        core.undo();
        expect(plainOf(core.doc().cells[core.doc().grid[0]![0]!]!.runs)).toBe('');
        core.redo();
        expect(plainOf(core.doc().cells[core.doc().grid[0]![0]!]!.runs)).toBe('hi');
        expect(core.transact('boom', () => { throw new Error('nope'); })).toBe(false);
        expect(errors).toBe(1);
        expect(plainOf(core.doc().cells[core.doc().grid[0]![0]!]!.runs)).toBe('hi');
    });
    test('redo during a changed edit does not brick the doc', () => {
        const doc = mkDoc(2, 2);
        const core = createTable({ mode: 'editable', doc });
        core.transact('t', d => { d.cells[d.grid[0]![0]!]!.runs = [{ text: 'v1' }]; });
        core.undo(); // future now holds the v1 state
        expect(core.canRedo()).toBe(true);
        const ref = getRef(core.doc(), 'body', -1, 0, 1);
        expect(core.beginEdit(ref)).toBe(true);
        core.applyEditRuns([{ text: 'edited' }]); // changed edit: committing clears future
        core.redo(); // must no-op, not pop undefined into doc
        expect(core.doc()).toBeDefined();
        expect(core.doc().version).toBe(2);
        expect(plainOf(core.doc().cells[core.doc().grid[0]![1]!]!.runs)).toBe('edited');
        core.commitEdit();
        expect(plainOf(core.doc().cells[core.doc().grid[0]![1]!]!.runs)).toBe('edited');
    });
    test('cancel edit restores only the edited runs, keeps toolbar transacts', () => {
        const doc = mkDoc(2, 2);
        const core = createTable({ mode: 'editable', doc });
        const ref = getRef(doc, 'body', -1, 0, 0);
        expect(core.beginEdit(ref)).toBe(true);
        core.applyEditRuns([{ text: 'draft' }]);
        // toolbar-style transact during the edit session (align on the editing cell)
        core.transact('align', d => {
            const cell = d.cells[d.grid[0]![0]!]!;
            cell.style = { ...(cell.style ?? {}), align: 'right' };
        });
        core.cancelEdit();
        const cell = core.doc().cells[core.doc().grid[0]![0]!]!;
        expect(plainOf(cell.runs)).toBe(''); // draft discarded
        expect(cell.style?.align).toBe('right'); // transact survives the cancel
    });
    test('selection merge/split via core ops + applyOps + summarize', () => {
        const doc = mkDoc(2, 2);
        setText(doc, 0, 0, '一'); setText(doc, 0, 1, '二');
        const core = createTable({ mode: 'editable', doc });
        core.setSelection(bodySel([0, 0], [0, 1]));
        expect(core.mergeSelection()).toBe(true);
        expect(regionSlots(core.doc().grid, core.doc().grid[0]![0]!).length).toBe(2);
        expect(plainOf(core.doc().cells[core.doc().grid[0]![0]!]!.runs)).toBe('一 二');
        expect(core.splitSelection()).toBe(true);
        expect(core.doc().grid[0]![0]).not.toBe(core.doc().grid[0]![1]);
        expect(core.applyOps([{ type: 'setText', zone: 'body', r: 1, c: 1, text: '尾' }])).toBe(true);
        expect(plainOf(core.doc().cells[core.doc().grid[1]![1]!]!.runs)).toBe('尾');
        const sum = summarizeDoc(core.doc()) as { rows: number };
        expect(sum.rows).toBe(2);
    });
    test('header track add/remove + refs', () => {
        const doc = mkDoc(2, 2);
        doc.headers.top.enabled = true;
        addHeaderTrack(doc, 'top');
        expect(doc.headers.top.tracks.length).toBe(2);
        const ref = getRef(doc, 'top', 1, 1, 0);
        expect(ref.id).toBeNull();
        expect(selIds(doc, { zone: 'top', track: 0, a: [0, 0], b: [0, 1], extra: [] })).toEqual([]);
    });
});

describe('harsh-review regressions', () => {
    test('moveRegions: displaced cells beyond vacated slots keep their text', () => {
        const doc = mkDoc(2, 3);
        const A = doc.grid[0]![0]!;
        doc.grid[0]![1] = A; doc.grid[1]![0] = A;
        setText(doc, 0, 0, 'A'); setText(doc, 0, 2, 'B'); setText(doc, 1, 1, 'C'); setText(doc, 1, 2, 'D');
        moveRegions(doc, [A], 0, 1);
        const texts = Object.values(doc.cells).map(c => plainOf(c.runs));
        expect(texts.some(t => t.includes('B'))).toBe(true);
        expect(texts.some(t => t.includes('C'))).toBe(true);
        expect(texts.some(t => t.includes('D'))).toBe(true);
        expect(texts.some(t => t.includes('A'))).toBe(true);
    });
    test('layout: header breadth 22 + padding 20 does not crash (empty intervals)', () => {
        const doc = mkDoc(1, 1);
        doc.headers.top.enabled = true;
        const hid = 'hdr-title';
        doc.cells[hid] = { runs: [{ text: '标题标题' }] };
        doc.headers.top.tracks[0]![0] = hid;
        doc.style.headerBreadth = 22;
        doc.style.cellPadding = 20;
        normalize(doc);
        expect(() => computeLayout(doc)).not.toThrow();
    });
    test('valign bottom counts leading newlines', () => {
        const bands = Array.from({ length: 7 }, (_, i) => ({ y: i * 20, h: 20, intervals: [{ x0: 0, x1: 100 }] }));
        const base = { font: 'sans-serif', size: 13, color: '#000' };
        const laid = layoutText([{ text: '\n\nA' }], bands, base, 'left', 'bottom');
        const g = laid.glyphs.find(x => x.ch === 'A')!;
        expect(g.bandY).toBe(120);
        const mid = layoutText([{ text: '\nA' }], bands, base, 'left', 'middle');
        expect(mid.glyphs.find(x => x.ch === 'A')!.bandY).toBe(60);
    });
    test('insertRow at 200-row cap throws instead of truncating', () => {
        const doc = mkDoc(200, 1);
        setText(doc, 199, 0, 'LAST');
        expect(() => insertRow(doc, 0)).toThrow('最大行数');
        expect(doc.rows).toBe(200);
        expect(plainOf(doc.cells[doc.grid[199]![0]!]!.runs)).toBe('LAST');
    });
    test('failed transact preserves redo stack and undo depth', () => {
        const doc = mkDoc(2, 2);
        const core = createTable({ mode: 'render', doc });
        core.transact('edit', d => { d.cells[d.grid[0]![0]!]!.runs = [{ text: 'X' }]; });
        core.undo();
        expect(core.canRedo()).toBe(true);
        const ok = core.transact('bad', () => { throw new Error('boom'); });
        expect(ok).toBe(false);
        expect(core.canRedo()).toBe(true);
        expect(core.canUndo()).toBe(false);
    });
    test('applyOps is atomic and validates bounds', () => {
        const doc = mkDoc(2, 2);
        setText(doc, 0, 1, 'orig');
        const bid = doc.grid[0]![1]!;
        expect(() => applyOps(doc, [
            { type: 'setText', zone: 'body', r: 0, c: 1, text: 'B' },
            { type: 'deleteRow', r: 99 },
        ])).toThrow(/op\[1\]/);
        expect(plainOf(doc.cells[bid]!.runs)).toBe('orig');
        expect(() => applyOps(doc, [{ type: 'merge', zone: 'body', a: [0, 0], b: [1000000, 1000000] }])).toThrow(/越界/);
        expect(() => applyOps(doc, [{ type: 'setText', zone: 'body', text: 'x' }])).toThrow(/缺少整数参数/);
        expect(() => applyOps(doc, [{ type: 'deleteRow' }])).toThrow(/缺少整数参数/);
    });
    test('validateImportDoc reports lossy repairs and sanitizes poison', () => {
        const base = mkDoc(1, 3);
        normalize(base);
        const j = JSON.parse(JSON.stringify(base)) as TableDoc;
        const hid = 'hdr1';
        j.cells[hid] = { runs: [{ text: 'H' }] };
        j.headers.top.enabled = true;
        j.headers.top.tracks = [[hid, null, hid]];
        const res = validateImportDoc(j);
        expect(res.errors.some(e => e.includes('重复'))).toBe(true);
        expect(res.doc).toBeUndefined();

        const j2 = JSON.parse(JSON.stringify(base)) as TableDoc;
        const cid = j2.grid[0]![0]!;
        (j2.cells[cid]!.runs as unknown) = [null, { text: 42 }, { text: 'ok', style: { color: 'red' } }];
        (j2.style as unknown as Record<string, unknown>).padding = '28" onload="alert(1)';
        const res2 = validateImportDoc(j2);
        expect(res2.errors).toEqual([]);
        expect(typeof res2.doc!.style.padding).toBe('number');
        expect(() => computeLayout(res2.doc!)).not.toThrow();
        expect(plainOf(res2.doc!.cells[cid]!.runs)).toBe('ok');
    });
    test('header track add keeps corner ext aligned to its track', () => {
        const doc = mkDoc(2, 2);
        doc.headers.top.enabled = true;
        doc.headers.left.enabled = true;
        normalize(doc);
        const cid = 'corner-cell-1';
        doc.cells[cid] = { runs: [{ text: '角' }] };
        doc.headers.left.ext!.top![0]![0] = cid;
        addHeaderTrack(doc, 'top');
        expect(doc.headers.left.ext!.top!.length).toBe(2);
        expect(doc.headers.left.ext!.top![1]![0]).toBe(cid);
        expect(doc.headers.left.ext!.top![0]![0]).toBeNull();
    });
});

describe('tick switch + corner trim pins', () => {
    test('tickEnabled=false kills body ticks and header/corner ticks', () => {
        const doc = mkDoc(2, 2);
        doc.headers.top.enabled = true;
        doc.headers.top.tracks = [['ta', 'tb'], ['tc', 'td']];
        for (const id of ['ta', 'tb', 'tc', 'td']) doc.cells[id] = { runs: [{ text: id }] };
        normalize(doc);
        const on = computeLayout(cloneDoc(doc));
        const offDoc = cloneDoc(doc);
        offDoc.style.tickEnabled = false;
        const off = computeLayout(offDoc);
        expect(tickSegments(offDoc, off.X, off.Y)).toEqual([]);
        expect(off.lines.length).toBeLessThan(on.lines.length);
    });

    test('left internal line untrimmed when only outer corner slot filled', () => {
        const doc = mkDoc(2, 2);
        doc.headers.top.enabled = true;
        doc.headers.top.tracks = [['ta', 'tb']];
        doc.headers.left.enabled = true;
        doc.headers.left.tracks = [['la', 'lb'], ['lc', 'ld']];
        for (const id of ['ta', 'tb', 'la', 'lb', 'lc', 'ld']) doc.cells[id] = { runs: [{ text: id }] };
        normalize(doc);
        doc.headers.left.ext!.top![0]![0] = 'la'; // only tl(0,0); innermost tl(1,0) empty → no trim
        const L = computeLayout(doc);
        const x = doc.style.padding + doc.style.headerBreadth; // boundary between left tracks 0/1
        const seg = L.lines.find(s => s.x1 === x && s.x2 === x);
        expect(seg).toBeDefined();
        expect(seg!.y1).toBeCloseTo(L.Y[0]!, 3);
    });
});

describe('popup edit flow (headless)', () => {
    test('applyEditRuns + commitEdit is one undoable step; cancel restores', () => {
        const t = createTable({ doc: mkDoc(2, 2), mode: 'editable' });
        const ref = getRef(t.doc(), 'body', -1, 0, 0);
        expect(t.beginEdit(ref)).toBe(true);
        t.applyEditRuns([{ text: 'hi', style: { bold: true } }]);
        t.commitEdit();
        expect(plainOf(t.doc().cells[ref.id!]!.runs)).toBe('hi');
        t.undo();
        expect(plainOf(t.doc().cells[ref.id!]!.runs)).toBe('');
        expect(t.beginEdit(getRef(t.doc(), 'body', -1, 0, 0))).toBe(true);
        t.applyEditRuns([{ text: 'x' }]);
        t.cancelEdit();
        expect(plainOf(t.doc().cells[ref.id!]!.runs)).toBe('');
    });
});
