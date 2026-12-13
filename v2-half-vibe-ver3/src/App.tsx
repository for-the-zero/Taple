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
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { ScrollArea } from "@/components/ui/scroll-area";
import { ColorPicker, ColorPickerAlphaSlider, ColorPickerArea, ColorPickerContent, ColorPickerFormatSelect, ColorPickerHueSlider, ColorPickerInput, ColorPickerSwatch, ColorPickerTrigger } from "@/components/ui/color-picker";

import {
    Sheet as SheetIcon,
    Menu, Hand, PenLine, Brush, PanelTop, ListPlus, SquaresUnite, SquareSplitHorizontal, Grid2x2Plus, Grid2x2X,
    Fullscreen, ZoomIn, ZoomOut, Minus, Plus,
    Undo, Redo, LetterB, Italic, Underline, Strikethrough, TextAlignStart, TextAlignCenter, TextAlignEnd, SquareDashed, BotMessageSquare,
    EyeOff, Eye, Check, X, LoaderCircle, CircleCheck, CircleX,
    CodeXml, House, Trash2
} from "lucide-react";

import { useEffect, useRef, useState } from "react";
import {
    addHeaderTrack, computeLayout, createTable, cpsLen, DEFAULT_STYLE, describeRef,
    formatRange, plainOf, regionSlots, removeHeaderTrack, renderSvgString, selIds,
    setCornerExt, setHeaderEnabled, styleAt, uid, validateImportDoc,
    type Mode, type Ref, type RichTextRun, type RunStyle, type Sel, type Side, type TableCore, type TableDoc,
} from "./core/index";
import { buildSeedDoc } from "./seed";
import { DEFAULT_AI, runAiChat, type AiConfig, type ChatMsg } from "./ai";

/* ---------------- storage (only taple2 / taple2_config) ---------------- */

interface AppConfig {
    lang?: 'zh' | 'en';
    mode?: Mode;
    renderMode?: 'canvas' | 'svg';
    ai?: AiConfig;
}

function loadConfig(): AppConfig {
    try {
        const raw = localStorage.getItem('taple2_config');
        if (raw) return JSON.parse(raw) as AppConfig;
    } catch { /* ignore corrupt config */ }
    return {};
}

function loadInitialDoc(): TableDoc {
    try {
        const raw = localStorage.getItem('taple2');
        if (raw) {
            const res = validateImportDoc(JSON.parse(raw) as unknown);
            if (res.doc) return res.doc;
        }
    } catch { /* fall through to seed */ }
    return buildSeedDoc();
}

function toHex(color: string | undefined, fallback = '#1c1e22'): string {
    if (!color) return fallback;
    if (/^#[0-9a-fA-F]{6}$/.test(color)) return color;
    const short = /^#([0-9a-fA-F]{3})$/.exec(color);
    if (short) return '#' + [...short[1]!].map(ch => ch + ch).join('');
    const rgb = /^rgba?\(([^)]+)\)$/.exec(color);
    if (rgb) {
        const [r, g, b] = rgb[1]!.split(',').map(v => Math.round(parseFloat(v)));
        const hex = (n: number) => Math.max(0, Math.min(255, n || 0)).toString(16).padStart(2, '0');
        return `#${hex(r!)}${hex(g!)}${hex(b!)}`;
    }
    return fallback;
}

const SIDES: Side[] = ['top', 'bottom', 'left', 'right'];

interface Preview { id: string; doc: TableDoc; note: string; status: 'pending' | 'applied' | 'discarded' | 'rolledback'; appliedJson?: string; }
type AiPart =
    | { k: 'text'; text: string }
    | { k: 'tool'; id: string; name: string; status: 'run' | 'done' | 'error'; info?: string }
    | { k: 'preview'; preview: Preview };
interface UiMsg { id: string; role: 'user' | 'assistant'; parts: AiPart[]; }

