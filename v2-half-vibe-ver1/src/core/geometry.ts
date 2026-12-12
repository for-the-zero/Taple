import type {
  CellRect,
  CornerArm,
  CornerTick,
  SelectionRange,
  TableCell,
  TableData,
  TableLayout,
} from "./types";

export function validateTableData(val: unknown): val is TableData {
  if (!val || typeof val !== "object") return false;
  const d = val as Partial<TableData>;
  return (
    typeof d.rows === "number" &&
    d.rows > 0 &&
    typeof d.cols === "number" &&
    d.cols > 0 &&
    typeof d.rowHeaderWidth === "number" &&
    typeof d.colHeaderHeight === "number" &&
    Array.isArray(d.rowHeaders) &&
    Array.isArray(d.colHeaders) &&
    !!d.cells &&
    typeof d.cells === "object" &&
    !!d.globalStyle &&
    !!d.divider &&
    typeof d.backgroundColor === "string"
  );
}

export function cellKey(row: number, col: number): string {
  return `${row}-${col}`;
}

export function parseCellKey(key: string): { row: number; col: number } | null {
  const parts = key.split("-");
  if (parts.length !== 2) return null;
  const row = Number(parts[0]);
  const col = Number(parts[1]);
  if (!Number.isInteger(row) || !Number.isInteger(col) || row < 0 || col < 0) {
    return null;
  }
  return { row, col };
}

export function createDefaultTable(): TableData {
  const cols = ["A", "B", "C", "D"].map((label) => ({
    label: [{ text: label }],
    size: 160,
  }));
  const rows = ["1", "2", "3", "4"].map((label) => ({
    label: [{ text: label }],
    size: 90,
  }));

  const cells: Record<string, TableCell> = {};
  for (let r = 0; r < rows.length; r++) {
    for (let c = 0; c < cols.length; c++) {
      cells[cellKey(r, c)] = {
        row: r,
        col: c,
        runs: [{ text: `R${r + 1}C${c + 1}` }],
      };
    }
  }

  // Create an example L-shaped merged cell (0,0), (0,1), (1,0) and a T-shaped merged cell (2,1), (2,2), (2,3), (3,2)
  cells[cellKey(0, 0)] = {
    row: 0,
    col: 0,
    groupId: "merge-l",
    runs: [{ text: "L-Shape", style: { bold: true, color: "#2563eb" } }],
  };
  cells[cellKey(0, 1)] = { row: 0, col: 1, groupId: "merge-l", runs: [] };
  cells[cellKey(1, 0)] = { row: 1, col: 0, groupId: "merge-l", runs: [] };

  cells[cellKey(2, 1)] = {
    row: 2,
    col: 1,
    groupId: "merge-t",
    runs: [{ text: "T-Shape Merged", style: { bold: true, color: "#16a34a" } }],
  };
  cells[cellKey(2, 2)] = { row: 2, col: 2, groupId: "merge-t", runs: [] };
  cells[cellKey(2, 3)] = { row: 2, col: 3, groupId: "merge-t", runs: [] };
  cells[cellKey(3, 2)] = { row: 3, col: 2, groupId: "merge-t", runs: [] };

  cells[cellKey(1, 2)] = {
    row: 1,
    col: 2,
    runs: [
      { text: "Rich ", style: { bold: true, color: "#dc2626" } },
      { text: "Text ", style: { italic: true, color: "#7c3aed" } },
      { text: "Runs", style: { underline: true, color: "#0891b2" } },
    ],
  };

  return {
    version: "2.0",
    rows: rows.length,
    cols: cols.length,
    rowHeaderWidth: 56,
    colHeaderHeight: 44,
    rowHeaders: rows,
    colHeaders: cols,
    cells,
    globalStyle: {
      fontFamily: "'Wanted Sans Std', 'Noto Sans SC', sans-serif",
      fontSize: 16,
      color: "#171717",
      textAlign: "center",
      direction: "ltr",
      lineHeight: 1.3,
      paddingX: 12,
      paddingY: 8,
    },
    divider: {
      enabled: true,
      length: 7,
      width: 1.5,
      color: "#737373",
      headerLine: true,
    },
    backgroundColor: "#ffffff",
  };
}

export function getCellIdentity(
  data: TableData,
  row: number,
  col: number,
): string | undefined {
  if (row < 0 || row >= data.rows || col < 0 || col >= data.cols) {
    return undefined;
  }
  const cell = data.cells[cellKey(row, col)];
  if (!cell) return cellKey(row, col);
  return cell.groupId || cellKey(row, col);
}

