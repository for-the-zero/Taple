import { renderTableToCanvas } from "./canvas-renderer";
import {
  cellKey,
  computeTableLayout,
  createDefaultTable,
  getSelectedCellKeys,
  hitTestLayout,
} from "./geometry";
import { renderHTMLInCanvas } from "./html-in-canvas";
import { renderTableToSVG } from "./svg-renderer";
import { layoutCellRuns } from "./text";
import type {
  ActiveTool,
  CellStyle,
  RenderEngine,
  RichTextRun,
  SelectionRange,
  TableCell,
  TableData,
  TableLayout,
  TableMode,
  TextStyle,
} from "./types";

export interface TapleCoreOptions {
  data?: TableData;
  mode?: TableMode;
  engine?: RenderEngine;
  tool?: ActiveTool;
  zoom?: number;
}

export type TapleEvent = "change" | "selectionChange" | "viewChange";

export class TapleCore {
  private data: TableData;
  private mode: TableMode;
  private engine: RenderEngine;
  private tool: ActiveTool;
  private zoomLevel: number;
  private panOffset = { x: 0, y: 0 };
  private selection: SelectionRange = { type: "none" };
  private activeCell: { row: number; col: number } | null = null;
  private undoStack: TableData[] = [];
  private redoStack: TableData[] = [];
  private listeners: Record<TapleEvent, Set<() => void>> = {
    change: new Set(),
    selectionChange: new Set(),
    viewChange: new Set(),
  };

  private container: HTMLElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private svgElement: SVGSVGElement | null = null;
  private inlineEditor: HTMLTextAreaElement | null = null;
  private cleanupEvents: (() => void) | null = null;
  private renderToken = 0;

  constructor(options: TapleCoreOptions = {}) {
    this.data = options.data ?? createDefaultTable();
    this.mode = options.mode ?? "editable";
    this.engine = options.engine ?? "canvas";
    this.tool = options.tool ?? "select";
    this.zoomLevel = options.zoom ?? 1;
  }

  public on(event: TapleEvent, listener: () => void): () => void {
    this.listeners[event].add(listener);
    return () => {
      this.listeners[event].delete(listener);
    };
  }

  private emit(event: TapleEvent): void {
    for (const cb of this.listeners[event]) {
      cb();
    }
  }

  public getMode(): TableMode {
    return this.mode;
  }

  public setMode(mode: TableMode): void {
    this.mode = mode;
    this.attachInteraction();
    this.render();
    this.emit("change");
  }

  public getEngine(): RenderEngine {
    return this.engine;
  }

  public setEngine(engine: RenderEngine): void {
    this.engine = engine;
    if (this.container) {
      this.attachInteraction();
      this.render();
    }
    this.emit("change");
  }

  public getTool(): ActiveTool {
    return this.tool;
  }

  public setTool(tool: ActiveTool): void {
    this.tool = tool;
    this.attachInteraction();
    this.emit("change");
  }

  public getZoom(): number {
    return this.zoomLevel;
  }

  public setZoom(zoom: number): void {
    this.zoomLevel = Math.min(4, Math.max(0.25, zoom));
    this.updateViewTransform();
    this.emit("viewChange");
  }

  public getPan(): { x: number; y: number } {
    return { ...this.panOffset };
  }

  public setPan(x: number, y: number): void {
    this.panOffset = { x, y };
    this.updateViewTransform();
    this.emit("viewChange");
  }

  public resetView(): void {
    this.zoomLevel = 1;
    this.panOffset = { x: 0, y: 0 };
    this.updateViewTransform();
    this.emit("viewChange");
  }

  public getData(): TableData {
    return this.data;
  }

  public getSelection(): SelectionRange {
    return this.selection;
  }

  public getActiveCell(): { row: number; col: number } | null {
    return this.activeCell;
  }

  public setSelection(selection: SelectionRange): void {
    const prev = this.selection;
    if (prev.type === selection.type) {
      if (
        prev.type === "cells" &&
        selection.type === "cells" &&
        prev.startRow === selection.startRow &&
        prev.startCol === selection.startCol &&
        prev.endRow === selection.endRow &&
        prev.endCol === selection.endCol
      ) {
        return;
      }
      if (
        prev.type === "runs" &&
        selection.type === "runs" &&
        prev.row === selection.row &&
        prev.col === selection.col &&
        prev.runIndices.length === selection.runIndices.length &&
        prev.runIndices.every((v, i) => v === selection.runIndices[i])
      ) {
        return;
      }
      if (prev.type === "none" && selection.type === "none") return;
    }
    this.selection = selection;
    if (selection.type === "cells") {
      this.activeCell = {
        row: selection.startRow,
        col: selection.startCol,
      };
    } else if (selection.type === "runs") {
      this.activeCell = { row: selection.row, col: selection.col };
    } else {
      this.activeCell = null;
    }
    this.render();
    this.emit("selectionChange");
  }

  public pushUndoSnapshot(snapshot?: TableData): void {
    this.undoStack.push(snapshot ?? structuredClone(this.data));
    if (this.undoStack.length > 50) this.undoStack.shift();
    this.redoStack = [];
  }

  public setData(data: TableData, recordHistory = true): void {
    if (recordHistory) {
      this.pushUndoSnapshot();
    }
    this.data = data;
    this.selection = { type: "none" };
    this.activeCell = null;
    this.render();
    this.emit("change");
    this.emit("selectionChange");
  }