export function App() {
    const cfg0 = useRef(loadConfig()).current;
    const coreRef = useRef<TableCore | null>(null);
    if (!coreRef.current) {
        coreRef.current = createTable({
            mode: cfg0.mode === 'draggable' ? 'reactive' : cfg0.mode ?? 'reactive',
            doc: loadInitialDoc(),
        });
    }
    const core = coreRef.current;
    const hostRef = useRef<HTMLDivElement>(null);
    const mainRef = useRef<HTMLElement>(null);
    const fileRef = useRef<HTMLInputElement>(null);
    const asideRef = useRef<HTMLElement>(null);

    const [lang, setLang] = useState<'zh' | 'en'>(() => cfg0.lang ?? (navigator.language.includes('zh') ? 'zh' : 'en'));
    const L = (zh: string, en: string) => (lang === 'zh' ? zh : en);

    const [mode, setModeState] = useState<Mode>(() => core.mode());
    const [renderMode, setRenderMode] = useState<'canvas' | 'svg'>(() => cfg0.renderMode ?? 'canvas');
    const [docTick, setDocTick] = useState(0);
    const [sel, setSel] = useState<Sel | null>(() => core.selection());
    const [edit, setEdit] = useState<{ ref: Ref; range: [number, number] } | null>(null);
    const [popup, setPopup] = useState<{ id: string } | null>(null);
    const [popupRange, setPopupRange] = useState<[number, number]>([0, 0]);
    const popupDivRef = useRef<HTMLDivElement>(null);
    const popupIdRef = useRef<string | null>(null);
    const popupApplyingRef = useRef(false);
    const lastFilledPlainRef = useRef('');
    const lastPlacedRangeRef = useRef('');
    const popupDirtyRef = useRef(false);
    const fillRunsRef = useRef<RichTextRun[]>([]);
    const [hover, setHover] = useState<Ref | null>(null);
    const [canUndo, setCanUndo] = useState(false);
    const [canRedo, setCanRedo] = useState(false);
    const [zoomPct, setZoomPct] = useState(100);
    const [pan, setPan] = useState({ x: 0, y: 0 });
    const [saveState, setSaveState] = useState<'saved' | 'saving' | 'failed'>('saved');
    const [errorMsg, setErrorMsg] = useState('');
    const [sizeText, setSizeText] = useState('');
    const sizeFocused = useRef(false);
    const [zoomText, setZoomText] = useState('100');
    const [zoomOpen, setZoomOpen] = useState(false);

    const [pasteOpen, setPasteOpen] = useState(false);
    const [pasteText, setPasteText] = useState('');
    const [aboutOpen, setAboutOpen] = useState(false);
    const [ctx, setCtx] = useState<{ x: number; y: number; ref: Ref | null } | null>(null);
    const ctxZone = ctx?.ref?.zone;
    const selSide: Side | null = sel && sel.zone !== 'body' && sel.zone !== 'corner' ? sel.zone : null;
    const railRowSide: Side | null = selSide === 'top' || selSide === 'bottom' ? selSide : null;
    const railColSide: Side | null = selSide === 'left' || selSide === 'right' ? selSide : null;
    const ctxCornerRow: Side = ctx?.ref?.corner === 'bl' || ctx?.ref?.corner === 'br' ? 'bottom' : 'top';
    const ctxCornerCol: Side = ctx?.ref?.corner === 'tr' || ctx?.ref?.corner === 'br' ? 'right' : 'left';
    // Insert/remove the outermost header track, then shift a matching selection onto the
    // same cells (addHeaderTrack unshifts at 0, removeHeaderTrack splices 0 — the numeric
    // selection would otherwise strand on the new empty track or the wrong neighbour).
    // A selection sitting on the removed track 0 (or corner row/col 0) is cleared.
    const trackOp = (side: Side, dir: 'add' | 'remove') => {
        const ok = dir === 'add'
            ? core.transact('addTrack', d => addHeaderTrack(d, side))
            : core.transact('removeTrack', d => removeHeaderTrack(d, side, 0));
        if (!ok || !sel) return;
        const horiz = side === 'top' || side === 'bottom';
        const shiftAxis = (s: Sel, idx: 0 | 1, delta: number): Sel => {
            const a: [number, number] = [s.a[0], s.a[1]]; const b: [number, number] = [s.b[0], s.b[1]];
            a[idx] += delta; b[idx] += delta;
            return { ...s, a, b };
        };
        const delta = dir === 'add' ? 1 : -1;
        if (sel.zone === side) {
            if (dir === 'remove' && sel.track === 0) { core.setSelection(null); return; }
            const ns = shiftAxis(sel, horiz ? 0 : 1, delta);
            core.setSelection({ ...ns, track: sel.track + delta });
        } else if (sel.zone === 'corner' && sel.corner) {
            const matchV = (sel.corner === 'tl' || sel.corner === 'tr') ? side === 'top' : side === 'bottom';
            const matchH = (sel.corner === 'tl' || sel.corner === 'bl') ? side === 'left' : side === 'right';
            if (horiz && matchV) {
                if (dir === 'remove' && sel.a[0] === 0) { core.setSelection(null); return; }
                core.setSelection(shiftAxis(sel, 0, delta));
            } else if (!horiz && matchH) {
                if (dir === 'remove' && sel.a[1] === 0) { core.setSelection(null); return; }
                core.setSelection(shiftAxis(sel, 1, delta));
            }
        }
    };
    const svgMode = renderMode === 'svg'; // SVG view has no canvas hit-test: ctx items must not act

    const [aiOpen, setAiOpen] = useState(false);
    const [aiTab, setAiTab] = useState('chat');
    const [aiCfg, setAiCfg] = useState<AiConfig>(() => ({ ...DEFAULT_AI, ...cfg0.ai }));
    const [aiDraft, setAiDraft] = useState<AiConfig>(() => ({ ...DEFAULT_AI, ...cfg0.ai }));
    const [keyVisible, setKeyVisible] = useState(false);
    const [cfgError, setCfgError] = useState('');
    const [cfgSavedHint, setCfgSavedHint] = useState(false);
    const [msgs, setMsgs] = useState<UiMsg[]>([]);
    const [chatInput, setChatInput] = useState('');
    const [aiBusy, setAiBusy] = useState(false);
    const abortRef = useRef<AbortController | null>(null);

    const [fonts, setFonts] = useState<string[]>(['Wanted Sans Std', 'Noto Sans SC']);
    // Lazy: queryLocalFonts needs a user-gesture chain in Chrome, so load on first Select open and retry on later opens after failure.
    const fontsLoaded = useRef(false);
    const loadFonts = () => {
        if (fontsLoaded.current) return;
        const anyWin = window as unknown as { queryLocalFonts?: () => Promise<{ family: string }[]> };
        anyWin.queryLocalFonts?.().then(fs => {
            const uniq = [...new Set(fs.map(f => f.family))].sort();
            setFonts([...new Set(['Wanted Sans Std', 'Noto Sans SC', ...uniq])].slice(0, 300));
            fontsLoaded.current = true;
        }).catch(() => { /* retry on next open */ });
    };

    // Map vertical wheel over the top toolbar to horizontal toolbar scroll (native shift-scroll behavior).
    useEffect(() => {
        const el = asideRef.current;
        if (!el) return;
        const h = (e: WheelEvent) => {
            const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? el.clientHeight : 1;
            const dx = (Math.abs(e.deltaX) >= Math.abs(e.deltaY) ? e.deltaX : e.deltaY) * unit;
            if (!dx) return;
            const max = el.scrollWidth - el.clientWidth;
            if (max <= 0) return;
            const prev = el.scrollLeft;
            el.scrollLeft = Math.min(max, Math.max(0, prev + dx));
            if (el.scrollLeft !== prev) e.preventDefault();
        };
        el.addEventListener('wheel', h, { passive: false });
        return () => el.removeEventListener('wheel', h);
    }, []);

    const doc = core.doc();
    void docTick;

    /* ---------- persistence ---------- */
    const saveTimer = useRef<number | null>(null);
    const errTimer = useRef<number | null>(null);

    useEffect(() => {
        const unsubs = [
            core.on('change', () => {
                setDocTick(t => t + 1);
                setCanUndo(core.canUndo());
                setCanRedo(core.canRedo());
                setSaveState('saving');
                if (saveTimer.current) window.clearTimeout(saveTimer.current);
                saveTimer.current = window.setTimeout(() => {
                    saveTimer.current = null;
                    try { localStorage.setItem('taple2', JSON.stringify(core.doc())); setSaveState('saved'); }
                    catch { setSaveState('failed'); setErrorMsg(L('保存失败：本地存储空间不足', 'Save failed: storage full')); }
                }, 450);
            }),
            core.on('select', (s) => setSel(s as Sel | null)),
            core.on('edit', (e) => {
                const p = e as { ref: Ref; range: [number, number] } | null;
                setEdit(p);
                if (p?.ref?.id) {
                    if (popupIdRef.current !== p.ref.id) { popupIdRef.current = p.ref.id; setPopup({ id: p.ref.id }); }
                } else { popupIdRef.current = null; setPopup(null); }
            }),
            core.on('hover', (h) => setHover(h as Ref | null)),
            core.on('view', (v) => {
                const vv = v as { zoom: number; x: number; y: number };
                const zr = Math.round(vv.zoom * 100);
                setZoomPct(zr);
                setZoomText(String(zr));
                setPan({ x: vv.x, y: vv.y }); // pan-only changes must also re-render (popup follows its cell)
            }),
            core.on('error', (e) => {
                const err = e as unknown;
                setErrorMsg(err instanceof Error ? err.message : String(err));
                if (errTimer.current) window.clearTimeout(errTimer.current);
                errTimer.current = window.setTimeout(() => setErrorMsg(''), 4500);
            }),
            core.on('formatGlobal', (p) => applyGlobalPatch(p as RunStyle)),
            core.on('saveRequest', () => {
                try { localStorage.setItem('taple2', JSON.stringify(core.doc())); setSaveState('saved'); }
                catch { setSaveState('failed'); setErrorMsg(L('保存失败：本地存储空间不足', 'Save failed: storage full')); }
            }),
            // eslint-disable-next-line react-hooks/exhaustive-deps
        ];
        setCanUndo(core.canUndo());
        setCanRedo(core.canRedo());
        // Flush a pending debounced save synchronously so closing the tab <450ms after an edit keeps it.
        const flushSave = () => {
            if (saveTimer.current) {
                window.clearTimeout(saveTimer.current);
                saveTimer.current = null;
                try { localStorage.setItem('taple2', JSON.stringify(core.doc())); } catch { setSaveState('failed'); setErrorMsg(L('保存失败：本地存储空间不足', 'Save failed: storage full')); }
            }
        };
        const onVis = () => { if (document.visibilityState === 'hidden') flushSave(); };
        window.addEventListener('beforeunload', flushSave);
        document.addEventListener('visibilitychange', onVis);
        return () => {
            unsubs.forEach(u => u());
            window.removeEventListener('beforeunload', flushSave);
            document.removeEventListener('visibilitychange', onVis);
            if (saveTimer.current) window.clearTimeout(saveTimer.current);
            if (errTimer.current) window.clearTimeout(errTimer.current);
        };
    }, [core]);

    useEffect(() => {
        if (renderMode !== 'canvas' || !hostRef.current) return;
        const dispose = core.mount(hostRef.current);
        core.fitView();
        return dispose;
    }, [core, renderMode]);

    /* ---------- popup editor fill + selection tracking ---------- */
    useEffect(() => {
        if (!edit?.ref.id || !popup) return;
        const el = popupDivRef.current;
        if (!el || popupApplyingRef.current) return;
        const cell = core.doc().cells[edit.ref.id];
        const runs = cell?.runs ?? [];
        const plain = plainOf(runs);
        if (el.dataset.filled === edit.ref.id && lastFilledPlainRef.current === plain) {
            // Text unchanged (e.g. re-dblclick the same cell): still honor a moved caret.
            const rk = edit.ref.id + ':' + edit.range[0] + ',' + edit.range[1];
            if (lastPlacedRangeRef.current !== rk) {
                lastPlacedRangeRef.current = rk;
                popupPlaceCaret(el, edit.range[1] > 0 && edit.range[1] <= [...plain].length ? edit.range[1] : [...plain].length);
            }
            return;
        }
        el.innerHTML = popupRunsToHtml(runs, popupBase(edit.ref));
        el.dataset.filled = edit.ref.id;
        lastFilledPlainRef.current = plain;
        fillRunsRef.current = runs.map(r => ({ text: r.text, style: r.style ? { ...r.style } : undefined }));
        popupDirtyRef.current = false;
        requestAnimationFrame(() => {
            if (popupApplyingRef.current) return;
            el.focus();
            popupPlaceCaret(el, edit.range[1] > 0 && edit.range[1] <= [...plain].length ? edit.range[1] : [...plain].length);
            lastPlacedRangeRef.current = edit.ref.id + ':' + edit.range[0] + ',' + edit.range[1];
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [edit, popup, docTick]);

    // Core pulls the popup text in before any non-confirm commit (mode switch, dblclick
    // another cell, F2, undo) so typing is never silently lost.
    useEffect(() => {
        core.registerEditSync(() => {
            const el = popupDivRef.current;
            const ed = core.editing();
            if (!el || !ed?.id) return;
            core.applyEditRuns(popupCurrentRuns(ed));
        });
        return () => core.registerEditSync(null);
    }, [core]);

    useEffect(() => {
        if (!popup) return;
        const h = () => {
            const el = popupDivRef.current;
            if (!el) return;
            const s = window.getSelection();
            if (!s || s.rangeCount === 0) return;
            const a = s.anchorNode, f = s.focusNode;
            if (!a || !el.contains(a)) return;
            const { segs, bounds, plain } = popupSegments(el);
            const toCp = (node: Node | null, off: number) => {
                const u16 = popupOffsetU16(segs, bounds, plain.length, node, off);
                return [...plain.slice(0, u16)].length;
            };
            const ca = toCp(a, s.anchorOffset), cf = toCp(f, s.focusOffset);
            setPopupRange([Math.min(ca, cf), Math.max(ca, cf)]);
        };
        document.addEventListener('selectionchange', h);
        return () => document.removeEventListener('selectionchange', h);
    }, [popup]);

    function writeConfig(patch: Partial<AppConfig>): boolean {
        try {
            const cur = loadConfig();
            localStorage.setItem('taple2_config', JSON.stringify({ ...cur, ...patch }));
            return true;
        } catch { return false; /* storage unavailable/full: callers that care surface it */ }
    }

    useEffect(() => { writeConfig({ lang }); }, [lang]);
    useEffect(() => { writeConfig({ renderMode }); }, [renderMode]);

    /* ---------- scope & current style ---------- */
    const editingRange = popup ? popupRange[0] < popupRange[1] : !!(edit && edit.range[0] < edit.range[1]);
    const scope: 'range' | 'cell' | 'global' = editingRange ? 'range' : sel ? 'cell' : 'global';
    const scopeLabel = scope === 'range' ? L('文本片段', 'Text selection')
        : scope === 'cell' ? (sel!.zone === 'body' ? L('单元格', 'Cell') : L('表头单元格', 'Header cell'))
        : L('全局', 'Global');

    function scopeCellRuns(): { runs: RunStylePt[]; zone: Ref['zone'] } | null {
        if (scope === 'range' && edit) {
            return { runs: doc.cells[edit.ref.id!]?.runs ?? [], zone: edit.ref.zone };
        }
        if (sel) {
            const ids = selIds(doc, sel);
            const first = ids[0] ? doc.cells[ids[0]] : undefined;
            return { runs: first?.runs ?? [], zone: sel.zone };
        }
        return null;
    }
    type RunStylePt = { text: string; style?: RunStyle };

    function curStyle(): { size: number; color: string; bold: boolean; italic: boolean; underline: boolean; strike: boolean; align: 'left' | 'center' | 'right'; fontFamily: string } {
        const isHeader = scope === 'cell' ? sel!.zone !== 'body' : scope === 'range' ? edit!.ref.zone !== 'body' : false;
        const baseSize = isHeader ? doc.style.headerSize : doc.style.size;
        const baseColor = isHeader ? doc.style.headerColor : doc.style.color;
        const sc = scopeCellRuns();
        const st: RunStyle | undefined = sc ? styleAt(sc.runs as never, scope === 'range' && edit ? (popup ? popupRange[0] : edit.range[0]) : 0) : undefined;
        const rawFont = st?.font ?? doc.style.font;
        const fam = rawFont === DEFAULT_STYLE.font ? '' : (rawFont.split(',')[0] ?? '').trim().replace(/^['"]|['"]$/g, '');
        let align: 'left' | 'center' | 'right' = doc.style.align;
        // Header cells default to 'center' (render.ts laidText), body cells to the global align — mirror that here.
        if (scope === 'range' && edit?.ref.id) align = doc.cells[edit.ref.id]?.style?.align ?? (edit.ref.zone !== 'body' ? 'center' : doc.style.align);
        else if (scope === 'cell' && sel) {
            const ids = selIds(doc, sel);
            align = (ids[0] ? doc.cells[ids[0]]?.style?.align : undefined) ?? (sel.zone !== 'body' ? 'center' : doc.style.align);
        }
        return {
            size: st?.size ?? baseSize,
            color: st?.color ?? baseColor,
            bold: st?.bold ?? doc.style.defaultBold,
            italic: st?.italic ?? doc.style.defaultItalic,
            underline: st?.underline ?? false,
            strike: st?.strike ?? false,
            align,
            fontFamily: fam,
        };
    }
    const cs = curStyle();

    useEffect(() => {
        if (!sizeFocused.current) setSizeText(String(curStyle().size));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [docTick, sel, edit, popupRange]);

    function applyGlobalPatch(patch: RunStyle) {
        core.transact('format', d => {
            if (patch.size !== undefined) d.style.size = patch.size;
            if (patch.color !== undefined) d.style.color = patch.color;
            if (patch.font !== undefined) d.style.font = patch.font;
            if (patch.bold !== undefined) d.style.defaultBold = patch.bold;
            if (patch.italic !== undefined) d.style.defaultItalic = patch.italic;
        });
    }

    /* ---------- popup editor helpers ---------- */
    function popupBase(ref: Ref) {
        const isHeader = ref.zone !== 'body';
        return {
            size: isHeader ? doc.style.headerSize : doc.style.size,
            color: isHeader ? doc.style.headerColor : doc.style.color,
            font: doc.style.font,
        };
    }
    function popupCssColor(v: string): string | null {
        const s = v.trim();
        if (!s || s === 'transparent') return null;
        const m = /^rgba?\(([^)]+)\)$/.exec(s);
        if (m) {
            const p = m[1]!.split(',').map(x => parseFloat(x));
            const a = p.length > 3 ? p[3]! : 1;
            if (a === 0) return null;
            const hex = (n: number) => Math.max(0, Math.min(255, Math.round(n) || 0)).toString(16).padStart(2, '0');
            if (a >= 1) return `#${hex(p[0]!)}${hex(p[1]!)}${hex(p[2]!)}`;
            return `rgba(${Math.round(p[0]!)},${Math.round(p[1]!)},${Math.round(p[2]!)},${a})`;
        }
        return s;
    }
    function popupRunsToHtml(runs: RichTextRun[], base: { font: string }): string {
        const escT = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        const escA = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
        let html = '';
        for (const run of runs) {
            if (!run.text) continue;
            const st = run.style;
            const body = escT(run.text).replace(/\n/g, '<br>');
            const parts: string[] = [];
            if (st?.bold) parts.push('font-weight:700');
            if (st?.italic) parts.push('font-style:italic');
            const deco = [st?.underline ? 'underline' : '', st?.strike ? 'line-through' : ''].filter(Boolean).join(' ');
            if (deco) parts.push(`text-decoration:${deco}`);
            if (st?.color) parts.push(`color:${escA(st.color)}`);
            if (st?.bg) parts.push(`background-color:${escA(st.bg)}`);
            if (st?.size) parts.push(`font-size:${st.size}px`);
            if (st?.font && st.font !== base.font) parts.push(`font-family:${escA(st.font.replace(/"/g, "'"))}`);
            html += parts.length ? `<span style="${parts.join(';')}">${body}</span>` : body;
        }
        return html;
    }
    const POPUP_BLOCK = (tag: string) => tag === 'DIV' || tag === 'P' || tag === 'LI' || tag === 'TR' || tag === 'TD' || tag === 'TH';
    function parsePopup(el: HTMLElement, base: { size: number; font: string }): RichTextRun[] {
        const runs: RichTextRun[] = [];
        let textCount = 0;
        const clean = (st: RunStyle): RunStyle | undefined => {
            const out: RunStyle = {};
            if (st.bold) out.bold = true;
            if (st.italic) out.italic = true;
            if (st.underline) out.underline = true;
            if (st.strike) out.strike = true;
            if (st.color) out.color = st.color;
            if (st.bg) out.bg = st.bg;
            if (st.size) out.size = st.size;
            if (st.font) out.font = st.font;
            return Object.keys(out).length ? out : undefined;
        };
        const push = (text: string, st: RunStyle) => {
            if (!text) return;
            const style = clean(st);
            const last = runs[runs.length - 1];
            if (last && JSON.stringify(last.style ?? {}) === JSON.stringify(style ?? {})) last.text += text;
            else runs.push({ text, style });
        };
        const styleOf = (elm: HTMLElement, parent: RunStyle): RunStyle => {
            const st: RunStyle = { ...parent };
            const tag = elm.tagName;
            if (tag === 'B' || tag === 'STRONG') st.bold = true;
            if (tag === 'I' || tag === 'EM') st.italic = true;
            if (tag === 'U') st.underline = true;
            if (tag === 'S' || tag === 'STRIKE') st.strike = true;
            const cs = elm.style;
            if (cs.fontWeight) {
                const w = parseInt(cs.fontWeight, 10);
                if (cs.fontWeight === 'bold' || cs.fontWeight === 'bolder' || (!Number.isNaN(w) && w >= 600)) st.bold = true;
                else delete st.bold;
            }
            if (cs.fontStyle) {
                if (cs.fontStyle === 'italic' || cs.fontStyle === 'oblique') st.italic = true;
                else delete st.italic;
            }
            const deco = `${cs.textDecoration ?? ''} ${cs.textDecorationLine ?? ''}`;
            if (deco.includes('underline')) st.underline = true; else if (cs.textDecoration || cs.textDecorationLine) delete st.underline;
            if (deco.includes('line-through')) st.strike = true; else if (cs.textDecoration || cs.textDecorationLine) delete st.strike;
            if (cs.color) { const c = popupCssColor(cs.color); if (c) st.color = c; else delete st.color; }
            if (cs.backgroundColor) { const c = popupCssColor(cs.backgroundColor); if (c) st.bg = c; else delete st.bg; }
            if (cs.fontSize) {
                const px = parseFloat(cs.fontSize);
                if (!Number.isNaN(px) && Math.round(px) !== base.size) st.size = Math.round(px);
                else delete st.size;
            }
            if (cs.fontFamily) {
                const f = cs.fontFamily.replace(/"/g, "'").trim();
                if (f !== base.font.replace(/"/g, "'").trim()) st.font = f;
                else delete st.font;
            }
            return st;
        };
        let started = false;
        const walk = (node: Node, st: RunStyle) => {
            if (node.nodeType === Node.TEXT_NODE) {
                const t = node.textContent ?? '';
                if (t) { started = true; textCount += t.length; push(t, st); }
                return;
            }
            if (node.nodeType !== Node.ELEMENT_NODE) return;
            const elm = node as HTMLElement;
            // Leading breaks count too (a cell may start with blank lines).
            if (elm.tagName === 'BR') { push('\n', st); started = true; return; }
            const inner = styleOf(elm, st);
            const isBlock = POPUP_BLOCK(elm.tagName);
            let boundary = false;
            if (isBlock && started) { push('\n', inner); boundary = true; }
            let first = true;
            elm.childNodes.forEach(ch => {
                // A block that just emitted its boundary break already accounts for a leading <br>
                // (Chrome serializes an empty paragraph as <div><br></div>).
                if (!(first && boundary && ch.nodeType === Node.ELEMENT_NODE && (ch as HTMLElement).tagName === 'BR')) walk(ch, inner);
                first = false;
            });
            if (isBlock) started = true;
        };
        el.childNodes.forEach(ch => walk(ch, {}));
        if (!textCount) {
            // Breaks alone: keep multi-break content, but a lone placeholder <br> means empty.
            const breaks = runs.reduce((n, r) => n + (r.text.split('\n').length - 1), 0);
            return breaks > 1 ? runs : [];
        }
        return runs;
    }
    interface PopSeg { node: Node; u16: number; len: number; }
    function popupSegments(el: HTMLElement): { segs: PopSeg[]; bounds: Map<Node, number[]>; plain: string } {
        const segs: PopSeg[] = [];
        const bounds = new Map<Node, number[]>();
        let plain = '';
        let started = false;
        const walk = (node: Node) => {
            if (node.nodeType === Node.TEXT_NODE) {
                const t = node.textContent ?? '';
                if (t) { started = true; segs.push({ node, u16: plain.length, len: t.length }); plain += t; }
                return;
            }
            if (node.nodeType !== Node.ELEMENT_NODE) return;
            const elm = node as HTMLElement;
            if (elm.tagName === 'BR') {
                segs.push({ node: elm, u16: plain.length, len: 1 }); plain += '\n'; started = true;
                return;
            }
            const offs: number[] = [];
            bounds.set(elm, offs);
            let boundary = false;
            if (POPUP_BLOCK(elm.tagName) && started) { segs.push({ node: elm, u16: plain.length, len: 1 }); plain += '\n'; boundary = true; }
            let first = true;
            elm.childNodes.forEach(ch => {
                offs.push(plain.length);
                if (!(first && boundary && ch.nodeType === Node.ELEMENT_NODE && (ch as HTMLElement).tagName === 'BR')) walk(ch);
                first = false;
            });
            offs.push(plain.length);
            if (POPUP_BLOCK(elm.tagName)) started = true;
        };
        const rootOffs: number[] = [];
        bounds.set(el, rootOffs);
        el.childNodes.forEach(ch => { rootOffs.push(plain.length); walk(ch); });
        rootOffs.push(plain.length);
        return { segs, bounds, plain };
    }
    function popupOffsetU16(segs: PopSeg[], bounds: Map<Node, number[]>, total: number, node: Node | null, off: number): number {
        if (!node) return total;
        // Element anchors (e.g. select-all from keyboard) carry child-index offsets: bounds win over segments.
        if (node.nodeType === Node.ELEMENT_NODE) {
            const b = bounds.get(node);
            if (b) return b[Math.max(0, Math.min(off, b.length - 1))] ?? total;
        }
        const seg = segs.find(s => s.node === node);
        if (seg) return seg.node.nodeType === Node.TEXT_NODE ? seg.u16 + Math.min(off, seg.len) : seg.u16 + seg.len;
        const b = bounds.get(node);
        if (b) return b[Math.max(0, Math.min(off, b.length - 1))] ?? total;
        return total;
    }
    function popupPlaceCaret(el: HTMLElement, cp: number) {
        const { segs, plain } = popupSegments(el);
        const u16 = [...plain].slice(0, Math.max(0, cp)).join('').length;
        const sel = window.getSelection();
        if (!sel) return;
        const range = document.createRange();
        const seg = segs.find(s => s.node.nodeType === Node.TEXT_NODE && u16 >= s.u16 && u16 <= s.u16 + s.len);
        try {
            if (seg) range.setStart(seg.node, Math.min(u16 - seg.u16, seg.len));
            else if (segs.length) {
                const last = segs[segs.length - 1]!;
                if (last.node.nodeType === Node.TEXT_NODE) range.setStart(last.node, last.len);
                else if (last.node.parentNode) range.setStartAfter(last.node);
                else range.setStart(el, 0);
            } else range.setStart(el, 0);
            range.collapse(true);
            sel.removeAllRanges();
            sel.addRange(range);
        } catch { /* caret placement is best-effort */ }
    }
    function popupExec(cmd: string, val?: string) {
        const el = popupDivRef.current;
        if (!el) return;
        el.focus();
        (document as { execCommand: (c: string, s?: boolean, v?: string | boolean) => boolean }).execCommand('styleWithCSS', false, true);
        document.execCommand(cmd, false, val);
    }
    function popupWrapFontSize(px: number) {
        const el = popupDivRef.current;
        if (!el) return;
        el.focus();
        const s = window.getSelection();
        if (!s || s.rangeCount === 0 || s.isCollapsed) return;
        const range = s.getRangeAt(0);
        const span = document.createElement('span');
        span.style.fontSize = px + 'px';
        try { range.surroundContents(span); }
        catch {
            const frag = range.extractContents();
            span.appendChild(frag);
            range.insertNode(span);
        }
        s.removeAllRanges();
        const r = document.createRange();
        r.selectNodeContents(span);
        s.addRange(r);
    }
    function popupPatch(patch: RunStyle) {
        if (!popup || !popupDivRef.current) return;
        // Topbar toggle buttons build the patch from doc-cell style, which is stale
        // while the popup is being typed in. So a present toggle field simply toggles
        // the live DOM selection once — never compare against the stale doc value.
        popupDivRef.current.focus({ preventScroll: true });
        if (patch.bold !== undefined) popupExec('bold');
        if (patch.italic !== undefined) popupExec('italic');
        if (patch.underline !== undefined) popupExec('underline');
        if (patch.strike !== undefined) popupExec('strikeThrough');
        if (patch.color !== undefined) popupExec('foreColor', patch.color);
        if (patch.bg !== undefined) {
            if (!document.execCommand('hiliteColor', false, patch.bg)) popupExec('backColor', patch.bg);
        }
        if (patch.size !== undefined) popupWrapFontSize(patch.size);
        if (patch.font !== undefined) popupExec('fontName', patch.font);
    }
    function popupCurrentRuns(ref: Ref): RichTextRun[] {
        const el = popupDivRef.current;
        if (!el) return fillRunsRef.current;
        // Untouched popup: return the filled runs verbatim. Re-parsing would turn a
        // lone-'\n' cell into [] and destroy its formatting on a confirm.
        if (!popupDirtyRef.current) return fillRunsRef.current;
        return parsePopup(el, popupBase(ref));
    }
    function confirmPopup() {
        const el = popupDivRef.current;
        if (!el || !edit?.ref.id) return;
        const runs = popupCurrentRuns(edit.ref);
        popupApplyingRef.current = true;
        core.applyEditRuns(runs);
        core.commitEdit();
        popupApplyingRef.current = false;
    }
    function cancelPopup() { core.cancelEdit(); }

    function applyRunPatch(patch: RunStyle) {
        if (popup) { popupPatch(patch); return; }
        if (scope === 'cell' && sel) {
            const ids = selIds(doc, sel);
            core.transact('format', d => {
                for (const id of ids) {
                    const cell = d.cells[id];
                    if (cell && cell.runs.length)
                        cell.runs = formatRange(cell.runs, 0, cpsLen(plainOf(cell.runs)), patch);
                }
            });
            return;
        }
        applyGlobalPatch(patch);
    }

    function applyAlign(a: 'left' | 'center' | 'right') {
        if (scope === 'range' && edit?.ref.id) {
            const id = edit.ref.id;
            core.transact('align', d => {
                const cell = d.cells[id];
                if (cell) cell.style = { ...cell.style, align: a };
            });
        } else if (scope === 'cell' && sel) {
            const ids = selIds(doc, sel);
            core.transact('align', d => { for (const id of ids) {
                const cell = d.cells[id];
                if (cell) cell.style = { ...cell.style, align: a };
            }});
        } else {
            core.transact('align', d => { d.style.align = a; });
        }
    }

    function applyFont(family: string) {
        const stack = family ? `'${family}','Wanted Sans Std','Noto Sans SC',system-ui,sans-serif` : DEFAULT_STYLE.font;
        applyRunPatch({ font: stack });
    }

    function applySize() {
        const n = parseInt(sizeText, 10);
        if (Number.isNaN(n)) { setSizeText(String(cs.size)); return; }
        const clamped = Math.max(6, Math.min(96, n));
        setSizeText(String(clamped));
        applyRunPatch({ size: clamped });
    }

    /* ---------- anchors / menu actions ---------- */
    function anchorRowCol(): { row: number; col: number } {
        if (!sel) return { row: doc.rows, col: doc.cols };
        switch (sel.zone) {
            case 'body': return { row: sel.a[0], col: sel.a[1] };
            case 'top': return { row: 0, col: sel.a[1] };
            case 'bottom': return { row: doc.rows, col: sel.a[1] };
            case 'left': return { row: sel.a[0], col: 0 };
            case 'right': return { row: sel.a[0], col: doc.cols };
            case 'corner': return { row: sel.corner?.includes('b') ? doc.rows : 0, col: sel.corner?.includes('r') ? doc.cols : 0 };
        }
    }

    const selIdList = sel ? selIds(doc, sel) : [];
    const canMerge = !!sel && sel.zone !== 'corner' && selIdList.length >= 2;
    const canSplit = (() => {
        if (!sel || !selIdList.length) return false;
        if (sel.zone === 'body') return selIdList.some(id => regionSlots(doc.grid, id).length > 1);
        if (sel.zone === 'corner') return false;
        const tr = doc.headers[sel.zone].tracks[sel.track] ?? [];
        return selIdList.some(id => tr.filter(x => x === id).length > 1);
    })();

    function download(name: string, blob: Blob) {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    }

    async function saveAs() {
        const text = JSON.stringify(doc, null, 2);
        const picker = (window as unknown as { showSaveFilePicker?: (o: object) => Promise<{ createWritable: () => Promise<{ write: (t: string) => Promise<void>; close: () => Promise<void> }> }> }).showSaveFilePicker;
        if (picker) {
            try {
                const handle = await picker.call(window, { suggestedName: 'taple2.json', types: [{ description: 'Taple2 JSON', accept: { 'application/json': ['.json'] } }] });
                const w = await handle.createWritable();
                await w.write(text);
                await w.close();
                return;
            } catch (e) {
                if (e instanceof DOMException && e.name === 'AbortError') return;
                /* fall through to download */
            }
        }
        download('taple2.json', new Blob([text], { type: 'application/json' }));
    }

    function saveImage() {
        if (svgMode) {
            download('taple2.svg', new Blob([renderSvgString(computeLayout(doc))], { type: 'image/svg+xml' }));
            return;
        }
        const cv = core.drawStatic(undefined, 2);
        cv.toBlob(b => { if (b) download('taple2.png', b); }, 'image/png');
    }

    function openPaste(fromClipboard: boolean) {
        setPasteOpen(true);
        if (fromClipboard) {
            // Fill asynchronously: clipboard reads can be slow/blocked in embedded browsers.
            navigator.clipboard?.readText().then(t => { if (t) setPasteText(t); }).catch(() => { /* leave empty */ });
        }
    }

    const pasteParsed = (() => {
        if (!pasteText.trim()) return { error: '', doc: null as TableDoc | null };
        try {
            const res = validateImportDoc(JSON.parse(pasteText) as unknown);
            if (!res.doc) return { error: res.errors.join('；'), doc: null };
            return { error: '', doc: res.doc };
        } catch (e) {
            return { error: L('JSON 解析失败：', 'JSON parse failed: ') + (e instanceof Error ? e.message : String(e)), doc: null };
        }
    })();

    function onFileOpen(file: File) {
        file.text().then(t => {
            try {
                const res = validateImportDoc(JSON.parse(t) as unknown);
                if (!res.doc) { setErrorMsg(res.errors.join('；')); return; }
                core.setDoc(res.doc, 'open-file');
            } catch (e) {
                setErrorMsg(L('JSON 解析失败：', 'JSON parse failed: ') + (e instanceof Error ? e.message : String(e)));
            }
        }).catch(() => setErrorMsg(L('读取文件失败', 'Failed to read file')));
    }

    function setMode(m: Mode) {
        core.setMode(m);
        setModeState(m);
        writeConfig({ mode: m });
    }

    function selFromRef(ref: Ref): Sel {
        if (ref.zone === 'body') return { zone: 'body', track: -1, a: [ref.r, ref.c], b: [ref.r, ref.c], extra: [] };
        if (ref.zone === 'top' || ref.zone === 'bottom') return { zone: ref.zone, track: ref.track, a: [ref.track, ref.c], b: [ref.track, ref.c], extra: [] };
        if (ref.zone === 'left' || ref.zone === 'right') return { zone: ref.zone, track: ref.track, a: [ref.r, ref.track], b: [ref.r, ref.track], extra: [] };
        return { zone: 'corner', track: -1, corner: ref.corner, a: [ref.r, ref.c], b: [ref.r, ref.c], extra: [] };
    }

    function onContextMenu(e: React.MouseEvent) {
        e.preventDefault();
        const rect = mainRef.current?.getBoundingClientRect();
        if (!rect) return;
        let ref: Ref | null = null;
        if (renderMode === 'canvas') {
            const hit = core.hitTest(e.clientX, e.clientY);
            ref = hit?.ref ?? null;
            if (ref && core.mode() !== 'render') core.setSelection(selFromRef(ref));
        }
        setCtx({ x: e.clientX - rect.left, y: e.clientY - rect.top, ref });
    }

    useEffect(() => {
        if (!ctx) return;
        // Ignore presses inside the menu itself, or its buttons unmount before click fires.
        const close = (e: PointerEvent) => { if (!(e.target as HTMLElement).closest?.('[data-ctx]')) setCtx(null); };
        const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setCtx(null); };
        window.addEventListener('pointerdown', close, true);
        window.addEventListener('keydown', key);
        return () => {
            window.removeEventListener('pointerdown', close, true);
            window.removeEventListener('keydown', key);
        };
    }, [ctx]);

    /* ---------- AI ---------- */
    useEffect(() => {
        if (aiOpen) {
            setAiDraft({ ...aiCfg });
            setCfgError('');
            setCfgSavedHint(false);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [aiOpen]);

    const draftUrlError = (() => {
        const v = aiDraft.baseURL.trim();
        if (!v) return '';
        try { new URL(v); return ''; } catch { return L('BaseURL 不是合法 URL（留空将使用 http://localhost:5000/v1）', 'BaseURL is not a valid URL (empty uses http://localhost:5000/v1)'); }
    })();

    function saveAiCfg() {
        if (draftUrlError) { setCfgError(draftUrlError); return; }
        if (aiDraft.proxy === 'custom' && !aiDraft.proxyUrl.trim()) {
            setCfgError(L('自定义代理模式需要填写代理前缀', 'Custom proxy mode requires a proxy prefix'));
            return;
        }
        setAiCfg({ ...aiDraft });
        if (!writeConfig({ ai: { ...aiDraft } })) {
            setCfgError(L('保存失败：本地存储空间不足，配置未写入', 'Save failed: storage full, settings not written'));
            return;
        }
        setCfgError('');
        setCfgSavedHint(true);
        window.setTimeout(() => setCfgSavedHint(false), 2500);
    }

    async function sendChat() {
        const text = chatInput.trim();
        if (!text || aiBusy) return;
        const userMsg: UiMsg = { id: uid('m'), role: 'user', parts: [{ k: 'text', text }] };
        const botId = uid('m');
        const botMsg: UiMsg = { id: botId, role: 'assistant', parts: [] };
        const history: ChatMsg[] = [...msgs.map(m => ({ role: m.role, content: m.parts.filter(p => p.k === 'text').map(p => (p as { text: string }).text).join('') })).filter(h => h.content.trim()), { role: 'user', content: text }];
        setMsgs([...msgs, userMsg, botMsg]);
        setChatInput('');
        setAiBusy(true);
        const ac = new AbortController();
        abortRef.current = ac;
        const append = (delta: string) => setMsgs(prev => prev.map(m => {
            if (m.id !== botId) return m;
            const parts = [...m.parts];
            const last = parts[parts.length - 1];
            if (last?.k === 'text') parts[parts.length - 1] = { k: 'text', text: last.text + delta };
            else parts.push({ k: 'text', text: delta });
            return { ...m, parts };
        }));
        const pushPart = (part: AiPart) => setMsgs(prev => prev.map(m => (m.id === botId ? { ...m, parts: [...m.parts, part] } : m)));
        const updateTool = (id: string, status: 'done' | 'error', info?: string) => setMsgs(prev => prev.map(m => (m.id === botId
            ? { ...m, parts: m.parts.map(p => (p.k === 'tool' && p.id === id ? { ...p, status, info: info ?? p.info } : p)) }
            : m)));
        try {
            await runAiChat({
                cfg: aiCfg,
                history,
                getDoc: () => core.doc(),
                stage: (d, note) => {
                    const pid = uid('p');
                    pushPart({ k: 'preview', preview: { id: pid, doc: d, note, status: 'pending' } });
                    return pid;
                },
                onText: append,
                onTool: t => {
                    if (t.phase === 'call') pushPart({ k: 'tool', id: t.id, name: t.name, status: 'run', info: t.info });
                    else updateTool(t.id, t.phase === 'error' ? 'error' : 'done', t.info);
                },
                signal: ac.signal,
            });
        } catch (e) {
            if ((e as Error)?.name !== 'AbortError') {
                append(`\n[${L('出错', 'Error')}] ${e instanceof Error ? e.message : String(e)}`);
                append(`\n${L('请检查「设置」里的 BaseURL / Key / 模型，并确认代理模式可用。', 'Check BaseURL / Key / model in Settings and proxy mode.')}`);
            }
        } finally {
            // Finalize any tool rows still spinning (abort / stream error never sends a result part).
            setMsgs(prev => prev.map(m => (m.id === botId ? { ...m, parts: m.parts.map(p => (p.k === 'tool' && p.status === 'run' ? { ...p, status: 'error' as const } : p)) } : m)));
            setAiBusy(false);
            abortRef.current = null;
        }
    }

    function previewOf(msgId: string, pid: string): Preview | undefined {
        const msg = msgs.find(m => m.id === msgId);
        return msg?.parts.find((p): p is Extract<AiPart, { k: 'preview' }> => p.k === 'preview' && p.preview.id === pid)?.preview;
    }
    function setPreviewStatus(msgId: string, pid: string, status: Preview['status'], appliedJson?: string) {
        setMsgs(prev => prev.map(m => (m.id === msgId
            ? { ...m, parts: m.parts.map(p => (p.k === 'preview' && p.preview.id === pid ? { k: 'preview' as const, preview: { ...p.preview, status, appliedJson: appliedJson ?? p.preview.appliedJson } } : p)) }
            : m)));
    }
    function applyPreview(msgId: string, pid: string) {
        const p = previewOf(msgId, pid);
        if (!p) return;
        core.setDoc(p.doc, 'ai-apply');
        setPreviewStatus(msgId, pid, 'applied', JSON.stringify(core.doc()));
    }

    function discardPreview(msgId: string, pid: string) {
        setPreviewStatus(msgId, pid, 'discarded');
    }

    function rollbackPreview(msgId: string, pid: string) {
        const p = previewOf(msgId, pid);
        // Only roll back while the doc is still exactly what was applied; otherwise undo would eat later edits.
        if (!p || p.status !== 'applied' || !p.appliedJson || JSON.stringify(core.doc()) !== p.appliedJson) return;
        core.undo();
        setPreviewStatus(msgId, pid, 'rolledback');
    }

    /* ---------- render helpers ---------- */
    const modeBtn = (m: Mode, icon: React.ReactNode, tip: React.ReactNode) => (
        <Tooltip><TooltipTrigger asChild>
            <Button variant={mode === m ? 'default' : 'ghost'} size="icon" onClick={() => setMode(m)}>{icon}</Button>
        </TooltipTrigger>
        <TooltipContent side="right">{tip}</TooltipContent>
        </Tooltip>
    );

    const styleBtn = (active: boolean, icon: React.ReactNode, tip: string, onClick: () => void) => (
        <Tooltip><TooltipTrigger asChild>
            <Button variant={active ? 'default' : 'ghost'} size="icon" onClick={onClick}>{icon}</Button>
        </TooltipTrigger>
        <TooltipContent side="bottom">{tip}</TooltipContent>
        </Tooltip>
    );

    // Uncontrolled on purpose: the shadcn ColorPicker echoes onValueChange during
    // controlled-value sync (lossy HSV round-trip), which would corrupt doc colors.
    // Remount (via key suffix) only when the doc value diverges from what this picker last emitted (undo/AI).
    const emittedColor = useRef<Record<string, string>>({});
    const colorPicker = (key: string, value: string, onChange: (v: string) => void) => (
        <ColorPicker key={emittedColor.current[key] !== undefined && emittedColor.current[key] !== value ? `${key}:${value}` : key} defaultValue={value} onValueChange={v => { emittedColor.current[key] = toHex(v, value); onChange(v); }}>
            <ColorPickerTrigger className="p-0 m-0 border-2 h-6 w-6">
                <ColorPickerSwatch className="p-0 m-0 border-0 h-5 w-6" />
            </ColorPickerTrigger>
            <ColorPickerContent>
                <ColorPickerArea />
                <ColorPickerHueSlider />
                <ColorPickerAlphaSlider />
                <ColorPickerFormatSelect />
                <ColorPickerInput />
            </ColorPickerContent>
        </ColorPicker>
    );

    const sideLabel = (s: Side) => (s === 'top' ? L('上', 'Top') : s === 'bottom' ? L('下', 'Bottom') : s === 'left' ? L('左', 'Left') : L('右', 'Right'));
    const cornerAny = (side: Side, v: Side) =>
        (doc.headers[side].ext?.[v] ?? []).some(row => row.some(Boolean));

    function toggleExt(side: Side, v: Side, on: boolean) {
        core.transact('ext', d => setCornerExt(d, side, v, on));
    }

    const svgHtml = renderMode === 'svg'
        ? renderSvgString(computeLayout(doc), { selected: sel ? new Set(selIds(doc, sel)) : undefined })
        : '';

    // 富文本编辑 popup 定位：贴在编辑格子下方（放不下则翻到上方），水平方向夹在 main 内。
    const popupStyle = (() => {
        if (!popup || !edit?.ref.id) return undefined;
        const laid = core.layout().cells.find(c => c.id === edit.ref.id);
        if (!laid) return undefined;
        const v = core.view();
        const hostW = mainRef.current?.clientWidth ?? 600;
        const hostH = mainRef.current?.clientHeight ?? 400;
        const W = 288, H = 240; // true max height: toolbar + max-h-40 editor + footer
        const sx = laid.bbox.x * v.zoom + pan.x;
        const sy = laid.bbox.y * v.zoom + pan.y;
        const below = sy + laid.bbox.h * v.zoom + 8;
        const wantTop = below + H <= hostH ? below : sy - H - 8;
        const top = Math.min(Math.max(8, wantTop), Math.max(8, hostH - H - 8));
        const left = Math.min(Math.max(8, sx), Math.max(8, hostW - W - 8));
        return { left, top } as const;
    })();

    return (
        <div className="flex h-screen">

            <aside className="flex w-14 flex-col items-center gap-1 border-r py-3 overflow-y-auto scrollbar-hide shrink-0">
                <TooltipProvider delayDuration={0}>
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon"><Menu />
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="start" side="right">
                            <DropdownMenuGroup>
                                <DropdownMenuItem onSelect={() => fileRef.current?.click()}>{L('打开', 'Open')}</DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => void saveAs()}>{L('另存为', 'Save as')}</DropdownMenuItem>
                                <DropdownMenuItem onSelect={saveImage}>{L('保存图片', 'Save image')}</DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => { if (window.confirm(L('恢复默认示例表格？当前内容将被替换（可撤销）。', 'Restore the default sample? Current content will be replaced (undoable).'))) core.setDoc(buildSeedDoc(), 'seed'); }}>{L('恢复默认示例表格', 'Restore sample')}</DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => { const j = JSON.stringify(doc, null, 2); navigator.clipboard?.writeText(j).catch(() => { setPasteText(j); setPasteOpen(true); }); }}>{L('复制JSON', 'Copy JSON')}</DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => void openPaste(true)}>{L('粘贴JSON', 'Paste JSON')}</DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => setLang(lang === 'zh' ? 'en' : 'zh')}>{lang === 'zh' ? 'Switch to English' : '切换到中文'}</DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => window.open(window.location.origin + '/proj/taple/index.html', '_blank')}>{L('转至旧版', 'Open old version')}</DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => setAboutOpen(true)}>{L('关于', 'About')}</DropdownMenuItem>
                            </DropdownMenuGroup>
                        </DropdownMenuContent>
                    </DropdownMenu>
                    <Separator className="my-1 w-8" />
                    {modeBtn('render', <Hand />, L('查看', 'View'))}
                    {modeBtn('reactive', <Brush />, L('画笔选择：按住拖动，鼠标经过的格子都会选中；从选区内部按住拖动可移动选中的格子', 'Brush select: drag to paint cells you pass over; drag from inside a selection to move it'))}
                    {modeBtn('editable', <PenLine />, L('编辑', 'Edit'))}
                    <Separator className="my-1 w-8" />
                    <Tooltip><TooltipTrigger asChild>
                        <Button variant="ghost" size="icon" disabled={!canMerge} onClick={() => core.mergeSelection()}><SquaresUnite />
                        </Button></TooltipTrigger>
                        <TooltipContent side="right">{L('合并单元格：用选择工具画笔标过相邻格（需四连通，否则无法合并）', 'Merge cells: brush over adjacent cells first (must be 4-connected)')}</TooltipContent>
                    </Tooltip>
                    <Tooltip><TooltipTrigger asChild>
                        <Button variant="ghost" size="icon" disabled={!canSplit} onClick={() => core.splitSelection()}><SquareSplitHorizontal />
                        </Button></TooltipTrigger>
                        <TooltipContent side="right">{L('分隔单元格：选中一个已合并的格，拆回单槽（内容保留在首槽）', 'Split cells: select a merged cell, split back to single slots (content stays in first slot)')}</TooltipContent>
                    </Tooltip>
                    <DropdownMenu>
                        <Tooltip><TooltipTrigger asChild>
                            <DropdownMenuTrigger asChild>
                                <Button variant="ghost" size="icon"><Grid2x2Plus /></Button>
                            </DropdownMenuTrigger>
                        </TooltipTrigger>
                        <TooltipContent side="right">{L('添加行/列', 'Insert row/column')}</TooltipContent>
                        </Tooltip>
                        <DropdownMenuContent align="start" side="right">
                            <DropdownMenuGroup>
                                {railRowSide ? (
                                    <DropdownMenuItem disabled={doc.headers[railRowSide].tracks.length >= 6} onSelect={() => trackOp(railRowSide, 'add')}>{L('插入轨道（最外侧）', 'Insert track (outermost)')}</DropdownMenuItem>
                                ) : (<>
                                    <DropdownMenuItem onSelect={() => core.insertRowAt(anchorRowCol().row)}>{L('在上方插入行', 'Insert row above')}</DropdownMenuItem>
                                    <DropdownMenuItem onSelect={() => core.insertRowAt(anchorRowCol().row + 1)}>{L('在下方插入行', 'Insert row below')}</DropdownMenuItem>
                                </>)}
                                {railColSide ? (
                                    <DropdownMenuItem disabled={doc.headers[railColSide].tracks.length >= 6} onSelect={() => trackOp(railColSide, 'add')}>{L('插入轨道（最外侧）', 'Insert track (outermost)')}</DropdownMenuItem>
                                ) : (<>
                                    <DropdownMenuItem onSelect={() => core.insertColAt(anchorRowCol().col)}>{L('在左侧插入列', 'Insert column left')}</DropdownMenuItem>
                                    <DropdownMenuItem onSelect={() => core.insertColAt(anchorRowCol().col + 1)}>{L('在右侧插入列', 'Insert column right')}</DropdownMenuItem>
                                </>)}
                            </DropdownMenuGroup>
                        </DropdownMenuContent>
                    </DropdownMenu>
                    <DropdownMenu>
                        <Tooltip><TooltipTrigger asChild>
                            <DropdownMenuTrigger asChild>
                                <Button variant="ghost" size="icon"><Grid2x2X /></Button>
                            </DropdownMenuTrigger>
                        </TooltipTrigger>
                        <TooltipContent side="right">{L('删除行/列', 'Delete row/column')}</TooltipContent>
                        </Tooltip>
                        <DropdownMenuContent align="start" side="right">
                            <DropdownMenuGroup>
                                {railRowSide ? (
                                    <DropdownMenuItem disabled={doc.headers[railRowSide].tracks.length <= 1} onSelect={() => trackOp(railRowSide, 'remove')}>{L('删除最外侧轨道', 'Remove outermost track')}</DropdownMenuItem>
                                ) : (
                                    <DropdownMenuItem disabled={doc.rows <= 1} onSelect={() => core.deleteRowAt(Math.min(anchorRowCol().row, doc.rows - 1))}>{L('删除选中行', 'Delete row')}</DropdownMenuItem>
                                )}
                                {railColSide ? (
                                    <DropdownMenuItem disabled={doc.headers[railColSide].tracks.length <= 1} onSelect={() => trackOp(railColSide, 'remove')}>{L('删除最外侧轨道', 'Remove outermost track')}</DropdownMenuItem>
                                ) : (
                                    <DropdownMenuItem disabled={doc.cols <= 1} onSelect={() => core.deleteColAt(Math.min(anchorRowCol().col, doc.cols - 1))}>{L('删除选中列', 'Delete column')}</DropdownMenuItem>
                                )}
                            </DropdownMenuGroup>
                        </DropdownMenuContent>
                    </DropdownMenu>
                    <DropdownMenu>
                        <Tooltip><TooltipTrigger asChild>
                            <DropdownMenuTrigger asChild>
                                <Button variant="ghost" size="icon"><ListPlus /></Button>
                            </DropdownMenuTrigger>
                        </TooltipTrigger>
                        <TooltipContent side="right">{L('表头轨道', 'Header tracks')}</TooltipContent>
                        </Tooltip>
                        <DropdownMenuContent align="start" side="right">
                            <DropdownMenuGroup>
                                {SIDES.map(side => (
                                    <div key={side}>
                                        <div className="px-2 py-1 text-xs font-medium text-muted-foreground">{sideLabel(side)}{L('表头', ' header')}</div>
                                        <DropdownMenuItem disabled={doc.headers[side].tracks.length >= 6} onSelect={() => trackOp(side, 'add')}>{L('插入轨道（最外侧）', 'Insert track (outermost)')}</DropdownMenuItem>
                                        <DropdownMenuItem disabled={doc.headers[side].tracks.length <= 1} onSelect={() => trackOp(side, 'remove')}>{L('删除最外侧轨道', 'Delete outermost track')}</DropdownMenuItem>
                                    </div>
                                ))}
                            </DropdownMenuGroup>
                        </DropdownMenuContent>
                    </DropdownMenu>
                    <div className="grow min-h-10"></div>
                    <Tooltip><TooltipTrigger asChild>
                        <Button variant="ghost" size="icon" onClick={() => core.zoomBy(1.2)}><ZoomIn />
                        </Button></TooltipTrigger>
                        <TooltipContent side="right">{L('放大', 'Zoom in')}</TooltipContent>
                    </Tooltip>
                    <Tooltip><TooltipTrigger asChild>
                        <Button variant="ghost" size="icon" onClick={() => core.fitView()}><Fullscreen />
                        </Button></TooltipTrigger>
                        <TooltipContent side="right">{L('适应窗口', 'Fit to window')}</TooltipContent>
                    </Tooltip>
                    <Popover open={zoomOpen} onOpenChange={setZoomOpen}>
                        <PopoverTrigger asChild>
                            <Button variant="ghost" size="icon">{zoomPct}%
                            </Button>
                        </PopoverTrigger>
                        <PopoverContent side="right">
                            <InputGroup>
                                <InputGroupInput className="text-right" placeholder="100" value={zoomText}
                                    onChange={e => setZoomText(e.target.value)}
                                    onBlur={() => { const n = parseInt(zoomText, 10); if (!Number.isNaN(n)) core.setZoom(Math.max(10, Math.min(300, n)) / 100); }}
                                    onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
                                <InputGroupAddon align="inline-end" className="has-[>button]:mr-0" style={{ marginRight: 0 }}>%</InputGroupAddon>
                            </InputGroup>
                        </PopoverContent>
                    </Popover>
                    <Tooltip><TooltipTrigger asChild>
                        <Button variant="ghost" size="icon" onClick={() => core.zoomBy(1 / 1.2)}><ZoomOut />
                        </Button></TooltipTrigger>
                        <TooltipContent side="right">{L('缩小', 'Zoom out')}</TooltipContent>
                    </Tooltip>
                </TooltipProvider>
            </aside>

            <div className="flex flex-1 flex-col min-w-0">
                <aside ref={asideRef} className="flex h-14 flex-row items-center gap-2 border-b px-3 overflow-x-auto scrollbar-hide shrink-0">
                    <TooltipProvider delayDuration={0}>
                        <Tooltip><TooltipTrigger asChild>
                            <Button variant="ghost" size="icon" disabled={!canUndo} onClick={() => core.undo()}><Undo />
                            </Button></TooltipTrigger>
                            <TooltipContent side="bottom">{L('撤销 (Ctrl+Z)', 'Undo (Ctrl+Z)')}</TooltipContent>
                        </Tooltip>
                        <Tooltip><TooltipTrigger asChild>
                            <Button variant="ghost" size="icon" disabled={!canRedo} onClick={() => core.redo()}><Redo />
                            </Button></TooltipTrigger>
                            <TooltipContent side="bottom">{L('重做 (Ctrl+Y)', 'Redo (Ctrl+Y)')}</TooltipContent>
                        </Tooltip>
                    </TooltipProvider>
                    <Separator orientation="vertical" className="mx-1 h-8" />
                    <div className="flex flex-col gap-1 text-xs text-muted-foreground shrink-0">
                        <span>{L('当前编辑：', 'Editing:')}</span>
                        <span>{scopeLabel}</span>
                    </div>
                    <span className="text-sm text-muted-foreground shrink-0">{L('字体', 'Font')}</span>
                    <Select value={cs.fontFamily || '__default__'} onOpenChange={o => { if (o) loadFonts(); }} onValueChange={v => applyFont(v === '__default__' ? '' : v)}>
                        <SelectTrigger className="w-36">
                            <SelectValue placeholder={L('默认字体', 'Default font')} />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectGroup>
                                <SelectItem value="__default__">{L('默认（Wanted Sans Std）', 'Default (Wanted Sans Std)')}</SelectItem>
                                {cs.fontFamily && !fonts.includes(cs.fontFamily) && <SelectItem value={cs.fontFamily}>{cs.fontFamily}</SelectItem>}
                                {fonts.map(f => <SelectItem key={f} value={f}>{f}</SelectItem>)}
                            </SelectGroup>
                        </SelectContent>
                    </Select>
                    <span className="text-sm text-muted-foreground shrink-0">{L('样式', 'Style')}</span>
                    <TooltipProvider delayDuration={0}>
                        {styleBtn(cs.bold, <LetterB />, L('加粗 (Ctrl+B)', 'Bold (Ctrl+B)'), () => applyRunPatch({ bold: !cs.bold }))}
                        {styleBtn(cs.italic, <Italic />, L('斜体 (Ctrl+I)', 'Italic (Ctrl+I)'), () => applyRunPatch({ italic: !cs.italic }))}
                        {styleBtn(cs.underline, <Underline />, L('下划线 (Ctrl+U)', 'Underline (Ctrl+U)'), () => applyRunPatch({ underline: !cs.underline }))}
                        {styleBtn(cs.strike, <Strikethrough />, L('删除线', 'Strikethrough'), () => applyRunPatch({ strike: !cs.strike }))}
                    </TooltipProvider>
                    <span className="text-sm text-muted-foreground shrink-0">{L('字号', 'Size')}</span>
                    <Input className="w-16 min-w-12" value={sizeText} inputMode="numeric"
                        onChange={e => setSizeText(e.target.value)}
                        onFocus={() => { sizeFocused.current = true; }}
                        onBlur={() => { sizeFocused.current = false; applySize(); }}
                        onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
                    <span className="text-sm text-muted-foreground shrink-0">{L('文本方向', 'Align')}</span>
                    <ToggleGroup type="single" value={cs.align} onValueChange={v => { if (v) applyAlign(v as 'left' | 'center' | 'right'); }}>
                        <ToggleGroupItem value="left"><TextAlignStart /></ToggleGroupItem>
                        <ToggleGroupItem value="center"><TextAlignCenter /></ToggleGroupItem>
                        <ToggleGroupItem value="right"><TextAlignEnd /></ToggleGroupItem>
                    </ToggleGroup>
                    <span className="text-sm text-muted-foreground shrink-0">{L('文本颜色', 'Text color')}</span>
                    {colorPicker(scope === 'range' ? `r:${edit?.ref.id}` : scope === 'cell' ? `c:${selIdList.join(',')}` : 'g', toHex(cs.color), v => applyRunPatch({ color: v }))}
                    <Separator orientation="vertical" className="mx-1 h-8" />
                    <span className="text-sm text-muted-foreground shrink-0">{L('画布样式', 'Canvas')}</span>
                    <Popover>
                        <TooltipProvider delayDuration={0}><Tooltip><TooltipTrigger asChild>
                            <PopoverTrigger asChild>
                                <Button variant="ghost" size="icon"><SquareDashed /></Button>
                            </PopoverTrigger>
                        </TooltipTrigger>
                        <TooltipContent side="bottom">{L('分割线', 'Dividers')}</TooltipContent>
                        </Tooltip></TooltipProvider>
                        <PopoverContent>
                            <FieldSet><FieldGroup>
                                <Field orientation="horizontal">
                                    <FieldLabel>{L('启用单元格间分隔线', 'Cell corner ticks')}</FieldLabel>
                                    <Switch checked={doc.style.tickEnabled} onCheckedChange={v => core.transact('tickEnabled', d => { d.style.tickEnabled = v; })} />
                                </Field>
                                <Field>
                                    <FieldLabel>{L('分割线长度', 'Tick length')}：{doc.style.tick}</FieldLabel>
                                    <Slider value={[doc.style.tick]} min={2} max={40} step={1} onValueChange={v => core.transact('tick', d => { d.style.tick = v[0]!; })} />
                                </Field>
                                <Field>
                                    <FieldLabel>{L('分割线宽度', 'Line width')}：{doc.style.lineWidth.toFixed(1)}</FieldLabel>
                                    <Slider value={[doc.style.lineWidth]} min={0.5} max={4} step={0.1} onValueChange={v => core.transact('lineWidth', d => { d.style.lineWidth = v[0]!; })} />
                                </Field>
                                <Field orientation="horizontal">
                                    <FieldLabel>{L('分隔线颜色', 'Line color')}</FieldLabel>
                                    {colorPicker('lc', toHex(doc.style.lineColor), v => core.transact('lineColor', d => { d.style.lineColor = v; }))}
                                </Field>
                            </FieldGroup></FieldSet>
                        </PopoverContent>
                    </Popover>
                    <Popover>
                        <TooltipProvider delayDuration={0}><Tooltip><TooltipTrigger asChild>
                            <PopoverTrigger asChild>
                                <Button variant="ghost" size="icon"><PanelTop /></Button>
                            </PopoverTrigger>
                        </TooltipTrigger>
                        <TooltipContent side="bottom">{L('表头', 'Headers')}</TooltipContent>
                        </Tooltip></TooltipProvider>
                        <PopoverContent className="w-72">
                            <FieldSet><FieldGroup className="gap-3">
                                {SIDES.map(side => (
                                    <Field key={side} orientation="horizontal">
                                        <FieldLabel className="w-20 shrink-0">{sideLabel(side)}{L('表头', ' header')}</FieldLabel>
                                        <Switch checked={doc.headers[side].enabled}
                                            onCheckedChange={v => core.transact('header', d => setHeaderEnabled(d, side, v))} />
                                        <div className="flex items-center gap-1 ml-auto">
                                            <Button variant="ghost" size="icon" className="h-6 w-6" disabled={doc.headers[side].tracks.length <= 1}
                                                onClick={() => trackOp(side, 'remove')}><Minus /></Button>
                                            <span className="text-xs w-14 text-center">{doc.headers[side].tracks.length} {L('轨道', 'track(s)')}</span>
                                            <Button variant="ghost" size="icon" className="h-6 w-6" disabled={doc.headers[side].tracks.length >= 6}
                                                onClick={() => trackOp(side, 'add')}><Plus /></Button>
                                        </div>
                                    </Field>
                                ))}
                                <Field>
                                    <FieldLabel>{L('轨道厚度（表头宽度）', 'Track thickness')}：{doc.style.headerBreadth}</FieldLabel>
                                    <Slider value={[doc.style.headerBreadth]} min={22} max={64} step={1} onValueChange={v => core.transact('headerBreadth', d => { d.style.headerBreadth = v[0]!; })} />
                                </Field>
                                <Field>
                                    <FieldLabel>{L('单元格内边距', 'Cell padding')}：{doc.style.cellPadding}</FieldLabel>
                                    <Slider value={[doc.style.cellPadding]} min={2} max={20} step={1} onValueChange={v => core.transact('cellPadding', d => { d.style.cellPadding = v[0]!; })} />
                                </Field>
                                <Field>
                                    <FieldLabel>{L('表头分隔间隙', 'Header gap')}：{doc.style.gap}</FieldLabel>
                                    <Slider value={[doc.style.gap]} min={0} max={24} step={1} onValueChange={v => core.transact('gap', d => { d.style.gap = v[0]!; })} />
                                </Field>
                                <div className="space-y-2">
                                    <div className="text-sm font-medium">{L('角落扩展（左右表头向上下延伸）', 'Corner extensions')}</div>
                                    {(['left', 'right'] as const).map(side => (
                                        <div key={side} className="flex items-center gap-3">
                                            <Label className="w-16 shrink-0">{sideLabel(side)}</Label>
                                            {(['top', 'bottom'] as const).map(v => {
                                                const perpOn = doc.headers[v].enabled && doc.headers[side].enabled;
                                                return (
                                                    <div key={v} className="flex items-center gap-1">
                                                        <Switch checked={cornerAny(side, v)} disabled={!perpOn}
                                                            onCheckedChange={on => toggleExt(side, v, on)} />
                                                        <Label className="text-xs">{v === 'top' ? L('上', 'Top') : L('下', 'Bottom')}</Label>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    ))}
                                    <div className="text-sm font-medium">{L('角落扩展（上下表头向左右延伸）', 'Corner extensions (top/bottom extend sideways)')}</div>
                                    {(['top', 'bottom'] as const).map(side => (
                                        <div key={side} className="flex items-center gap-3">
                                            <Label className="w-16 shrink-0">{sideLabel(side)}</Label>
                                            {(['left', 'right'] as const).map(v => {
                                                const perpOn = doc.headers[v].enabled && doc.headers[side].enabled;
                                                return (
                                                    <div key={v} className="flex items-center gap-1">
                                                        <Switch checked={cornerAny(side, v)} disabled={!perpOn}
                                                            onCheckedChange={on => toggleExt(side, v, on)} />
                                                        <Label className="text-xs">{v === 'left' ? L('左', 'Left') : L('右', 'Right')}</Label>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    ))}
                                    <p className="text-xs text-muted-foreground">{L('每个角只能由一个方向的表头扩展占用（扩展的是该表头格子本身）；后开启的来源会顶替先开启的。扩展仅在对应方向表头启用时可用，关闭任一相关表头会自动清除。', 'Each corner can be claimed by only one direction (the extension is that header cell itself); turning on a source evicts the other. Extensions need both headers enabled; disabling either clears them.')}</p>
                                </div>
                            </FieldGroup></FieldSet>
                        </PopoverContent>
                    </Popover>
                    <span className="text-sm text-muted-foreground shrink-0">{L('背景颜色', 'Background')}</span>
                    {colorPicker('bg', toHex(doc.style.bg, '#f7f3ea'), v => core.transact('bg', d => { d.style.bg = v; }))}
                    <span className="text-sm text-muted-foreground shrink-0">{L('渲染模式', 'Render mode')}</span>
                    <ToggleGroup type="single" value={renderMode} onValueChange={v => { if (v === 'canvas' || v === 'svg') setRenderMode(v); }}>
                        <ToggleGroupItem value="canvas">Canvas</ToggleGroupItem>
                        <ToggleGroupItem value="svg">SVG</ToggleGroupItem>
                    </ToggleGroup>
                    <Separator orientation="vertical" className="mx-1 h-8" />
                    <Button variant="secondary" onClick={() => setAiOpen(true)}><BotMessageSquare data-icon="inline-start" />AI</Button>
                </aside>

                <main ref={mainRef} className="relative flex-1 overflow-hidden" onContextMenu={onContextMenu}>
                    {renderMode === 'canvas' ? (
                        <div ref={hostRef} className="absolute inset-0" />
                    ) : (
                        <div className="absolute inset-0 overflow-auto">
                            <div style={{ width: `${zoomPct}%` }} dangerouslySetInnerHTML={{ __html: svgHtml }} />
                        </div>
                    )}
                    <div className="absolute left-2 bottom-2 z-10 pointer-events-none flex items-center gap-2 rounded-md border bg-background/85 px-2 py-1 text-xs text-muted-foreground">
                        <span>{doc.rows}×{doc.cols}</span>
                        <span>{scopeLabel}</span>
                        {hover && <span>{describeRef(hover, doc)}</span>}
                        {sel && <span>{L('选中', 'Selected')} {selIdList.length} {L('格', 'cell(s)')}</span>}
                        <span>{mode === 'render' ? L('查看', 'View') : mode === 'editable' ? L('编辑', 'Edit') : L('选择', 'Select')}</span>
                        <span className={saveState === 'failed' ? 'text-destructive' : undefined}>{saveState === 'saving' ? L('保存中…', 'Saving…') : saveState === 'failed' ? L('保存失败', 'Save failed') : L('已保存', 'Saved')}</span>
                        {errorMsg && <span className="text-destructive max-w-72 truncate" title={errorMsg}>{errorMsg}</span>}
                    </div>
                    {ctx && (
                        <div data-ctx className="absolute z-20 min-w-40 rounded-md border bg-popover p-1 shadow-md text-sm"
                            style={{ left: Math.min(ctx.x, (mainRef.current?.clientWidth ?? 400) - 170), top: Math.min(ctx.y, (mainRef.current?.clientHeight ?? 300) - 260) }}>
                            <CtxItem label={L('编辑文本', 'Edit text')} disabled={!ctx.ref || mode === 'render' || mode === 'reactive' || svgMode} onClick={() => { if (ctx.ref) core.beginEdit(ctx.ref); setCtx(null); }} />
                            <CtxItem label={L('合并单元格', 'Merge')} disabled={!canMerge || svgMode} onClick={() => { core.mergeSelection(); setCtx(null); }} />
                            <CtxItem label={L('分离单元格', 'Split')} disabled={!canSplit || svgMode} onClick={() => { core.splitSelection(); setCtx(null); }} />
                            <CtxItem label={L('孤立此格 (Alt+点击)', 'Isolate (Alt+click)')} disabled={!ctx.ref || ctx.ref.zone !== 'body' || mode === 'render' || mode === 'reactive' || svgMode} onClick={() => { if (ctx.ref) core.isolateAt(ctx.ref.r, ctx.ref.c); setCtx(null); }} />
                            <Separator className="my-1" />
                            {ctxZone === 'top' || ctxZone === 'bottom' ? (<>
                                <CtxItem label={L('插入轨道（最外侧）', 'Insert track (outermost)')} disabled={!ctx.ref || svgMode || doc.headers[ctxZone].tracks.length >= 6} onClick={() => { trackOp(ctxZone, 'add'); setCtx(null); }} />
                            </>) : (
                                <CtxItem label={ctxZone === 'corner' ? `${L('插入', 'Insert')}${sideLabel(ctxCornerRow)}${L('轨道（最外侧）', ' track (outermost)')}` : L('在上方插入行', 'Insert row above')} disabled={svgMode || (ctxZone === 'corner' && doc.headers[ctxCornerRow].tracks.length >= 6)} onClick={() => { const r = ctx.ref; if (r?.zone === 'corner') trackOp(ctxCornerRow, 'add'); else core.insertRowAt(!r ? doc.rows : r.zone === 'bottom' ? doc.rows - 1 : r.zone === 'top' ? 0 : Math.min(r.r, doc.rows)); setCtx(null); }} />
                            )}
                            {ctxZone === 'left' || ctxZone === 'right' ? (<>
                                <CtxItem label={L('插入轨道（最外侧）', 'Insert track (outermost)')} disabled={!ctx.ref || svgMode || doc.headers[ctxZone].tracks.length >= 6} onClick={() => { trackOp(ctxZone, 'add'); setCtx(null); }} />
                            </>) : (
                                <CtxItem label={ctxZone === 'corner' ? `${L('插入', 'Insert')}${sideLabel(ctxCornerCol)}${L('轨道（最外侧）', ' track (outermost)')}` : L('在左侧插入列', 'Insert column left')} disabled={svgMode || (ctxZone === 'corner' && doc.headers[ctxCornerCol].tracks.length >= 6)} onClick={() => { const r = ctx.ref; if (r?.zone === 'corner') trackOp(ctxCornerCol, 'add'); else core.insertColAt(!r ? doc.cols : r.zone === 'right' ? doc.cols - 1 : r.zone === 'left' ? 0 : Math.min(r.c, doc.cols)); setCtx(null); }} />
                            )}
                            {ctxZone === 'top' || ctxZone === 'bottom' ? (
                                <CtxItem label={L('删除最外侧轨道', 'Remove outermost track')} disabled={!ctx.ref || svgMode || doc.headers[ctxZone].tracks.length <= 1} onClick={() => { trackOp(ctxZone, 'remove'); setCtx(null); }} />
                            ) : (
                                <CtxItem label={ctxZone === 'corner' ? `${L('删除最外侧', 'Remove outermost ')}${sideLabel(ctxCornerRow)}${L('轨道', ' track')}` : L('删除选中行', 'Delete row')} disabled={svgMode || (ctxZone === 'corner' ? doc.headers[ctxCornerRow].tracks.length <= 1 : doc.rows <= 1 || !ctx.ref)} onClick={() => { if (ctx.ref?.zone === 'corner') trackOp(ctxCornerRow, 'remove'); else if (ctx.ref) core.deleteRowAt(ctx.ref.zone === 'top' ? 0 : ctx.ref.zone === 'bottom' ? doc.rows - 1 : Math.min(ctx.ref.r, doc.rows - 1)); setCtx(null); }} />
                            )}
                            {ctxZone === 'left' || ctxZone === 'right' ? (
                                <CtxItem label={L('删除最外侧轨道', 'Remove outermost track')} disabled={!ctx.ref || svgMode || doc.headers[ctxZone].tracks.length <= 1} onClick={() => { trackOp(ctxZone, 'remove'); setCtx(null); }} />
                            ) : (
                                <CtxItem label={ctxZone === 'corner' ? `${L('删除最外侧', 'Remove outermost ')}${sideLabel(ctxCornerCol)}${L('轨道', ' track')}` : L('删除选中列', 'Delete column')} disabled={svgMode || (ctxZone === 'corner' ? doc.headers[ctxCornerCol].tracks.length <= 1 : doc.cols <= 1 || !ctx.ref)} onClick={() => { if (ctx.ref?.zone === 'corner') trackOp(ctxCornerCol, 'remove'); else if (ctx.ref) core.deleteColAt(ctx.ref.zone === 'left' ? 0 : ctx.ref.zone === 'right' ? doc.cols - 1 : Math.min(ctx.ref.c, doc.cols - 1)); setCtx(null); }} />
                            )}
                            <Separator className="my-1" />
                            <CtxItem label={L('清空内容', 'Clear content')} disabled={!ctx.ref?.id} onClick={() => { if (ctx.ref?.id) core.clearCells([ctx.ref.id]); setCtx(null); }} />
                        </div>
                    )}
                    {popup && edit?.ref.id && popupStyle && (
                        <div style={popupStyle} className="absolute z-30 w-72 rounded-md border bg-popover text-popover-foreground shadow-lg"
                            onPointerDown={e => e.stopPropagation()}
                            onKeyDown={e => {
                                const tgt = e.target as HTMLElement;
                                if (tgt.tagName === 'INPUT' || tgt.tagName === 'TEXTAREA') return; // Escape inside toolbar inputs must not cancel the whole edit
                                if (e.key === 'Escape') { e.preventDefault(); cancelPopup(); }
                            }}>
                            <div className="flex items-center gap-0.5 border-b px-1.5 py-1">
                                <Button type="button" variant="ghost" size="icon" className="h-7 w-7" onMouseDown={e => { e.preventDefault(); popupExec('bold'); }}><LetterB /></Button>
                                <Button type="button" variant="ghost" size="icon" className="h-7 w-7" onMouseDown={e => { e.preventDefault(); popupExec('italic'); }}><Italic /></Button>
                                <Button type="button" variant="ghost" size="icon" className="h-7 w-7" onMouseDown={e => { e.preventDefault(); popupExec('underline'); }}><Underline /></Button>
                                <Button type="button" variant="ghost" size="icon" className="h-7 w-7" onMouseDown={e => { e.preventDefault(); popupExec('strikeThrough'); }}><Strikethrough /></Button>
                                <input type="color" aria-label={L('文字颜色', 'Text color')} className="h-6 w-7 cursor-pointer rounded border bg-transparent"
                                    onInput={e => popupExec('foreColor', (e.target as HTMLInputElement).value)} />
                                <Input type="number" aria-label={L('字号', 'Font size')} className="ml-auto h-7 w-14 px-1 text-xs" defaultValue={String(cs.size)}
                                    onBlur={e => { const n = parseInt(e.target.value, 10); if (Number.isFinite(n)) popupWrapFontSize(Math.max(6, Math.min(96, n))); }}
                                    onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
                            </div>
                            <div ref={popupDivRef} contentEditable suppressContentEditableWarning
                                className="max-h-40 overflow-y-auto px-2 py-1.5 text-sm outline-none"
                                style={{ minHeight: 56 }}
                                onInput={() => { popupDirtyRef.current = true; }}
                                onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); cancelPopup(); } }} />
                            <div className="flex items-center justify-end gap-2 border-t p-2">
                                <Button type="button" variant="ghost" size="sm" onClick={cancelPopup}><X data-icon="inline-start" />{L('取消', 'Cancel')}</Button>
                                <Button type="button" size="sm" onClick={confirmPopup}><Check data-icon="inline-start" />{L('确认', 'Confirm')}</Button>
                            </div>
                        </div>
                    )}
                </main>
            </div>

            <input ref={fileRef} type="file" accept=".json,application/json" className="hidden"
                onChange={e => { const f = e.target.files?.[0]; if (f) onFileOpen(f); e.target.value = ''; }} />

            <Dialog open={pasteOpen} onOpenChange={setPasteOpen}>
                <DialogContent className="max-h-[90vh] overflow-y-auto">
                    <DialogHeader><DialogTitle>{L('粘贴JSON', 'Paste JSON')}</DialogTitle></DialogHeader>
                    <Textarea value={pasteText} onChange={e => setPasteText(e.target.value)} rows={10} className="max-h-[50vh]"
                        placeholder={L('粘贴 Taple2 文档 JSON…', 'Paste a Taple2 document JSON…')} />
                    {pasteParsed.error && <p className="text-sm text-destructive">{pasteParsed.error}</p>}
                    <DialogFooter>
                        <Button disabled={!pasteParsed.doc} onClick={() => { if (pasteParsed.doc) { core.setDoc(pasteParsed.doc, 'paste-json'); setPasteOpen(false); } }}>{L('应用', 'Apply')}</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <Dialog open={aboutOpen} onOpenChange={setAboutOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle className="flex flex-row justify-center items-center gap-2"><SheetIcon /><span className="text-2xl">Taple2</span></DialogTitle>
                        <DialogDescription>{L('一个简单的表格，但是可以自由合并单元格', 'A simple table, but cells merge freely')}</DialogDescription>
                    </DialogHeader>
                    <div className="flex flex-row gap-2 justify-center">
                        <TooltipProvider delayDuration={0}>
                            <Tooltip><TooltipTrigger asChild>
                                <Button variant="outline" size="icon" onClick={() => { window.open('https://github.com/for-the-zero/Taple'); }}><CodeXml />
                                </Button></TooltipTrigger>
                                <TooltipContent side="bottom">{L('GitHub', 'GitHub')}</TooltipContent>
                            </Tooltip>
                            <Tooltip><TooltipTrigger asChild>
                                <Button variant="outline" size="icon" onClick={() => { window.open('https://ftz.is-a.dev'); }}><House />
                            </Button></TooltipTrigger>
                                <TooltipContent side="bottom">{L('作者的个人主页', "Author's homepage")}</TooltipContent>
                            </Tooltip>
                        </TooltipProvider>
                    </div>
                </DialogContent>
            </Dialog>

            <Sheet open={aiOpen} onOpenChange={setAiOpen}>
                <SheetContent side="right" className="flex flex-col w-[420px] max-w-[92vw] overflow-hidden min-w-0">
                    <SheetHeader className="flex flex-row flex-nowrap items-center gap-2 px-4 pt-4 pr-16">
                        <SheetTitle className="mr-auto shrink-0">{L('AI 助手', 'AI assistant')}</SheetTitle>
{/* clear-chat lives beside the chat input now (see input row below) */}
                    </SheetHeader>
                    <Tabs value={aiTab} onValueChange={setAiTab} className="flex min-h-0 flex-1 flex-col px-4 pb-4 w-full min-w-0">
                        <TabsList>
                            <TabsTrigger value="chat">{L('AI模式', 'Chat')}</TabsTrigger>
                            <TabsTrigger value="settings">{L('设置', 'Settings')}</TabsTrigger>
                        </TabsList>
                        <TabsContent value="chat" className="flex min-h-0 flex-1 flex-col w-full min-w-0">
                            <ScrollArea className="min-h-0 flex-1 w-full min-w-0 [&_[data-radix-scroll-area-viewport]>div]:!block">
                            <div className="space-y-4 py-2 pr-2 min-w-0">
                                {msgs.length === 0 && (
                                    <p className="text-sm text-muted-foreground text-center">
                                        {L('告诉我你想怎么改表，例如：「把第一行前两格合并，并把正文第一格改成标题」。AI 会先读取表格，再生成预览卡，确认后才会应用。',
                                            'Tell me how to change the table, e.g. "merge the first two cells of row 1 and retitle the first body cell". The AI reads the table first and stages a preview card; nothing applies until you confirm.')}
                                    </p>
                                )}
                                {msgs.map(m => (
                                    <div key={m.id} className={m.role === 'user' ? 'flex justify-end' : 'flex justify-start'}>
                                        <div className={`${m.role === 'user' ? 'bg-primary text-primary-foreground' : 'bg-muted'} rounded-lg px-3 py-2 text-sm max-w-[92%] w-full min-w-0 [overflow-wrap:anywhere]`}>
                                            {m.parts.map((part, pi) => part.k === 'text'
                                                ? (part.text && <div key={pi} className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{part.text}</div>)
                                                : part.k === 'tool'
                                                    ? (
                                                        <div key={part.id} className="my-1.5 flex items-center gap-2 rounded-md border bg-background/60 px-2 py-1 text-foreground">
                                                            {part.status === 'run'
                                                                ? <LoaderCircle className="h-3.5 w-3.5 shrink-0 animate-spin" />
                                                                : part.status === 'done'
                                                                    ? <CircleCheck className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                                                                    : <CircleX className="h-3.5 w-3.5 shrink-0 text-destructive" />}
                                                            <span className="shrink-0 font-mono text-xs">{part.name}</span>
                                                            {part.info && <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground" title={part.info}>{part.info}</span>}
                                                        </div>
                                                    )
                                                    : (() => { const p = part.preview; return (
                                                <div key={p.id} className="mt-3 overflow-hidden rounded-md border bg-background text-foreground">
                                                    <div className="max-h-48 overflow-hidden [&_svg]:h-auto [&_svg]:w-full" dangerouslySetInnerHTML={{ __html: renderSvgString(computeLayout(p.doc)) }} />
                                                    <div className="flex items-center gap-2 px-2 py-1.5">
                                                        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground" title={p.note}>{p.note}</span>
                                                        {p.status === 'pending' && (<>
                                                            <Button size="sm" onClick={() => applyPreview(m.id, p.id)}>{L('应用', 'Apply')}</Button>
                                                            <Button size="sm" variant="ghost" onClick={() => discardPreview(m.id, p.id)}>{L('丢弃', 'Discard')}</Button>
                                                        </>)}
                                                        {p.status === 'applied' && (<>
                                                            <span className="text-xs text-emerald-600 dark:text-emerald-400">{L('已应用', 'Applied')}</span>
                                                            <Button size="sm" variant="outline" disabled={!p.appliedJson || JSON.stringify(doc) !== p.appliedJson} title={L('文档已有后续修改，只能回滚最后一次操作', 'Doc changed since apply; only the last op can be undone')} onClick={() => rollbackPreview(m.id, p.id)}>{L('回滚', 'Undo')}</Button>
                                                        </>)}
                                                        {p.status === 'discarded' && <span className="text-xs text-muted-foreground">{L('已丢弃', 'Discarded')}</span>}
                                                        {p.status === 'rolledback' && <span className="text-xs text-muted-foreground">{L('已回滚', 'Rolled back')}</span>}
                                                    </div>
                                                </div>
                                            ); })())}
                                        </div>
                                    </div>
                                ))}
                            </div>
                            </ScrollArea>
                            <div className="flex items-center gap-2 border-t pt-3">
                                <TooltipProvider delayDuration={0}><Tooltip><TooltipTrigger asChild><Button size="icon" variant="ghost" onClick={() => { abortRef.current?.abort(); setMsgs([]); }} disabled={msgs.length === 0 && !aiBusy}><Trash2 className="h-4 w-4" /></Button></TooltipTrigger><TooltipContent side="top">{L('清空对话', 'Clear chat')}</TooltipContent></Tooltip></TooltipProvider>
                                <Input value={chatInput} placeholder={L('描述你想做的修改…', 'Describe the change…')}
                                    onChange={e => setChatInput(e.target.value)}
                                    onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void sendChat(); } }} />
                                {aiBusy ? (
                                    <Button variant="destructive" onClick={() => abortRef.current?.abort()}>{L('停止', 'Stop')}</Button>
                                ) : (
                                    <Button disabled={!chatInput.trim()} onClick={() => void sendChat()}>{L('发送', 'Send')}</Button>
                                )}
                            </div>
                        </TabsContent>
                        <TabsContent value="settings" className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden w-full min-w-0">
                            <FieldSet className="min-w-0 w-full [min-inline-size:0]"><FieldGroup className="gap-2 min-w-0 [&>*]:min-w-0">
                                <Accordion type="multiple"><AccordionItem value="nope">
                                    <AccordionTrigger>CORS Proxy</AccordionTrigger>
                                    <AccordionContent className="min-w-0">
                                        <RadioGroup className="min-w-0 w-full" value={aiDraft.proxy} onValueChange={v => setAiDraft({ ...aiDraft, proxy: v as AiConfig['proxy'] })}>
                                            <div className="flex items-center gap-3">
                                                <RadioGroupItem value="none" />
                                                <Label>{L('不需要', 'Direct')}</Label>
                                            </div>
                                            <div className="flex items-center gap-3">
                                                <RadioGroupItem value="authors" />
                                                <Label>{L('使用作者的实例', "Author's instance")}</Label>
                                            </div>
                                            <div className="flex items-center gap-3">
                                                <RadioGroupItem value="proxyscotch" />
                                                <Label>{L('使用Hoppscotch的Proxyscotch（实验性）', 'Hoppscotch Proxyscotch (experimental)')}</Label>
                                            </div>
                                            <div className="flex flex-col gap-1.5">
                                                <div className="flex items-center gap-3">
                                                    <RadioGroupItem value="custom" />
                                                    <Label>{L('自定义前缀', 'Custom prefix')}</Label>
                                                </div>
                                                <Input className="w-full min-w-0" placeholder="https://cors.forthezero.dpdns.org/?{full_url}" value={aiDraft.proxyUrl}
                                                    onChange={e => setAiDraft({ ...aiDraft, proxyUrl: e.target.value })} />
                                            </div>
                                        </RadioGroup>
                                        <p className="mt-2 text-xs text-muted-foreground [overflow-wrap:anywhere]">
                                            {aiDraft.proxy === 'authors' && 'https://cors.forthezero.dpdns.org/?{full_url}'}
                                            {aiDraft.proxy === 'custom' && L('支持 {url} 占位符；以 ? 或 / 结尾时直接拼接完整 URL，否则自动补 ?。', 'Supports the {url} placeholder; appends the full URL after a trailing ? or /, otherwise adds ?.')}
                                            {aiDraft.proxy === 'proxyscotch' && L('经 https://proxy.hoppscotch.io/ 转发 POST，响应格式可能与 AI SDK 不完全兼容，失败时请换其它代理。', 'Forwards via POST to https://proxy.hoppscotch.io/; the response shape may not fully match the AI SDK — switch proxies if it fails.')}
                                        </p>
                                    </AccordionContent>
                                </AccordionItem></Accordion>
                                <Field className="w-full min-w-0">
                                    <FieldLabel>BaseURL</FieldLabel>
                                    <Input className="w-full min-w-0" placeholder="http://localhost:5000/v1" value={aiDraft.baseURL}
                                        onChange={e => setAiDraft({ ...aiDraft, baseURL: e.target.value })} />
                                    {draftUrlError && <p className="text-xs text-destructive">{draftUrlError}</p>}
                                </Field>
                                <Field className="w-full min-w-0">
                                    <FieldLabel>Key</FieldLabel>
                                    <InputGroup className="w-full min-w-0">
                                        <InputGroupInput type={keyVisible ? 'text' : 'password'} placeholder="sk-xxx" value={aiDraft.apiKey}
                                            onChange={e => setAiDraft({ ...aiDraft, apiKey: e.target.value })} />
                                        {/* mr-0: the addon variant's -0.45rem overlap makes flex border-boxes exceed the group width (scrollbar artifact) */}
                                        <InputGroupAddon align="inline-end" className="has-[>button]:mr-0" style={{ marginRight: 0 }}>
                                            <Button type="button" variant="ghost" size="icon" className="h-7 w-7 shrink-0" aria-label={keyVisible ? 'hide key' : 'show key'} onClick={() => setKeyVisible(v => !v)}>
                                                {keyVisible ? <Eye /> : <EyeOff />}
                                            </Button>
                                        </InputGroupAddon>
                                    </InputGroup>
                                </Field>
                                <Field className="w-full min-w-0">
                                    <FieldLabel>{L('模型', 'Model')}</FieldLabel>
                                    <Input className="w-full min-w-0" placeholder="deepseek-v4.1-flash-1017" value={aiDraft.model}
                                        onChange={e => setAiDraft({ ...aiDraft, model: e.target.value })} />
                                </Field>
                                {cfgError && <p className="text-sm text-destructive">{cfgError}</p>}
                                {cfgSavedHint && <p className="text-sm text-emerald-600 dark:text-emerald-400">{L('已保存到本地配置', 'Saved to local config')}</p>}
                                <Button className="mt-4" onClick={saveAiCfg}>{L('保存', 'Save')}</Button>
                            </FieldGroup></FieldSet>
                        </TabsContent>
                    </Tabs>
                </SheetContent>
            </Sheet>

        </div>
    );
}

function CtxItem({ label, onClick, disabled }: { label: string; onClick: () => void; disabled?: boolean }) {
    return (
        <button type="button" disabled={disabled} onClick={onClick}
            className="block w-full rounded px-2 py-1.5 text-left hover:bg-accent disabled:pointer-events-none disabled:opacity-40">
            {label}
        </button>
    );
}

export default App;
