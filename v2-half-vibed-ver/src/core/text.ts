import type {
  CellRect,
  CellStyle,
  RichTextRun,
  RunBox,
  TableData,
} from "./types";

function tokenize(text: string): string[] {
  // Split into contiguous CJK characters, Latin words, numbers, or single symbols/spaces
  const matches = text.match(
    /[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]|[a-zA-Z0-9_'-]+|\s+|[^\s]/g,
  );
  return matches ?? [];
}

export function layoutCellRuns(
  data: TableData,
  rect: CellRect,
): RunBox[] {
  if (!rect.isAnchor || rect.cell.runs.length === 0) {
    return [];
  }

  const globalStyle = data.globalStyle;
  const cellStyle: CellStyle = { ...globalStyle, ...rect.cell.style };
  const paddingX = cellStyle.paddingX ?? 12;
  const paddingY = cellStyle.paddingY ?? 8;
  const availableWidth = Math.max(1, rect.width - paddingX * 2);
  const availableHeight = Math.max(1, rect.height - paddingY * 2);
  const direction = cellStyle.direction ?? "ltr";
  const isVertical = direction === "ttb" || direction === "btt";
  const lineHeightFactor = cellStyle.lineHeight ?? 1.3;

  interface TokenPiece {
    runIndex: number;
    text: string;
    style: CellStyle;
    width: number;
    height: number;
  }

  const canvas = typeof document !== "undefined"
    ? document.createElement("canvas")
    : null;
  const ctx = canvas?.getContext("2d");

  const pieces: TokenPiece[] = [];
  rect.cell.runs.forEach((run: RichTextRun, runIndex: number) => {
    const style: CellStyle = { ...cellStyle, ...run.style };
    const fontSize = style.fontSize ?? 16;
    const fontFamily = quoteFontFamilies(
      style.fontFamily || "'Wanted Sans Std', 'Noto Sans SC', sans-serif",
    );
    const font = `${style.italic ? "italic " : ""}${style.bold ? "600 " : "400 "}${fontSize}px ${fontFamily}`;
    if (ctx) ctx.font = font;

    const tokens = tokenize(run.text);
    for (const tok of tokens) {
      let w = ctx ? ctx.measureText(tok).width : tok.length * fontSize * 0.6;
      let h = fontSize * lineHeightFactor;
      if (isVertical) {
        [w, h] = [h, w];
      }
      pieces.push({ runIndex, text: tok, style, width: w, height: h });
    }
  });

  if (pieces.length === 0) return [];

  // Group pieces into lines that fit within availableWidth (or availableHeight if vertical)
  const lines: TokenPiece[][] = [];
  let currentLine: TokenPiece[] = [];
  let currentLineSize = 0;
  const maxSize = isVertical ? availableHeight : availableWidth;

  for (const piece of pieces) {
    if (piece.text.trim() === "" && currentLine.length === 0) {
      continue;
    }
    if (currentLineSize + piece.width > maxSize && currentLine.length > 0) {
      lines.push(currentLine);
      currentLine = [];
      currentLineSize = 0;
      if (piece.text.trim() === "") continue;
    }
    currentLine.push(piece);
    currentLineSize += piece.width;
  }
  if (currentLine.length > 0) {
    lines.push(currentLine);
  }

  const boxes: RunBox[] = [];
  const totalCrossSize = lines.reduce(
    (sum, line) =>
      sum + Math.max(...line.map((p) => (isVertical ? p.width : p.height))),
    0,
  );

  let offsetCursor = 0;
  const startOffset = Math.max(
    0,
    ((isVertical ? availableWidth : availableHeight) - totalCrossSize) / 2,
  );

  for (const line of lines) {
    const lineMainSize = line.reduce((sum, p) => sum + p.width, 0);
    const lineCrossSize = Math.max(
      ...line.map((p) => (isVertical ? p.width : p.height)),
    );
    const align = line[0]?.style.textAlign ?? "center";

    let mainOffset = 0;
    if (align === "center") {
      mainOffset = (availableWidth - lineMainSize) / 2;
    } else if (align === "right" || direction === "rtl") {
      mainOffset = availableWidth - lineMainSize;
    }

    for (const p of line) {
      let x = 0;
      let y = 0;
      if (!isVertical) {
        x = rect.x + paddingX + mainOffset;
        y =
          rect.y +
          paddingY +
          startOffset +
          offsetCursor +
          (lineCrossSize - p.height) / 2;
      } else {
        x =
          rect.x +
          paddingX +
          startOffset +
          offsetCursor +
          (lineCrossSize - p.width) / 2;
        y = rect.y + paddingY + mainOffset;
      }

      boxes.push({
        runIndex: p.runIndex,
        run: rect.cell.runs[p.runIndex]!,
        x,
        y,
        width: p.width,
        height: p.height,
        text: p.text,
        style: p.style,
      });
      mainOffset += p.width;
    }
    offsetCursor += lineCrossSize;
  }

  return boxes;
}

export function escapeXML(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

// Quote each family name that contains spaces and isn't already quoted
function quoteFontFamilies(list: string): string {
  if (!list.includes(" ") || list.includes("'") || list.includes('"')) {
    return list;
  }
  return list
    .split(",")
    .map((f) => {
      const t = f.trim();
      return t.includes(" ") ? `'${t}'` : t;
    })
    .join(",");
}

export function runBoxesToSVG(boxes: RunBox[]): string {
  if (boxes.length === 0) return "";
  const parts: string[] = [];
  let groupText = "";
  let groupX = 0;
  let groupY = 0;
  let groupKey = "";

  const flush = () => {
    if (!groupText || !groupKey) return;
    const [
      fontFamily = "",
      fontSizeStr = "",
      fontWeight = "400",
      fontStyle = "normal",
      fill = "#171717",
      textDecor = "",
    ] = groupKey.split("|");
    const decorAttr = textDecor && textDecor !== "none"
      ? ` text-decoration="${escapeXML(textDecor)}"`
      : "";
    parts.push(
      `<text x="${groupX.toFixed(2)}" y="${groupY.toFixed(2)}" font-family="${escapeXML(fontFamily)}" font-size="${fontSizeStr}" font-weight="${fontWeight}" font-style="${fontStyle}" fill="${escapeXML(fill)}"${decorAttr} dominant-baseline="text-before-edge" xml:space="preserve">${escapeXML(groupText)}</text>`,
    );
    groupText = "";
    groupKey = "";
  };

  for (const b of boxes) {
    const s = b.style;
    const fontSize = s.fontSize ?? 16;
    const fontFamily = quoteFontFamilies(
      s.fontFamily || "'Wanted Sans Std','Noto Sans SC',sans-serif",
    );
    const fill = s.color ?? "#171717";
    const fontWeight = s.bold ? "600" : "400";
    const fontStyle = s.italic ? "italic" : "normal";
    const decoration: string[] = [];
    if (s.underline) decoration.push("underline");
    if (s.strikethrough) decoration.push("line-through");
    const textDecor = decoration.join(" ");

    const key = [
      fontFamily,
      fontSize.toString(),
      fontWeight,
      fontStyle,
      fill,
      textDecor,
      b.y.toFixed(2),
    ].join("|");

    if (key === groupKey) {
      groupText += b.text;
    } else {
      flush();
      groupKey = key;
      groupX = b.x;
      groupY = b.y;
      groupText = b.text;
    }
  }
  flush();
  return parts.join("");
}