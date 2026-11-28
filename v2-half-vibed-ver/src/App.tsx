import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Slider } from "@/components/ui/slider";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Separator } from "@/components/ui/separator";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Field, FieldGroup, FieldLabel, FieldSet } from "@/components/ui/field";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { ColorPicker, ColorPickerAlphaSlider, ColorPickerArea, ColorPickerContent, ColorPickerFormatSelect, ColorPickerHueSlider, ColorPickerInput, ColorPickerSwatch, ColorPickerTrigger } from "@/components/ui/color-picker";

import {
    Sheet as SheetIcon,
    Menu, Hand, MousePointer2, PenLine, SquaresUnite, SquareSplitHorizontal, Grid2x2Plus, Grid2x2X,
    Fullscreen, ZoomIn, ZoomOut,
    Undo, Redo, LetterB, Italic, Underline, Strikethrough, TextAlignStart, TextAlignCenter, TextAlignEnd, SquareDashed, BotMessageSquare,
    EyeOff, Eye,
    CodeXml, House,
    ArrowDown, ArrowUp, ArrowLeft, ArrowRight,
    Send, Loader2, Plus, Minus
} from "lucide-react";

import { useState, useEffect, useRef, useCallback } from "react";
import { useChat } from "@ai-sdk/react";
import { lastAssistantMessageIsCompleteWithToolCalls, jsonSchema, tool } from "ai";
import type { UIMessage } from "ai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { TapleCore, createDefaultTable, renderTableToSVG, validateTableData } from "@/core";
import type { ActiveTool, RenderEngine, RichTextRun, TableData, TextStyle, CellStyle } from "@/core";

const STORAGE_KEY_DATA = "taple2";
const STORAGE_KEY_CONFIG = "taple2_config";

interface CursedAiSettings {
    corsProxy: "none" | "authors" | "proxyscotch" | "custom";
    customPrefix: string;
    baseUrl: string;
    apiKey: string;
    model: string;
    lang: "zh" | "en";
}

function loadStoredSettings(): CursedAiSettings {
    const fallback: CursedAiSettings = {
        corsProxy: "none",
        customPrefix: "https://cors.forthezero.dpdns.org/?{full_url}",
        baseUrl: "",
        apiKey: "",
        model: "",
        lang: navigator.language.includes("zh") ? "zh" : "en",
    };
    try {
        const raw = localStorage.getItem(STORAGE_KEY_CONFIG);
        if (raw) return { ...fallback, ...JSON.parse(raw) };
    } catch { }
    return fallback;
}

function loadStoredTable(): TableData {
    try {
        const raw = localStorage.getItem(STORAGE_KEY_DATA);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (validateTableData(parsed)) return parsed;
        }
    } catch { }
    return createDefaultTable();
}

function applyCorsProxy(url: string, settings: CursedAiSettings): string {
    if (settings.corsProxy === "none") return url;
    if (settings.corsProxy === "authors") {
        return `https://cors.forthezero.dpdns.org/?${encodeURIComponent(url)}`;
    }
    if (settings.corsProxy === "proxyscotch") {
        return "https://proxy.hoppscotch.io/";
    }
    if (settings.corsProxy === "custom" && settings.customPrefix.trim()) {
        const prefix = settings.customPrefix.trim();
        return prefix.includes("{full_url}")
            ? prefix.replace("{full_url}", encodeURIComponent(url))
            : `${prefix}${encodeURIComponent(url)}`;
    }
    return url;
}

function TableChatPreview({ data, onApply }: { data: TableData; onApply?: () => void }) {
    const svg = renderTableToSVG(data).svg;
    return (
        <div className="mt-2 flex flex-col gap-2 rounded-md border bg-muted/30 p-2">
            <div className="max-h-56 w-full overflow-auto rounded bg-background [&>svg]:h-auto [&>svg]:w-full">
                <div dangerouslySetInnerHTML={{ __html: svg }} />
            </div>
            {onApply && (
                <Button size="sm" variant="secondary" onClick={onApply}>
                    应用到画布
                </Button>
            )}
        </div>
    );
}

