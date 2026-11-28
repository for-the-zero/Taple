import { computeTableLayout, getSelectedCellKeys } from "./geometry";
import { layoutCellRuns } from "./text";
import type { SelectionRange, TableData, TableLayout } from "./types";

export interface CanvasRenderOptions {
  layout?: TableLayout;
  selectedKeys?: Set<string>;
  selection?: SelectionRange;
  scale?: number;
}

export function renderTableToCanvas(
  ctx: CanvasRenderingContext2D,
  data: TableData,
  options: CanvasRenderOptions = {},
): TableLayout {
  const layout = options.layout ?? computeTableLayout(data);
  const selectedKeys =
    options.selectedKeys ??
    (options.selection
      ? new Set(getSelectedCellKeys(data, options.selection))
      : new Set<string>());

  ctx.clearRect(0, 0, layout.width, layout.height);

  // 1. Table background
  ctx.fillStyle = data.backgroundColor || "#ffffff";
  ctx.fillRect(0, 0, layout.width, layout.height);

  // 2. Header backgrounds & text
  const headerBg = "#fafafa";
  ctx.fillStyle = headerBg;
  ctx.fillRect(0, 0, data.rowHeaderWidth, data.colHeaderHeight);
  if (data.colHeaders.length > 0) {
    ctx.fillRect(
      data.rowHeaderWidth,
      0,
      layout.bodyWidth,
      data.colHeaderHeight,
    );
  }
  if (data.rowHeaders.length > 0) {
    ctx.fillRect(
      0,
      data.colHeaderHeight,
      data.rowHeaderWidth,
      layout.bodyHeight,
    );
  }

  // 3. Cell backgrounds and body cells
  for (let r = 0; r < data.rows; r++) {
    for (let c = 0; c < data.cols; c++) {
      const rect = layout.cellRects.get(`${r}-${c}`);
      if (!rect || !rect.isAnchor) continue;

      const bg = rect.cell.style?.backgroundColor;
      if (bg) {
        ctx.fillStyle = bg;
        ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
      }

      // Draw rich text runs contiguously
      const boxes = layoutCellRuns(data, rect);
      for (const b of boxes) {
        if (b.style.backgroundColor) {
          ctx.fillStyle = b.style.backgroundColor;
          ctx.fillRect(b.x, b.y, b.width, b.height);
        }
        const fontSize = b.style.fontSize ?? 16;
        const fontFamily =
          b.style.fontFamily ||
          "'Wanted Sans Std', 'Noto Sans SC', sans-serif";
        ctx.font = `${b.style.italic ? "italic " : ""}${b.style.bold ? "600 " : "400 "}${fontSize}px ${fontFamily}`;
        ctx.fillStyle = b.style.color ?? data.globalStyle.color ?? "#171717";
        ctx.textBaseline = "top";
        ctx.fillText(b.text, b.x, b.y);

        const lineH = Math.max(1, fontSize / 16);
        if (b.style.underline) {
          ctx.fillRect(b.x, b.y + b.height - 2, b.width, lineH);
        }
        if (b.style.strikethrough) {
          ctx.fillRect(b.x, b.y + b.height / 2, b.width, lineH);
        }
      }
    }
  }

  // Draw header labels
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  for (let c = 0; c < data.colHeaders.length; c++) {
    const h = data.colHeaders[c];
    if (!h) continue;
    const x = data.rowHeaderWidth + layout.colOffsets[c]!;
    const w = layout.colOffsets[c + 1]! - layout.colOffsets[c]!;
    ctx.fillStyle = "#525252";
    ctx.font = "500 14px 'Wanted Sans Std', 'Noto Sans SC', sans-serif";
    const text = h.label.map((r) => r.text).join("");
    ctx.fillText(text, x + w / 2, data.colHeaderHeight / 2);
  }

  ctx.textAlign = "center";
  for (let r = 0; r < data.rowHeaders.length; r++) {
    const h = data.rowHeaders[r];
    if (!h) continue;
    const y = data.colHeaderHeight + layout.rowOffsets[r]!;
    const hgt = layout.rowOffsets[r + 1]! - layout.rowOffsets[r]!;
    ctx.fillStyle = "#525252";
    ctx.font = "500 14px 'Wanted Sans Std', 'Noto Sans SC', sans-serif";
    const text = h.label.map((run) => run.text).join("");
    ctx.fillText(text, data.rowHeaderWidth / 2, y + hgt / 2);
  }

  // 4. Dividers, corner ticks (┌ ┬ ┐ ├ ┼ ┤ └ ┴ ┘), and header-body line
  if (data.divider.enabled) {
    ctx.strokeStyle = data.divider.color;
    ctx.fillStyle = data.divider.color;
    ctx.lineWidth = data.divider.width;
    ctx.lineCap = "square";
    const len = data.divider.length;
    const halfW = data.divider.width / 2;

    for (const tick of layout.cornerTicks) {
      const { x, y, arms } = tick;
      for (const arm of arms) {
        if (arm === "up") {
          ctx.fillRect(x - halfW, y - len, data.divider.width, len);
        } else if (arm === "down") {
          ctx.fillRect(x - halfW, y, data.divider.width, len);
        } else if (arm === "left") {
          ctx.fillRect(x - len, y - halfW, len, data.divider.width);
        } else if (arm === "right") {
          ctx.fillRect(x, y - halfW, len, data.divider.width);
        }
      }
    }

    if (data.divider.headerLine) {
      ctx.beginPath();
      if (data.colHeaders.length > 0) {
        ctx.moveTo(0, data.colHeaderHeight);
        ctx.lineTo(layout.width, data.colHeaderHeight);
      }
      if (data.rowHeaders.length > 0) {
        ctx.moveTo(data.rowHeaderWidth, 0);
        ctx.lineTo(data.rowHeaderWidth, layout.height);
      }
      ctx.stroke();
    }
  }

  // 5. Selection highlight
  if (selectedKeys.size > 0) {
    ctx.strokeStyle = "#2563eb";
    ctx.lineWidth = 2;
    ctx.fillStyle = "rgba(37, 99, 235, 0.08)";
    const drawnGroups = new Set<string>();
    for (const key of selectedKeys) {
      const rect = layout.cellRects.get(key);
      if (!rect) continue;
      if (rect.groupId) {
        if (drawnGroups.has(rect.groupId)) continue;
        drawnGroups.add(rect.groupId);
      }
      ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
      ctx.strokeRect(rect.x + 1, rect.y + 1, rect.width - 2, rect.height - 2);
    }
  }

  return layout;
}