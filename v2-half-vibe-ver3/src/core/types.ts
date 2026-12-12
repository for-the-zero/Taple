export type ID = string;
export type Mode = 'render' | 'reactive' | 'editable' | 'draggable';
export type Zone = 'body' | 'top' | 'bottom' | 'left' | 'right' | 'corner';
export type Corner = 'tl' | 'tr' | 'bl' | 'br';
export type Side = 'top' | 'bottom' | 'left' | 'right';
export type HAlign = 'left' | 'center' | 'right';
export type VAlign = 'top' | 'middle' | 'bottom';

export interface RunStyle {
    bold?: boolean;
    italic?: boolean;
    underline?: boolean;
    strike?: boolean;
    color?: string;
    bg?: string;
    size?: number;
    font?: string;
}

export interface RichTextRun {
    text: string;
    style?: RunStyle;
}

export interface CellStyle {
    align?: HAlign;
    valign?: VAlign;
    bg?: string;
    padding?: number;
}

export interface Cell {
    runs: RichTextRun[];
    style?: CellStyle;
}

/**
 * One side header. `tracks` are ordered outermost -> innermost (last track
 * sits next to the body). Each track is an array along the main axis
 * (columns for top/bottom, rows for left/right); `null` = empty slot and
 * consecutive equal IDs form one spanning header cell.
 * `ext` lets this band extend into a corner: ext[perp][p][o] fills corner
 * slots, where perp is a perpendicular side, p indexes that side's tracks,
 * o indexes this band's tracks. Left/right bands use ext.top/bottom;
 * top/bottom bands use ext.left/right. A corner slot may be filled from the
 * left/right side (its extension) or the top/bottom side, never both.
 */
export interface HeaderConfig {
    enabled: boolean;
    tracks: (ID | null)[][];
    ext?: Partial<Record<Side, (ID | null)[][]>>;
}

export interface GlobalStyle {
    font: string;
    size: number;
    color: string;
    bg: string;
    lineColor: string;
    lineWidth: number;
    tick: number;
    tickEnabled: boolean;
    gap: number;
    padding: number;
    cellPadding: number;
    headerBreadth: number;
    headerBg: string;
    headerColor: string;
    headerSize: number;
    accent: string;
    align: HAlign;
    valign: VAlign;
    defaultBold: boolean;
    defaultItalic: boolean;
    rowHeight: number;
    colWidth: number;
}

export interface TableDoc {
    version: 2;
    rows: number;
    cols: number;
    colWidths: number[];
    rowHeights: number[];
    grid: ID[][];
    cells: Record<ID, Cell>;
    headers: { top: HeaderConfig; bottom: HeaderConfig; left: HeaderConfig; right: HeaderConfig };
    style: GlobalStyle;
}

export interface Sel {
    zone: Zone;
    track: number;
    corner?: Corner;
    a: [number, number];
    b: [number, number];
    extra: string[];
}

export interface Ref {
    zone: Zone;
    track: number;
    r: number;
    c: number;
    id: ID | null;
    corner?: Corner;
}

export interface Rect { x: number; y: number; w: number; h: number; }

export const SIDES: Side[] = ['top', 'bottom', 'left', 'right'];

export const DEFAULT_STYLE: GlobalStyle = {
    font: "'Wanted Sans Std','Noto Sans SC',system-ui,sans-serif",
    size: 13,
    color: '#1c1e22',
    bg: '#f7f3ea',
    lineColor: '#2a2c30',
    lineWidth: 1.4,
    tick: 12,
    tickEnabled: true,
    gap: 10,
    padding: 28,
    cellPadding: 8,
    headerBreadth: 36,
    headerBg: 'rgba(28,30,34,0.04)',
    headerColor: '#6b675c',
    headerSize: 12,
    accent: '#e34234',
    align: 'left',
    valign: 'middle',
    defaultBold: false,
    defaultItalic: false,
    rowHeight: 68,
    colWidth: 104,
};

export type Measurer = (text: string, font: string) => number;