export function App() {
    const [settings, setSettings] = useState<CursedAiSettings>(loadStoredSettings);
    const [draftSettings, setDraftSettings] = useState<CursedAiSettings>(loadStoredSettings);
    const isZh = settings.lang === "zh";
    const t = (zh: string, en: string) => (isZh ? zh : en);

    const [activeTool, setActiveTool] = useState<ActiveTool>("select");
    const [engine, setEngine] = useState<RenderEngine>("canvas");
    const [zoomPercent, setZoomPercent] = useState(100);
    const [zoomInput, setZoomInput] = useState("100");
    const [, setForceRender] = useState(0);

    const [jsonDialogOpen, setJsonDialogOpen] = useState(false);
    const [jsonDraft, setJsonDraft] = useState("");
    const [aboutOpen, setAboutOpen] = useState(false);
    const [aiSheetOpen, setAiSheetOpen] = useState(false);
    const [aiPrompt, setAiPrompt] = useState("");
    const [showApiKey, setShowApiKey] = useState(false);
    const [settingsError, setSettingsError] = useState("");

    const containerRef = useRef<HTMLDivElement | null>(null);
    const coreRef = useRef<TapleCore | null>(null);
    if (!coreRef.current) {
        coreRef.current = new TapleCore({
            data: loadStoredTable(),
            mode: "editable",
            engine: "canvas",
            tool: "select",
            zoom: 1,
        });
    }
    const core = coreRef.current;

    const refresh = useCallback(() => {
        setForceRender((v) => v + 1);
    }, []);

    useEffect(() => {
        if (!containerRef.current) return;
        core.mount(containerRef.current);
        const offChange = core.on("change", () => {
            try {
                localStorage.setItem(STORAGE_KEY_DATA, JSON.stringify(core.getData()));
            } catch { }
            refresh();
        });
        const offSel = core.on("selectionChange", refresh);
        const offView = core.on("viewChange", () => {
            setZoomPercent(Math.round(core.getZoom() * 100));
            setZoomInput(String(Math.round(core.getZoom() * 100)));
        });
        return () => {
            offChange();
            offSel();
            offView();
        };
    }, [core, refresh]);

    const handleSetTool = (toolMode: ActiveTool) => {
        setActiveTool(toolMode);
        core.setTool(toolMode);
        core.setMode(toolMode === "view" ? "draggable" : "editable");
    };

    const handleSetEngine = (nextEngine: RenderEngine) => {
        setEngine(nextEngine);
        core.setEngine(nextEngine);
        if (nextEngine === "html-in-canvas") {
            core.setMode("html-in-canvas");
        } else {
            core.setMode(activeTool === "view" ? "draggable" : "editable");
        }
    };

    const handleZoom = (val: number) => {
        const clamped = Math.min(400, Math.max(25, Math.round(val)));
        setZoomPercent(clamped);
        setZoomInput(String(clamped));
        core.setZoom(clamped / 100);
    };

    const { messages, sendMessage, status, error: chatError, addToolOutput } = useChat({
        sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithToolCalls,
        onToolCall: async ({ toolCall }) => {
            const toolName = toolCall.toolName;
            const toolCallId = toolCall.toolCallId;
            if (toolName === "get_current_table") {
                addToolOutput({ tool: toolName, toolCallId, output: { table: core.getData() } });
                return;
            }
            if (toolName === "edit_table") {
                const args = toolCall.input as {
                    cellUpdates?: Record<string, string | { text?: string; style?: Record<string, unknown> }>;
                    globalStylePatch?: Record<string, unknown>;
                    addRows?: number;
                    addCols?: number;
                };
                if (args.addRows && args.addRows > 0) {
                    for (let i = 0; i < args.addRows; i++) core.addRow();
                }
                if (args.addCols && args.addCols > 0) {
                    for (let i = 0; i < args.addCols; i++) core.addCol();
                }
                const working = structuredClone(core.getData());
                if (args.globalStylePatch) {
                    Object.assign(working.globalStyle, args.globalStylePatch);
                }
                if (args.cellUpdates) {
                    for (const [key, val] of Object.entries(args.cellUpdates)) {
                        const existing = working.cells[key];
                        if (!existing) continue;
                        if (typeof val === "string") {
                            if (existing.runs.length === 0) existing.runs.push({ text: val });
                            else existing.runs[0]!.text = val;
                        } else {
                            if (val.text !== undefined) {
                                if (existing.runs.length === 0) existing.runs.push({ text: val.text });
                                else existing.runs[0]!.text = val.text;
                            }
                            if (val.style) {
                                existing.style = { ...existing.style, ...val.style } as CellStyle;
                            }
                        }
                    }
                }
                core.setData(working);
                addToolOutput({ tool: toolName, toolCallId, output: { success: true, table: working } });
                return;
            }
            if (toolName === "generate_table") {
                const args = toolCall.input as { table: TableData };
                if (validateTableData(args.table)) {
                    core.setData(args.table);
                    addToolOutput({ tool: toolName, toolCallId, output: { success: true, table: args.table } });
                } else {
                    addToolOutput({ tool: toolName, toolCallId, output: { success: false, error: "Invalid TableData schema" } });
                }
            }
        },
    });

    const selection = core.getSelection();
    const activeCell = core.getActiveCell();
    const currentData = core.getData();
    const hasSelection = selection.type !== "none";
    const selectedStyle: TextStyle & CellStyle = (() => {
        if (selection.type === "runs" && activeCell) {
            const cell = currentData.cells[`${activeCell.row}-${activeCell.col}`];
            const runIdx = selection.runIndices[0] ?? 0;
            return { ...currentData.globalStyle, ...cell?.style, ...cell?.runs[runIdx]?.style };
        }
        if (selection.type === "cells" && activeCell) {
            const cell = currentData.cells[`${activeCell.row}-${activeCell.col}`];
            return { ...currentData.globalStyle, ...cell?.style };
        }
        return currentData.globalStyle;
    })();

    const updateStyle = (patch: Partial<TextStyle & CellStyle>) => {
        if (activeCell && (selection.type === "cells" || selection.type === "runs")) {
            if (patch.fontSize !== undefined) core.setCellFontSize(activeCell.row, activeCell.col, patch.fontSize);
            if (patch.fontFamily !== undefined) core.setCellFontFamily(activeCell.row, activeCell.col, patch.fontFamily);
            if (patch.textAlign !== undefined) core.setCellAlign(activeCell.row, activeCell.col, patch.textAlign);
            const { fontSize, fontFamily, textAlign, ...rest } = patch;
            if (Object.keys(rest).length > 0) core.setCellTextStyle(activeCell.row, activeCell.col, rest);
        } else {
            core.updateGlobalStyle(patch);
        }
    };

    const handleSaveSettings = () => {
        if (!draftSettings.baseUrl.trim() || !draftSettings.model.trim()) {
            setSettingsError(t("BaseURL 和模型名称不能为空", "BaseURL and Model cannot be empty"));
            return;
        }
        if (draftSettings.corsProxy === "custom" && !draftSettings.customPrefix.trim()) {
            setSettingsError(t("自定义前缀不能为空", "Custom prefix cannot be empty"));
            return;
        }
        setSettingsError("");
        setSettings(draftSettings);
        try {
            localStorage.setItem(STORAGE_KEY_CONFIG, JSON.stringify(draftSettings));
        } catch { }
        setAiSheetOpen(false);
    };

    const availableFonts = [
        { label: t("默认 (Wanted Sans / Noto Sans SC)", "Default (Wanted Sans / Noto Sans SC)"), value: "" },
        { label: "Wanted Sans Std", value: "Wanted Sans Std" },
        { label: "Noto Sans SC", value: "Noto Sans SC" },
        { label: "Arial", value: "Arial" },
        { label: "Helvetica", value: "Helvetica" },
        { label: "Times New Roman", value: "Times New Roman" },
        { label: "Courier New", value: "Courier New" },
        { label: "Microsoft YaHei", value: "Microsoft YaHei" },
        { label: "SimSun", value: "SimSun" },
    ];

    const jsonValidation = (() => {
        if (!jsonDraft.trim()) return { valid: false, msg: "" };
        try {
            const parsed = JSON.parse(jsonDraft);
            if (validateTableData(parsed)) return { valid: true, msg: t("JSON 结构有效", "Valid JSON structure") };
            return { valid: false, msg: t("JSON 结构不符合 TableData 规范", "JSON does not match TableData schema") };
        } catch (e) {
            return { valid: false, msg: `${t("解析错误", "Parse error")}: ${e}` };
        }
    })();

    return (
        <div className="flex h-screen w-screen overflow-hidden">
            <aside className="flex w-14 shrink-0 flex-col items-center gap-1 overflow-y-auto border-r py-3 scrollbar-hide">
                <TooltipProvider delayDuration={0}>
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon"><Menu /></Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="start" side="right">
                            <DropdownMenuGroup>
                                <DropdownMenuItem onClick={() => {
                                    const input = document.createElement("input");
                                    input.type = "file";
                                    input.accept = ".json,application/json";
                                    input.onchange = async () => {
                                        const file = input.files?.[0];
                                        if (file) {
                                            try {
                                                const txt = await file.text();
                                                const data = JSON.parse(txt);
                                                if (validateTableData(data)) core.setData(data);
                                            } catch { }
                                        }
                                    };
                                    input.click();
                                }}>{t("打开", "Open")}</DropdownMenuItem>
                                <DropdownMenuItem onClick={() => {
                                    const blob = new Blob([JSON.stringify(core.getData(), null, 2)], { type: "application/json" });
                                    const url = URL.createObjectURL(blob);
                                    const a = document.createElement("a");
                                    a.href = url;
                                    a.download = "taple2.json";
                                    a.click();
                                    URL.revokeObjectURL(url);
                                }}>{t("另存为", "Save As")}</DropdownMenuItem>
                                <DropdownMenuItem onClick={async () => {
                                    const png = await core.exportPNG(2);
                                    const a = document.createElement("a");
                                    a.href = png;
                                    a.download = "taple2.png";
                                    a.click();
                                }}>{t("保存图片", "Save Image")}</DropdownMenuItem>
                                <DropdownMenuItem onClick={() => core.setData(createDefaultTable())}>{t("恢复默认示例表格", "Restore Default Table")}</DropdownMenuItem>
                                <DropdownMenuItem onClick={() => {
                                    navigator.clipboard.writeText(JSON.stringify(core.getData(), null, 2));
                                }}>{t("复制JSON", "Copy JSON")}</DropdownMenuItem>
                                <DropdownMenuItem onClick={() => {
                                    setJsonDraft("");
                                    setJsonDialogOpen(true);
                                }}>{t("粘贴JSON", "Paste JSON")}</DropdownMenuItem>
                                <DropdownMenuItem onClick={() => {
                                    const next = { ...settings, lang: isZh ? "en" as const : "zh" as const };
                                    setSettings(next);
                                    setDraftSettings(next);
                                    localStorage.setItem(STORAGE_KEY_CONFIG, JSON.stringify(next));
                                }}>{isZh ? "Switch to English" : "切换至中文"}</DropdownMenuItem>
                                <DropdownMenuItem onClick={() => window.open("old/index.html", "_blank")}>{t("转至旧版", "Go to Old Version")}</DropdownMenuItem>
                                <DropdownMenuItem onClick={() => setAboutOpen(true)}>{t("关于", "About")}</DropdownMenuItem>
                            </DropdownMenuGroup>
                        </DropdownMenuContent>
                    </DropdownMenu>
                    <Separator className="my-1 w-8" />
                    <Tooltip><TooltipTrigger asChild>
                        <Button variant={activeTool === "view" ? "default" : "ghost"} size="icon" onClick={() => handleSetTool("view")}><Hand /></Button>
                    </TooltipTrigger><TooltipContent side="right">{t("查看", "View")}</TooltipContent></Tooltip>
                    <Tooltip><TooltipTrigger asChild>
                        <Button variant={activeTool === "select" ? "default" : "ghost"} size="icon" onClick={() => handleSetTool("select")}><MousePointer2 /></Button>
                    </TooltipTrigger><TooltipContent side="right">{t("选择", "Select")}</TooltipContent></Tooltip>
                    <Tooltip><TooltipTrigger asChild>
                        <Button variant={activeTool === "edit" ? "default" : "ghost"} size="icon" onClick={() => handleSetTool("edit")}><PenLine /></Button>
                    </TooltipTrigger><TooltipContent side="right">{t("编辑", "Edit")}</TooltipContent></Tooltip>
                    <Separator className="my-1 w-8" />
                    <Tooltip><TooltipTrigger asChild>
                        <Button variant="ghost" size="icon" disabled={selection.type !== "cells"} onClick={() => core.mergeSelection()}><SquaresUnite /></Button>
                    </TooltipTrigger><TooltipContent side="right">{t("合并单元格", "Merge Cells")}</TooltipContent></Tooltip>
                    <Tooltip><TooltipTrigger asChild>
                        <Button variant="ghost" size="icon" disabled={!hasSelection} onClick={() => core.splitSelection()}><SquareSplitHorizontal /></Button>
                    </TooltipTrigger><TooltipContent side="right">{t("分隔单元格", "Split Cells")}</TooltipContent></Tooltip>
                    <Popover>
                        <PopoverTrigger asChild>
                            <Button variant="ghost" size="icon"><Grid2x2Plus /></Button>
                        </PopoverTrigger>
                        <PopoverContent side="right" className="w-36 p-2">
                            <div className="grid grid-cols-2 gap-1">
                                <Button variant="outline" size="sm" onClick={() => core.addRow(activeCell ? activeCell.row : undefined)}><ArrowUp className="h-4 w-4" /></Button>
                                <Button variant="outline" size="sm" onClick={() => core.addRow(activeCell ? activeCell.row + 2 : undefined)}><ArrowDown className="h-4 w-4" /></Button>
                                <Button variant="outline" size="sm" onClick={() => core.addCol(activeCell ? activeCell.col : undefined)}><ArrowLeft className="h-4 w-4" /></Button>
                                <Button variant="outline" size="sm" onClick={() => core.addCol(activeCell ? activeCell.col + 2 : undefined)}><ArrowRight className="h-4 w-4" /></Button>
                            </div>
                        </PopoverContent>
                    </Popover>
                    <Popover>
                        <PopoverTrigger asChild>
                            <Button variant="ghost" size="icon"><Grid2x2X /></Button>
                        </PopoverTrigger>
                        <PopoverContent side="right" className="w-36 p-2">
                            <div className="grid grid-cols-2 gap-1">
                                <Button variant="outline" size="sm" onClick={() => core.deleteRow(activeCell?.row)}><ArrowUp className="h-4 w-4" /></Button>
                                <Button variant="outline" size="sm" onClick={() => core.deleteCol(activeCell?.col)}><ArrowLeft className="h-4 w-4" /></Button>
                            </div>
                        </PopoverContent>
                    </Popover>
                    <div className="min-h-10 grow" />
                    <Tooltip><TooltipTrigger asChild>
                        <Button variant="ghost" size="icon" onClick={() => handleZoom(zoomPercent + 10)}><ZoomIn /></Button>
                    </TooltipTrigger><TooltipContent side="right">{t("放大", "Zoom In")}</TooltipContent></Tooltip>
                    <Tooltip><TooltipTrigger asChild>
                        <Button variant="ghost" size="icon" onClick={() => {
                            if (document.fullscreenElement) document.exitFullscreen();
                            else document.documentElement.requestFullscreen();
                        }}><Fullscreen /></Button>
                    </TooltipTrigger><TooltipContent side="right">{t("全屏", "Fullscreen")}</TooltipContent></Tooltip>
                    <Popover>
                        <PopoverTrigger asChild>
                            <Button variant="ghost" size="icon">{zoomPercent}%</Button>
                        </PopoverTrigger>
                        <PopoverContent side="right">
                            <InputGroup>
                                <InputGroupInput
                                    className="text-right"
                                    value={zoomInput}
                                    onChange={(e) => {
                                        setZoomInput(e.target.value);
                                        const n = Number(e.target.value);
                                        if (!Number.isNaN(n) && n >= 25 && n <= 400) {
                                            setZoomPercent(n);
                                            core.setZoom(n / 100);
                                        }
                                    }}
                                    onBlur={() => setZoomInput(String(zoomPercent))}
                                />
                                <InputGroupAddon align="inline-end">%</InputGroupAddon>
                            </InputGroup>
                        </PopoverContent>
                    </Popover>
                    <Tooltip><TooltipTrigger asChild>
                        <Button variant="ghost" size="icon" onClick={() => handleZoom(zoomPercent - 10)}><ZoomOut /></Button>
                    </TooltipTrigger><TooltipContent side="right">{t("缩小", "Zoom Out")}</TooltipContent></Tooltip>
                </TooltipProvider>
            </aside>

            <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
                <aside
                    className="flex h-14 shrink-0 flex-row items-center gap-2 overflow-x-auto border-b px-3 scrollbar-hide"
                    onWheel={(e) => {
                        if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
                            e.currentTarget.scrollLeft += e.deltaY;
                        }
                    }}
                >
                    <TooltipProvider delayDuration={0}>
                        <div className="flex shrink-0 flex-row items-center">
                            <Tooltip><TooltipTrigger asChild>
                                <Button variant="ghost" size="icon" disabled={!core.canUndo()} onClick={() => core.undo()}><Undo /></Button>
                            </TooltipTrigger><TooltipContent side="bottom">{t("撤销", "Undo")}</TooltipContent></Tooltip>
                            <Tooltip><TooltipTrigger asChild>
                                <Button variant="ghost" size="icon" disabled={!core.canRedo()} onClick={() => core.redo()}><Redo /></Button>
                            </TooltipTrigger><TooltipContent side="bottom">{t("重做", "Redo")}</TooltipContent></Tooltip>
                        </div>
                        <Separator orientation="vertical" className="mx-1 h-8 shrink-0" />
                        <div className="flex shrink-0 flex-col gap-1 text-xs text-muted-foreground">
                            <span>{t("当前编辑：", "Editing:")}</span>
                            <span className="font-medium text-foreground">
                                {!hasSelection
                                    ? t("全局", "Global")
                                    : selection.type === "runs"
                                        ? t("文本片段", "Text Run")
                                        : t("单元格", "Cell")}
                            </span>
                        </div>
                        <span className="shrink-0 text-sm text-muted-foreground">{t("字体", "Font")}</span>
                        <Select
                            value={selectedStyle.fontFamily ?? ""}
                            onValueChange={(val) => updateStyle({ fontFamily: val || undefined })}
                        >
                            <SelectTrigger className="w-44 shrink-0"><SelectValue /></SelectTrigger>
                            <SelectContent>
                                <SelectGroup>
                                    {availableFonts.map((f) => (
                                        <SelectItem key={f.value} value={f.value}>{f.label}</SelectItem>
                                    ))}
                                </SelectGroup>
                            </SelectContent>
                        </Select>
                        <span className="shrink-0 text-sm text-muted-foreground">{t("样式", "Style")}</span>
                        <div className="flex shrink-0 flex-row items-center gap-1">
                            <Tooltip><TooltipTrigger asChild>
                                <Button variant={selectedStyle.bold ? "default" : "ghost"} size="icon" onClick={() => updateStyle({ bold: !selectedStyle.bold })}><LetterB /></Button>
                            </TooltipTrigger><TooltipContent side="bottom">{t("加粗", "Bold")}</TooltipContent></Tooltip>
                            <Tooltip><TooltipTrigger asChild>
                                <Button variant={selectedStyle.italic ? "default" : "ghost"} size="icon" onClick={() => updateStyle({ italic: !selectedStyle.italic })}><Italic /></Button>
                            </TooltipTrigger><TooltipContent side="bottom">{t("斜体", "Italic")}</TooltipContent></Tooltip>
                            <Tooltip><TooltipTrigger asChild>
                                <Button variant={selectedStyle.underline ? "default" : "ghost"} size="icon" onClick={() => updateStyle({ underline: !selectedStyle.underline })}><Underline /></Button>
                            </TooltipTrigger><TooltipContent side="bottom">{t("下划线", "Underline")}</TooltipContent></Tooltip>
                            <Tooltip><TooltipTrigger asChild>
                                <Button variant={selectedStyle.strikethrough ? "default" : "ghost"} size="icon" onClick={() => updateStyle({ strikethrough: !selectedStyle.strikethrough })}><Strikethrough /></Button>
                            </TooltipTrigger><TooltipContent side="bottom">{t("删除线", "Strikethrough")}</TooltipContent></Tooltip>
                        </div>
                        <span className="shrink-0 text-sm text-muted-foreground">{t("字号", "Size")}</span>
                        <Input
                            className="w-16 shrink-0"
                            value={selectedStyle.fontSize ?? 16}
                            onChange={(e) => {
                                const n = Number(e.target.value);
                                if (n >= 6 && n <= 72) updateStyle({ fontSize: n });
                            }}
                        />
                        <span className="shrink-0 text-sm text-muted-foreground">{t("文本方向", "Direction")}</span>
                        <ToggleGroup
                            type="single"
                            className="shrink-0"
                            value={selectedStyle.textAlign ?? "left"}
                            onValueChange={(val) => {
                                if (val) updateStyle({ textAlign: val as "left" | "center" | "right" });
                            }}
                        >
                            <ToggleGroupItem value="left"><TextAlignStart /></ToggleGroupItem>
                            <ToggleGroupItem value="center"><TextAlignCenter /></ToggleGroupItem>
                            <ToggleGroupItem value="right"><TextAlignEnd /></ToggleGroupItem>
                        </ToggleGroup>
                        <span className="shrink-0 text-sm text-muted-foreground">{t("文本颜色", "Text Color")}</span>
                        <ColorPicker
                            value={selectedStyle.color ?? "#111111"}
                            onValueChange={(color) => updateStyle({ color })}
                        >
                            <ColorPickerTrigger className="m-0 h-6 w-6 shrink-0 border-2 p-0">
                                <ColorPickerSwatch className="m-0 h-5 w-6 border-0 p-0" />
                            </ColorPickerTrigger>
                            <ColorPickerContent>
                                <ColorPickerArea />
                                <ColorPickerHueSlider />
                                <ColorPickerAlphaSlider />
                                <ColorPickerFormatSelect />
                                <ColorPickerInput />
                            </ColorPickerContent>
                        </ColorPicker>
                        <Separator orientation="vertical" className="mx-1 h-8 shrink-0" />
                        <span className="shrink-0 text-sm text-muted-foreground">{t("画布样式", "Canvas Style")}</span>
                        <span className="shrink-0 text-sm text-muted-foreground">{t("分割线", "Dividers")}</span>
                        <Popover>
                            <PopoverTrigger asChild>
                                <Button variant="ghost" size="icon"><SquareDashed /></Button>
                            </PopoverTrigger>
                            <PopoverContent>
                                <FieldSet><FieldGroup>
                                    <Field orientation="horizontal">
                                        <FieldLabel>{t("启用单元格间分隔线", "Enable cell dividers")}</FieldLabel>
                                        <Switch
                                            checked={currentData.divider.enabled}
                                            onCheckedChange={(checked) => {
                                                core.pushUndoSnapshot();
                                                currentData.divider.enabled = checked;
                                                core.setData(currentData, false);
                                            }}
                                        />
                                    </Field>
                                    <Field>
                                        <FieldLabel>{t("分割线长度", "Divider length")}</FieldLabel>
                                        <Slider
                                            min={4}
                                            max={24}
                                            step={1}
                                            value={[currentData.divider.length]}
                                            onValueChange={([v]) => {
                                                if (v !== undefined) {
                                                    currentData.divider.length = v;
                                                    core.render();
                                                }
                                            }}
                                            onPointerUp={() => core.pushUndoSnapshot()}
                                        />
                                    </Field>
                                    <Field>
                                        <FieldLabel>{t("分割线宽度", "Divider width")}</FieldLabel>
                                        <Slider
                                            min={1}
                                            max={6}
                                            step={0.5}
                                            value={[currentData.divider.width]}
                                            onValueChange={([v]) => {
                                                if (v !== undefined) {
                                                    currentData.divider.width = v;
                                                    core.render();
                                                }
                                            }}
                                            onPointerUp={() => core.pushUndoSnapshot()}
                                        />
                                    </Field>
                                    <Field orientation="horizontal">
                                        <FieldLabel>{t("分隔线颜色", "Divider color")}</FieldLabel>
                                        <ColorPicker
                                            value={currentData.divider.color}
                                            onValueChange={(color) => {
                                                currentData.divider.color = color;
                                                core.render();
                                            }}
                                        >
                                            <ColorPickerTrigger className="m-0 h-6 w-6 shrink-0 border-2 p-0">
                                                <ColorPickerSwatch className="m-0 h-5 w-6 border-0 p-0" />
                                            </ColorPickerTrigger>
                                            <ColorPickerContent>
                                                <ColorPickerArea />
                                                <ColorPickerHueSlider />
                                                <ColorPickerAlphaSlider />
                                                <ColorPickerFormatSelect />
                                                <ColorPickerInput />
                                            </ColorPickerContent>
                                        </ColorPicker>
                                    </Field>
                                </FieldGroup></FieldSet>
                            </PopoverContent>
                        </Popover>
                        <span className="shrink-0 text-sm text-muted-foreground">{t("背景颜色", "Background")}</span>
                        <ColorPicker
                            value={selectedStyle.backgroundColor ?? currentData.backgroundColor}
                            onValueChange={(color) => updateStyle({ backgroundColor: color })}
                        >
                            <ColorPickerTrigger className="m-0 h-6 w-6 shrink-0 border-2 p-0">
                                <ColorPickerSwatch className="m-0 h-5 w-6 border-0 p-0" />
                            </ColorPickerTrigger>
                            <ColorPickerContent>
                                <ColorPickerArea />
                                <ColorPickerHueSlider />
                                <ColorPickerAlphaSlider />
                                <ColorPickerFormatSelect />
                                <ColorPickerInput />
                            </ColorPickerContent>
                        </ColorPicker>
                        <span className="shrink-0 text-sm text-muted-foreground">{t("渲染模式", "Renderer")}</span>
                        <ToggleGroup
                            type="single"
                            className="shrink-0"
                            value={engine}
                            onValueChange={(val) => {
                                if (val) handleSetEngine(val as RenderEngine);
                            }}
                        >
                            <ToggleGroupItem value="canvas">Canvas</ToggleGroupItem>
                            <ToggleGroupItem value="svg">SVG</ToggleGroupItem>
                            <ToggleGroupItem value="html-in-canvas">HTML-in-Canvas</ToggleGroupItem>
                        </ToggleGroup>
                        <Separator orientation="vertical" className="mx-1 h-8 shrink-0" />
                        <Button variant="secondary" className="shrink-0" onClick={() => setAiSheetOpen(true)}><BotMessageSquare data-icon="inline-start" />AI</Button>
                    </TooltipProvider>
                </aside>

                <main className="relative min-h-0 flex-1 overflow-hidden bg-background">
                    <div ref={containerRef} className="h-full w-full touch-none" />
                </main>
            </div>

            <Dialog open={jsonDialogOpen} onOpenChange={setJsonDialogOpen}>
                <DialogContent>
                    <DialogHeader><DialogTitle>{t("粘贴JSON", "Paste JSON")}</DialogTitle></DialogHeader>
                    <Textarea
                        className="h-64 font-mono text-xs"
                        value={jsonDraft}
                        onChange={(e) => setJsonDraft(e.target.value)}
                    />
                    {jsonDraft && (
                        <p className={jsonValidation.valid ? "text-xs text-emerald-600" : "text-xs text-destructive"}>
                            {jsonValidation.msg}
                        </p>
                    )}
                    <DialogFooter>
                        <Button
                            disabled={!jsonValidation.valid}
                            onClick={() => {
                                if (jsonValidation.valid) {
                                    core.setData(JSON.parse(jsonDraft));
                                    setJsonDialogOpen(false);
                                }
                            }}
                        >{t("应用", "Apply")}</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <Dialog open={aboutOpen} onOpenChange={setAboutOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle className="flex flex-row items-center justify-center gap-2"><SheetIcon /><span className="text-2xl">Taple2</span></DialogTitle>
                        <DialogDescription>{t("一个简单的表格，但是可以自由合并单元格", "A simple table with free-form cell merging")}</DialogDescription>
                    </DialogHeader>
                    <div className="flex flex-row justify-center gap-2">
                        <TooltipProvider delayDuration={0}>
                            <Tooltip><TooltipTrigger asChild>
                                <Button variant="outline" size="icon" onClick={() => window.open("https://github.com/for-the-zero/Taple", "_blank")}><CodeXml /></Button>
                            </TooltipTrigger><TooltipContent side="bottom">{t("查看", "View")}</TooltipContent></Tooltip>
                            <Tooltip><TooltipTrigger asChild>
                                <Button variant="outline" size="icon" onClick={() => window.open("https://ftz.is-a.dev", "_blank")}><House /></Button>
                            </TooltipTrigger><TooltipContent side="bottom">{t("主页", "Home")}</TooltipContent></Tooltip>
                        </TooltipProvider>
                    </div>
                </DialogContent>
            </Dialog>

            <Sheet open={aiSheetOpen} onOpenChange={setAiSheetOpen}>
                <SheetContent className="flex w-full flex-col gap-0 p-0 sm:max-w-md">
                    <SheetTitle className="sr-only">AI Assistant</SheetTitle>
                    <Tabs defaultValue="chat" className="flex h-full flex-col">
                        <div className="border-b p-4 pb-0">
                            <TabsList>
                                <TabsTrigger value="chat">{t("AI模式", "AI Mode")}</TabsTrigger>
                                <TabsTrigger value="settings">{t("设置", "Settings")}</TabsTrigger>
                            </TabsList>
                        </div>
                        <TabsContent value="chat" className="flex min-h-0 flex-1 flex-col p-0">
                            <div className="flex-1 space-y-4 overflow-y-auto p-4">
                                {messages.length === 0 && (
                                    <p className="text-center text-sm text-muted-foreground">
                                        {t("向 AI 描述你想要的表格或修改需求...", "Describe the table you want or how to edit it...")}
                                    </p>
                                )}
                                {messages.map((msg: UIMessage) => (
                                    <div key={msg.id} className="space-y-2">
                                        <div className="text-xs font-semibold text-muted-foreground">
                                            {msg.role === "user" ? t("你", "You") : "AI"}
                                        </div>
                                        {msg.parts.map((part, idx) => {
                                            if (part.type === "text" && part.text) {
                                                return <div key={idx} className="whitespace-pre-wrap text-sm">{part.text}</div>;
                                            }
                                            if ("toolName" in part && part.toolName) {
                                                const anyPart = part as {
                                                    toolName: string;
                                                    input?: { table?: TableData };
                                                    output?: { table?: TableData };
                                                };
                                                const previewData = anyPart.output?.table ?? anyPart.input?.table;
                                                if (previewData && validateTableData(previewData)) {
                                                    return (
                                                        <TableChatPreview
                                                            key={idx}
                                                            data={previewData}
                                                            onApply={() => core.setData(previewData)}
                                                        />
                                                    );
                                                }
                                            }
                                            return null;
                                        })}
                                    </div>
                                ))}
                                {chatError && (
                                    <div className="rounded bg-destructive/10 p-2 text-xs text-destructive">
                                        {chatError.message}
                                    </div>
                                )}
                            </div>
                            <form
                                className="flex shrink-0 flex-row items-center gap-2 border-t p-3"
                                onSubmit={(e) => {
                                    e.preventDefault();
                                    if (!aiPrompt.trim() || status === "streaming" || status === "submitted") return;
                                    const targetUrl = `${settings.baseUrl.replace(/\/$/, "")}/chat/completions`;
                                    const proxiedUrl = applyCorsProxy(targetUrl, settings);
                                    const provider = createOpenAICompatible({
                                        name: "custom",
                                        baseURL: settings.baseUrl.replace(/\/$/, ""),
                                        apiKey: settings.apiKey,
                                        includeUsage: false,
                                        fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
                                            const reqUrl = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
                                            if (settings.corsProxy === "proxyscotch") {
                                                return fetch("https://proxy.hoppscotch.io/", {
                                                    method: "POST",
                                                    headers: { "Content-Type": "application/json" },
                                                    body: JSON.stringify({
                                                        accessToken: "",
                                                        wantsBinary: true,
                                                        url: reqUrl,
                                                        method: init?.method ?? "POST",
                                                        headers: { Authorization: `Bearer ${settings.apiKey}` },
                                                        params: {},
                                                        data: init?.body ? JSON.parse(String(init.body)) : null,
                                                    }),
                                                });
                                            }
                                            return fetch(proxiedUrl, init);
                                        }) as typeof fetch,
                                    });
                                    sendMessage(
                                        { text: aiPrompt },
                                        {
                                            body: {
                                                model: settings.model,
                                                tools: [
                                                    tool({
                                                        description: "获取当前画布中的表格数据",
                                                        inputSchema: jsonSchema({ type: "object", properties: {} }),
                                                    }),
                                                    tool({
                                                        description: "编辑当前画布中的表格数据（修改单元格文本、样式、增删行列等）",
                                                        inputSchema: jsonSchema({
                                                            type: "object",
                                                            properties: {
                                                                cellUpdates: {
                                                                    type: "object",
                                                                    additionalProperties: {
                                                                        type: "object",
                                                                        properties: {
                                                                            text: { type: "string" },
                                                                            style: { type: "object" },
                                                                        },
                                                                    },
                                                                },
                                                                globalStylePatch: { type: "object" },
                                                                addRows: { type: "number" },
                                                                addCols: { type: "number" },
                                                            },
                                                        }),
                                                    }),
                                                    tool({
                                                        description: "生成一个全新的表格并替换当前画布",
                                                        inputSchema: jsonSchema({
                                                            type: "object",
                                                            properties: {
                                                                table: { type: "object" },
                                                            },
                                                            required: ["table"],
                                                        }),
                                                    }),
                                                ],
                                            },
                                            headers: {
                                                "Content-Type": "application/json",
                                            },
                                        } as never,
                                    );
                                    setAiPrompt("");
                                }}
                            >
                                <Input
                                    placeholder={t("输入指令...", "Type a message...")}
                                    value={aiPrompt}
                                    onChange={(e) => setAiPrompt(e.target.value)}
                                    disabled={status === "streaming" || status === "submitted"}
                                />
                                <Button
                                    type="submit"
                                    size="icon"
                                    disabled={!aiPrompt.trim() || status === "streaming" || status === "submitted"}
                                >
                                    {status === "streaming" || status === "submitted" ? <Loader2 className="animate-spin" /> : <Send />}
                                </Button>
                            </form>
                        </TabsContent>
                        <TabsContent value="settings" className="min-h-0 flex-1 overflow-y-auto p-4">
                            <FieldSet><FieldGroup className="gap-2">
                                <Accordion type="multiple">
                                    <AccordionItem value="cors">
                                        <AccordionTrigger>{t("CORS 代理", "CORS Proxy")}</AccordionTrigger>
                                        <AccordionContent>
                                            <RadioGroup
                                                value={draftSettings.corsProxy}
                                                onValueChange={(val) => setDraftSettings((s) => ({ ...s, corsProxy: val as CursedAiSettings["corsProxy"] }))}
                                            >
                                                <div className="flex items-center gap-3">
                                                    <RadioGroupItem value="none" />
                                                    <Label>{t("不需要", "None")}</Label>
                                                </div>
                                                <div className="flex items-center gap-3">
                                                    <RadioGroupItem value="authors" />
                                                    <Label>{t("使用作者的实例", "Author's instance")}</Label>
                                                </div>
                                                <div className="flex items-center gap-3">
                                                    <RadioGroupItem value="proxyscotch" />
                                                    <Label>{t("使用Hoppscotch的Proxyscotch", "Hoppscotch Proxyscotch")}</Label>
                                                </div>
                                                <div className="flex items-center gap-3">
                                                    <RadioGroupItem value="custom" />
                                                    <Label>{t("自定义前缀", "Custom prefix")}</Label>
                                                    <Input
                                                        placeholder="https://cors.forthezero.dpdns.org/?{full_url}"
                                                        value={draftSettings.customPrefix}
                                                        onChange={(e) => setDraftSettings((s) => ({ ...s, customPrefix: e.target.value }))}
                                                    />
                                                </div>
                                            </RadioGroup>
                                        </AccordionContent>
                                    </AccordionItem>
                                </Accordion>
                                <Field>
                                    <FieldLabel>BaseURL</FieldLabel>
                                    <Input
                                        placeholder="http://localhost:5000/v1"
                                        value={draftSettings.baseUrl}
                                        onChange={(e) => setDraftSettings((s) => ({ ...s, baseUrl: e.target.value }))}
                                    />
                                </Field>
                                <Field>
                                    <FieldLabel>Key</FieldLabel>
                                    <InputGroup>
                                        <InputGroupInput
                                            type={showApiKey ? "text" : "password"}
                                            placeholder="sk-xxx"
                                            value={draftSettings.apiKey}
                                            onChange={(e) => setDraftSettings((s) => ({ ...s, apiKey: e.target.value }))}
                                        />
                                        <InputGroupAddon align="inline-end">
                                            <button
                                                type="button"
                                                className="cursor-pointer"
                                                onClick={() => setShowApiKey((v) => !v)}
                                            >
                                                {showApiKey ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
                                            </button>
                                        </InputGroupAddon>
                                    </InputGroup>
                                </Field>
                                <Field>
                                    <FieldLabel>{t("模型", "Model")}</FieldLabel>
                                    <Input
                                        placeholder="deepseek-v4.1-flash-1017"
                                        value={draftSettings.model}
                                        onChange={(e) => setDraftSettings((s) => ({ ...s, model: e.target.value }))}
                                    />
                                </Field>
                                {settingsError && (
                                    <p className="text-xs text-destructive">{settingsError}</p>
                                )}
                                <Button className="mt-4" onClick={handleSaveSettings}>{t("保存", "Save")}</Button>
                            </FieldGroup></FieldSet>
                        </TabsContent>
                    </Tabs>
                </SheetContent>
            </Sheet>
        </div>
    );
}

export default App;