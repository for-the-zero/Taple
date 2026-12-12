import type { HAlign, Measurer, Rect, RichTextRun, RunStyle, VAlign } from './types';

/* ---------- measurer (canvas when available, estimate fallback) ---------- */

let measurer: Measurer | null = null;
const mCache = new Map<string, number>();
let mctx: CanvasRenderingContext2D | null = null;

function estimate(text: string, font: string): number {
    const m = /(\d+(?:\.\d+)?)px/.exec(font);
    const size = m ? parseFloat(m[1]!) : 13;
    const bold = /700|bold/i.test(font);
    let w = 0;
    for (const ch of text) {
        const cp = ch.codePointAt(0)!;
        if (ch === ' ') w += 0.3 * size;
        else if (cp >= 0x1100 && (cp <= 0x11ff || cp >= 0x2e80 || (cp >= 0xa000 && cp <= 0xa4cf) || (cp >= 0xf900 && cp <= 0xfaff) || (cp >= 0xfe30 && cp <= 0xfe6f) || (cp >= 0xff00 && cp <= 0xff60)))
            w += 1.0 * size;
        else if (cp < 0x80) w += 0.55 * size;
        else w += 0.8 * size;
    }
    return bold ? w * 1.05 : w;
}

export function setMeasurer(fn: Measurer | null): void {
    measurer = fn;
    mCache.clear();
}

export function measure(text: string, font: string): number {
    if (!text) return 0;
    const k = font + '|' + text;
    const hit = mCache.get(k);
    if (hit !== undefined) return hit;
    let w: number;
    if (measurer) w = measurer(text, font);
    else if (typeof document !== 'undefined') {
        if (!mctx) mctx = document.createElement('canvas').getContext('2d');
        if (mctx) { mctx.font = font; w = mctx.measureText(text).width; }
        else w = estimate(text, font);
    } else w = estimate(text, font);
    if (mCache.size > 20000) mCache.clear();
    mCache.set(k, w);
    return w;
}

/* ---------- run helpers (offsets are codepoint indices) ---------- */

export interface BaseStyle { font: string; size: number; color: string; bold?: boolean; italic?: boolean; }

export function fontOf(st: RunStyle | undefined, base: BaseStyle): string {
    const weight = st?.bold ?? base.bold ? '700' : '400';
    const italic = st?.italic ?? base.italic ? 'italic ' : '';
    return `${italic}${weight} ${st?.size ?? base.size}px ${st?.font ?? base.font}`;
}

export function plainOf(runs: RichTextRun[]): string {
    return runs.map(r => r.text).join('');
}

const cps = (s: string) => [...s];

export function cpsLen(s: string): number { return [...s].length; }
const sameStyle = (a: RunStyle | undefined, b: RunStyle | undefined) => JSON.stringify(a ?? {}) === JSON.stringify(b ?? {});

export function coalesce(runs: RichTextRun[]): RichTextRun[] {
    const out: RichTextRun[] = [];
    for (const r of runs) {
        if (!r.text) continue;
        const last = out[out.length - 1];
        if (last && sameStyle(last.style, r.style)) last.text += r.text;
        else out.push({ text: r.text, style: r.style ? { ...r.style } : undefined });
    }
    return out;
}

/** Style buckets per codepoint of the plain text. */
function styleMap(runs: RichTextRun[]): RunStyle[] {
    const out: RunStyle[] = [];
    for (const r of runs) for (let i = 0; i < cps(r.text).length; i++) out.push(r.style ?? {});
    return out;
}

export function styleAt(runs: RichTextRun[], pos: number): RunStyle {
    const sm = styleMap(runs);
    if (!sm.length) return {};
    return sm[Math.min(Math.max(pos, 0), sm.length - 1)]!;
}

export function insertText(runs: RichTextRun[], at: number, text: string, style?: RunStyle): RichTextRun[] {
    const plain = cps(plainOf(runs));
    const st = style ?? styleAt(runs, Math.max(0, at - 1));
    plain.splice(at, 0, ...cps(text));
    const sm = styleMap(runs);
    sm.splice(at, 0, ...cps(text).map(() => ({ ...st })));
    return rebuild(plain, sm);
}

export function deleteRange(runs: RichTextRun[], a: number, b: number): RichTextRun[] {
    const plain = cps(plainOf(runs));
    const sm = styleMap(runs);
    plain.splice(a, b - a);
    sm.splice(a, b - a);
    return rebuild(plain, sm);
}

