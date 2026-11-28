import { type TableDocument, type RichTextRun, type Spot } from "./model.js";
import { type Scene } from "./geometry.js";
export type RenderMode = "render" | "reactive" | "editable" | "draggable" | "html-in-canvas";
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
export declare class TableRenderer {
    private host;
    readonly canvas: HTMLCanvasElement;
    scene: Scene;
    private doc;
    private opts;
    private abort;
    private nativeCleanup;
    private pan;
    private down;
    private wrapper;
    private htmlLayer;
    constructor(host: HTMLElement, input: TableDocument, opts?: RendererOptions);
    private listen;
    private hit;
    private edit;
    update(input: TableDocument, opts?: Partial<RendererOptions>): void;
    private paint;
    getDocument(): {
        version: 2;
        title: string;
        rows: {
            label: string;
            size: number;
        }[];
        columns: {
            label: string;
            size: number;
        }[];
        cells: {
            id: string;
            spots: {
                row: number;
                col: number;
            }[];
            runs: {
                text: string;
                style?: {
                    fontFamily?: string | undefined;
                    fontSize?: number | undefined;
                    bold?: boolean | undefined;
                    italic?: boolean | undefined;
                    underline?: boolean | undefined;
                    strike?: boolean | undefined;
                    color?: string | undefined;
                    background?: string | undefined;
                    align?: "left" | "center" | "right" | undefined;
                } | undefined;
            }[];
            style?: {
                fontFamily?: string | undefined;
                fontSize?: number | undefined;
                bold?: boolean | undefined;
                italic?: boolean | undefined;
                underline?: boolean | undefined;
                strike?: boolean | undefined;
                color?: string | undefined;
                background?: string | undefined;
                align?: "left" | "center" | "right" | undefined;
            } | undefined;
        }[];
        style: {
            fontFamily?: string | undefined;
            fontSize?: number | undefined;
            bold?: boolean | undefined;
            italic?: boolean | undefined;
            underline?: boolean | undefined;
            strike?: boolean | undefined;
            color?: string | undefined;
            background?: string | undefined;
            align?: "left" | "center" | "right" | undefined;
        };
        canvas: {
            background: string;
            dividers: boolean;
            tickLength: number;
            lineWidth: number;
            lineColor: string;
            headerWidth: number;
            headerHeight: number;
        };
    };
    destroy(): void;
}