export function computeTableLayout(data: TableData): TableLayout {
  const colOffsets: number[] = [0];
  for (let c = 0; c < data.cols; c++) {
    const size = data.colHeaders[c]?.size ?? 150;
    colOffsets.push(colOffsets[c]! + size);
  }

  const rowOffsets: number[] = [0];
  for (let r = 0; r < data.rows; r++) {
    const size = data.rowHeaders[r]?.size ?? 80;
    rowOffsets.push(rowOffsets[r]! + size);
  }

  const bodyWidth = colOffsets[data.cols] ?? 0;
  const bodyHeight = rowOffsets[data.rows] ?? 0;
  const width = data.rowHeaderWidth + bodyWidth;
  const height = data.colHeaderHeight + bodyHeight;

  // Group cells by groupId to find bounding boxes and anchor cells
  const groups = new Map<
    string,
    { minRow: number; maxRow: number; minCol: number; maxCol: number }
  >();

  for (let r = 0; r < data.rows; r++) {
    for (let c = 0; c < data.cols; c++) {
      const cell = data.cells[cellKey(r, c)];
      if (cell?.groupId) {
        const g = groups.get(cell.groupId) ?? {
          minRow: r,
          maxRow: r,
          minCol: c,
          maxCol: c,
        };
        g.minRow = Math.min(g.minRow, r);
        g.maxRow = Math.max(g.maxRow, r);
        g.minCol = Math.min(g.minCol, c);
        g.maxCol = Math.max(g.maxCol, c);
        groups.set(cell.groupId, g);
      }
    }
  }

  const cellRects = new Map<string, CellRect>();
  for (let r = 0; r < data.rows; r++) {
    for (let c = 0; c < data.cols; c++) {
      const key = cellKey(r, c);
      const cell: TableCell = data.cells[key] ?? {
        row: r,
        col: c,
        runs: [],
      };

      if (cell.groupId) {
        const g = groups.get(cell.groupId)!;
        const isAnchor = r === g.minRow && c === g.minCol;
        const x = data.rowHeaderWidth + colOffsets[g.minCol]!;
        const y = data.colHeaderHeight + rowOffsets[g.minRow]!;
        const w = colOffsets[g.maxCol + 1]! - colOffsets[g.minCol]!;
        const h = rowOffsets[g.maxRow + 1]! - rowOffsets[g.minRow]!;
        cellRects.set(key, {
          row: r,
          col: c,
          x,
          y,
          width: w,
          height: h,
          groupId: cell.groupId,
          isAnchor,
          cell,
        });
      } else {
        const x = data.rowHeaderWidth + colOffsets[c]!;
        const y = data.colHeaderHeight + rowOffsets[r]!;
        const w = colOffsets[c + 1]! - colOffsets[c]!;
        const h = rowOffsets[r + 1]! - rowOffsets[r]!;
        cellRects.set(key, {
          row: r,
          col: c,
          x,
          y,
          width: w,
          height: h,
          isAnchor: true,
          cell,
        });
      }
    }
  }

  // Compute corner ticks (┌ ┬ ┐ ├ ┼ ┤ └ ┴ ┘) at all grid vertices
  const cornerTicks: CornerTick[] = [];
  for (let vr = 0; vr <= data.rows; vr++) {
    for (let vc = 0; vc <= data.cols; vc++) {
      const tl =
        vr > 0 && vc > 0 ? getCellIdentity(data, vr - 1, vc - 1) : undefined;
      const tr =
        vr > 0 && vc < data.cols
          ? getCellIdentity(data, vr - 1, vc)
          : undefined;
      const bl =
        vr < data.rows && vc > 0
          ? getCellIdentity(data, vr, vc - 1)
          : undefined;
      const br =
        vr < data.rows && vc < data.cols
          ? getCellIdentity(data, vr, vc)
          : undefined;

      const arms: CornerArm[] = [];
      if (tl !== undefined && tr !== undefined && tl !== tr) arms.push("up");
      if (bl !== undefined && br !== undefined && bl !== br) arms.push("down");
      if (tl !== undefined && bl !== undefined && tl !== bl) arms.push("left");
      if (tr !== undefined && br !== undefined && tr !== br) arms.push("right");

      // Outer 4 corners of the table
      if (vr === 0 && vc === 0) arms.push("right", "down");
      else if (vr === 0 && vc === data.cols) arms.push("left", "down");
      else if (vr === data.rows && vc === 0) arms.push("up", "right");
      else if (vr === data.rows && vc === data.cols)
        arms.push("up", "left");

      if (arms.length > 0) {
        cornerTicks.push({
          x: data.rowHeaderWidth + colOffsets[vc]!,
          y: data.colHeaderHeight + rowOffsets[vr]!,
          arms,
        });
      }
    }
  }

  // Also add header corner ticks if enabled
  if (data.colHeaders.length > 0) {
    for (let vc = 0; vc <= data.cols; vc++) {
      const leftId =
        vc > 0 && vc < data.cols
          ? data.colHeaders[vc - 1]?.groupId || `col-${vc - 1}`
          : undefined;
      const rightId =
        vc > 0 && vc < data.cols
          ? data.colHeaders[vc]?.groupId || `col-${vc}`
          : undefined;
      const diff = leftId !== undefined && leftId !== rightId;
      const x = data.rowHeaderWidth + colOffsets[vc]!;
      if (diff) {
        cornerTicks.push({ x, y: 0, arms: ["down"] });
        cornerTicks.push({
          x,
          y: data.colHeaderHeight,
          arms: ["up"],
        });
      }
    }
    cornerTicks.push({ x: data.rowHeaderWidth, y: 0, arms: ["right", "down"] });
    cornerTicks.push({
      x: width,
      y: 0,
      arms: ["left", "down"],
    });
    cornerTicks.push({
      x: data.rowHeaderWidth,
      y: data.colHeaderHeight,
      arms: ["up", "right"],
    });
    cornerTicks.push({
      x: width,
      y: data.colHeaderHeight,
      arms: ["up", "left"],
    });
  }

  if (data.rowHeaders.length > 0) {
    for (let vr = 0; vr <= data.rows; vr++) {
      const topId =
        vr > 0 && vr < data.rows
          ? data.rowHeaders[vr - 1]?.groupId || `row-${vr - 1}`
          : undefined;
      const botId =
        vr > 0 && vr < data.rows
          ? data.rowHeaders[vr]?.groupId || `row-${vr}`
          : undefined;
      const diff = topId !== undefined && topId !== botId;
      const y = data.colHeaderHeight + rowOffsets[vr]!;
      if (diff) {
        cornerTicks.push({ x: 0, y, arms: ["right"] });
        cornerTicks.push({ x: data.rowHeaderWidth, y, arms: ["left"] });
      }
    }
    cornerTicks.push({ x: 0, y: data.colHeaderHeight, arms: ["up", "right"] });
    cornerTicks.push({
      x: data.rowHeaderWidth,
      y: data.colHeaderHeight,
      arms: ["up", "left"],
    });
    cornerTicks.push({ x: 0, y: height, arms: ["up", "right"] });
    cornerTicks.push({
      x: data.rowHeaderWidth,
      y: height,
      arms: ["up", "left"],
    });
  }

  return {
    width,
    height,
    bodyWidth,
    bodyHeight,
    colOffsets,
    rowOffsets,
    cellRects,
    cornerTicks,
  };
}