export function formatRange(runs: RichTextRun[], a: number, b: number, patch: RunStyle): RichTextRun[] {
    const plain = cps(plainOf(runs));
    const sm = styleMap(runs);
    for (let i = a; i < b && i < sm.length; i++) sm[i] = { ...sm[i], ...patch };
    return rebuild(plain, sm);
}

/** Rebuild runs from a live-edited plain text, keeping per-char styles from the old runs where possible. */
export function runsFromPlain(oldRuns: RichTextRun[], newText: string, caret: number): RichTextRun[] {
    const oldPlain = cps(plainOf(oldRuns));
    const oldStyles = styleMap(oldRuns);
    const nw = cps(newText);
    // common prefix / suffix
    let pre = 0;
    while (pre < oldPlain.length && pre < nw.length && oldPlain[pre] === nw[pre]) pre++;
    let suf = 0;
    while (suf < oldPlain.length - pre && suf < nw.length - pre &&
        oldPlain[oldPlain.length - 1 - suf] === nw[nw.length - 1 - suf]) suf++;
    const fb = styleAt(oldRuns, Math.max(0, Math.min(caret, pre) - 1));
    const sm: RunStyle[] = [];
    for (let i = 0; i < pre; i++) sm.push(oldStyles[i]!);
    for (let i = pre; i < nw.length - suf; i++) sm.push({ ...fb });
    for (let i = 0; i < suf; i++) sm.push(oldStyles[oldPlain.length - suf + i]!);
    return rebuild(nw, sm);
}

function rebuild(plain: string[], sm: RunStyle[]): RichTextRun[] {
    const runs: RichTextRun[] = [];
    for (let i = 0; i < plain.length; i++) {
        const last = runs[runs.length - 1];
        if (last && sameStyle(last.style, sm[i])) last.text += plain[i];
        else runs.push({ text: plain[i]!, style: Object.keys(sm[i]!).length ? { ...sm[i] } : undefined });
    }
    return runs.filter(r => r.text);
}

/* ---------- layout ---------- */

export interface Glyph {
    ch: string;
    x: number; y: number; w: number;
    start: number; end: number;
    font: string; fill: string; size: number;
    st: RunStyle;
    bandY: number; lineH: number;
}

export interface Band { y: number; h: number; intervals: { x0: number; x1: number }[]; }

export interface TextLayout {
    glyphs: Glyph[];
    overflow: boolean;
    plain: string;
}

export function bandsForRects(rects: Rect[], lineH: number, pad: number): Band[] {
    const bands: Band[] = [];
    const sorted = rects.slice().sort((a, b) => a.y - b.y || a.x - b.x);
    // group intervals by row (same y & h)
    const rows = new Map<string, { y: number; h: number; iv: { x0: number; x1: number }[] }>();
    for (const r of sorted) {
        const k = r.y + '|' + r.h;
        const row = rows.get(k) ?? { y: r.y, h: r.h, iv: [] };
        row.iv.push({ x0: r.x + pad, x1: r.x + r.w - pad });
        rows.set(k, row);
    }
    for (const row of [...rows.values()].sort((a, b) => a.y - b.y)) {
        row.iv.sort((a, b) => a.x0 - b.x0);
        const lines = Math.max(1, Math.floor(row.h / lineH));
        for (let i = 0; i < lines; i++)
            bands.push({ y: row.y + i * lineH, h: lineH, intervals: row.iv.filter(v => v.x1 - v.x0 > 6) });
    }
    return bands;
}

interface Tok { text: string; st: RunStyle; nl?: boolean; sp?: boolean; }

function charClass(ch: string): number {
    const cp = ch.codePointAt(0)!;
    if (cp >= 0x1100 && (cp <= 0x11ff || cp >= 0x2e80 || (cp >= 0xa000 && cp <= 0xa4cf) || (cp >= 0xf900 && cp <= 0xfaff) || (cp >= 0xff00 && cp <= 0xff60))) return 3;
    if (/[A-Za-z0-9_]/.test(ch)) return 2;
    return 1;
}

