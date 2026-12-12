export type TableMode =
  | "render"
  | "reactive"
  | "editable"
  | "draggable"
  | "html-in-canvas";

export type RenderEngine = "canvas" | "svg" | "html-in-canvas";

export type ActiveTool = "view" | "select" | "edit";

export type TextDirection = "ltr" | "rtl" | "ttb" | "btt";
export type TextAlign = "left" | "center" | "right";

export interface TextStyle {
  fontFamily?: string;
  fontSize?: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strikethrough?: boolean;
  color?: string;
  backgroundColor?: string;
  textAlign?: TextAlign;
  direction?: TextDirection;
  lineHeight?: number;
}

export interface RichTextRun {
  id?: string;
  text: string;
  style?: TextStyle;
}

export interface CellStyle extends TextStyle {
  paddingX?: number;
  paddingY?: number;
}

export interface TableCell {
  row: number;
  col: number;
  groupId?: string;
  runs: RichTextRun[];
  style?: CellStyle;
}

export interface TableHeaderItem {
  label: RichTextRun[];
  size: number;
  groupId?: string;
  style?: TextStyle;
}

export interface TableDividerConfig {
  enabled: boolean;
  length: number;
  width: number;
  color: string;
  headerLine: boolean;
}

export interface TableData {
  version: "2.0";
  rows: number;
  cols: number;
  rowHeaderWidth: number;
  colHeaderHeight: number;
  rowHeaders: TableHeaderItem[];
  colHeaders: TableHeaderItem[];
  cells: Record<string, TableCell>;
  globalStyle: CellStyle;
  divider: TableDividerConfig;
  backgroundColor: string;
}

export interface CellRect {
  row: number;
  col: number;
  x: number;
  y: number;
  width: number;
  height: number;
  groupId?: string;
  isAnchor: boolean;
  cell: TableCell;
}

export interface RunBox {
  runIndex: number;
  run: RichTextRun;
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
  style: CellStyle;
}

export interface CellLayout {
  rect: CellRect;
  segments: RunBox[];
}

export type SelectionRange =
  | { type: "none" }
  | {
      type: "cells";
      startRow: number;
      startCol: number;
      endRow: number;
      endCol: number;
    }
  | {
      type: "runs";
      row: number;
      col: number;
      runIndices: number[];
    };

export type CornerArm = "up" | "down" | "left" | "right";

export interface CornerTick {
  x: number;
  y: number;
  arms: CornerArm[];
}

export interface TableLayout {
  width: number;
  height: number;
  bodyWidth: number;
  bodyHeight: number;
  colOffsets: number[];
  rowOffsets: number[];
  cellRects: Map<string, CellRect>;
  cornerTicks: CornerTick[];
}