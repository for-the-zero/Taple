import { type TableDocument } from "./model.js";
import { type Scene, type Measure } from "./geometry.js";
export declare const escapeXml: (s: string) => string;
export declare function toSVG(d: TableDocument, scene?: Scene, selection?: string[]): string;
export declare function canvasMeasure(ctx: CanvasRenderingContext2D): Measure;
export declare function drawCanvas(ctx: CanvasRenderingContext2D, d: TableDocument, scene: Scene, selection?: string[]): void;
/** Bound backing-store allocation while retaining CSS geometry for hit testing. */
export declare function safeRasterScale(width: number, height: number, requested: number): number;
export declare function exportPNG(d: TableDocument, scale?: number): Promise<Blob>;