  public canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  public canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  public undo(): void {
    const prev = this.undoStack.pop();
    if (!prev) return;
    this.redoStack.push(structuredClone(this.data));
    this.data = prev;
    this.selection = { type: "none" };
    this.activeCell = null;
    this.render();
    this.emit("change");
    this.emit("selectionChange");
  }

  public redo(): void {
    const next = this.redoStack.pop();
    if (!next) return;
    this.undoStack.push(structuredClone(this.data));
    this.data = next;
    this.selection = { type: "none" };
    this.activeCell = null;
    this.render();
    this.emit("change");
    this.emit("selectionChange");
  }

  public mergeSelection(): boolean {
    const keys = getSelectedCellKeys(this.data, this.selection);
    if (keys.length < 2) return false;

    // Collect all cells in the selected groups
    const groupIds = new Set<string>();
    const cellsToMerge: { row: number; col: number; cell: TableCell }[] = [];

    for (const k of keys) {
      const parts = k.split("-");
      const r = Number(parts[0]);
      const c = Number(parts[1]);
      const cell = this.data.cells[k];
      if (!cell) continue;
      if (cell.groupId) {
        if (groupIds.has(cell.groupId)) continue;
        groupIds.add(cell.groupId);
        for (let dr = 0; dr < this.data.rows; dr++) {
          for (let dc = 0; dc < this.data.cols; dc++) {
            const ck = cellKey(dr, dc);
            const gc = this.data.cells[ck];
            if (gc?.groupId === cell.groupId) {
              cellsToMerge.push({ row: dr, col: dc, cell: gc });
            }
          }
        }
      } else {
        cellsToMerge.push({ row: r, col: c, cell });
      }
    }

    if (cellsToMerge.length < 2) return false;

    this.pushUndoSnapshot();
    const newGroupId = `g_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    cellsToMerge.sort((a, b) => a.row - b.row || a.col - b.col);
    const anchor = cellsToMerge[0]!;

    for (const { row, col, cell } of cellsToMerge) {
      if (row === anchor.row && col === anchor.col) {
        cell.groupId = newGroupId;
      } else {
        if (cell.runs.length > 0 && anchor.cell.runs.length === 0) {
          anchor.cell.runs = cell.runs;
          anchor.cell.style = cell.style;
        }
        cell.groupId = newGroupId;
        cell.runs = [];
      }
      this.data.cells[cellKey(row, col)] = cell;
    }

    this.selection = {
      type: "cells",
      startRow: anchor.row,
      startCol: anchor.col,
      endRow: anchor.row,
      endCol: anchor.col,
    };
    this.activeCell = { row: anchor.row, col: anchor.col };
    this.render();
    this.emit("change");
    this.emit("selectionChange");
    return true;
  }

  public splitSelection(): boolean {
    const keys = getSelectedCellKeys(this.data, this.selection);
    if (keys.length === 0) return false;

    this.pushUndoSnapshot();
    for (const k of keys) {
      const [r, c] = k.split("-").map(Number)!;
      const cell = this.data.cells[k];
      if (cell?.groupId) {
        const gid = cell.groupId;
        for (let dr = 0; dr < this.data.rows; dr++) {
          for (let dc = 0; dc < this.data.cols; dc++) {
            const ck = cellKey(dr, dc);
            if (this.data.cells[ck]?.groupId === gid) {
              delete this.data.cells[ck]!.groupId;
            }
          }
        }
      }
    }

    this.render();
    this.emit("change");
    return true;
  }

  public addRow(at?: number): void {
    this.pushUndoSnapshot();
    const idx = at ?? (this.activeCell ? this.activeCell.row + 1 : this.data.rows);
    const safeIdx = Math.min(this.data.rows, Math.max(0, idx));

    this.data.rowHeaders.splice(safeIdx, 0, {
      label: [{ text: String(safeIdx + 1) }],
      size: 80,
    });

    const newCells: Record<string, TableCell> = {};
    for (let r = 0; r <= this.data.rows; r++) {
      for (let c = 0; c < this.data.cols; c++) {
        if (r === safeIdx) {
          newCells[cellKey(r, c)] = { row: r, col: c, runs: [] };
        } else {
          const srcR = r > safeIdx ? r - 1 : r;
          const oldCell = this.data.cells[cellKey(srcR, c)];
          if (oldCell) {
            newCells[cellKey(r, c)] = { ...oldCell, row: r, col: c };
          } else {
            newCells[cellKey(r, c)] = { row: r, col: c, runs: [] };
          }
        }
      }
    }
    this.data.rows += 1;
    this.data.cells = newCells;
    this.render();
    this.emit("change");
  }

  public deleteRow(at?: number): void {
    if (this.data.rows <= 1) return;
    this.pushUndoSnapshot();
    const idx = at ?? (this.activeCell?.row ?? 0);
    const safeIdx = Math.min(this.data.rows - 1, Math.max(0, idx));

    this.data.rowHeaders.splice(safeIdx, 1);
    const newCells: Record<string, TableCell> = {};
    for (let r = 0; r < this.data.rows - 1; r++) {
      const srcR = r >= safeIdx ? r + 1 : r;
      for (let c = 0; c < this.data.cols; c++) {
        const oldCell = this.data.cells[cellKey(srcR, c)];
        newCells[cellKey(r, c)] = oldCell
          ? { ...oldCell, row: r, col: c }
          : { row: r, col: c, runs: [] };
      }
    }
    this.data.rows -= 1;
    this.data.cells = newCells;
    this.clampSelection();
    this.render();
    this.emit("change");
    this.emit("selectionChange");
  }

  public addCol(at?: number): void {
    this.pushUndoSnapshot();
    const idx = at ?? (this.activeCell ? this.activeCell.col + 1 : this.data.cols);
    const safeIdx = Math.min(this.data.cols, Math.max(0, idx));

    this.data.colHeaders.splice(safeIdx, 0, {
      label: [{ text: String.fromCharCode(65 + safeIdx) }],
      size: 160,
    });

    const newCells: Record<string, TableCell> = {};
    for (let r = 0; r < this.data.rows; r++) {
      for (let c = 0; c <= this.data.cols; c++) {
        if (c === safeIdx) {
          newCells[cellKey(r, c)] = { row: r, col: c, runs: [] };
        } else {
          const srcC = c > safeIdx ? c - 1 : c;
          const oldCell = this.data.cells[cellKey(r, srcC)];
          if (oldCell) {
            newCells[cellKey(r, c)] = { ...oldCell, row: r, col: c };
          } else {
            newCells[cellKey(r, c)] = { row: r, col: c, runs: [] };
          }
        }
      }
    }
    this.data.cols += 1;
    this.data.cells = newCells;
    this.render();
    this.emit("change");
  }

  public deleteCol(at?: number): void {
    if (this.data.cols <= 1) return;
    this.pushUndoSnapshot();
    const idx = at ?? (this.activeCell?.col ?? 0);
    const safeIdx = Math.min(this.data.cols - 1, Math.max(0, idx));

    this.data.colHeaders.splice(safeIdx, 1);
    const newCells: Record<string, TableCell> = {};
    for (let r = 0; r < this.data.rows; r++) {
      for (let c = 0; c < this.data.cols - 1; c++) {
        const srcC = c >= safeIdx ? c + 1 : c;
        const oldCell = this.data.cells[cellKey(r, srcC)];
        newCells[cellKey(r, c)] = oldCell
          ? { ...oldCell, row: r, col: c }
          : { row: r, col: c, runs: [] };
      }
    }
    this.data.cols -= 1;
    this.data.cells = newCells;
    this.clampSelection();
    this.render();
    this.emit("change");
    this.emit("selectionChange");
  }

  public updateGlobalStyle(patch: Partial<CellStyle>): void {
    this.pushUndoSnapshot();
    this.data.globalStyle = { ...this.data.globalStyle, ...patch };
    this.render();
    this.emit("change");
  }

  public updateSelectedStyle(
    patch: Partial<CellStyle & TextStyle>,
  ): void {
    if (this.selection.type === "none") {
      this.updateGlobalStyle(patch);
      return;
    }

    this.pushUndoSnapshot();
    if (this.selection.type === "runs") {
      const { row, col, runIndices } = this.selection;
      const cell = this.data.cells[cellKey(row, col)];
      if (cell) {
        for (const idx of runIndices) {
          if (cell.runs[idx]) {
            cell.runs[idx]!.style = {
              ...cell.runs[idx]!.style,
              ...patch,
            };
          }
        }
      }
    } else {
      const keys = getSelectedCellKeys(this.data, this.selection);
      const uniqueAnchors = new Set<string>();
      for (const k of keys) {
        const cell = this.data.cells[k];
        if (!cell) continue;
        const anchorKey = cell.groupId
          ? this.findGroupAnchorKey(cell.groupId)
          : k;
        if (uniqueAnchors.has(anchorKey)) continue;
        uniqueAnchors.add(anchorKey);
        const anchorCell = this.data.cells[anchorKey];
        if (anchorCell) {
          anchorCell.style = { ...anchorCell.style, ...patch };
        }
      }
    }
    this.render();
    this.emit("change");
  }

  private findGroupAnchorKey(groupId: string): string {
    let bestKey = "";
    let minR = Infinity;
    let minC = Infinity;
    for (let r = 0; r < this.data.rows; r++) {
      for (let c = 0; c < this.data.cols; c++) {
        const k = cellKey(r, c);
        if (this.data.cells[k]?.groupId === groupId) {
          if (r < minR || (r === minR && c < minC)) {
            minR = r;
            minC = c;
            bestKey = k;
          }
        }
      }
    }
    return bestKey;
  }

  public updateCellRuns(row: number, col: number, runs: RichTextRun[]): void {
    const keys = getSelectedCellKeys(this.data, this.selection);
    const uniqueAnchors = new Set<string>();
    const targetCells: TableCell[] = [];
    for (const k of keys) {
      const cell = this.data.cells[k];
      if (!cell) continue;
      const anchorKey = cell.groupId
        ? this.findGroupAnchorKey(cell.groupId)
        : k;
      if (uniqueAnchors.has(anchorKey)) continue;
      uniqueAnchors.add(anchorKey);
      const anchorCell = this.data.cells[anchorKey];
      if (anchorCell) targetCells.push(anchorCell);
    }
    if (targetCells.length === 0) {
      const k = cellKey(row, col);
      const c = this.data.cells[k];
      if (c) targetCells.push(c);
    }

    if (targetCells.length > 0) {
      this.pushUndoSnapshot();
      for (const c of targetCells) {
        c.runs = structuredClone(runs);
      }
      this.render();
      this.emit("change");
    }
  }

  public setCellFontSize(row: number, col: number, fontSize: number): void {
    const size = Math.min(72, Math.max(6, fontSize));
    if (this.selection.type === "runs") {
      const { row: sr, col: sc, runIndices } = this.selection;
      const cell = this.data.cells[cellKey(sr, sc)];
      if (cell) {
        this.pushUndoSnapshot();
        for (const idx of runIndices) {
          if (cell.runs[idx]) {
            cell.runs[idx]!.style = { ...cell.runs[idx]!.style, fontSize: size };
          }
        }
        this.render();
        this.emit("change");
      }
      return;
    }
    const keys = getSelectedCellKeys(this.data, this.selection);
    const uniqueAnchors = new Set<string>();
    this.pushUndoSnapshot();
    for (const k of keys.length > 0 ? keys : [cellKey(row, col)]) {
      const cell = this.data.cells[k];
      if (!cell) continue;
      const anchorKey = cell.groupId ? this.findGroupAnchorKey(cell.groupId) : k;
      if (uniqueAnchors.has(anchorKey)) continue;
      uniqueAnchors.add(anchorKey);
      const anchor = this.data.cells[anchorKey];
      if (anchor) {
        anchor.style = { ...anchor.style, fontSize: size };
      }
    }
    this.render();
    this.emit("change");
  }

  public setCellFontFamily(row: number, col: number, fontFamily: string): void {
    if (this.selection.type === "runs") {
      const { row: sr, col: sc, runIndices } = this.selection;
      const cell = this.data.cells[cellKey(sr, sc)];
      if (cell) {
        this.pushUndoSnapshot();
        for (const idx of runIndices) {
          if (cell.runs[idx]) {
            cell.runs[idx]!.style = { ...cell.runs[idx]!.style, fontFamily };
          }
        }
        this.render();
        this.emit("change");
      }
      return;
    }
    const keys = getSelectedCellKeys(this.data, this.selection);
    const uniqueAnchors = new Set<string>();
    this.pushUndoSnapshot();
    for (const k of keys.length > 0 ? keys : [cellKey(row, col)]) {
      const cell = this.data.cells[k];
      if (!cell) continue;
      const anchorKey = cell.groupId ? this.findGroupAnchorKey(cell.groupId) : k;
      if (uniqueAnchors.has(anchorKey)) continue;
      uniqueAnchors.add(anchorKey);
      const anchor = this.data.cells[anchorKey];
      if (anchor) {
        anchor.style = { ...anchor.style, fontFamily };
      }
    }
    this.render();
    this.emit("change");
  }

  public setCellAlign(row: number, col: number, align: "left" | "center" | "right"): void {
    if (this.selection.type === "runs") {
      const { row: sr, col: sc, runIndices } = this.selection;
      const cell = this.data.cells[cellKey(sr, sc)];
      if (cell) {
        this.pushUndoSnapshot();
        for (const idx of runIndices) {
          if (cell.runs[idx]) {
            cell.runs[idx]!.style = { ...cell.runs[idx]!.style, textAlign: align };
          }
        }
        this.render();
        this.emit("change");
      }
      return;
    }
    const keys = getSelectedCellKeys(this.data, this.selection);
    const uniqueAnchors = new Set<string>();
    this.pushUndoSnapshot();
    for (const k of keys.length > 0 ? keys : [cellKey(row, col)]) {
      const cell = this.data.cells[k];
      if (!cell) continue;
      const anchorKey = cell.groupId ? this.findGroupAnchorKey(cell.groupId) : k;
      if (uniqueAnchors.has(anchorKey)) continue;
      uniqueAnchors.add(anchorKey);
      const anchor = this.data.cells[anchorKey];
      if (anchor) {
        anchor.style = { ...anchor.style, textAlign: align };
      }
    }
    this.render();
    this.emit("change");
  }

  public setCellTextStyle(
    row: number,
    col: number,
    patch: Partial<Pick<CellStyle, "bold" | "italic" | "underline" | "strikethrough" | "color" | "backgroundColor">>,
  ): void {
    if (this.selection.type === "runs") {
      const { row: sr, col: sc, runIndices } = this.selection;
      const cell = this.data.cells[cellKey(sr, sc)];
      if (cell) {
        this.pushUndoSnapshot();
        for (const idx of runIndices) {
          if (cell.runs[idx]) {
            cell.runs[idx]!.style = { ...cell.runs[idx]!.style, ...patch };
          }
        }
        this.render();
        this.emit("change");
      }
      return;
    }
    const keys = getSelectedCellKeys(this.data, this.selection);
    const uniqueAnchors = new Set<string>();
    this.pushUndoSnapshot();
    for (const k of keys.length > 0 ? keys : [cellKey(row, col)]) {
      const cell = this.data.cells[k];
      if (!cell) continue;
      const anchorKey = cell.groupId ? this.findGroupAnchorKey(cell.groupId) : k;
      if (uniqueAnchors.has(anchorKey)) continue;
      uniqueAnchors.add(anchorKey);
      const anchor = this.data.cells[anchorKey];
      if (anchor) {
        anchor.style = { ...anchor.style, ...patch };
      }
    }
    this.render();
    this.emit("change");
  }

  public mount(container: HTMLElement): void {
    this.container = container;
    this.attachInteraction();
    this.render();
  }

  public getLayout(): TableLayout {
    return computeTableLayout(this.data);
  }

  public screenToTable(clientX: number, clientY: number): { x: number; y: number } | null {
    if (!this.container) return null;
    const rect = this.container.getBoundingClientRect();
    const rawX = clientX - rect.left;
    const rawY = clientY - rect.top;
    const layout = this.getLayout();
    const fitScale = Math.min(
      1,
      (rect.width - 32) / Math.max(1, layout.width),
      (rect.height - 32) / Math.max(1, layout.height),
    );
    const scale = fitScale * this.zoomLevel;
    const offsetX = (rect.width - layout.width * scale) / 2 + this.panOffset.x;
    const offsetY = (rect.height - layout.height * scale) / 2 + this.panOffset.y;

    return {
      x: (rawX - offsetX) / scale,
      y: (rawY - offsetY) / scale,
    };
  }

  public async exportPNG(scale = 2): Promise<string> {
    const layout = computeTableLayout(this.data);
    if (this.engine === "html-in-canvas") {
      const cvs = document.createElement("canvas");
      await renderHTMLInCanvas(cvs, this.data, scale);
      return cvs.toDataURL("image/png");
    }
    const cvs = document.createElement("canvas");
    cvs.width = Math.round(layout.width * scale);
    cvs.height = Math.round(layout.height * scale);
    const ctx = cvs.getContext("2d");
    if (ctx) {
      ctx.scale(scale, scale);
      renderTableToCanvas(ctx, this.data, { layout });
    }
    return cvs.toDataURL("image/png");
  }

  public setCellSize(row: number, col: number, size: number): void {
    if (row >= 0 && row < this.data.rows) {
      const width = Math.min(600, Math.max(40, Math.round(size)));
      this.data.colHeaders[col]!.size = width;
      for (let r = 0; r < this.data.rows; r++) {
        const c = this.data.cells[cellKey(r, col)];
        if (c?.groupId) {
          for (let rr = 0; rr < this.data.rows; rr++) {
            if (this.data.cells[cellKey(rr, col)]?.groupId === c.groupId) {
              this.data.colHeaders[col]!.size = width;
            }
          }
        }
      }
      this.render();
      this.emit("change");
    } else if (col >= 0 && col < this.data.cols) {
      const height = Math.min(600, Math.max(30, Math.round(size)));
      this.data.rowHeaders[row]!.size = height;
      for (let r = 0; r < this.data.rows; r++) {
        const c = this.data.cells[cellKey(row, r)];
        if (c?.groupId) {
          for (let cc = 0; cc < this.data.cols; cc++) {
            if (this.data.cells[cellKey(row, cc)]?.groupId === c.groupId) {
              this.data.rowHeaders[row]!.size = height;
            }
          }
        }
      }
      this.render();
      this.emit("change");
    }
  }

  private attachInteraction(): void {
    if (this.cleanupEvents) {
      this.cleanupEvents();
      this.cleanupEvents = null;
    }
    this.closeInlineEditor();
    if (!this.container) return;
    this.container.innerHTML = "";
    this.canvas = null;
    this.svgElement = null;

    if (this.mode === "render") {
      this.render();
      return;
    }

    const isInteractive =
      this.mode === "reactive" ||
      this.mode === "editable" ||
      this.mode === "draggable" ||
      this.mode === "html-in-canvas";
    if (!isInteractive) return;

    let isPointerDown = false;
    let dragStart = { x: 0, y: 0 };
    let panStart = { x: 0, y: 0 };
    let isPanning = false;
    let isResizing = false;
    let resizeTarget: { type: "col" | "row"; index: number; startSize: number } | null = null;
    let spacePressed = false;
    let lastTapTime = 0;

    const onMouseDown = (e: MouseEvent) => {
      if (this.inlineEditor && (e.target === this.inlineEditor || this.inlineEditor.contains(e.target as Node))) {
        return;
      }
      if (e.button === 1 || spacePressed || this.tool === "view") {
        isPointerDown = true;
        isPanning = true;
        dragStart = { x: e.clientX, y: e.clientY };
        panStart = { ...this.panOffset };
        e.preventDefault();
        return;
      }
      if (e.button !== 0) return;
      const pt = this.screenToTable(e.clientX, e.clientY);
      if (!pt) return;
      const hit = hitTestLayout(this.data, this.getLayout(), pt.x, pt.y);
      if (!hit) {
        this.setSelection({ type: "none" });
        return;
      }
      if (hit.kind === "corner") {
        this.setSelection({ type: "none" });
        return;
      }

      if (hit.kind === "col-header") {
        if (e.altKey) {
          isPointerDown = true;
          isResizing = true;
          resizeTarget = {
            type: "col",
            index: hit.col,
            startSize: this.data.colHeaders[hit.col]?.size ?? 160,
          };
          dragStart = { x: e.clientX, y: e.clientY };
          e.preventDefault();
          return;
        }
        this.setSelection({
          type: "cells",
          startRow: 0,
          startCol: hit.col,
          endRow: this.data.rows - 1,
          endCol: hit.col,
        });
        return;
      }

      if (hit.kind === "row-header") {
        if (e.altKey) {
          isPointerDown = true;
          isResizing = true;
          resizeTarget = {
            type: "row",
            index: hit.row,
            startSize: this.data.rowHeaders[hit.row]?.size ?? 80,
          };
          dragStart = { x: e.clientX, y: e.clientY };
          e.preventDefault();
          return;
        }
        this.setSelection({
          type: "cells",
          startRow: hit.row,
          startCol: 0,
          endRow: hit.row,
          endCol: this.data.cols - 1,
        });
        return;
      }

      isPointerDown = true;
      dragStart = { x: e.clientX, y: e.clientY };
      const layout = this.getLayout();
      const rect = layout.cellRects.get(cellKey(hit.row, hit.col));

      // Check if clicking on specific text runs (e.g. Alt+Click or Edit tool)
      if (this.tool === "edit" && !e.altKey) {
        lastTapTime = 0;
        e.preventDefault(); // keep focus in the editor we are about to open
        this.openInlineEditor(hit.row, hit.col);
        return;
      }
      if (e.altKey) {
        if (rect) {
          const now = Date.now();
          if (now - lastTapTime < 350) {
            lastTapTime = 0;
            this.openInlineEditor(hit.row, hit.col);
            return;
          }
          lastTapTime = now;
          const boxes = layoutCellRuns(this.data, rect);
          const hitRuns = boxes
            .filter(
              (b) =>
                pt.x >= b.x &&
                pt.x <= b.x + b.width &&
                pt.y >= b.y &&
                pt.y <= b.y + b.height,
            )
            .map((b) => b.runIndex);
          const runIndices =
            hitRuns.length > 0
              ? Array.from(new Set(hitRuns))
              : rect.cell.runs.map((_, idx) => idx);
          this.setSelection({
            type: "runs",
            row: hit.row,
            col: hit.col,
            runIndices,
          });
          return;
        }
      }

      if (e.shiftKey && this.selection.type === "cells") {
        this.setSelection({
          type: "cells",
          startRow: this.selection.startRow,
          startCol: this.selection.startCol,
          endRow: hit.row,
          endCol: hit.col,
        });
      } else {
        this.setSelection({
          type: "cells",
          startRow: hit.row,
          startCol: hit.col,
          endRow: hit.row,
          endCol: hit.col,
        });
      }
    };

    const onDoubleClick = (e: MouseEvent) => {
      if (this.inlineEditor && (e.target === this.inlineEditor || this.inlineEditor.contains(e.target as Node))) {
        return;
      }
      if (this.tool === "view") return;
      const pt = this.screenToTable(e.clientX, e.clientY);
      if (!pt) return;
      const hit = hitTestLayout(this.data, this.getLayout(), pt.x, pt.y);
      if (hit?.kind === "body") {
        this.openInlineEditor(hit.row, hit.col);
      }
    };

    const onMouseMove = (e: MouseEvent) => {
      if (!isPointerDown) return;
      if (isResizing && resizeTarget) {
        const dx = e.clientX - dragStart.x;
        const dy = e.clientY - dragStart.y;
        this.setCellSize(
          resizeTarget.type === "row" ? resizeTarget.index : -1,
          resizeTarget.type === "col" ? resizeTarget.index : -1,
          resizeTarget.startSize + (resizeTarget.type === "col" ? dx : dy),
        );
        return;
      }
      if (isPanning) {
        this.panOffset = {
          x: panStart.x + (e.clientX - dragStart.x),
          y: panStart.y + (e.clientY - dragStart.y),
        };
        this.updateViewTransform();
        this.emit("viewChange");
        return;
      }
      if (this.selection.type === "cells") {
        const pt = this.screenToTable(e.clientX, e.clientY);
        if (!pt) return;
        const hit = hitTestLayout(this.data, this.getLayout(), pt.x, pt.y);
        if (hit?.kind === "body") {
          this.setSelection({
            type: "cells",
            startRow: this.selection.startRow,
            startCol: this.selection.startCol,
            endRow: hit.row,
            endCol: hit.col,
          });
        }
      }
    };

    const onMouseUp = () => {
      isPointerDown = false;
      isPanning = false;
      isResizing = false;
      resizeTarget = null;
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) {
        const delta = e.deltaY < 0 ? 0.1 : -0.1;
        this.setZoom(this.zoomLevel + delta);
      } else {
        this.panOffset.x -= e.deltaX;
        this.panOffset.y -= e.deltaY;
        this.updateViewTransform();
        this.emit("viewChange");
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) {
        return;
      }
      if (e.code === "Space") {
        spacePressed = true;
        e.preventDefault();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) this.redo();
        else this.undo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        this.redo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c") {
        if (this.selection.type === "cells") {
          e.preventDefault();
          const { startRow, startCol, endRow, endCol } = this.selection;
          const lines: string[] = [];
          for (let r = startRow; r <= endRow; r++) {
            const cols: string[] = [];
            for (let c = startCol; c <= endCol; c++) {
              cols.push(this.data.cells[cellKey(r, c)]?.runs.map((run) => run.text).join("") ?? "");
            }
            lines.push(cols.join("\t"));
          }
          void navigator.clipboard?.writeText(lines.join("\n"));
        }
        return;
      }
      if (e.key === "F2" || (e.key === "Enter" && this.selection.type !== "none")) {
        e.preventDefault();
        if (this.selection.type === "cells") {
          this.openInlineEditor(this.selection.startRow, this.selection.startCol);
        } else if (this.selection.type === "runs") {
          this.openInlineEditor(this.selection.row, this.selection.col);
        }
        return;
      }
      if (e.key === "Delete" || e.key === "Backspace") {
        if (this.selection.type === "cells") {
          e.preventDefault();
          const { startRow, startCol, endRow, endCol } = this.selection;
          this.pushUndoSnapshot();
          for (let r = startRow; r <= endRow; r++) {
            for (let c = startCol; c <= endCol; c++) {
              const k = cellKey(r, c);
              const cell = this.data.cells[k];
              if (cell) {
                this.data = {
                  ...this.data,
                  cells: {
                    ...this.data.cells,
                    [k]: { ...cell, runs: [] },
                  },
                };
              }
            }
          }
          this.render();
          this.emit("change");
        }
        return;
      }
      if (e.key.startsWith("Arrow") || e.key === "Tab") {
        if (this.selection.type === "cells" || this.selection.type === "runs") {
          e.preventDefault();
          let r = this.selection.type === "runs" ? this.selection.row : this.selection.startRow;
          let c = this.selection.type === "runs" ? this.selection.col : this.selection.startCol;
          if (e.key === "ArrowUp") r = Math.max(0, r - 1);
          else if (e.key === "ArrowDown") r = Math.min(this.data.rows - 1, r + 1);
          else if (e.key === "ArrowLeft") c = Math.max(0, c - 1);
          else if (e.key === "ArrowRight" || e.key === "Tab") c = Math.min(this.data.cols - 1, c + 1);
          this.setSelection({ type: "cells", startRow: r, startCol: c, endRow: r, endCol: c });
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") {
        spacePressed = false;
      }
    };

    // Touch support
    let lastTouchDist = 0;
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 1) {
        const t = e.touches[0]!;
        isPointerDown = true;
        isPanning = this.tool === "view" || this.mode === "draggable";
        dragStart = { x: t.clientX, y: t.clientY };
        panStart = { ...this.panOffset };
      } else if (e.touches.length === 2) {
        isPanning = true;
        const dx = e.touches[0]!.clientX - e.touches[1]!.clientX;
        const dy = e.touches[0]!.clientY - e.touches[1]!.clientY;
        lastTouchDist = Math.hypot(dx, dy);
      }
    };
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 1 && isPanning) {
        const t = e.touches[0]!;
        this.panOffset = {
          x: panStart.x + (t.clientX - dragStart.x),
          y: panStart.y + (t.clientY - dragStart.y),
        };
        this.updateViewTransform();
        this.emit("viewChange");
      } else if (e.touches.length === 2) {
        const dx = e.touches[0]!.clientX - e.touches[1]!.clientX;
        const dy = e.touches[0]!.clientY - e.touches[1]!.clientY;
        const dist = Math.hypot(dx, dy);
        if (lastTouchDist > 0) {
          this.setZoom(this.zoomLevel * (dist / lastTouchDist));
        }
        lastTouchDist = dist;
      }
    };
    const onTouchEnd = () => {
      isPointerDown = false;
      isPanning = false;
      lastTouchDist = 0;
    };

    this.container.addEventListener("mousedown", onMouseDown);
    this.container.addEventListener("dblclick", onDoubleClick);
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
    this.container.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    this.container.addEventListener("touchstart", onTouchStart, {
      passive: true,
    });
    this.container.addEventListener("touchmove", onTouchMove, {
      passive: true,
    });
    this.container.addEventListener("touchend", onTouchEnd);

    this.cleanupEvents = () => {
      this.container?.removeEventListener("mousedown", onMouseDown);
      this.container?.removeEventListener("dblclick", onDoubleClick);
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
      this.container?.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      this.container?.removeEventListener("touchstart", onTouchStart);
      this.container?.removeEventListener("touchmove", onTouchMove);
      this.container?.removeEventListener("touchend", onTouchEnd);
    };
  }

  private updateViewTransform(): void {
    if (!this.container) return;
    const layout = this.getLayout();
    const rect = this.container.getBoundingClientRect();
    const fitScale = Math.min(
      1,
      (rect.width - 32) / Math.max(1, layout.width),
      (rect.height - 32) / Math.max(1, layout.height),
    );
    const scale = fitScale * this.zoomLevel;
    const offsetX = (rect.width - layout.width * scale) / 2 + this.panOffset.x;
    const offsetY = (rect.height - layout.height * scale) / 2 + this.panOffset.y;

    if (this.canvas) {
      this.canvas.style.transform = `translate(${offsetX}px, ${offsetY}px) scale(${scale})`;
    }
    if (this.svgElement) {
      this.svgElement.style.transform = `translate(${offsetX}px, ${offsetY}px) scale(${scale})`;
    }
  }

  private clampSelection(): void {
    const maxR = this.data.rows - 1;
    const maxC = this.data.cols - 1;
    if (this.selection.type === "cells") {
      this.selection = {
        type: "cells",
        startRow: Math.min(maxR, Math.max(0, this.selection.startRow)),
        startCol: Math.min(maxC, Math.max(0, this.selection.startCol)),
        endRow: Math.min(maxR, Math.max(0, this.selection.endRow)),
        endCol: Math.min(maxC, Math.max(0, this.selection.endCol)),
      };
    } else if (this.selection.type === "runs") {
      if (this.selection.row > maxR || this.selection.col > maxC) {
        this.selection = { type: "none" };
        this.activeCell = null;
      }
    }
  }

  private closeInlineEditor(): void {
    const ed = this.inlineEditor;
    this.inlineEditor = null;
    if (ed?.parentNode) ed.remove();
  }

  private openInlineEditor(row: number, col: number): void {
    if (!this.container) return;
    const cell = this.data.cells[cellKey(row, col)];
    if (!cell) return;
    if (cell.groupId) {
      const anchorKey = this.findGroupAnchorKey(cell.groupId);
      if (anchorKey !== cellKey(row, col)) {
        const [ar, ac] = anchorKey.split("-").map(Number) as [number, number];
        this.openInlineEditor(ar, ac);
        return;
      }
    }

    this.closeInlineEditor();
    const layout = this.getLayout();
    const rect = layout.cellRects.get(cellKey(row, col));
    if (!rect) return;

    const containerRect = this.container.getBoundingClientRect();
    const fitScale = Math.min(
      1,
      (containerRect.width - 32) / Math.max(1, layout.width),
      (containerRect.height - 32) / Math.max(1, layout.height),
    );
    const scale = fitScale * this.zoomLevel;
    const offsetX = (containerRect.width - layout.width * scale) / 2 + this.panOffset.x;
    const offsetY = (containerRect.height - layout.height * scale) / 2 + this.panOffset.y;

    const ta = document.createElement("textarea");
    ta.value = cell.runs.map((r) => r.text).join("");
    ta.style.position = "absolute";
    ta.style.left = `${offsetX + rect.x * scale + 4}px`;
    ta.style.top = `${offsetY + rect.y * scale + 4}px`;
    ta.style.width = `${Math.max(20, rect.width * scale - 8)}px`;
    ta.style.height = `${Math.max(20, rect.height * scale - 8)}px`;
    ta.style.fontSize = `${(cell.style?.fontSize ?? this.data.globalStyle.fontSize ?? 16) * scale}px`;
    ta.style.fontFamily = cell.style?.fontFamily ?? this.data.globalStyle.fontFamily ?? "sans-serif";
    ta.style.textAlign = cell.style?.textAlign ?? this.data.globalStyle.textAlign ?? "left";
    ta.style.color = cell.style?.color ?? this.data.globalStyle.color ?? "#111111";
    ta.style.background = "rgba(255, 255, 255, 0.95)";
    ta.style.border = "2px solid #3b82f6";
    ta.style.borderRadius = "4px";
    ta.style.padding = "2px 4px";
    ta.style.resize = "none";
    ta.style.outline = "none";
    ta.style.zIndex = "50";

    const finishEdit = () => {
      if (this.inlineEditor !== ta) return; // already closed or replaced by another editor
      const text = ta.value;
      this.closeInlineEditor();
      const existingRuns = cell.runs;
      if (existingRuns.length <= 1) {
        this.updateCellRuns(row, col, text ? [{ text }] : []);
      } else {
        let remaining = text;
        const updated = existingRuns.map((r, idx) => {
          if (idx === existingRuns.length - 1) {
            const t = remaining;
            remaining = "";
            return { ...r, text: t };
          }
          if (remaining.length >= r.text.length) {
            const t = r.text;
            remaining = remaining.slice(t.length);
            return { ...r, text: t };
          } else {
            const t = remaining;
            remaining = "";
            return { ...r, text: t };
          }
        });
        this.updateCellRuns(row, col, updated);
      }
      this.render();
    };

    ta.addEventListener("blur", finishEdit);
    ta.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        this.closeInlineEditor();
        this.render();
      } else if (e.key === "Enter" && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        finishEdit();
      } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        finishEdit();
      }
    });

    this.container.appendChild(ta);
    this.inlineEditor = ta;
    ta.focus();
    ta.select();
  }

  public render(): void {
    if (!this.container) return;
    const token = ++this.renderToken;

    if (this.engine === "svg") {
      if (!this.svgElement) {
        this.closeInlineEditor();
        this.container.innerHTML = "";
        this.canvas = null;
        this.svgElement = document.createElementNS(
          "http://www.w3.org/2000/svg",
          "svg",
        );
        this.svgElement.style.position = "absolute";
        this.svgElement.style.left = "0";
        this.svgElement.style.top = "0";
        this.svgElement.style.transformOrigin = "top left";
        this.container.appendChild(this.svgElement);
      }
      const layout = this.getLayout();
      const selectedKeys = new Set(
        getSelectedCellKeys(this.data, this.selection),
      );
      const { inner } = renderTableToSVG(this.data, {
        selectedKeys: selectedKeys.size > 0 ? selectedKeys : undefined,
      });
      this.svgElement.setAttribute("viewBox", `0 0 ${layout.width} ${layout.height}`);
      this.svgElement.setAttribute("width", `${layout.width}`);
      this.svgElement.setAttribute("height", `${layout.height}`);
      this.svgElement.innerHTML = inner;
      this.updateViewTransform();
      return;
    }

    // Canvas or HTML-in-Canvas
    if (this.svgElement) {
      this.svgElement.remove();
      this.svgElement = null;
    }
    if (!this.canvas) {
      this.closeInlineEditor();
      this.container.innerHTML = "";
      this.canvas = document.createElement("canvas");
      this.canvas.style.position = "absolute";
      this.canvas.style.left = "0";
      this.canvas.style.top = "0";
      this.canvas.style.transformOrigin = "top left";
      this.container.appendChild(this.canvas);
    }

    const layout = computeTableLayout(this.data);
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.round(layout.width * dpr);
    this.canvas.height = Math.round(layout.height * dpr);
    this.canvas.style.width = `${layout.width}px`;
    this.canvas.style.height = `${layout.height}px`;

    const selectedKeys = new Set(
      getSelectedCellKeys(this.data, this.selection),
    );

    if (this.mode === "html-in-canvas" || this.engine === "html-in-canvas") {
      renderHTMLInCanvas(this.canvas, this.data, dpr).then(() => {
        if (token === this.renderToken) {
          this.updateViewTransform();
        }
      });
      return;
    }

    const ctx = this.canvas.getContext("2d");
    if (ctx) {
      ctx.scale(dpr, dpr);
      renderTableToCanvas(ctx, this.data, {
        layout,
        selectedKeys: selectedKeys.size > 0 ? selectedKeys : undefined,
      });
    }
    this.updateViewTransform();
  }

  public destroy(): void {
    if (this.cleanupEvents) {
      this.cleanupEvents();
      this.cleanupEvents = null;
    }
    this.listeners.change.clear();
    this.listeners.selectionChange.clear();
    this.listeners.viewChange.clear();
    if (this.container) {
      this.container.innerHTML = "";
      this.canvas = null;
      this.svgElement = null;
      this.container = null;
    }
  }
}