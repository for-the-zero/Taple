import {
  useState,
  useEffect,
  useRef,
  useCallback,
  type ReactNode,
} from "react";
import {
  Menu,
  Hand,
  MousePointer2,
  PenLine,
  Combine,
  SquareSplitHorizontal,
  Grid2x2Plus,
  Grid2x2X,
  Maximize,
  ZoomIn,
  ZoomOut,
  Undo2,
  Redo2,
  Bold,
  Italic,
  Underline,
  Strikethrough,
  AlignLeft,
  AlignCenter,
  AlignRight,
  SquareDashed,
  Sparkles,
  ArrowUpRight,
  Check,
  X,
  Download,
  Upload,
  Copy,
  Clipboard,
  RotateCcw,
  HelpCircle,
  Globe,
  Plus,
  Minus,
  Image,
  Code,
  MousePointerClick,
} from "lucide-react";
import {
  TableRenderer,
  clone,
  validateDocument,
  demoDocument,
  createTable,
  mergeCells,
  splitCells,
  changeAxis,
  styleRange,
  ownerGrid,
  replaceRichText,
  exportPNG,
  toSVG,
  canvasMeasure,
  buildScene,
  type TableDocument,
  type TextStyle,
  type Spot,
  type RenderMode,
} from "../packages/core/src/index";
import { loadConfig, loadDocument, download, type Config } from "./web/storage";
import { AIChat } from "./web/AIChat";
const initial = loadDocument();
type Tool = "select" | "hand" | "edit";
type Dialog = "json" | "about" | "help" | "axis" | null;
function IconButton({
  title,
  children,
  active = false,
  disabled = false,
  onClick,
  className = "",
}: {
  title: string;
  children: ReactNode;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-label={title}
      title={title}
      aria-pressed={active}
      disabled={disabled}
      className={`icon-btn ${active ? "active" : ""} ${className}`}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
function Color({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <label title={label} className="color-input">
      <input
        type="color"
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      <span style={{ background: value }} />
    </label>
  );
}
function NumberField({
  value,
  min,
  max,
  label,
  className = "",
  onValue,
}: {
  value: number;
  min: number;
  max: number;
  label: string;
  className?: string;
  onValue: (n: number) => void;
}) {
  const [draft, setDraft] = useState(String(value)),
    focused = useRef(false);
  const valid = draft !== "" && Number(draft) >= min && Number(draft) <= max;
  useEffect(() => {
    if (!focused.current) setDraft(String(value));
  }, [value]);
  return (
    <input
      className={className}
      aria-label={label}
      aria-invalid={!valid}
      type="number"
      min={min}
      max={max}
      value={draft}
      onFocus={() => {
        focused.current = true;
      }}
      onChange={(e) => {
        const text = e.target.value;
        setDraft(text);
        const n = Number(text);
        if (text && Number.isFinite(n) && n >= min && n <= max) onValue(n);
      }}
      onBlur={() => {
        focused.current = false;
        if (!valid) setDraft(String(value));
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") {
          setDraft(String(value));
          e.currentTarget.blur();
        }
      }}
    />
  );
}
function Modal({
  title,
  children,
  onClose,
  wide = false,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  wide?: boolean;
}) {
  const modalRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const node = modalRef.current;
    const first =
      node?.querySelector<HTMLElement>("textarea, input, select") ||
      node?.querySelector<HTMLElement>("button");
    first?.focus();
    return () => previous?.focus({ preventScroll: true });
  }, []);
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section
        ref={modalRef}
        onKeyDown={(event) => {
          if (event.key !== "Tab") return;
          const focusable = [
            ...(modalRef.current?.querySelectorAll<HTMLElement>(
              "button:not(:disabled), input, textarea, select, a[href]",
            ) || []),
          ];
          const first = focusable[0],
            last = focusable.at(-1);
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last?.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first?.focus();
          }
        }}
        className={`modal ${wide ? "wide" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <header>
          <h2>{title}</h2>
          <IconButton title="关闭" onClick={onClose}>
            <X size={18} />
          </IconButton>
        </header>
        {children}
      </section>
    </div>
  );
}
export default function App() {
  const [history, setHistory] = useState<{
      past: TableDocument[];
      present: TableDocument;
      future: TableDocument[];
    }>({ past: [], present: initial.document, future: [] }),
    [config, setConfig] = useState<Config>(loadConfig),
    [selection, setSelection] = useState<string[]>([]),
    [tool, setTool] = useState<Tool>("select"),
    [menu, setMenu] = useState(false),
    [dialog, setDialog] = useState<Dialog>(null),
    [ai, setAI] = useState(false),
    [dividerPopover, setDividerPopover] = useState(false),
    [editing, setEditing] = useState<string | null>(null),
    [range, setRange] = useState<{ start: number; end: number } | null>(null),
    [json, setJson] = useState(""),
    [jsonError, setJsonError] = useState(""),
    [message, setMessage] = useState(initial.warning),
    [saveState, setSaveState] = useState("本地已保存"),
    [revision, setRevision] = useState(0),
    [pan, setPan] = useState({ x: 0, y: 0 }),
    [axisAction, setAxisAction] = useState<"insert" | "delete">("insert"),
    [fonts, setFonts] = useState([
      "Wanted Sans Std",
      "Noto Sans SC",
      "serif",
      "monospace",
    ]);
  const d = history.present,
    en = config.language === "en",
    t = (zh: string, english: string) => (en ? english : zh);
  const host = useRef<HTMLDivElement>(null),
    stage = useRef<HTMLDivElement>(null),
    renderer = useRef<TableRenderer | null>(null),
    fileInput = useRef<HTMLInputElement>(null),
    cursor = useRef<Spot | null>(null),
    anchor = useRef<Spot | null>(null),
    additive = useRef(false),
    dragBase = useRef<string[]>([]),
    dragStart = useRef<{ x: number; y: number } | null>(null),
    state = useRef({ d, selection, tool, config }),
    editor = useRef<HTMLTextAreaElement>(null),
    touches = useRef(new Map<number, { x: number; y: number }>()),
    pinch = useRef<{ distance: number; zoom: number } | null>(null);
  state.current = { d, selection, tool, config };
  const notify = useCallback((s: string) => setMessage(s), []);
  const commit = useCallback(
    (input: TableDocument) => {
      try {
        const next = validateDocument(input);
        setHistory((h) =>
          JSON.stringify(h.present) === JSON.stringify(next)
            ? h
            : {
                past: [...h.past, h.present].slice(-80),
                present: next,
                future: [],
              },
        );
        setRevision((r) => r + 1);
      } catch (e) {
        notify(e instanceof Error ? e.message : String(e));
      }
    },
    [notify],
  );
  const undo = useCallback(() => {
    setHistory((h) =>
      h.past.length
        ? {
            past: h.past.slice(0, -1),
            present: h.past.at(-1)!,
            future: [h.present, ...h.future],
          }
        : h,
    );
    setRevision((r) => r + 1);
    setEditing(null);
    setRange(null);
  }, []);
  const redo = useCallback(() => {
    setHistory((h) =>
      h.future.length
        ? {
            past: [...h.past, h.present],
            present: h.future[0],
            future: h.future.slice(1),
          }
        : h,
    );
    setRevision((r) => r + 1);
    setEditing(null);
    setRange(null);
  }, []);
  const zoom = (value: number) =>
    setConfig((c) => ({
      ...c,
      zoom: Math.max(0.25, Math.min(2.5, Math.round(value * 100) / 100)),
    }));
  useEffect(() => {
    if (!revision) return;
    setSaveState(t("保存中…", "Saving…"));
    const id = setTimeout(() => {
      try {
        localStorage.setItem("taple2", JSON.stringify(d));
        setSaveState(t("本地已保存", "Saved locally"));
      } catch {
        setSaveState(
          t("保存失败，请导出备份", "Save failed · export a backup"),
        );
        notify("浏览器存储空间不足或不可用，请导出 JSON。");
      }
    }, 350);
    const flush = () => {
      try {
        localStorage.setItem("taple2", JSON.stringify(d));
      } catch {}
    };
    window.addEventListener("pagehide", flush);
    return () => {
      clearTimeout(id);
      window.removeEventListener("pagehide", flush);
    };
  }, [d, revision]);
  useEffect(() => {
    try {
      localStorage.setItem("taple2_config", JSON.stringify(config));
    } catch {
      notify("设置无法保存到本地。");
    }
  }, [config, notify]);
  useEffect(() => {
    setSelection((s) => s.filter((id) => d.cells.some((c) => c.id === id)));
    if (editing && !d.cells.some((c) => c.id === editing)) {
      setEditing(null);
      setRange(null);
    }
  }, [d]);
  useEffect(() => {
    if (!message || initial.warning === message) return;
    const id = setTimeout(() => setMessage(""), 5000);
    return () => clearTimeout(id);
  }, [message]);
  const rectangle = (a: Spot, b: Spot, doc: TableDocument) => {
    const grid = ownerGrid(doc),
      ids = new Set<string>();
    for (let row = Math.min(a.row, b.row); row <= Math.max(a.row, b.row); row++)
      for (
        let col = Math.min(a.col, b.col);
        col <= Math.max(a.col, b.col);
        col++
      )
        ids.add(grid[row][col]);
    return [...ids];
  };
  const onSelect = (id: string | null, e: PointerEvent, spot?: Spot) => {
    const s = state.current;
    if (s.tool === "hand") return;
    setRange(null);
    dragStart.current = { x: e.clientX, y: e.clientY };
    if (!id || !spot) {
      setSelection([]);
      setEditing(null);
      anchor.current = null;
      return;
    }
    cursor.current = spot;
    additive.current = e.ctrlKey || e.metaKey;
    dragBase.current = additive.current ? s.selection : [];
    if (e.shiftKey && anchor.current)
      setSelection(rectangle(anchor.current, spot, s.d));
    else {
      anchor.current = spot;
      setSelection(
        additive.current
          ? s.selection.includes(id)
            ? s.selection.filter((c) => c !== id)
            : [...s.selection, id]
          : [id],
      );
    }
    if (s.tool === "edit") {
      setEditing(id);
      setTimeout(() => editor.current?.focus(), 0);
    } else setEditing(null);
  };
  const onDragSelect = (id: string, spot: Spot, e: PointerEvent) => {
    if (
      !anchor.current ||
      !dragStart.current ||
      Math.hypot(
        e.clientX - dragStart.current.x,
        e.clientY - dragStart.current.y,
      ) < 5 ||
      touches.current.size > 1 ||
      state.current.tool === "edit"
    )
      return;
    setRange(null);
    setSelection(
      additive.current
        ? [...new Set([...dragBase.current, id])]
        : rectangle(anchor.current, spot, state.current.d),
    );
  };
  const callbacks = useRef({ onSelect, onDragSelect });
  callbacks.current = { onSelect, onDragSelect };
  const mode: RenderMode =
    config.backend === "html-in-canvas"
      ? "html-in-canvas"
      : tool === "hand"
        ? "draggable"
        : "editable";
  useEffect(() => {
    if (!host.current) return;
    const r = new TableRenderer(host.current, d, {
      mode,
      backend: config.backend === "svg" ? "svg" : "canvas",
      zoom: config.zoom,
      selection,
      onSelect: (...args) => callbacks.current.onSelect(...args),
      onDragSelect: (...args) => callbacks.current.onDragSelect(...args),
      onActivate: (id) => {
        setEditing(id);
        setSelection([id]);
        setRange(null);
      },
      onPan: (dx, dy) => {
        if (state.current.tool === "hand" && touches.current.size < 2)
          setPan((p) => ({ x: p.x + dx, y: p.y + dy }));
      },
    });
    renderer.current = r;
    return () => {
      r.destroy();
      renderer.current = null;
    };
  }, [mode]);
  useEffect(
    () =>
      renderer.current?.update(d, {
        panEnabled: tool === "hand",
        zoom: config.zoom,
        backend: config.backend === "svg" ? "svg" : "canvas",
        selection,
      }),
    [d, config.zoom, config.backend, selection, tool],
  );
  useEffect(() => {
    let alive = true;
    document.fonts.ready.then(() => {
      if (alive) renderer.current?.update(state.current.d);
    });
    return () => {
      alive = false;
    };
  }, []);
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        setConfig((c) => ({
          ...c,
          zoom: Math.max(
            0.25,
            Math.min(2.5, c.zoom * (e.deltaY < 0 ? 1.06 : 0.94)),
          ),
        }));
      }
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);
  const currentCell = d.cells.find((c) => c.id === selection[0]),
    editCell = d.cells.find((c) => c.id === editing);
  let currentStyle: TextStyle = { ...d.style, ...currentCell?.style };
  if (range && editCell) {
    let off = 0;
    const run = editCell.runs.find((r) => {
      off += r.text.length;
      return off > range.start;
    });
    currentStyle = { ...currentStyle, ...run?.style };
  }
  const applyStyle = (patch: TextStyle) => {
    const next = clone(d);
    if (range && range.end > range.start && editing) {
      const c = next.cells.find((c) => c.id === editing);
      if (c) c.runs = styleRange(c.runs, range.start, range.end, patch);
    } else if (selection.length)
      next.cells
        .filter((c) => selection.includes(c.id))
        .forEach((c) => (c.style = { ...c.style, ...patch }));
    else next.style = { ...next.style, ...patch };
    commit(next);
  };
  const applyCanvas = (patch: Partial<TableDocument["canvas"]>) => {
    const next = clone(d);
    next.canvas = { ...next.canvas, ...patch };
    commit(next);
  };
  const doMerge = () => {
    try {
      const next = mergeCells(d, selection);
      commit(next);
      setSelection([next.cells.at(-1)!.id]);
      setEditing(null);
      notify(t("已合并 · 双击可编辑内容", "Merged · double-click to edit"));
    } catch (e) {
      notify((e as Error).message);
    }
  };
  const doSplit = () => {
    try {
      commit(splitCells(d, selection));
      setEditing(null);
    } catch (e) {
      notify((e as Error).message);
    }
  };
  const fit = () => {
    if (!stage.current || !renderer.current) return;
    const heading = stage.current
        .querySelector(".canvas-heading")!
        .getBoundingClientRect().height,
      tip = stage.current
        .querySelector(".canvas-tip")!
        .getBoundingClientRect().height;
    zoom(
      Math.max(
        0.25,
        Math.min(
          1.2,
          (stage.current.clientWidth - 105) / renderer.current.scene.width,
          (stage.current.clientHeight - heading - tip - 120) /
            renderer.current.scene.height,
        ),
      ),
    );
    setPan({ x: 0, y: 0 });
  };
  const importJSON = (text: string) => {
    try {
      const next = validateDocument(JSON.parse(text));
      commit(next);
      setSelection([]);
      setEditing(null);
      setDialog(null);
      setJsonError("");
      notify(t("已导入表格", "Table imported"));
    } catch (e) {
      setJsonError(e instanceof Error ? e.message : String(e));
    }
  };
  const exportJSON = () =>
    download(
      new Blob([JSON.stringify(d, null, 2)], { type: "application/json" }),
      `${d.title || "taple2"}.json`,
    );
  const exportSVG = () => {
    const ctx = document.createElement("canvas").getContext("2d")!;
    download(
      new Blob([toSVG(d, buildScene(d, canvasMeasure(ctx)))], {
        type: "image/svg+xml",
      }),
      `${d.title || "taple2"}.svg`,
    );
  };
  const run = async (fn: () => void | Promise<void>) => {
    try {
      await fn();
    } catch (e) {
      notify(e instanceof Error ? e.message : String(e));
    }
  };
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement,
        input = !!target.closest("input,textarea,select,[contenteditable]"),
        mod = e.ctrlKey || e.metaKey;
      if (e.key === "Escape") {
        setDialog(null);
        setMenu(false);
        setDividerPopover(false);
        if (editing) {
          setEditing(null);
          setRange(null);
        } else setSelection([]);
        return;
      }
      if (
        mod &&
        ["b", "i", "u"].includes(e.key.toLowerCase()) &&
        (!input || target === editor.current)
      ) {
        e.preventDefault();
        const name = ({ b: "bold", i: "italic", u: "underline" } as const)[
          e.key.toLowerCase() as "b" | "i" | "u"
        ];
        applyStyle({ [name]: !currentStyle[name] });
        return;
      }
      if (input || dialog) return;
      if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        e.shiftKey ? redo() : undo();
        return;
      }
      if (mod && e.key.toLowerCase() === "y") {
        e.preventDefault();
        redo();
        return;
      }
      if (mod && e.key.toLowerCase() === "s") {
        e.preventDefault();
        exportJSON();
        return;
      }
      if (mod && e.key.toLowerCase() === "a") {
        e.preventDefault();
        setSelection(d.cells.map((c) => c.id));
        return;
      }
      if ((e.key === "Enter" || e.key === "F2") && selection.length === 1) {
        e.preventDefault();
        setEditing(selection[0]);
        return;
      }
      if (["Delete", "Backspace"].includes(e.key) && selection.length) {
        e.preventDefault();
        const next = clone(d);
        next.cells
          .filter((c) => selection.includes(c.id))
          .forEach((c) => (c.runs = [{ text: "" }]));
        commit(next);
        return;
      }
      if (
        ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Tab"].includes(
          e.key,
        )
      ) {
        e.preventDefault();
        const spot = cursor.current ||
          currentCell?.spots[0] || { row: 0, col: 0 };
        let { row, col } = spot;
        if (e.key === "ArrowUp") row--;
        if (e.key === "ArrowDown") row++;
        if (e.key === "ArrowLeft") col--;
        if (e.key === "ArrowRight") col++;
        if (e.key === "Tab") {
          col += e.shiftKey ? -1 : 1;
          if (col >= d.columns.length) {
            col = 0;
            row++;
          }
          if (col < 0) {
            col = d.columns.length - 1;
            row--;
          }
        }
        row = Math.max(0, Math.min(d.rows.length - 1, row));
        col = Math.max(0, Math.min(d.columns.length - 1, col));
        const grid = ownerGrid(d);
        if (
          !e.shiftKey &&
          e.key !== "Tab" &&
          grid[row][col] === currentCell?.id
        ) {
          const dr = row - spot.row,
            dc = col - spot.col;
          while ((dr || dc) && grid[row]?.[col] === currentCell?.id) {
            const nr = row + dr,
              nc = col + dc;
            if (!grid[nr]?.[nc]) break;
            row = nr;
            col = nc;
          }
        }
        cursor.current = { row, col };
        if (e.shiftKey && e.key !== "Tab" && anchor.current)
          setSelection(rectangle(anchor.current, { row, col }, d));
        else {
          setSelection([grid[row][col]]);
          anchor.current = { row, col };
        }
        return;
      }
      if (e.key.toLowerCase() === "v") setTool("select");
      if (e.key.toLowerCase() === "h") setTool("hand");
      if (e.key.toLowerCase() === "e") setTool("edit");
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  });
  useEffect(() => {
    if (editing) {
      setTimeout(() => {
        editor.current?.focus();
      }, 30);
    }
  }, [editing]);
  useEffect(() => {
    const copy = (e: ClipboardEvent) => {
      if (
        (e.target as HTMLElement).closest("input,textarea") ||
        !selection.length
      )
        return;
      const grid = ownerGrid(d),
        spots = d.cells
          .filter((c) => selection.includes(c.id))
          .flatMap((c) => c.spots),
        minR = Math.min(...spots.map((s) => s.row)),
        maxR = Math.max(...spots.map((s) => s.row)),
        minC = Math.min(...spots.map((s) => s.col)),
        maxC = Math.max(...spots.map((s) => s.col));
      const seen = new Set<string>(),
        lines = [];
      for (let r = minR; r <= maxR; r++) {
        const row = [];
        for (let c = minC; c <= maxC; c++) {
          const id = grid[r][c];
          row.push(
            selection.includes(id) && !seen.has(id)
              ? d.cells
                  .find((c) => c.id === id)!
                  .runs.map((r) => r.text)
                  .join("")
                  .replace(/\n/g, " ")
              : "",
          );
          seen.add(id);
        }
        lines.push(row.join("\t"));
      }
      e.clipboardData?.setData("text/plain", lines.join("\n"));
      e.preventDefault();
    };
    const paste = (e: ClipboardEvent) => {
      if ((e.target as HTMLElement).closest("input,textarea") || !currentCell)
        return;
      const text = e.clipboardData?.getData("text/plain");
      if (!text) return;
      e.preventDefault();
      const next = clone(d),
        g = ownerGrid(d),
        start = currentCell.spots[0],
        seen = new Set<string>();
      text
        .replace(/\r/g, "")
        .split("\n")
        .forEach((line, r) =>
          line.split("\t").forEach((value, c) => {
            const id = g[start.row + r]?.[start.col + c];
            if (id && !seen.has(id)) {
              next.cells.find((c) => c.id === id)!.runs = [{ text: value }];
              seen.add(id);
            }
          }),
        );
      commit(next);
    };
    window.addEventListener("copy", copy);
    window.addEventListener("paste", paste);
    return () => {
      window.removeEventListener("copy", copy);
      window.removeEventListener("paste", paste);
    };
  }, [d, selection, currentCell]);
  const canMerge = selection.length > 1,
    canSplit = d.cells.some(
      (c) => selection.includes(c.id) && c.spots.length > 1,
    );
  const context =
    range && range.end > range.start
      ? t(
          `文本片段 · ${range.end - range.start} 字`,
          `Text · ${range.end - range.start} chars`,
        )
      : selection.length
        ? t(`${selection.length} 个单元格`, `${selection.length} cells`)
        : t("全局样式", "Global styles");
  const axisSpot = currentCell?.spots[0] || { row: 0, col: 0 };
  return (
    <div className={`app ${ai ? "with-ai" : ""}`}>
      <aside className="rail">
        <div className="rail-top">
          <div className="menu-wrap">
            <IconButton
              title={t("文件菜单", "File menu")}
              active={menu}
              onClick={() => setMenu(!menu)}
            >
              <Menu size={20} />
            </IconButton>
            {menu && (
              <>
                <div className="click-away" onClick={() => setMenu(false)} />
                <div className="file-menu">
                  <div className="menu-brand">
                    taple<span>2</span>
                    <small>SHAPE YOUR TABLE.</small>
                  </div>
                  {[
                    [
                      <Plus size={15} />,
                      t("新建空白表格", "New table"),
                      () => {
                        commit(createTable());
                        setSelection([]);
                        setMenu(false);
                      },
                    ],
                    [
                      <Upload size={15} />,
                      t("打开 JSON", "Open JSON"),
                      () => {
                        fileInput.current?.click();
                        setMenu(false);
                      },
                    ],
                    [
                      <Download size={15} />,
                      t("另存为 JSON", "Save as JSON"),
                      () => {
                        exportJSON();
                        setMenu(false);
                      },
                    ],
                    [
                      <Image size={15} />,
                      t("保存 PNG 图片", "Export PNG"),
                      () => {
                        void run(async () =>
                          download(await exportPNG(d), `${d.title}.png`),
                        );
                        setMenu(false);
                      },
                    ],
                    [
                      <Code size={15} />,
                      t("保存 SVG 矢量图", "Export SVG"),
                      () => {
                        exportSVG();
                        setMenu(false);
                      },
                    ],
                    [
                      <Copy size={15} />,
                      t("复制 JSON", "Copy JSON"),
                      () => {
                        void run(async () => {
                          await navigator.clipboard.writeText(
                            JSON.stringify(d, null, 2),
                          );
                          notify(t("JSON 已复制", "JSON copied"));
                        });
                        setMenu(false);
                      },
                    ],
                    [
                      <Clipboard size={15} />,
                      t("粘贴 JSON", "Paste JSON"),
                      () => {
                        setJson("");
                        setJsonError("");
                        setDialog("json");
                        setMenu(false);
                      },
                    ],
                    [
                      <RotateCcw size={15} />,
                      t("恢复默认示例", "Restore demo"),
                      () => {
                        commit(demoDocument());
                        setSelection([]);
                        setMenu(false);
                        setPan({ x: 0, y: 0 });
                      },
                    ],
                    [
                      <Globe size={15} />,
                      en ? "切换到中文" : "Switch to English",
                      () => {
                        setConfig({ ...config, language: en ? "zh" : "en" });
                        setMenu(false);
                      },
                    ],
                    [
                      <HelpCircle size={15} />,
                      t("关于 Taple2", "About Taple2"),
                      () => {
                        setDialog("about");
                        setMenu(false);
                      },
                    ],
                  ].map(([icon, label, action], i) => (
                    <button key={i} onClick={action as () => void}>
                      {icon as ReactNode}
                      <span>{label as string}</span>
                      {i === 2 ? <kbd>⌘ S</kbd> : null}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
          <span className="rail-line" />
          <IconButton
            title={t("查看 / 拖动画布 · H", "Pan · H")}
            active={tool === "hand"}
            onClick={() => {
              setTool("hand");
              setEditing(null);
            }}
          >
            <Hand size={19} />
          </IconButton>
          <IconButton
            title={t("选择 · V", "Select · V")}
            active={tool === "select"}
            onClick={() => setTool("select")}
          >
            <MousePointer2 size={19} />
          </IconButton>
          <IconButton
            title={t("编辑 · E", "Edit · E")}
            active={tool === "edit"}
            onClick={() => setTool("edit")}
          >
            <PenLine size={19} />
          </IconButton>
          <span className="rail-line" />
          <IconButton
            title={t("合并单元格", "Merge cells")}
            disabled={!canMerge}
            onClick={doMerge}
          >
            <Combine size={20} />
          </IconButton>
          <IconButton
            title={t("拆分单元格", "Split cells")}
            disabled={!canSplit}
            onClick={doSplit}
          >
            <SquareSplitHorizontal size={20} />
          </IconButton>
          <IconButton
            title={t("添加行 / 列", "Add row / column")}
            onClick={() => {
              setAxisAction("insert");
              setDialog("axis");
            }}
          >
            <Grid2x2Plus size={19} />
          </IconButton>
          <IconButton
            title={t("删除行 / 列", "Delete row / column")}
            onClick={() => {
              setAxisAction("delete");
              setDialog("axis");
            }}
          >
            <Grid2x2X size={19} />
          </IconButton>
        </div>
        <div className="rail-bottom">
          <IconButton
            title={t("放大", "Zoom in")}
            disabled={config.zoom >= 2.5}
            onClick={() => zoom(config.zoom + 0.1)}
          >
            <ZoomIn size={18} />
          </IconButton>
          <IconButton title={t("适应窗口", "Fit to view")} onClick={fit}>
            <Maximize size={17} />
          </IconButton>
          <label className="zoom-field" title={t("缩放百分比", "Zoom percent")}>
            <NumberField
              label="缩放百分比"
              min={25}
              max={250}
              value={Math.round(config.zoom * 100)}
              onValue={(n) => zoom(n / 100)}
            />
            <span>%</span>
          </label>
          <IconButton
            title={t("缩小", "Zoom out")}
            disabled={config.zoom <= 0.25}
            onClick={() => zoom(config.zoom - 0.1)}
          >
            <ZoomOut size={18} />
          </IconButton>
          <span className="rail-line" />
          <IconButton
            title={t("操作指南", "Keyboard & gestures")}
            onClick={() => setDialog("help")}
          >
            <HelpCircle size={18} />
          </IconButton>
        </div>
      </aside>
      <div className="workspace">
        <div className="toolbar-shell">
          <div
            className="toolbar"
            onWheel={(e) => {
              if (!e.ctrlKey && Math.abs(e.deltaY) > Math.abs(e.deltaX))
                e.currentTarget.scrollLeft += e.deltaY;
            }}
          >
            <div className="tool-group">
              <IconButton
                title={t("撤销 · Ctrl Z", "Undo · Ctrl Z")}
                disabled={!history.past.length}
                onClick={undo}
              >
                <Undo2 size={18} />
              </IconButton>
              <IconButton
                title={t("重做 · Ctrl Shift Z", "Redo · Ctrl Shift Z")}
                disabled={!history.future.length}
                onClick={redo}
              >
                <Redo2 size={18} />
              </IconButton>
            </div>
            <span className="toolbar-line" />
            <div className="edit-scope">
              <span>{t("当前编辑", "EDITING")}</span>
              <strong>{context}</strong>
            </div>
            <span className="toolbar-line" />
            <div className="tool-group">
              <span className="tool-label">{t("字体", "Font")}</span>
              <select
                className="font-select"
                aria-label="字体"
                value={currentStyle.fontFamily || "Wanted Sans Std"}
                onChange={(e) => {
                  if (e.target.value === "__local") {
                    void run(async () => {
                      const query = (
                        window as unknown as {
                          queryLocalFonts?: () => Promise<{ family: string }[]>;
                        }
                      ).queryLocalFonts;
                      if (!query) {
                        notify(
                          t(
                            "当前浏览器不支持读取本机字体",
                            "Local font access is not supported",
                          ),
                        );
                        return;
                      }
                      setFonts([
                        ...new Set([
                          ...fonts,
                          ...(await query()).map((f) => f.family),
                        ]),
                      ]);
                    });
                  } else applyStyle({ fontFamily: e.target.value });
                }}
              >
                {[
                  ...new Set([
                    ...fonts,
                    currentStyle.fontFamily || "Wanted Sans Std",
                  ]),
                ].map((f) => (
                  <option key={f}>{f}</option>
                ))}
                <option value="__local">
                  {t("读取本机字体…", "Load local fonts…")}
                </option>
              </select>
            </div>
            <div className="tool-group format-buttons">
              {(
                [
                  { name: "bold", Icon: Bold, label: "粗体 · Ctrl B" },
                  { name: "italic", Icon: Italic, label: "斜体 · Ctrl I" },
                  {
                    name: "underline",
                    Icon: Underline,
                    label: "下划线 · Ctrl U",
                  },
                  { name: "strike", Icon: Strikethrough, label: "删除线" },
                ] as const
              ).map(({ name, Icon, label }) => (
                <IconButton
                  key={name}
                  title={label}
                  active={!!currentStyle[name]}
                  onClick={() => applyStyle({ [name]: !currentStyle[name] })}
                >
                  <Icon size={16} />
                </IconButton>
              ))}
            </div>
            <NumberField
              className="font-size"
              label="字号"
              min={8}
              max={96}
              value={currentStyle.fontSize || 20}
              onValue={(fontSize) => applyStyle({ fontSize })}
            />
            <span className="toolbar-line" />
            <div className="tool-group">
              {(
                [
                  { align: "left", Icon: AlignLeft },
                  { align: "center", Icon: AlignCenter },
                  { align: "right", Icon: AlignRight },
                ] as const
              ).map(({ align, Icon }) => (
                <IconButton
                  key={align}
                  title={t(
                    { left: "左对齐", center: "居中", right: "右对齐" }[align],
                    align,
                  )}
                  active={currentStyle.align === align}
                  onClick={() => applyStyle({ align })}
                >
                  <Icon size={17} />
                </IconButton>
              ))}
            </div>
            <Color
              label="文本颜色"
              value={currentStyle.color || "#252a27"}
              onChange={(color) => applyStyle({ color })}
            />
            <Color
              label="单元格背景颜色"
              value={currentStyle.background || "#ffffff"}
              onChange={(background) => applyStyle({ background })}
            />
            <span className="toolbar-line" />
            <span className="tool-label">{t("画布", "Canvas")}</span>
            <IconButton
              title={t("分割线设置", "Divider settings")}
              active={dividerPopover}
              onClick={() => setDividerPopover(!dividerPopover)}
            >
              <SquareDashed size={18} />
            </IconButton>
            <Color
              label="画布背景颜色"
              value={d.canvas.background}
              onChange={(background) => applyCanvas({ background })}
            />
            <span className="toolbar-line" />
            <select
              className="backend-select"
              aria-label="渲染后端"
              value={config.backend}
              onChange={(e) =>
                setConfig({
                  ...config,
                  backend: e.target.value as Config["backend"],
                })
              }
            >
              <option value="canvas">Canvas</option>
              <option value="svg">SVG</option>
              <option value="html-in-canvas">HTML-in-Canvas β</option>
            </select>
          </div>
          <button
            className={`ai-toggle ${ai ? "active" : ""}`}
            onClick={() => setAI(!ai)}
          >
            <Sparkles size={16} />
            <span>AI</span>
          </button>
        </div>
        {dividerPopover && (
          <div className="divider-popover">
            <header>
              <strong>{t("角落刻度", "Corner dividers")}</strong>
              <IconButton
                title="关闭分割线设置"
                onClick={() => setDividerPopover(false)}
              >
                <X size={15} />
              </IconButton>
            </header>
            <label className="inline-label">
              {t("显示单元格间分隔线", "Show dividers")}
              <input
                type="checkbox"
                checked={d.canvas.dividers}
                onChange={(e) => applyCanvas({ dividers: e.target.checked })}
              />
            </label>
            <label>
              {t("刻度长度", "Tick length")}
              <span>{d.canvas.tickLength}px</span>
              <input
                type="range"
                min="2"
                max="24"
                value={d.canvas.tickLength}
                onChange={(e) =>
                  applyCanvas({ tickLength: Number(e.target.value) })
                }
              />
            </label>
            <label>
              {t("线条宽度", "Stroke width")}
              <span>{d.canvas.lineWidth}px</span>
              <input
                type="range"
                min="0.5"
                max="6"
                step="0.5"
                value={d.canvas.lineWidth}
                onChange={(e) =>
                  applyCanvas({ lineWidth: Number(e.target.value) })
                }
              />
            </label>
            <label className="inline-label">
              {t("线条颜色", "Stroke color")}
              <Color
                label="分割线颜色"
                value={d.canvas.lineColor}
                onChange={(lineColor) => applyCanvas({ lineColor })}
              />
            </label>
          </div>
        )}
        <header className="document-bar">
          <div className="document-info">
            <a className="wordmark" onClick={() => setDialog("about")}>
              taple<span>2</span>
            </a>
            <span className="doc-separator" />
            <input
              className="document-title"
              aria-label="表格标题"
              value={d.title}
              onChange={(e) => {
                const next = clone(d);
                next.title = e.target.value;
                commit(next);
              }}
            />
            <span className="document-badge">{t("自由表格", "FREEFORM")}</span>
          </div>
          <div className="document-actions">
            <span className="save-state">
              <span />
              {saveState}
            </span>
            <button
              className="export-button"
              onClick={() =>
                void run(async () => {
                  download(await exportPNG(d), `${d.title}.png`);
                  notify(t("PNG 图片已导出", "PNG exported"));
                })
              }
            >
              <Download size={14} />
              <span>{t("导出图片", "Export")}</span>
            </button>
          </div>
        </header>
        <main
          className={`stage ${tool === "hand" ? "pan-mode" : ""}`}
          ref={stage}
          onPointerDown={(e) => {
            if (e.pointerType === "touch") {
              touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
              if (touches.current.size === 2) {
                const [a, b] = [...touches.current.values()];
                pinch.current = {
                  distance: Math.hypot(a.x - b.x, a.y - b.y),
                  zoom: config.zoom,
                };
              }
            }
            if (e.target === e.currentTarget) {
              setSelection([]);
              setEditing(null);
              setRange(null);
            }
          }}
          onPointerMove={(e) => {
            if (touches.current.has(e.pointerId))
              touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
            if (touches.current.size === 2 && pinch.current) {
              const [a, b] = [...touches.current.values()];
              zoom(
                (pinch.current.zoom * Math.hypot(a.x - b.x, a.y - b.y)) /
                  pinch.current.distance,
              );
            }
          }}
          onPointerUp={(e) => {
            touches.current.delete(e.pointerId);
            pinch.current = null;
            dragStart.current = null;
          }}
          onPointerCancel={(e) => {
            touches.current.delete(e.pointerId);
            pinch.current = null;
            dragStart.current = null;
          }}
        >
          <div className="canvas-heading">
            <span className="eyebrow">
              A LITTLE STRUCTURE. A LOT OF FREEDOM.
            </span>
            <h1>{t("不拘一格，自在表达。", "A table, outside the box.")}</h1>
            <p>
              {t(
                "让单元格连在一起，也让想法自由一点。",
                "Connect your cells. Give your ideas a little room.",
              )}
            </p>
          </div>
          <div className="table-zone">
            <div
              className="table-shell"
              style={{ transform: `translate(${pan.x}px,${pan.y}px)` }}
            >
              <div className="table-host" ref={host} />
            </div>
          </div>
          <div className="canvas-tip">
            <MousePointerClick size={14} />
            <span>
              {t(
                "拖动框选 · Ctrl / ⌘ 加选 · 双击编辑 · 点击空白调节全局样式",
                "Drag to select · Ctrl / ⌘ to add · Double-click to edit · Click outside for global styles",
              )}
            </span>
          </div>
        </main>
        <footer className="statusbar">
          <div>
            <span className="status-dot" />
            <span>
              {t("你的数据，只在此设备", "Your data stays on this device")}
            </span>
            <span className="status-sep">/</span>
            <span>
              {d.rows.length} × {d.columns.length}
            </span>
            <span className="status-sep">/</span>
            <span>
              {d.cells.length} {t("个单元格", "cells")}
            </span>
          </div>
          <div>
            {config.backend === "html-in-canvas" ? (
              <span className="experimental">
                {t(
                  "实验模式 · DOM 回退（支持时尝试原生）",
                  "Experimental · DOM fallback; native when supported",
                )}
              </span>
            ) : (
              <span>
                {config.backend === "svg" ? "SVG" : "CANVAS"} RENDERER
              </span>
            )}
            <span className="status-sep">/</span>
            <button
              onClick={() => {
                setSelection([]);
                setEditing(null);
                setRange(null);
              }}
            >
              {selection.length
                ? t(
                    `${selection.length} 项选中 · 清除`,
                    `${selection.length} selected · clear`,
                  )
                : t("未选中单元格", "No selection")}
            </button>
          </div>
        </footer>
        {editCell && (
          <div className="cell-editor">
            <header>
              <div>
                <PenLine size={14} />
                <strong>{t("编辑单元格", "Edit cell")}</strong>
                <code>{editCell.id}</code>
              </div>
              <IconButton
                title="完成编辑"
                onClick={() => {
                  setEditing(null);
                  setRange(null);
                }}
              >
                <Check size={16} />
              </IconButton>
            </header>
            <textarea
              ref={editor}
              aria-label="单元格文本"
              value={editCell.runs.map((r) => r.text).join("")}
              onChange={(e) => {
                const next = clone(d),
                  c = next.cells.find((c) => c.id === editing)!;
                c.runs = replaceRichText(c.runs, e.target.value);
                commit(next);
              }}
              onSelect={(e) => {
                const target = e.currentTarget;
                setRange(
                  target.selectionStart !== target.selectionEnd
                    ? { start: target.selectionStart, end: target.selectionEnd }
                    : null,
                );
              }}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                  setEditing(null);
                  setRange(null);
                }
              }}
            />
            <p>
              {range
                ? t(
                    "已选中文本 · 顶栏仅修改此片段",
                    "Text selected · toolbar styles this fragment",
                  )
                : t(
                    "选择部分文字可单独设置样式 · Ctrl Enter 完成",
                    "Select text for rich styles · Ctrl Enter to finish",
                  )}
            </p>
          </div>
        )}
      </div>
      {ai && (
        <AIChat
          document={d}
          config={config}
          setConfig={setConfig}
          onApply={(next) => {
            commit(next);
            setSelection([]);
            notify(
              t(
                "AI 预览已应用，可撤销",
                "AI proposal applied · undo is available",
              ),
            );
          }}
          onClose={() => setAI(false)}
          en={en}
        />
      )}
      {message && (
        <div className="toast" role="status">
          <span>{message}</span>
          <button aria-label="关闭提示" onClick={() => setMessage("")}>
            <X size={14} />
          </button>
        </div>
      )}
      <input
        ref={fileInput}
        className="hidden"
        type="file"
        accept=".json,application/json"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            void file.text().then((text) => {
              try {
                const next = validateDocument(JSON.parse(text));
                commit(next);
                setSelection([]);
                notify(t("已打开文件", "File opened"));
              } catch (err) {
                notify(err instanceof Error ? err.message : String(err));
              }
            });
            e.currentTarget.value = "";
          }
        }}
      />
      {dialog === "json" && (
        <Modal
          title={t("粘贴 JSON", "Paste JSON")}
          onClose={() => setDialog(null)}
          wide
        >
          <p className="muted">
            {t(
              "仅接受 Taple2 v2 格式。会检查坐标、覆盖、重叠与四向连通性。",
              "Accepts Taple2 v2 documents. Geometry and coverage are validated.",
            )}
          </p>
          <textarea
            className="json-input"
            autoFocus
            value={json}
            placeholder='{"version": 2, ...}'
            onChange={(e) => {
              setJson(e.target.value);
              setJsonError("");
            }}
          />
          {jsonError && <p className="error">{jsonError}</p>}
          <footer>
            <button className="secondary" onClick={() => setDialog(null)}>
              {t("取消", "Cancel")}
            </button>
            <button
              className="primary"
              disabled={!json.trim()}
              onClick={() => importJSON(json)}
            >
              {t("验证并应用", "Validate & apply")}
            </button>
          </footer>
        </Modal>
      )}
      {dialog === "axis" && (
        <Modal
          title={
            axisAction === "insert"
              ? t("添加行 / 列", "Add row / column")
              : t("删除行 / 列", "Delete row / column")
          }
          onClose={() => setDialog(null)}
        >
          <p className="muted">
            {t(
              `当前位置：第 ${axisSpot.row + 1} 行，第 ${axisSpot.col + 1} 列。增删会自动处理异形单元格。`,
              `Position: row ${axisSpot.row + 1}, column ${axisSpot.col + 1}. Shapes are normalized automatically.`,
            )}
          </p>
          <div className="axis-buttons">
            {(["row", "col"] as const).map((axis) => (
              <button
                className={axisAction === "delete" ? "danger" : "secondary"}
                key={axis}
                disabled={
                  axisAction === "delete" &&
                  (axis === "row"
                    ? d.rows.length === 1
                    : d.columns.length === 1)
                }
                onClick={() => {
                  try {
                    commit(
                      changeAxis(
                        d,
                        axis,
                        axisSpot[axis] + (axisAction === "insert" ? 1 : 0),
                        axisAction,
                      ),
                    );
                    setDialog(null);
                  } catch (e) {
                    notify((e as Error).message);
                  }
                }}
              >
                {axisAction === "insert" ? (
                  <Plus size={16} />
                ) : (
                  <Minus size={16} />
                )}{" "}
                {axis === "row"
                  ? t(
                      axisAction === "insert" ? "下方插入一行" : "删除当前行",
                      axisAction === "insert"
                        ? "Insert row below"
                        : "Delete row",
                    )
                  : t(
                      axisAction === "insert" ? "右侧插入一列" : "删除当前列",
                      axisAction === "insert"
                        ? "Insert column right"
                        : "Delete column",
                    )}
              </button>
            ))}
          </div>
          <hr />
          <h3>{t("行列属性", "Axis properties")}</h3>
          {(["row", "col"] as const).map((axis) => {
            const arr = axis === "row" ? d.rows : d.columns,
              index = axisSpot[axis];
            return (
              <div className="axis-properties" key={axis}>
                <strong>
                  {axis === "row" ? t("当前行", "Row") : t("当前列", "Column")}
                </strong>
                <input
                  aria-label={axis === "row" ? "行标签" : "列标签"}
                  value={arr[index]?.label || ""}
                  onChange={(e) => {
                    const next = clone(d);
                    (axis === "row" ? next.rows : next.columns)[index].label =
                      e.target.value;
                    commit(next);
                  }}
                />
                <NumberField
                  label={axis === "row" ? "行高度" : "列宽度"}
                  min={30}
                  max={800}
                  value={arr[index]?.size || 80}
                  onValue={(n) => {
                    const next = clone(d);
                    (axis === "row" ? next.rows : next.columns)[index].size = n;
                    commit(next);
                  }}
                />
                <small>px</small>
              </div>
            );
          })}
        </Modal>
      )}
      {dialog === "about" && (
        <Modal
          title={t("关于 Taple2", "About Taple2")}
          onClose={() => setDialog(null)}
        >
          <div className="about">
            <div className="wordmark big">
              taple<span>2</span>
            </div>
            <h3>
              {t(
                "一个简单的表格，不只有方格。",
                "A simple table. Not just rectangles.",
              )}
            </h3>
            <p>
              {t(
                "把任意上下左右相连的单元格合并成 L、T、O，或任何你喜欢的形状。为自由的想法，留一点简约的结构。",
                "Merge connected cells into L, T, O, or any shape you like. A little structure for your freeform ideas.",
              )}
            </p>
            <span className="version">
              VERSION 2.0 · INDEPENDENT TYPESCRIPT CORE
            </span>
            <div>
              <a
                href="https://github.com/for-the-zero/Taple"
                target="_blank"
                rel="noreferrer"
              >
                GitHub <ArrowUpRight size={14} />
              </a>
              <a href="https://ftz.is-a.dev" target="_blank" rel="noreferrer">
                {t("作者主页", "Author")} <ArrowUpRight size={14} />
              </a>
            </div>
          </div>
        </Modal>
      )}
      {dialog === "help" && (
        <Modal
          title={t("一点小提示", "A few little shortcuts")}
          onClose={() => setDialog(null)}
        >
          <div className="help-list">
            {[
              [
                t("拖动框选 / Ctrl 或 ⌘ 加选", "Drag / Ctrl or ⌘ click"),
                t(
                  "选择矩形区域 / 自由拼出异形",
                  "Rectangle selection / freeform selection",
                ),
              ],
              [
                t("双击 / Enter / F2", "Double-click / Enter / F2"),
                t(
                  "编辑单元格；选中文字后可设置富文本",
                  "Edit cells; select text to style a fragment",
                ),
              ],
              [
                "↑ ↓ ← → / Tab",
                t(
                  "移动选择；Shift + 方向键扩展",
                  "Move selection; Shift + arrows to extend",
                ),
              ],
              ["Ctrl / ⌘ Z · Shift Z", t("撤销 / 重做", "Undo / redo")],
              [
                "Ctrl / ⌘ B · I · U",
                t("粗体 / 斜体 / 下划线", "Bold / italic / underline"),
              ],
              [
                "Ctrl / ⌘ C · V",
                t("复制文本 / 粘贴 TSV 区域", "Copy text / paste TSV grid"),
              ],
              ["H / V / E", t("拖动画布 / 选择 / 编辑", "Pan / select / edit")],
              [
                t("Ctrl + 滚轮 / 双指捏合", "Ctrl + wheel / pinch"),
                t("缩放画布", "Zoom the canvas"),
              ],
              [
                t("触屏", "Touch"),
                t(
                  "单指拖动框选；切换手形拖动画布；双击编辑",
                  "Drag to select; hand mode to pan; double-tap to edit",
                ),
              ],
              [
                "Esc",
                t("退出编辑 / 清除选择", "Close editor / clear selection"),
              ],
            ].map(([a, b]) => (
              <div key={a}>
                <strong>{a}</strong>
                <span>{b}</span>
              </div>
            ))}
          </div>
        </Modal>
      )}
    </div>
  );
}
