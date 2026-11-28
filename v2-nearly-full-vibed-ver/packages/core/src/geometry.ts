import {
  ownerGrid,
  key,
  type TableDocument,
  type Cell,
  type TextStyle,
  type Spot,
} from "./model.js";
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface Segment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}
export interface Glyph {
  text: string;
  x: number;
  y: number;
  style: TextStyle;
  width: number;
}
export interface CellGeometry {
  cell: Cell;
  rects: Rect[];
  textRect: Rect;
  glyphs: Glyph[];
}
export interface Scene {
  width: number;
  height: number;
  xs: number[];
  ys: number[];
  cells: CellGeometry[];
  lines: Segment[];
  labels: { text: string; rect: Rect }[];
  grid: string[][];
}
export const font = (s: TextStyle) =>
  `${s.italic ? "italic " : ""}${s.bold ? "700" : "400"} ${s.fontSize || 20}px "${s.fontFamily || "Wanted Sans Std"}", "Wanted Sans Std", "Noto Sans SC", sans-serif`;
export type Measure = (text: string, style: TextStyle) => number;
const cumulative = (start: number, sizes: number[]) =>
  sizes.reduce((a, v) => [...a, a[a.length - 1] + v], [start]);
/** Largest axis-aligned rectangle wholly inside a polyomino, never covering a hole. */
export function textRectangle(cell: Cell, xs: number[], ys: number[]): Rect {
  const minR = Math.min(...cell.spots.map((s) => s.row)),
    maxR = Math.max(...cell.spots.map((s) => s.row)),
    minC = Math.min(...cell.spots.map((s) => s.col)),
    maxC = Math.max(...cell.spots.map((s) => s.col));
  const occupied = new Set(cell.spots.map(key)),
    heights = Array(maxC - minC + 1).fill(0);
  let best: Rect = { x: xs[minC], y: ys[minR], width: 0, height: 0 },
    area = 0;
  for (let r = minR; r <= maxR; r++) {
    for (let c = minC; c <= maxC; c++)
      heights[c - minC] = occupied.has(key({ row: r, col: c }))
        ? heights[c - minC] + ys[r + 1] - ys[r]
        : 0;
    const stack: { start: number; height: number }[] = [];
    for (let i = 0; i <= heights.length; i++) {
      const h = heights[i] || 0;
      let start = i;
      while (stack.length && stack[stack.length - 1].height > h) {
        const s = stack.pop()!;
        start = s.start;
        const width = xs[minC + i] - xs[minC + s.start],
          a = width * s.height;
        if (a > area) {
          area = a;
          best = {
            x: xs[minC + s.start],
            y: ys[r + 1] - s.height,
            width,
            height: s.height,
          };
        }
      }
      if (h && (!stack.length || stack[stack.length - 1].height < h))
        stack.push({ start, height: h });
    }
  }
  return best;
}
function textLayout(
  cell: Cell,
  base: TextStyle,
  rect: Rect,
  measure: Measure,
): Glyph[] {
  const chars = cell.runs.flatMap((r) =>
    Array.from(r.text).map((text) => ({
      text,
      style: { ...base, ...cell.style, ...r.style },
    })),
  );
  if (!chars.length) return [];
  const availableWidth = Math.max(5, rect.width - 24),
    availableHeight = Math.max(5, rect.height - 20);
  let lines: {
    chars: { text: string; style: TextStyle; width: number }[];
    width: number;
    height: number;
  }[] = [];
  for (let scale = 1; scale >= 0.24; scale -= 0.04) {
    lines = [{ chars: [], width: 0, height: 0 }];
    for (const ch of chars) {
      const style = {
          ...ch.style,
          fontSize: Math.max(6, (ch.style.fontSize || 20) * scale),
        },
        width = measure(ch.text, style);
      let line = lines[lines.length - 1];
      if (ch.text === "\n") {
        line.height = Math.max(line.height, (style.fontSize || 20) * 1.5);
        lines.push({ chars: [], width: 0, height: 0 });
        continue;
      }
      if (line.width + width > availableWidth && line.chars.length) {
        const lastSpace = line.chars.map((c) => c.text).lastIndexOf(" ");
        if (lastSpace >= 0 && /[a-zA-Z0-9]/.test(ch.text)) {
          const tail = line.chars.splice(lastSpace + 1);
          line.chars.pop();
          line.width = line.chars.reduce((n, c) => n + c.width, 0);
          lines.push({
            chars: tail,
            width: tail.reduce((n, c) => n + c.width, 0),
            height: tail.reduce(
              (n, c) => Math.max(n, (c.style.fontSize || 20) * 1.5),
              0,
            ),
          });
        } else lines.push({ chars: [], width: 0, height: 0 });
        line = lines[lines.length - 1];
      }
      if (ch.text === " " && !line.chars.length) continue;
      line.chars.push({ ...ch, style, width });
      line.width += width;
      line.height = Math.max(line.height, (style.fontSize || 20) * 1.5);
    }
    if (lines.reduce((a, l) => a + (l.height || 12), 0) <= availableHeight)
      break;
  }
  let y =
    rect.y +
    (rect.height - lines.reduce((a, l) => a + (l.height || 12), 0)) / 2;
  const out: Glyph[] = [];
  for (const l of lines) {
    const align = cell.style?.align || base.align || "center";
    let x =
      align === "left"
        ? rect.x + 12
        : align === "right"
          ? rect.x + rect.width - 12 - l.width
          : rect.x + (rect.width - l.width) / 2;
    for (const ch of l.chars) {
      out.push({ ...ch, x, y: y + l.height * 0.75 });
      x += ch.width;
    }
    y += l.height || 12;
  }
  return out;
}
export function buildScene(
  d: TableDocument,
  measure: Measure = (t, s) =>
    Array.from(t).reduce(
      (n, c) => n + (c.charCodeAt(0) > 255 ? 1 : 0.55) * (s.fontSize || 20),
      0,
    ),
): Scene {
  const xs = cumulative(
      d.canvas.headerWidth,
      d.columns.map((c) => c.size),
    ),
    ys = cumulative(
      d.canvas.headerHeight,
      d.rows.map((r) => r.size),
    ),
    width = xs.at(-1)!,
    height = ys.at(-1)!,
    grid = ownerGrid(d),
    lines: Segment[] = [];
  lines.push(
    { x1: xs[0], y1: ys[0], x2: width, y2: ys[0] },
    { x1: xs[0], y1: ys[0], x2: xs[0], y2: height },
  );
  const at = (r: number, c: number) => grid[r]?.[c] ?? "outside";
  const len = d.canvas.tickLength;
  if (d.canvas.dividers) {
    // At each vertex, an arm exists iff its two adjacent quadrants have different owners.
    // Pure straight seams (─│) are intentionally omitted.
    for (let r = 0; r <= d.rows.length; r++)
      for (let c = 0; c <= d.columns.length; c++) {
        const nw = at(r - 1, c - 1),
          ne = at(r - 1, c),
          sw = at(r, c - 1),
          se = at(r, c);
        const arms = [nw !== ne, sw !== se, nw !== sw, ne !== se];
        const count = arms.filter(Boolean).length;
        if (
          count < 2 ||
          (count === 2 && ((arms[0] && arms[1]) || (arms[2] && arms[3])))
        )
          continue;
        const x = xs[c],
          y = ys[r];
        const vectors = [
          [0, -len],
          [0, len],
          [-len, 0],
          [len, 0],
        ];
        arms.forEach((on, i) => {
          if (on)
            lines.push({
              x1: x,
              y1: y,
              x2: x + vectors[i][0],
              y2: y + vectors[i][1],
            });
        });
      }
  }
  return {
    width: width + Math.max(16, len + 2),
    height: height + Math.max(16, len + 2),
    xs,
    ys,
    grid,
    lines,
    cells: d.cells.map((cell) => {
      const textRect = textRectangle(cell, xs, ys);
      return {
        cell,
        textRect,
        rects: cell.spots.map((s) => ({
          x: xs[s.col],
          y: ys[s.row],
          width: xs[s.col + 1] - xs[s.col],
          height: ys[s.row + 1] - ys[s.row],
        })),
        glyphs: textLayout(cell, d.style, textRect, measure),
      };
    }),
    labels: [
      ...d.columns.map((c, i) => ({
        text: c.label,
        rect: { x: xs[i], y: 0, width: c.size, height: ys[0] },
      })),
      ...d.rows.map((r, i) => ({
        text: r.label,
        rect: { x: 0, y: ys[i], width: xs[0], height: r.size },
      })),
    ],
  };
}
export function hitTest(
  scene: Scene,
  x: number,
  y: number,
): { id: string; spot: Spot } | null {
  const col = scene.xs.findIndex((v, i) => x >= v && x < scene.xs[i + 1]),
    row = scene.ys.findIndex((v, i) => y >= v && y < scene.ys[i + 1]);
  return row < 0 || col < 0
    ? null
    : { id: scene.grid[row][col], spot: { row, col } };
}
