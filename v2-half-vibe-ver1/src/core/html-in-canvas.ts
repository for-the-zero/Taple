import { toCanvas } from "html-to-image";
import { computeTableLayout } from "./geometry";
import { escapeXML, layoutCellRuns } from "./text";
import type { TableData, TableLayout } from "./types";

export function renderTableHTML(
  data: TableData,
  layout: TableLayout = computeTableLayout(data),
): string {
  const parts: string[] = [
    `<div style="position:relative;width:${layout.width}px;height:${layout.height}px;background:${escapeXML(data.backgroundColor || "#ffffff")};overflow:hidden;font-family:'Wanted Sans Std','Noto Sans SC',sans-serif;">`,
  ];

  // Headers
  parts.push(
    `<div style="position:absolute;left:0;top:0;width:${data.rowHeaderWidth}px;height:${data.colHeaderHeight}px;background:#fafafa;display:flex;align-items:center;justify-content:center;color:#525252;font-size:14px;font-weight:500;"></div>`,
  );

  if (data.colHeaders.length > 0) {
    parts.push(
      `<div style="position:absolute;left:${data.rowHeaderWidth}px;top:0;width:${layout.bodyWidth}px;height:${data.colHeaderHeight}px;background:#fafafa;display:flex;">`,
    );
    for (let c = 0; c < data.colHeaders.length; c++) {
      const h = data.colHeaders[c]!;
      const w = layout.colOffsets[c + 1]! - layout.colOffsets[c]!;
      const text = h.label.map((r) => r.text).join("");
      parts.push(
        `<div style="width:${w}px;height:${data.colHeaderHeight}px;display:flex;align-items:center;justify-content:center;color:#525252;font-size:14px;font-weight:500;">${escapeXML(text)}</div>`,
      );
    }
    parts.push(`</div>`);
  }

  if (data.rowHeaders.length > 0) {
    parts.push(
      `<div style="position:absolute;left:0;top:${data.colHeaderHeight}px;width:${data.rowHeaderWidth}px;height:${layout.bodyHeight}px;background:#fafafa;display:flex;flex-direction:column;">`,
    );
    for (let r = 0; r < data.rowHeaders.length; r++) {
      const h = data.rowHeaders[r]!;
      const hgt = layout.rowOffsets[r + 1]! - layout.rowOffsets[r]!;
      const text = h.label.map((run) => run.text).join("");
      parts.push(
        `<div style="width:${data.rowHeaderWidth}px;height:${hgt}px;display:flex;align-items:center;justify-content:center;color:#525252;font-size:14px;font-weight:500;">${escapeXML(text)}</div>`,
      );
    }
    parts.push(`</div>`);
  }

  // Body cells
  for (let r = 0; r < data.rows; r++) {
    for (let c = 0; c < data.cols; c++) {
      const rect = layout.cellRects.get(`${r}-${c}`);
      if (!rect || !rect.isAnchor) continue;
      const bg = rect.cell.style?.backgroundColor
        ? `background:${escapeXML(rect.cell.style.backgroundColor)};`
        : "";
      parts.push(
        `<div style="position:absolute;left:${rect.x}px;top:${rect.y}px;width:${rect.width}px;height:${rect.height}px;${bg}">`,
      );
      const boxes = layoutCellRuns(data, rect);
      for (const b of boxes) {
        const s = b.style;
        const boxBg = s.backgroundColor
          ? `background:${escapeXML(s.backgroundColor)};`
          : "";
        const deco: string[] = [];
        if (s.underline) deco.push("underline");
        if (s.strikethrough) deco.push("line-through");
        const decoStr =
          deco.length > 0 ? `text-decoration:${deco.join(" ")};` : "";
        parts.push(
          `<span style="position:absolute;left:${b.x - rect.x}px;top:${b.y - rect.y}px;font-family:${escapeXML(s.fontFamily || "sans-serif")};font-size:${s.fontSize ?? 16}px;font-weight:${s.bold ? 600 : 400};font-style:${s.italic ? "italic" : "normal"};color:${escapeXML(s.color || "#171717")};${boxBg}${decoStr}">${escapeXML(b.text)}</span>`,
        );
      }
      parts.push(`</div>`);
    }
  }

  // Dividers & corner ticks
  if (data.divider.enabled) {
    const color = escapeXML(data.divider.color);
    const w = data.divider.width;
    const len = data.divider.length;
    for (const tick of layout.cornerTicks) {
      const { x, y, arms } = tick;
      for (const arm of arms) {
        if (arm === "up") {
          parts.push(
            `<div style="position:absolute;left:${x - w / 2}px;top:${y - len}px;width:${w}px;height:${len}px;background:${color};"></div>`,
          );
        } else if (arm === "down") {
          parts.push(
            `<div style="position:absolute;left:${x - w / 2}px;top:${y}px;width:${w}px;height:${len}px;background:${color};"></div>`,
          );
        } else if (arm === "left") {
          parts.push(
            `<div style="position:absolute;left:${x - len}px;top:${y - w / 2}px;width:${len}px;height:${w}px;background:${color};"></div>`,
          );
        } else if (arm === "right") {
          parts.push(
            `<div style="position:absolute;left:${x}px;top:${y - w / 2}px;width:${len}px;height:${w}px;background:${color};"></div>`,
          );
        }
      }
    }
    if (data.divider.headerLine) {
      if (data.colHeaders.length > 0) {
        parts.push(
          `<div style="position:absolute;left:0;top:${data.colHeaderHeight - w / 2}px;width:${layout.width}px;height:${w}px;background:${color};"></div>`,
        );
      }
      if (data.rowHeaders.length > 0) {
        parts.push(
          `<div style="position:absolute;left:${data.rowHeaderWidth - w / 2}px;top:0;width:${w}px;height:${layout.height}px;background:${color};"></div>`,
        );
      }
    }
  }

  parts.push(`</div>`);
  return parts.join("");
}

export async function renderHTMLInCanvas(
  canvas: HTMLCanvasElement,
  data: TableData,
  scale = 1,
): Promise<TableLayout> {
  const layout = computeTableLayout(data);
  const container = document.createElement("div");
  container.style.position = "fixed";
  container.style.left = "-99999px";
  container.style.top = "0";
  container.innerHTML = renderTableHTML(data, layout);
  document.body.appendChild(container);

  try {
    const rendered = await toCanvas(container, {
      pixelRatio: scale,
      width: layout.width,
      height: layout.height,
      skipFonts: true,
    });
    canvas.width = rendered.width;
    canvas.height = rendered.height;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(rendered, 0, 0);
    }
    return layout;
  } finally {
    document.body.removeChild(container);
  }
}