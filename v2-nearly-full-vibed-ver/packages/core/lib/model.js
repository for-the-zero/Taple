import { z } from "zod";
export const styleSchema = z.object({
    fontFamily: z.string().max(200).optional(),
    fontSize: z.number().min(8).max(96).optional(),
    bold: z.boolean().optional(),
    italic: z.boolean().optional(),
    underline: z.boolean().optional(),
    strike: z.boolean().optional(),
    color: z
        .string()
        .regex(/^#[\da-f]{6}$/i)
        .optional(),
    background: z
        .string()
        .regex(/^#[\da-f]{6}$/i)
        .optional(),
    align: z.enum(["left", "center", "right"]).optional(),
});
export const runSchema = z.object({
    text: z.string().max(10000),
    style: styleSchema.optional(),
});
export const spotSchema = z.object({
    row: z.number().int().min(0),
    col: z.number().int().min(0),
});
export const cellSchema = z.object({
    id: z.string().min(1).max(100),
    spots: z.array(spotSchema).min(1).max(2000),
    runs: z.array(runSchema).max(1000),
    style: styleSchema.optional(),
});
const axisSchema = z.object({
    label: z.string().max(200),
    size: z.number().min(30).max(800),
});
export const documentSchema = z.object({
    version: z.literal(2),
    title: z.string().max(200),
    rows: z.array(axisSchema).min(1).max(50),
    columns: z.array(axisSchema).min(1).max(40),
    cells: z.array(cellSchema).min(1).max(2000),
    style: styleSchema,
    canvas: z.object({
        background: z.string().regex(/^#[\da-f]{6}$/i),
        dividers: z.boolean(),
        tickLength: z.number().min(2).max(24),
        lineWidth: z.number().min(0.5).max(6),
        lineColor: z.string().regex(/^#[\da-f]{6}$/i),
        headerWidth: z.number().min(40).max(300),
        headerHeight: z.number().min(30).max(200),
    }),
});
export const key = ({ row, col }) => `${row}:${col}`;
export const clone = (v) => structuredClone(v);
export function connected(spots) {
    if (!spots.length)
        return false;
    const remaining = new Set(spots.map(key)), queue = [spots[0]];
    remaining.delete(key(spots[0]));
    for (let i = 0; i < queue.length; i++) {
        const { row, col } = queue[i];
        for (const s of [
            { row: row - 1, col },
            { row: row + 1, col },
            { row, col: col - 1 },
            { row, col: col + 1 },
        ])
            if (remaining.delete(key(s)))
                queue.push(s);
    }
    return !remaining.size;
}
export function validateDocument(input) {
    const d = documentSchema.parse(input);
    const ids = new Set(), occupied = new Set();
    for (const c of d.cells) {
        if (ids.has(c.id))
            throw Error(`单元格 ID 重复：${c.id}`);
        ids.add(c.id);
        if (!connected(c.spots))
            throw Error(`单元格 ${c.id} 不满足上下左右连通`);
        for (const s of c.spots) {
            if (s.row >= d.rows.length || s.col >= d.columns.length)
                throw Error("单元格坐标超出范围");
            if (occupied.has(key(s)))
                throw Error("单元格重叠");
            occupied.add(key(s));
        }
    }
    if (occupied.size !== d.rows.length * d.columns.length)
        throw Error("每个网格位置必须且只能属于一个单元格");
    const runs = d.cells.flatMap((c) => c.runs);
    if (runs.length > 20000 ||
        runs.reduce((n, r) => n + r.text.length, 0) > 200000)
        throw Error("表格最多支持 20,000 个文本片段、200,000 个字符");
    return d;
}
export function ownerGrid(d) {
    const g = Array.from({ length: d.rows.length }, () => Array(d.columns.length).fill(""));
    for (const c of d.cells)
        for (const s of c.spots)
            g[s.row][s.col] = c.id;
    return g;
}
export function createTable(rows = 5, cols = 4, title = "未命名表格") {
    if (!Number.isInteger(rows) ||
        rows < 1 ||
        rows > 50 ||
        !Number.isInteger(cols) ||
        cols < 1 ||
        cols > 40)
        throw Error("表格范围为 1–50 行、1–40 列");
    const d = {
        version: 2,
        title,
        rows: Array.from({ length: rows }, (_, i) => ({
            label: String(i + 1).padStart(2, "0"),
            size: 88,
        })),
        columns: Array.from({ length: cols }, (_, i) => ({
            label: String.fromCharCode(65 + i),
            size: 160,
        })),
        cells: [],
        style: {
            fontFamily: "Wanted Sans Std",
            fontSize: 20,
            color: "#252a27",
            align: "center",
        },
        canvas: {
            background: "#ffffff",
            dividers: true,
            tickLength: 8,
            lineWidth: 1.5,
            lineColor: "#49534b",
            headerWidth: 70,
            headerHeight: 58,
        },
    };
    for (let row = 0; row < rows; row++)
        for (let col = 0; col < cols; col++)
            d.cells.push({
                id: `c-${row}-${col}`,
                spots: [{ row, col }],
                runs: [{ text: "" }],
            });
    return d;
}
export function mergeCells(input, ids) {
    const d = clone(input), set = new Set(ids), cells = d.cells.filter((c) => set.has(c.id));
    if (cells.length < 2)
        throw Error("至少选择两个相邻单元格");
    const spots = cells.flatMap((c) => c.spots);
    if (!connected(spots))
        throw Error("只能合并上下左右相连的单元格，不支持仅对角连接");
    const nonempty = cells.filter((c) => c.runs.some((r) => r.text));
    const merged = {
        ...cells[0],
        spots,
        runs: nonempty.flatMap((c, i) => [
            ...(i ? [{ text: "\n" }] : []),
            ...c.runs,
        ]),
    };
    d.cells = d.cells.filter((c) => !set.has(c.id));
    d.cells.push(merged);
    return validateDocument(d);
}
export function splitCells(input, ids) {
    const d = clone(input);
    d.cells = d.cells.flatMap((c) => !ids.includes(c.id) || c.spots.length === 1
        ? [c]
        : c.spots.map((s, i) => ({
            id: i === 0
                ? c.id
                : `${c.id}-${s.row}-${s.col}-${Math.random().toString(36).slice(2, 7)}`,
            spots: [s],
            runs: i === 0 ? c.runs : [{ text: "" }],
            style: clone(c.style),
        })));
    return validateDocument(d);
}
// Removing a bridge may split a polyomino: normalize each connected component.
function components(spots) {
    const left = new Map(spots.map((s) => [key(s), s])), out = [];
    while (left.size) {
        const seed = left.values().next().value;
        const group = [seed];
        left.delete(key(seed));
        for (let i = 0; i < group.length; i++) {
            const { row, col } = group[i];
            for (const s of [
                { row: row - 1, col },
                { row: row + 1, col },
                { row, col: col - 1 },
                { row, col: col + 1 },
            ])
                if (left.delete(key(s)))
                    group.push(s);
        }
        out.push(group);
    }
    return out;
}
export function changeAxis(input, axis, index, action) {
    const d = clone(input), items = axis === "row" ? d.rows : d.columns, limit = axis === "row" ? 50 : 40;
    if (action === "delete" && items.length === 1)
        throw Error("至少保留一行和一列");
    if (action === "insert" && items.length >= limit)
        throw Error(`最多 ${limit} ${axis === "row" ? "行" : "列"}`);
    if (index < 0 ||
        index > (action === "insert" ? items.length : items.length - 1))
        throw Error("行列索引越界");
    if (action === "insert")
        items.splice(index, 0, {
            label: axis === "row" ? String(index + 1) : String.fromCharCode(65 + index),
            size: axis === "row" ? 88 : 160,
        });
    else
        items.splice(index, 1);
    d.cells = d.cells.flatMap((c) => {
        const spots = c.spots
            .filter((s) => action !== "delete" || s[axis] !== index)
            .map((s) => ({
            ...s,
            [axis]: s[axis] + (s[axis] >= index ? (action === "insert" ? 1 : -1) : 0),
        }));
        return components(spots).map((group, i) => ({
            ...c,
            id: i ? `${c.id}-part-${i}` : c.id,
            spots: group,
            runs: i ? [{ text: "" }] : c.runs,
        }));
    });
    const grid = ownerGrid(d);
    for (let row = 0; row < d.rows.length; row++)
        for (let col = 0; col < d.columns.length; col++)
            if (!grid[row][col])
                d.cells.push({
                    id: `new-${row}-${col}-${Math.random().toString(36).slice(2, 8)}`,
                    spots: [{ row, col }],
                    runs: [{ text: "" }],
                });
    return validateDocument(d);
}
export function styleRange(runs, start, end, patch) {
    let offset = 0;
    const result = [];
    for (const r of runs) {
        const a = Math.max(0, start - offset), b = Math.min(r.text.length, end - offset);
        if (a < b) {
            if (a)
                result.push({ ...r, text: r.text.slice(0, a) });
            result.push({
                text: r.text.slice(a, b),
                style: { ...r.style, ...patch },
            });
            if (b < r.text.length)
                result.push({ ...r, text: r.text.slice(b) });
        }
        else
            result.push(clone(r));
        offset += r.text.length;
    }
    return result;
}
/** Preserve unaffected rich runs while applying a textarea-style plain-text edit. */
export function replaceRichText(runs, next) {
    const old = runs.map((r) => r.text).join("");
    let start = 0, end = 0;
    while (start < old.length &&
        start < next.length &&
        old[start] === next[start])
        start++;
    while (end < old.length - start &&
        end < next.length - start &&
        old[old.length - 1 - end] === next[next.length - 1 - end])
        end++;
    const slice = (a, b) => {
        let off = 0;
        return runs.flatMap((r) => {
            const lo = Math.max(a - off, 0), hi = Math.min(b - off, r.text.length);
            off += r.text.length;
            return lo < hi ? [{ ...r, text: r.text.slice(lo, hi) }] : [];
        });
    };
    let off = 0;
    const inherit = runs.find((r) => {
        off += r.text.length;
        return off >= start;
    })?.style;
    return [
        ...slice(0, start),
        ...(next.length - start - end
            ? [{ text: next.slice(start, next.length - end), style: inherit }]
            : []),
        ...slice(old.length - end, old.length),
    ];
}
export function demoDocument() {
    let d = createTable(5, 4, "不止方格 · 工作与生活");
    d.columns.forEach((c, i) => (c.label = [
        "灵感 / IDEAS",
        "设计 / DESIGN",
        "构建 / BUILD",
        "日常 / LIFE",
    ][i]));
    d.rows.forEach((r, i) => (r.label = ["MON", "TUE", "WED", "THU", "FRI"][i]));
    const text = {
        "0:0": "让想法\n自由生长",
        "0:2": "Collect\nbeautiful things.",
        "0:3": "慢一点，也没关系",
        "1:1": "Less, but better.",
        "1:2": "做点不一样的",
        "1:3": "☕  Coffee break",
        "2:3": "阅读 · 散步 · 发呆",
        "3:0": "留白",
        "3:1": "把灵感\n变成现实",
        "4:0": "See you outside.",
        "4:3": "周末愉快 :)",
    };
    d.cells.forEach((c) => (c.runs = [{ text: text[key(c.spots[0])] || "" }]));
    d = mergeCells(d, ["c-0-0", "c-0-1", "c-1-0", "c-2-0", "c-2-1"]);
    const l = d.cells.find((c) => c.id === "c-0-0");
    l.runs = [
        { text: "让想法", style: { bold: true } },
        { text: "\n自由生长", style: { color: "#3b7056" } },
    ];
    l.style = { background: "#eff5ef", fontSize: 25 };
    d = mergeCells(d, ["c-3-1", "c-3-2", "c-3-3", "c-4-1", "c-4-2"]);
    d.cells.find((c) => c.id === "c-3-1").style = {
        background: "#f5f1e8",
        fontSize: 24,
    };
    return d;
}
