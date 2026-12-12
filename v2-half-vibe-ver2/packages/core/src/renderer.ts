import {
  validateDocument,
  clone,
  replaceRichText,
  type TableDocument,
  type RichTextRun,
  type Spot,
} from "./model.js";
import { buildScene, hitTest, type Scene } from "./geometry.js";
import { canvasMeasure, drawCanvas, toSVG, safeRasterScale } from "./render.js";
export type RenderMode =
  "render" | "reactive" | "editable" | "draggable" | "html-in-canvas";
export type Backend = "canvas" | "svg";
export interface RendererOptions {
  mode?: RenderMode;
  backend?: Backend;
  zoom?: number;
  selection?: string[];
  panEnabled?: boolean;
  onSelect?: (id: string | null, event: PointerEvent, spot?: Spot) => void;
  onHover?: (id: string | null) => void;
  onDragSelect?: (id: string, spot: Spot, event: PointerEvent) => void;
  onEdit?: (id: string, runs: RichTextRun[]) => void;
  onPan?: (dx: number, dy: number) => void;
  onActivate?: (id: string) => void;
}
/** Framework-independent DOM adapter. All listeners are owned and disposed by the instance. */
export class TableRenderer {
  readonly canvas: HTMLCanvasElement;
  scene: Scene;
  private doc: TableDocument;
  private opts: RendererOptions;
  private abort = new AbortController();
  private nativeCleanup: (() => void) | null = null;
  private pan = { x: 0, y: 0 };
  private down: { x: number; y: number } | null = null;
  private wrapper: HTMLDivElement;
  private htmlLayer: HTMLDivElement;
  constructor(
    private host: HTMLElement,
    input: TableDocument,
    opts: RendererOptions = {},
  ) {
    this.doc = validateDocument(input);
    this.opts = opts;
    this.wrapper = document.createElement("div");
    this.wrapper.style.cssText =
      "position:relative;touch-action:none;outline:none";
    this.wrapper.tabIndex = 0;
    this.wrapper.setAttribute("role", "grid");
    this.wrapper.setAttribute("aria-label", this.doc.title);
    this.canvas = document.createElement("canvas");
    this.canvas.setAttribute("aria-hidden", "true");
    this.htmlLayer = document.createElement("div");
    this.wrapper.append(this.canvas, this.htmlLayer);
    host.append(this.wrapper);
    this.scene = buildScene(
      this.doc,
      canvasMeasure(this.canvas.getContext("2d")!),
    );
    this.paint();
    if ((opts.mode || "render") !== "render") this.listen();
  }
  private listen() {
    const signal = this.abort.signal,
      w = this.wrapper;
    w.addEventListener(
      "pointerdown",
      (e) => {
        w.focus({ preventScroll: true });
        const h = this.hit(e);
        this.down = { x: e.clientX, y: e.clientY };
        w.setPointerCapture(e.pointerId);
        this.opts.onSelect?.(h?.id || null, e, h?.spot);
      },
      { signal },
    );
    w.addEventListener(
      "pointermove",
      (e) => {
        const hit = this.hit(e);
        this.opts.onHover?.(hit?.id || null);
        if (
          this.down &&
          this.opts.mode !== "draggable" &&
          !this.opts.panEnabled &&
          hit
        )
          this.opts.onDragSelect?.(hit.id, hit.spot, e);
        if (
          this.down &&
          (this.opts.mode === "draggable" || this.opts.panEnabled)
        ) {
          const dx = e.clientX - this.down.x,
            dy = e.clientY - this.down.y;
          if (this.opts.onPan) this.opts.onPan(dx, dy);
          else {
            this.pan.x += dx;
            this.pan.y += dy;
            w.style.translate = `${this.pan.x}px ${this.pan.y}px`;
          }
          this.down = { x: e.clientX, y: e.clientY };
        }
      },
      { signal },
    );
    const up = () => {
      this.down = null;
    };
    w.addEventListener("pointerup", up, { signal });
    w.addEventListener("pointercancel", up, { signal });
    const editable = () =>
      ["editable", "draggable", "html-in-canvas"].includes(
        this.opts.mode || "render",
      );
    w.addEventListener(
      "dblclick",
      (e) => {
        const h = this.hit(e);
        if (h && editable()) {
          if (this.opts.onActivate) this.opts.onActivate(h.id);
          else this.edit(h.id);
        }
      },
      { signal },
    );
    w.addEventListener(
      "keydown",
      (e) => {
        if ((e.key === "Enter" || e.key === "F2") && editable()) {
          const id = this.opts.selection?.[0];
          if (id) {
            e.preventDefault();
            if (this.opts.onActivate) this.opts.onActivate(id);
            else this.edit(id);
          }
        }
      },
      { signal },
    );
  }
  private hit(e: MouseEvent | PointerEvent) {
    const b = this.wrapper.getBoundingClientRect(),
      z = this.opts.zoom || 1;
    return hitTest(
      this.scene,
      (e.clientX - b.left) / z,
      (e.clientY - b.top) / z,
    );
  }
  private edit(id: string) {
    if (this.wrapper.querySelector("textarea")) return;
    const c = this.scene.cells.find((c) => c.cell.id === id)!;
    const t = document.createElement("textarea"),
      r = c.textRect,
      z = this.opts.zoom || 1;
    t.value = c.cell.runs.map((r) => r.text).join("");
    t.style.cssText = `position:absolute;left:${r.x * z}px;top:${r.y * z}px;width:${r.width * z}px;height:${r.height * z}px;box-sizing:border-box;font-size:18px;z-index:3`;
    this.wrapper.append(t);
    t.focus({ preventScroll: true });
    t.select();
    let cancel = false;
    const finish = () => {
      if (!cancel) {
        const runs = replaceRichText(c.cell.runs, t.value);
        this.doc = clone(this.doc);
        this.doc.cells.find((c) => c.id === id)!.runs = runs;
        this.paint();
        this.opts.onEdit?.(id, runs);
      }
      t.remove();
    };
    t.addEventListener("blur", finish, { once: true });
    t.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Escape") {
        cancel = true;
        t.blur();
      } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) t.blur();
    });
  }
  update(input: TableDocument, opts: Partial<RendererOptions> = {}) {
    const changed = opts.mode !== undefined && opts.mode !== this.opts.mode;
    this.doc = validateDocument(input);
    Object.assign(this.opts, opts);
    if (changed) {
      this.abort.abort();
      this.abort = new AbortController();
      if (this.opts.mode !== "render") this.listen();
    }
    this.scene = buildScene(
      this.doc,
      canvasMeasure(this.canvas.getContext("2d")!),
    );
    this.paint();
  }
  private paint() {
    this.nativeCleanup?.();
    this.nativeCleanup = null;
    const { scene, doc: d } = this,
      z = this.opts.zoom || 1,
      dpr = safeRasterScale(
        scene.width * z,
        scene.height * z,
        Math.min(window.devicePixelRatio || 1, 3),
      );
    this.wrapper.style.width = `${scene.width * z}px`;
    this.wrapper.style.height = `${scene.height * z}px`;
    this.wrapper.setAttribute("aria-rowcount", String(d.rows.length));
    this.wrapper.setAttribute("aria-colcount", String(d.columns.length));
    this.canvas.width = Math.ceil(scene.width * z * dpr);
    this.canvas.height = Math.ceil(scene.height * z * dpr);
    this.canvas.style.cssText = `display:block;width:${scene.width * z}px;height:${scene.height * z}px`;
    const ctx = this.canvas.getContext("2d")!;
    ctx.scale(z * dpr, z * dpr);
    const svg =
      this.opts.backend === "svg" && this.opts.mode !== "html-in-canvas";
    this.canvas.style.display = svg ? "none" : "block";
    this.htmlLayer.replaceChildren();
    this.canvas.replaceChildren();
    if (svg) {
      this.htmlLayer.innerHTML = toSVG(d, scene, this.opts.selection);
      const node = this.htmlLayer.firstElementChild as SVGElement;
      node.style.cssText = `width:${scene.width * z}px;height:${scene.height * z}px;display:block`;
    } else drawCanvas(ctx, d, scene, this.opts.selection);
    if (this.opts.mode !== "html-in-canvas" && !svg) {
      const text = document.createElement("div");
      text.style.cssText =
        "position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)";
      text.setAttribute("role", "row");
      for (const c of d.cells) {
        const el = document.createElement("span");
        el.setAttribute("role", "gridcell");
        el.textContent = c.runs.map((r) => r.text).join("") || "Empty cell";
        text.append(el);
      }
      this.htmlLayer.append(text);
    }
    if (this.opts.mode === "html-in-canvas") {
      // Experimental Chromium drawElement API. Native path is feature detected;
      // all other browsers use an explicit accessible DOM-over-canvas fallback.
      const layer = document.createElement("div");
      layer.style.cssText = `position:absolute;inset:0;pointer-events:none;transform:scale(${z});transform-origin:0 0;width:${scene.width}px;height:${scene.height}px`;
      for (const c of scene.cells) {
        const el = document.createElement("div");
        el.setAttribute("role", "gridcell");
        el.setAttribute("aria-label", c.cell.runs.map((r) => r.text).join(""));
        const r = c.textRect;
        el.style.cssText = `position:absolute;left:${r.x}px;top:${r.y}px;width:${r.width}px;height:${r.height}px;overflow:hidden;pointer-events:none`;
        for (const g of c.glyphs) {
          const span = document.createElement("span");
          span.textContent = g.text;
          span.style.cssText = `position:absolute;white-space:pre;left:${g.x - r.x}px;top:${g.y - r.y - (g.style.fontSize || 20) * 0.8}px;font:${g.style.italic ? "italic " : ""}${g.style.bold ? 700 : 400} ${g.style.fontSize || 20}px sans-serif;color:${g.style.color || "#252a27"};text-decoration:${g.style.underline ? "underline " : ""}${g.style.strike ? "line-through" : ""}`;
          span.style.backgroundColor = g.style.background || "transparent";
          span.style.fontFamily = `"${g.style.fontFamily || "Wanted Sans Std"}","Wanted Sans Std","Noto Sans SC",sans-serif`;
          el.append(span);
        }
        layer.append(el);
      }
      // Clear canvas text but retain geometry, then overlay real DOM text.
      drawCanvas(
        ctx,
        d,
        { ...scene, cells: scene.cells.map((c) => ({ ...c, glyphs: [] })) },
        this.opts.selection,
      );
      this.htmlLayer.append(layer);
      this.wrapper.dataset.htmlInCanvas = "dom-fallback";
      const native = ctx as CanvasRenderingContext2D & {
        drawElementImage?: (el: HTMLElement, x: number, y: number) => unknown;
      };
      const canvas = this.canvas as HTMLCanvasElement & {
        requestPaint?: () => void;
      };
      if (native.drawElementImage) {
        // Current WICG explainer: content=drawable + drawable child + paint event.
        // layoutsubtree is retained for older Chromium prototype implementations.
        canvas.setAttribute("content", "drawable");
        canvas.setAttribute("layoutsubtree", "");
        const source = layer.cloneNode(true) as HTMLDivElement;
        source.setAttribute("drawable", "");
        source.style.transform = "none";
        source.style.position = "relative";
        source.style.height = `${scene.height}px`;
        canvas.append(source);
        const onPaint = () => {
          try {
            ctx.save();
            ctx.setTransform(z * dpr, 0, 0, z * dpr, 0, 0);
            drawCanvas(
              ctx,
              d,
              {
                ...scene,
                cells: scene.cells.map((c) => ({ ...c, glyphs: [] })),
              },
              this.opts.selection,
            );
            native.drawElementImage!(source, 0, 0);
            ctx.restore();
            layer.remove();
            this.wrapper.dataset.htmlInCanvas = "native";
          } catch {
            ctx.restore();
            source.remove();
            this.wrapper.dataset.htmlInCanvas = "dom-fallback";
          }
        };
        canvas.addEventListener("paint", onPaint, { once: true });
        this.nativeCleanup = () => canvas.removeEventListener("paint", onPaint);
        canvas.requestPaint?.();
      }
    }
  }
  getDocument() {
    return clone(this.doc);
  }
  destroy() {
    this.nativeCleanup?.();
    this.abort.abort();
    this.wrapper.remove();
  }
}