export type LayoutHit =
  | { kind: "corner" }
  | { kind: "col-header"; col: number }
  | { kind: "row-header"; row: number }
  | { kind: "body"; row: number; col: number; rect: CellRect };

export function hitTestLayout(
  data: TableData,
  layout: TableLayout,
  px: number,
  py: number,
): LayoutHit | null {
  if (px < 0 || py < 0 || px > layout.width || py > layout.height) {
    return null;
  }

  if (px < data.rowHeaderWidth && py < data.colHeaderHeight) {
    return { kind: "corner" };
  }

  if (py < data.colHeaderHeight) {
    const bodyX = px - data.rowHeaderWidth;
    for (let c = 0; c < data.cols; c++) {
      if (
        bodyX >= layout.colOffsets[c]! &&
        bodyX < layout.colOffsets[c + 1]!
      ) {
        return { kind: "col-header", col: c };
      }
    }
    return null;
  }

  if (px < data.rowHeaderWidth) {
    const bodyY = py - data.colHeaderHeight;
    for (let r = 0; r < data.rows; r++) {
      if (bodyY >= layout.rowOffsets[r]! && bodyY < layout.rowOffsets[r + 1]!) {
        return { kind: "row-header", row: r };
      }
    }
    return null;
  }

  const bodyX = px - data.rowHeaderWidth;
  const bodyY = py - data.colHeaderHeight;
  let hitCol = -1;
  let hitRow = -1;
  for (let c = 0; c < data.cols; c++) {
    if (bodyX >= layout.colOffsets[c]! && bodyX < layout.colOffsets[c + 1]!) {
      hitCol = c;
      break;
    }
  }
  for (let r = 0; r < data.rows; r++) {
    if (bodyY >= layout.rowOffsets[r]! && bodyY < layout.rowOffsets[r + 1]!) {
      hitRow = r;
      break;
    }
  }

  if (hitRow >= 0 && hitCol >= 0) {
    const rect = layout.cellRects.get(cellKey(hitRow, hitCol));
    if (rect) {
      return { kind: "body", row: hitRow, col: hitCol, rect };
    }
  }

  return null;
}

export function getSelectedCellKeys(
  data: TableData,
  selection: SelectionRange,
): string[] {
  if (selection.type === "none") return [];
  if (selection.type === "runs") {
    return [cellKey(selection.row, selection.col)];
  }
  const minRow = Math.min(selection.startRow, selection.endRow);
  const maxRow = Math.max(selection.startRow, selection.endRow);
  const minCol = Math.min(selection.startCol, selection.endCol);
  const maxCol = Math.max(selection.startCol, selection.endCol);
  const keys: string[] = [];
  for (let r = minRow; r <= maxRow; r++) {
    for (let c = minCol; c <= maxCol; c++) {
      if (r >= 0 && r < data.rows && c >= 0 && c < data.cols) {
        keys.push(cellKey(r, c));
      }
    }
  }
  return keys;
}

export function getSelectedUniqueGroups(
  data: TableData,
  selection: SelectionRange,
): Set<string> {
  const keys = getSelectedCellKeys(data, selection);
  const unique = new Set<string>();
  for (const k of keys) {
    const [r, c] = k.split("-").map(Number);
    const cell = data.cells[k];
    if (cell?.groupId) {
      unique.add(cell.groupId);
    } else {
      unique.add(k);
    }
    void r;
    void c;
  }
  return unique;
}