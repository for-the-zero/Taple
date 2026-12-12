import { type TableDocument, type TextStyle } from "./model.js";
import { buildScene, font, type Scene, type Measure } from "./geometry.js";
export const escapeXml = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&apos;",
      })[c]!,
  );
const rectTag = (
  r: { x: number; y: number; width: number; height: number },
  extra = "",
) =>
  `<rect x="${r.x}" y="${r.y}" width="${r.width}" height="${r.height}" ${extra}/>`;
let svgSequence = 0;
export function toSVG(
  d: TableDocument,
  scene = buildScene(d),
  selection: string[] = [],
): string {
  const prefix = `taple-${++svgSequence}`,
    e = escapeXml;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${scene.width}" height="${scene.height}" viewBox="0 0 ${scene.width} ${scene.height}" role="img" aria-label="${e(d.title)}"><rect width="100%" height="100%" fill="${d.canvas.background}"/><defs>${scene.cells.map((c, i) => `<clipPath id="${prefix}-clip-${i}">${c.rects.map((r) => rectTag(r)).join("")}</clipPath>`).join("")}</defs>${scene.cells.map((c, i) => `<g data-cell="${e(c.cell.id)}" clip-path="url(#${prefix}-clip-${i})">${c.rects.map((r) => rectTag(r, `fill="${c.cell.style?.background || d.style.background || d.canvas.background}"`)).join("")}${selection.includes(c.cell.id) ? c.rects.map((r) => rectTag(r, 'fill="#407c59" fill-opacity="0.13" stroke="#47805c" stroke-width="1"')).join("") : ""}${c.glyphs.map((g) => `${g.style.background ? `<rect x="${g.x}" y="${g.y - (g.style.fontSize || 20) * 0.85}" width="${g.width}" height="${(g.style.fontSize || 20) * 1.2}" fill="${g.style.background}"/>` : ""}<text x="${g.x}" y="${g.y}" fill="${g.style.color || "#252a27"}" font-family="${e(g.style.fontFamily || "Wanted Sans Std")}, Wanted Sans Std, Noto Sans SC, sans-serif" font-size="${g.style.fontSize || 20}" font-weight="${g.style.bold ? 700 : 400}" font-style="${g.style.italic ? "italic" : "normal"}" text-decoration="${[g.style.underline ? "underline" : "", g.style.strike ? "line-through" : ""].join(" ")}">${e(g.text)}</text>`).join("")}</g>`).join("")}<g stroke="${d.canvas.lineColor}" stroke-width="${d.canvas.lineWidth}" stroke-linecap="square">${scene.lines.map((l) => `<path d="M${l.x1} ${l.y1}L${l.x2} ${l.y2}"/>`).join("")}</g>${scene.labels.map((l) => `<text x="${l.rect.x + l.rect.width / 2}" y="${l.rect.y + l.rect.height / 2}" text-anchor="middle" dominant-baseline="central" fill="${d.style.color || "#252a27"}" font-family="${e(d.style.fontFamily || "Wanted Sans Std")}, Noto Sans SC, sans-serif" font-size="12" letter-spacing="1.2">${e(l.text)}</text>`).join("")}</svg>`;
}
export function canvasMeasure(ctx: CanvasRenderingContext2D): Measure {
  return (t, s) => {
    ctx.font = font(s);
    return ctx.measureText(t).width;
  };
}
export function drawCanvas(
  ctx: CanvasRenderingContext2D,
  d: TableDocument,
  scene: Scene,
  selection: string[] = [],
): void {
  ctx.clearRect(0, 0, scene.width, scene.height);
  ctx.fillStyle = d.canvas.background;
  ctx.fillRect(0, 0, scene.width, scene.height);
  for (const c of scene.cells) {
    ctx.save();
    ctx.beginPath();
    c.rects.forEach((r) => ctx.rect(r.x, r.y, r.width, r.height));
    ctx.clip();
    ctx.fillStyle =
      c.cell.style?.background || d.style.background || d.canvas.background;
    c.rects.forEach((r) => ctx.fillRect(r.x, r.y, r.width, r.height));
    if (selection.includes(c.cell.id)) {
      ctx.fillStyle = "#407c5922";
      ctx.strokeStyle = "#47805c";
      ctx.lineWidth = 1;
      c.rects.forEach((r) => {
        ctx.fillRect(r.x, r.y, r.width, r.height);
        ctx.strokeRect(r.x, r.y, r.width, r.height);
      });
    }
    for (const g of c.glyphs) {
      if (g.style.background) {
        ctx.fillStyle = g.style.background;
        ctx.fillRect(
          g.x,
          g.y - (g.style.fontSize || 20) * 0.85,
          g.width,
          (g.style.fontSize || 20) * 1.2,
        );
      }
      ctx.font = font(g.style);
      ctx.fillStyle = g.style.color || "#252a27";
      ctx.textBaseline = "alphabetic";
      ctx.fillText(g.text, g.x, g.y);
      ctx.strokeStyle = ctx.fillStyle;
      ctx.lineWidth = Math.max(1, (g.style.fontSize || 20) / 18);
      for (const dy of [
        g.style.underline ? 3 : null,
        g.style.strike ? -(g.style.fontSize || 20) * 0.3 : null,
      ])
        if (dy !== null) {
          ctx.beginPath();
          ctx.moveTo(g.x, g.y + dy);
          ctx.lineTo(g.x + g.width, g.y + dy);
          ctx.stroke();
        }
    }
    ctx.restore();
  }
  ctx.strokeStyle = d.canvas.lineColor;
  ctx.lineWidth = d.canvas.lineWidth;
  ctx.lineCap = "square";
  ctx.beginPath();
  scene.lines.forEach((l) => {
    ctx.moveTo(l.x1, l.y1);
    ctx.lineTo(l.x2, l.y2);
  });
  ctx.stroke();
  ctx.font = `12px "${d.style.fontFamily || "Wanted Sans Std"}", "Noto Sans SC", sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = d.style.color || "#252a27";
  scene.labels.forEach((l) =>
    ctx.fillText(
      l.text,
      l.rect.x + l.rect.width / 2,
      l.rect.y + l.rect.height / 2,
    ),
  );
  ctx.textAlign = "left";
}
/** Bound backing-store allocation while retaining CSS geometry for hit testing. */
export function safeRasterScale(
  width: number,
  height: number,
  requested: number,
): number {
  return Math.min(
    Number.isFinite(requested) && requested > 0 ? requested : 1,
    8192 / width,
    8192 / height,
    Math.sqrt(32_000_000 / (width * height)),
  );
}
export async function exportPNG(d: TableDocument, scale = 2): Promise<Blob> {
  await document.fonts.ready;
  const canvas = document.createElement("canvas"),
    ctx = canvas.getContext("2d")!;
  const scene = buildScene(d, canvasMeasure(ctx));
  scale = safeRasterScale(scene.width, scene.height, scale);
  canvas.width = Math.ceil(scene.width * scale);
  canvas.height = Math.ceil(scene.height * scale);
  ctx.scale(scale, scale);
  drawCanvas(ctx, d, scene);
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(Error("PNG 导出失败"))),
      "image/png",
    ),
  );
}