function tokenize(runs: RichTextRun[]): Tok[] {
    const tots: Tok[] = [];
    let off = 0;
    for (const run of runs) {
        const chars = cps(run.text);
        const st = run.style ?? {};
        let i = 0;
        while (i < chars.length) {
            const ch = chars[i]!;
            if (ch === '\n') { tots.push({ text: '\n', st, nl: true }); i++; off++; continue; }
            if (ch === ' ' || ch === '\t') { tots.push({ text: ch === '\t' ? ' ' : ch, st, sp: true }); i++; off++; continue; }
            const cl = charClass(ch);
            if (cl === 2) {
                let j = i + 1;
                while (j < chars.length && charClass(chars[j]!) === 2) j++;
                tots.push({ text: chars.slice(i, j).join(''), st });
                off += j - i; i = j;
            } else { tots.push({ text: ch, st }); i++; off++; }
        }
    }
    return tots;
}

export function layoutText(runs: RichTextRun[], bands: Band[], base: BaseStyle, align: HAlign, valign: VAlign): TextLayout {
    const plain = plainOf(runs);
    if (!bands.length || !plain) return { glyphs: [], overflow: false, plain };
    const toks = tokenize(runs);
    // attach plain offsets
    let off = 0;
    const tOff: number[] = toks.map(t => { const o = off; off += cps(t.text).length; return o; });

    const sizeOf = (st: RunStyle) => st.size ?? base.size;
    let glyphs: Glyph[] = [];
    let overflow = false;

    const runPass = (startBand: number): { glyphs: Glyph[]; endBand: number; overflow: boolean } => {
        let ov = false;
        const out: Glyph[] = [];
        let bi = startBand;
        let ii = 0;
        let x = bands[bi]?.intervals[0]?.x0 ?? 0;
        let atLineStart = true;
        // Sum per-char measures so wrap decisions match place() exactly (whole-string measure includes kerning).
        const widthOf = (t: Tok) => {
            const f = fontOf(t.st, base);
            let s = 0;
            for (const ch of cps(t.text)) s += measure(ch, f);
            return s;
        };
        const advance = () => {
            x = 0; atLineStart = true;
            ii++;
            if (ii >= bands[bi]!.intervals.length) { bi++; ii = 0; if (bi < bands.length) x = bands[bi]!.intervals[0]?.x0 ?? 0; }
            else x = bands[bi]!.intervals[ii]!.x0;
        };
        const queue: Tok[] = toks.slice();
        const qOff: number[] = tOff.slice();
        let ti = 0;
        while (ti < queue.length) {
            const t = queue[ti]!;
            const band = bands[bi];
            // Bands exhausted with only blank tokens left: nothing visible is lost, so no overflow.
            const restBlank = () => queue.slice(ti).every(q => q.nl || q.sp);
            if (!band || bi >= bands.length) { if (!restBlank()) ov = true; break; }
            if (t.nl) { ti++; bi++; ii = 0; const nb = bands[bi]; if (!nb) { if (!restBlank()) ov = true; break; } x = nb.intervals[0]?.x0 ?? 0; atLineStart = true; continue; }
            const iv = band.intervals[ii];
            if (!iv) { advance(); continue; }
            const avail = iv.x1 - iv.x0;
            const remain = iv.x1 - x;
            let w = widthOf(t);
            if (t.sp) {
                if (atLineStart) { ti++; continue; }
                if (w <= remain) {
                    place(out, t, qOff[ti]!, x, band, base);
                    x += w; ti++;
                } else advance();
                continue;
            }
            if (w <= remain + 0.01) {
                place(out, t, qOff[ti]!, x, band, base);
                x += w; atLineStart = false; ti++;
                continue;
            }
            if (w <= avail + 0.01 && !atLineStart) { advance(); continue; }
            // token wider than the remaining space (and not wrappable whole): split against REMAINING width
            const chars = cps(t.text);
            const minW = Math.min(...chars.map(ch => measure(ch, fontOf(t.st, base))));
            if (remain < minW && !atLineStart) { advance(); continue; }
            if (chars.length <= 1) {
                // single char wider than interval: place at line start anyway (guaranteed progress)
                if (atLineStart) { place(out, t, qOff[ti]!, x, band, base); x += w; atLineStart = false; ti++; }
                else advance();
                continue;
            }
            const maxW = Math.max(remain, minW);
            let acc = 0, cut = 0;
            for (let i = 0; i < chars.length; i++) {
                const cw = measure(chars[i]!, fontOf(t.st, base));
                if (acc + cw > maxW && i > 0) break;
                acc += cw; cut = i + 1;
            }
            if (cut === 0) cut = 1;
            const head: Tok = { text: chars.slice(0, cut).join(''), st: t.st };
            const tail: Tok = { text: chars.slice(cut).join(''), st: t.st };
            queue.splice(ti, 1, head, tail);
            qOff.splice(ti, 1, qOff[ti]!, qOff[ti]! + cut);
        }
        return { glyphs: out, endBand: bi, overflow: ov };
    };

    const place = (out: Glyph[], t: Tok, startOff: number, x: number, band: Band, base: BaseStyle) => {
        const chars = cps(t.text);
        let cx = x;
        const font = fontOf(t.st, base);
        for (let i = 0; i < chars.length; i++) {
            const ch = chars[i]!;
            const w = measure(ch, font);
            out.push({
                ch, x: cx, y: band.y + band.h * 0.78, w,
                start: startOff + i, end: startOff + i + 1,
                font, fill: t.st.color ?? base.color, size: sizeOf(t.st),
                st: t.st, bandY: band.y, lineH: band.h,
            });
            cx += w;
        }
    };

    // first pass to measure used height for valign
    const first = runPass(0);
    glyphs = first.glyphs;
    overflow = first.overflow;
    if (valign !== 'top' && !overflow && glyphs.length) {
        // Occupied lines include leading/trailing hard breaks, not just bands that received glyphs.
        const used = Math.max(1, Math.min(bands.length, first.endBand + 1));
        const total = bands.length;
        const shift = valign === 'middle' ? Math.max(0, Math.floor((total - used) / 2)) : Math.max(0, total - used);
        // The shifted pass can overflow on narrowing shapes: halve the shift until it fits.
        let s = shift;
        while (s > 0) {
            const second = runPass(s);
            if (!second.overflow) { glyphs = second.glyphs; break; }
            s = Math.floor(s / 2);
        }
    }

    // alignment: shift glyphs within each band's interval group
    if (align !== 'left') {
        const byBand = new Map<number, Glyph[]>();
        for (const g of glyphs) {
            const a = byBand.get(g.bandY);
            if (a) a.push(g); else byBand.set(g.bandY, [g]);
        }
        for (const [bandY, gs] of byBand) {
            // group by interval: glyphs are in reading order; find the interval each group started in by x range
            const band = bands.find(b => b.y === bandY);
            if (!band) continue;
            let i = 0;
            while (i < gs.length) {
                const iv = band.intervals.find(v => gs[i]!.x >= v.x0 - 0.01 && gs[i]!.x < v.x1) ?? band.intervals[band.intervals.length - 1]!;
                let j = i;
                while (j < gs.length && gs[j]!.x >= iv.x0 - 0.01 && gs[j]!.x < iv.x1) j++;
                const group = gs.slice(i, j);
                const last = group[group.length - 1]!;
                const w = last.x + last.w - iv.x0;
                const room = iv.x1 - iv.x0;
                const shift = align === 'center' ? Math.max(0, (room - w) / 2) : Math.max(0, room - w);
                for (const g of group) g.x += shift;
                i = j;
            }
        }
    }

    // overflow: replace last glyph with ellipsis and drop the rest
    if (overflow && glyphs.length) {
        const last = glyphs[glyphs.length - 1]!;
        const ell: Glyph = { ...last, ch: '…', w: measure('…', last.font) };
        glyphs = [...glyphs.slice(0, -1), ell];
    }
    return { glyphs, overflow, plain };
}

export function hitIndex(layout: TextLayout, x: number, y: number): number {
    const gs = layout.glyphs;
    if (!gs.length) return 0;
    let best = gs[0]!;
    let bestD = Infinity;
    for (const g of gs) {
        const cy = g.bandY + g.lineH / 2;
        const d = Math.abs(x - (g.x + g.w / 2)) + Math.abs(y - cy) * 2;
        if (d < bestD) { bestD = d; best = g; }
    }
    const plainLen = cps(layout.plain).length;
    return Math.max(0, Math.min(plainLen, x < best.x + best.w / 2 ? best.start : best.end));
}

export function maxRunSize(runs: RichTextRun[], base: number): number {
    let m = base;
    for (const r of runs) if (r.style?.size && r.style.size > m) m = r.style.size;
    return m;
}
