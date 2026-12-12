import type { ID, Rect } from './types';

export type Slots = [number, number][];

const key = (r: number, c: number) => r + ',' + c;

/** 4-connected components of a slot set (diagonals do NOT connect). */
export function components(slots: Slots): Slots[] {
    const set = new Set(slots.map(([r, c]) => key(r, c)));
    const seen = new Set<string>();
    const out: Slots[] = [];
    for (const [r, c] of slots) {
        const k = key(r, c);
        if (seen.has(k)) continue;
        const comp: Slots = [];
        const stack: [number, number][] = [[r, c]];
        seen.add(k);
        while (stack.length) {
            const [cr, cc] = stack.pop()!;
            comp.push([cr, cc]);
            for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
                const nk = key(cr + dr, cc + dc);
                if (set.has(nk) && !seen.has(nk)) {
                    seen.add(nk);
                    stack.push([cr + dr, cc + dc]);
                }
            }
        }
        comp.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
        out.push(comp);
    }
    return out;
}

export function connected(slots: Slots): boolean {
    if (slots.length <= 1) return true;
    return components(slots).length === 1;
}

/** Contiguous column runs per row: [row, c0, c1exclusive][]. */
export function rowRuns(slots: Slots): [number, number, number][] {
    const byRow = new Map<number, number[]>();
    for (const [r, c] of slots) {
        const a = byRow.get(r);
        if (a) a.push(c); else byRow.set(r, [c]);
    }
    const out: [number, number, number][] = [];
    for (const r of [...byRow.keys()].sort((a, b) => a - b)) {
        const cols = byRow.get(r)!.slice().sort((a, b) => a - b);
        let s = cols[0]!, prev = cols[0]!;
        for (let i = 1; i <= cols.length; i++) {
            const c = cols[i];
            if (c === undefined || c !== prev + 1) {
                out.push([r, s, prev + 1]);
                s = c ?? 0;
            }
            prev = c ?? prev;
        }
    }
    return out;
}

export function slotsRect(slots: Slots, X: number[], Y: number[]): Rect[] {
    return rowRuns(slots).map(([r, c0, c1]) => ({
        x: X[c0]!, y: Y[r]!, w: X[c1]! - X[c0]!, h: Y[r + 1]! - Y[r]!,
    }));
}

export function bboxOf(rects: Rect[]): Rect {
    if (!rects.length) return { x: 0, y: 0, w: 0, h: 0 };
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const r of rects) {
        x0 = Math.min(x0, r.x); y0 = Math.min(y0, r.y);
        x1 = Math.max(x1, r.x + r.w); y1 = Math.max(y1, r.y + r.h);
    }
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/**
 * SVG path of the union outline of slot rects. Boundary edges are directed
 * clockwise (screen coords, y down) and linked with right-turn preference
 * at joints, so holes (e.g. an O-ring) become separate subpaths and
 * diagonally-touching regions stay separate loops.
 */
export function outlinePath(slots: Slots, X: number[], Y: number[]): string {
    const set = new Set(slots.map(([r, c]) => key(r, c)));
    interface E { x1: number; y1: number; x2: number; y2: number; }
    const starts = new Map<string, E[]>();
    const add = (x1: number, y1: number, x2: number, y2: number) => {
        const k = x1 + '|' + y1;
        const e: E = { x1, y1, x2, y2 };
        const l = starts.get(k);
        if (l) l.push(e); else starts.set(k, [e]);
    };
    for (const [r, c] of slots) {
        const x0 = X[c]!, x1 = X[c + 1]!, y0 = Y[r]!, y1 = Y[r + 1]!;
        if (!set.has(key(r - 1, c))) add(x0, y0, x1, y0);
        if (!set.has(key(r, c + 1))) add(x1, y0, x1, y1);
        if (!set.has(key(r + 1, c))) add(x1, y1, x0, y1);
        if (!set.has(key(r, c - 1))) add(x0, y1, x0, y0);
    }
    const fmt = (n: number) => Math.round(n * 100) / 100;
    let d = '';
    let guard = 100000;
    const take = (list: E[], e: E) => { const i = list.indexOf(e); if (i >= 0) list.splice(i, 1); };
    for (;;) {
        let seed: E | undefined;
        for (const l of starts.values()) if (l.length) { seed = l[0]; break; }
        if (!seed) break;
        take(starts.get(seed.x1 + '|' + seed.y1)!, seed);
        d += `M${fmt(seed.x1)} ${fmt(seed.y1)}`;
        let e: E = seed;
        while (guard-- > 0) {
            d += `L${fmt(e.x2)} ${fmt(e.y2)}`;
            if (e.x2 === seed.x1 && e.y2 === seed.y1) break;
            const dx = Math.sign(e.x2 - e.x1), dy = Math.sign(e.y2 - e.y1);
            const list = starts.get(e.x2 + '|' + e.y2) ?? [];
            // right turn, straight, left, back (dirs in screen coords)
            const dirs: [number, number][] = [[dy, -dx], [dx, dy], [-dy, dx], [-dx, -dy]];
            let next: E | undefined;
            for (const [ddx, ddy] of dirs) {
                const cand = list.find(v => Math.sign(v.x2 - v.x1) === ddx && Math.sign(v.y2 - v.y1) === ddy);
                if (cand) { next = cand; break; }
            }
            if (!next) break;
            take(list, next);
            e = next;
        }
        d += 'Z';
        if (guard <= 0) break;
    }
    return d;
}

/** Canvas union fill path from rects (overlapping rects are fine with nonzero fill). */
export function fillPath(rects: Rect[]): Path2D | null {
    if (typeof Path2D === 'undefined' || !rects.length) return null;
    const p = new Path2D();
    for (const r of rects) p.rect(r.x, r.y, r.w, r.h);
    return p;
}

export function regionSlots(grid: ID[][], id: ID): Slots {
    const out: Slots = [];
    for (let r = 0; r < grid.length; r++)
        for (let c = 0; c < (grid[r]?.length ?? 0); c++)
            if (grid[r]![c] === id) out.push([r, c]);
    return out;
}
