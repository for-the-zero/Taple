import { computeTableLayout, getSelectedCellKeys } from "./geometry";
import { escapeXML, layoutCellRuns, runBoxesToSVG } from "./text";
import type { SelectionRange, TableData, TableLayout } from "./types";

export interface SVGRenderOptions {
  layout?: TableLayout;
  selectedKeys?: Set<string>;
  selection?: SelectionRange;
}

export function renderTableToSVG(
  data: TableData,
  options: SVGRenderOptions = {},
): { svg: string; inner: string; layout: TableLayout } {
  const layout = options.layout ?? computeTableLayout(data);
  const selectedKeys =
    options.selectedKeys ??
    (options.selection
      ? new Set(getSelectedCellKeys(data, options.selection))
      : new Set<string>());

  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${layout.width}" height="${layout.height}" viewBox="0 0 ${layout.width} ${layout.height}">`,
    `<rect x="0" y="0" width="${layout.width}" height="${layout.height}" fill="${escapeXML(data.backgroundColor || "#ffffff")}" />`,
    `<rect x="0" y="0" width="${data.rowHeaderWidth}" height="${data.colHeaderHeight}" fill="#fafafa" />`,
  ];

  if (data.colHeaders.length > 0) {
    parts.push(
      `<rect x="${data.rowHeaderWidth}" y="0" width="${layout.bodyWidth}" height="${data.colHeaderHeight}" fill="#fafafa" />`,
    );
  }
  if (data.rowHeaders.length > 0) {
    parts.push(
      `<rect x="0" y="${data.colHeaderHeight}" width="${data.rowHeaderWidth}" height="${layout.bodyHeight}" fill="#fafafa" />`,
    );
  }

  // Body cells
  for (let r = 0; r < data.rows; r++) {
    for (let c = 0; c < data.cols; c++) {
      const rect = layout.cellRects.get(`${r}-${c}`);
      if (!rect || !rect.isAnchor) continue;
      if (rect.cell.style?.backgroundColor) {
        parts.push(
          `<rect x="${rect.x}" y="${rect.y}" width="${rect.width}" height="${rect.height}" fill="${escapeXML(rect.cell.style.backgroundColor)}" />`,
        );
      }
      const boxes = layoutCellRuns(data, rect);
      for (const b of boxes) {
        if (b.style.backgroundColor) {
          parts.push(
            `<rect x="${b.x}" y="${b.y}" width="${b.width}" height="${b.height}" fill="${escapeXML(b.style.backgroundColor)}" />`,
          );
        }
      }
      const svgTexts = runBoxesToSVG(boxes);
      if (svgTexts) parts.push(svgTexts);
    }
  }

  // Headers text
  for (let c = 0; c < data.colHeaders.length; c++) {
    const h = data.colHeaders[c];
    if (!h) continue;
    const x = data.rowHeaderWidth + layout.colOffsets[c]!;
    const w = layout.colOffsets[c + 1]! - layout.colOffsets[c]!;
    const text = h.label.map((run) => run.text).join("");
    parts.push(
      `<text x="${x + w / 2}" y="${data.colHeaderHeight / 2}" text-anchor="middle" dominant-baseline="middle" font-family="'Wanted Sans Std','Noto Sans SC',sans-serif" font-size="14" font-weight="500" fill="#525252">${escapeXML(text)}</text>`,
    );
  }
  for (let r = 0; r < data.rowHeaders.length; r++) {
    const h = data.rowHeaders[r];
    if (!h) continue;
    const y = data.colHeaderHeight + layout.rowOffsets[r]!;
    const hgt = layout.rowOffsets[r + 1]! - layout.rowOffsets[r]!;
    const text = h.label.map((run) => run.text).join("");
    parts.push(
      `<text x="${data.rowHeaderWidth / 2}" y="${y + hgt / 2}" text-anchor="middle" dominant-baseline="middle" font-family="'Wanted Sans Std','Noto Sans SC',sans-serif" font-size="14" font-weight="500" fill="#525252">${escapeXML(text)}</text>`,
    );
  }

  // Corner ticks & header lines
  if (data.divider.enabled) {
    const color = escapeXML(data.divider.color);
    const len = data.divider.length;
    const w = data.divider.width;
    const halfW = w / 2;
    for (const tick of layout.cornerTicks) {
      const { x, y, arms } = tick;
      for (const arm of arms) {
        if (arm === "up") {
          parts.push(
            `<line x1="${x}" y1="${y}" x2="${x}" y2="${y - len}" stroke="${color}" stroke-width="${w}" />`,
          );
        } else if (arm === "down") {
          parts.push(
            `<line x1="${x}" y1="${y}" x2="${x}" y2="${y + len}" stroke="${color}" stroke-width="${w}" />`,
          );
        } else if (arm === "left") {
          parts.push(
            `<line x1="${x}" y1="${y}" x2="${x - len}" y2="${y}" stroke="${color}" stroke-width="${w}" />`,
          );
        } else if (arm === "right") {
          parts.push(
            `<line x1="${x}" y1="${y}" x2="${x + len}" y2="${y}" stroke="${color}" stroke-width="${w}" />`,
          );
        }
      }
      void halfW;
    }

    if (data.divider.headerLine) {
      if (data.colHeaders.length > 0) {
        parts.push(
          `<line x1="0" y1="${data.colHeaderHeight}" x2="${layout.width}" y2="${data.colHeaderHeight}" stroke="${color}" stroke-width="${w}" />`,
        );
      }
      if (data.rowHeaders.length > 0) {
        parts.push(
          `<line x1="${data.rowHeaderWidth}" y1="0" x2="${data.rowHeaderWidth}" y2="${layout.height}" stroke="${color}" stroke-width="${w}" />`,
        );
      }
    }
  }

  // Selection boxes
  if (selectedKeys.size > 0) {
    const drawnGroups = new Set<string>();
    for (const key of selectedKeys) {
      const rect = layout.cellRects.get(key);
      if (!rect) continue;
      if (rect.groupId) {
        if (drawnGroups.has(rect.groupId)) continue;
        drawnGroups.add(rect.groupId);
      }
      parts.push(
        `<rect x="${rect.x + 1}" y="${rect.y + 1}" width="${Math.max(0, rect.width - 2)}" height="${Math.max(0, rect.height - 2)}" fill="rgba(37, 99, 235, 0.08)" stroke="#2563eb" stroke-width="2" />`,
      );
    }
  }

  parts.push("</svg>");
  const inner = parts.slice(1, -1).join("");
  return { svg: parts.join(""), inner, layout };
}