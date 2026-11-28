import { z } from "zod";
export declare const styleSchema: z.ZodObject<{
    fontFamily: z.ZodOptional<z.ZodString>;
    fontSize: z.ZodOptional<z.ZodNumber>;
    bold: z.ZodOptional<z.ZodBoolean>;
    italic: z.ZodOptional<z.ZodBoolean>;
    underline: z.ZodOptional<z.ZodBoolean>;
    strike: z.ZodOptional<z.ZodBoolean>;
    color: z.ZodOptional<z.ZodString>;
    background: z.ZodOptional<z.ZodString>;
    align: z.ZodOptional<z.ZodEnum<{
        left: "left";
        center: "center";
        right: "right";
    }>>;
}, z.core.$strip>;
export type TextStyle = z.infer<typeof styleSchema>;
export declare const runSchema: z.ZodObject<{
    text: z.ZodString;
    style: z.ZodOptional<z.ZodObject<{
        fontFamily: z.ZodOptional<z.ZodString>;
        fontSize: z.ZodOptional<z.ZodNumber>;
        bold: z.ZodOptional<z.ZodBoolean>;
        italic: z.ZodOptional<z.ZodBoolean>;
        underline: z.ZodOptional<z.ZodBoolean>;
        strike: z.ZodOptional<z.ZodBoolean>;
        color: z.ZodOptional<z.ZodString>;
        background: z.ZodOptional<z.ZodString>;
        align: z.ZodOptional<z.ZodEnum<{
            left: "left";
            center: "center";
            right: "right";
        }>>;
    }, z.core.$strip>>;
}, z.core.$strip>;
export type RichTextRun = z.infer<typeof runSchema>;
export declare const spotSchema: z.ZodObject<{
    row: z.ZodNumber;
    col: z.ZodNumber;
}, z.core.$strip>;
export type Spot = z.infer<typeof spotSchema>;
export declare const cellSchema: z.ZodObject<{
    id: z.ZodString;
    spots: z.ZodArray<z.ZodObject<{
        row: z.ZodNumber;
        col: z.ZodNumber;
    }, z.core.$strip>>;
    runs: z.ZodArray<z.ZodObject<{
        text: z.ZodString;
        style: z.ZodOptional<z.ZodObject<{
            fontFamily: z.ZodOptional<z.ZodString>;
            fontSize: z.ZodOptional<z.ZodNumber>;
            bold: z.ZodOptional<z.ZodBoolean>;
            italic: z.ZodOptional<z.ZodBoolean>;
            underline: z.ZodOptional<z.ZodBoolean>;
            strike: z.ZodOptional<z.ZodBoolean>;
            color: z.ZodOptional<z.ZodString>;
            background: z.ZodOptional<z.ZodString>;
            align: z.ZodOptional<z.ZodEnum<{
                left: "left";
                center: "center";
                right: "right";
            }>>;
        }, z.core.$strip>>;
    }, z.core.$strip>>;
    style: z.ZodOptional<z.ZodObject<{
        fontFamily: z.ZodOptional<z.ZodString>;
        fontSize: z.ZodOptional<z.ZodNumber>;
        bold: z.ZodOptional<z.ZodBoolean>;
        italic: z.ZodOptional<z.ZodBoolean>;
        underline: z.ZodOptional<z.ZodBoolean>;
        strike: z.ZodOptional<z.ZodBoolean>;
        color: z.ZodOptional<z.ZodString>;
        background: z.ZodOptional<z.ZodString>;
        align: z.ZodOptional<z.ZodEnum<{
            left: "left";
            center: "center";
            right: "right";
        }>>;
    }, z.core.$strip>>;
}, z.core.$strip>;
export type Cell = z.infer<typeof cellSchema>;
export declare const documentSchema: z.ZodObject<{
    version: z.ZodLiteral<2>;
    title: z.ZodString;
    rows: z.ZodArray<z.ZodObject<{
        label: z.ZodString;
        size: z.ZodNumber;
    }, z.core.$strip>>;
    columns: z.ZodArray<z.ZodObject<{
        label: z.ZodString;
        size: z.ZodNumber;
    }, z.core.$strip>>;
    cells: z.ZodArray<z.ZodObject<{
        id: z.ZodString;
        spots: z.ZodArray<z.ZodObject<{
            row: z.ZodNumber;
            col: z.ZodNumber;
        }, z.core.$strip>>;
        runs: z.ZodArray<z.ZodObject<{
            text: z.ZodString;
            style: z.ZodOptional<z.ZodObject<{
                fontFamily: z.ZodOptional<z.ZodString>;
                fontSize: z.ZodOptional<z.ZodNumber>;
                bold: z.ZodOptional<z.ZodBoolean>;
                italic: z.ZodOptional<z.ZodBoolean>;
                underline: z.ZodOptional<z.ZodBoolean>;
                strike: z.ZodOptional<z.ZodBoolean>;
                color: z.ZodOptional<z.ZodString>;
                background: z.ZodOptional<z.ZodString>;
                align: z.ZodOptional<z.ZodEnum<{
                    left: "left";
                    center: "center";
                    right: "right";
                }>>;
            }, z.core.$strip>>;
        }, z.core.$strip>>;
        style: z.ZodOptional<z.ZodObject<{
            fontFamily: z.ZodOptional<z.ZodString>;
            fontSize: z.ZodOptional<z.ZodNumber>;
            bold: z.ZodOptional<z.ZodBoolean>;
            italic: z.ZodOptional<z.ZodBoolean>;
            underline: z.ZodOptional<z.ZodBoolean>;
            strike: z.ZodOptional<z.ZodBoolean>;
            color: z.ZodOptional<z.ZodString>;
            background: z.ZodOptional<z.ZodString>;
            align: z.ZodOptional<z.ZodEnum<{
                left: "left";
                center: "center";
                right: "right";
            }>>;
        }, z.core.$strip>>;
    }, z.core.$strip>>;
    style: z.ZodObject<{
        fontFamily: z.ZodOptional<z.ZodString>;
        fontSize: z.ZodOptional<z.ZodNumber>;
        bold: z.ZodOptional<z.ZodBoolean>;
        italic: z.ZodOptional<z.ZodBoolean>;
        underline: z.ZodOptional<z.ZodBoolean>;
        strike: z.ZodOptional<z.ZodBoolean>;
        color: z.ZodOptional<z.ZodString>;
        background: z.ZodOptional<z.ZodString>;
        align: z.ZodOptional<z.ZodEnum<{
            left: "left";
            center: "center";
            right: "right";
        }>>;
    }, z.core.$strip>;
    canvas: z.ZodObject<{
        background: z.ZodString;
        dividers: z.ZodBoolean;
        tickLength: z.ZodNumber;
        lineWidth: z.ZodNumber;
        lineColor: z.ZodString;
        headerWidth: z.ZodNumber;
        headerHeight: z.ZodNumber;
    }, z.core.$strip>;
}, z.core.$strip>;
export type TableDocument = z.infer<typeof documentSchema>;
export declare const key: ({ row, col }: Spot) => string;
export declare const clone: <T>(v: T) => T;
export declare function connected(spots: Spot[]): boolean;
export declare function validateDocument(input: unknown): TableDocument;
export declare function ownerGrid(d: TableDocument): string[][];
export declare function createTable(rows?: number, cols?: number, title?: string): TableDocument;
export declare function mergeCells(input: TableDocument, ids: string[]): TableDocument;
export declare function splitCells(input: TableDocument, ids: string[]): TableDocument;
export declare function changeAxis(input: TableDocument, axis: "row" | "col", index: number, action: "insert" | "delete"): TableDocument;
export declare function styleRange(runs: RichTextRun[], start: number, end: number, patch: TextStyle): RichTextRun[];
/** Preserve unaffected rich runs while applying a textarea-style plain-text edit. */
export declare function replaceRichText(runs: RichTextRun[], next: string): RichTextRun[];
export declare function demoDocument(): TableDocument;
