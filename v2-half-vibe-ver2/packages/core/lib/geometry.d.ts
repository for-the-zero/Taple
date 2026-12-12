import { type TableDocument, type Cell, type TextStyle, type Spot } from "./model.js";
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
    labels: {
        text: string;
        rect: Rect;
    }[];
    grid: string[][];
}
export declare const font: (s: TextStyle) => string;
export type Measure = (text: string, style: TextStyle) => number;
/** Largest axis-aligned rectangle wholly inside a polyomino, never covering a hole. */
export declare function textRectangle(cell: Cell, xs: number[], ys: number[]): Rect;
export declare function buildScene(d: TableDocument, measure?: Measure): Scene;
export declare function hitTest(scene: Scene, x: number, y: number): {
    id: string;
    spot: Spot;
} | null;
