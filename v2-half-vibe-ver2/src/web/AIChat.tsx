import { useState, useRef, useEffect } from "react";
import {
  ArrowUp,
  X,
  Settings2,
  Sparkles,
  Square,
  Eye,
  EyeOff,
  Check,
  MessageSquare,
  ShieldCheck,
} from "lucide-react";
import type { ModelMessage } from "ai";
import {
  TableRenderer,
  type TableDocument,
} from "../../packages/core/src/index";
import { chatWithTable, type Proposal } from "./ai";
import type { Config } from "./storage";
function Preview({
  proposal,
  onApply,
  en,
}: {
  proposal: Proposal;
  onApply: (d: TableDocument) => void;
  en: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null),
    [applied, setApplied] = useState(false);
  useEffect(() => {
    if (!ref.current) return;
    const width =
      proposal.document.columns.reduce(
        (n, c) => n + c.size,
        proposal.document.canvas.headerWidth,
      ) + 16;
    const r = new TableRenderer(ref.current, proposal.document, {
      backend: "svg",
      mode: "render",
      zoom: Math.min(1, 280 / width),
    });
    return () => r.destroy();
  }, [proposal]);
  return (
    <div className="proposal">
      <div className="proposal-caption">
        <Sparkles size={13} />
        {proposal.label}
      </div>
      <div className="preview-table" ref={ref} />
      <button
        className="primary small"
        onClick={() => {
          onApply(proposal.document);
          setApplied(true);
        }}
      >
        {applied ? <Check size={14} /> : null}
        {applied
          ? en
            ? "Applied · apply again"
            : "已应用 · 再次应用"
          : en
            ? "Apply to canvas"
            : "应用到画布"}
      </button>
    </div>
  );
}
export function AIChat({
  document,
  config,
  setConfig,
  onApply,
  onClose,
  en,
}: {
  document: TableDocument;
  config: Config;
  setConfig: (c: Config) => void;
  onApply: (d: TableDocument) => void;
  onClose: () => void;
  en: boolean;
}) {
  const [tab, setTab] = useState<"chat" | "settings">("chat"),
    [settings, setSettings] = useState(config.ai),
    [apiKey, setApiKey] = useState(""),
    [showKey, setShowKey] = useState(false),
    [input, setInput] = useState(""),
    [busy, setBusy] = useState(false),
    [stage, setStage] = useState(""),
    [error, setError] = useState(""),
    [saved, setSaved] = useState(false),
    [messages, setMessages] = useState<
      { role: "user" | "assistant"; text: string; proposals?: Proposal[] }[]
    >([]);
  const history = useRef<ModelMessage[]>([]),
    controller = useRef<AbortController | null>(null),
    bottom = useRef<HTMLDivElement>(null);
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    // Some browser implementations return a Promise from scrollIntoView.
    // Never expose that return value as a React effect cleanup.
    bottom.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, stage]);
  const valid = (() => {
    try {
      const u = new URL(settings.baseURL);
      return (
        ["http:", "https:"].includes(u.protocol) &&
        !!settings.model.trim() &&
        (settings.proxy !== "custom" ||
          settings.proxyURL.includes("{full_url}"))
      );
    } catch {
      return false;
    }
  })();
  async function send(text = input) {
    if (!text.trim() || busy) return;
    if (!valid) {
      setTab("settings");
      setError("请检查连接设置");
      return;
    }
    setInput("");
    setError("");
    setBusy(true);
    setStage(en ? "Connecting…" : "正在连接模型…");
    setMessages((m) => [...m, { role: "user", text }]);
    controller.current = new AbortController();
    try {
      const next: ModelMessage[] = [
        ...history.current,
        { role: "user", content: text },
      ];
      const result = await chatWithTable({
        settings,
        apiKey,
        messages: next,
        document,
        signal: controller.current.signal,
        onStage: setStage,
      });
      history.current = result.messages;
      setMessages((m) => [
        ...m,
        { role: "assistant", text: result.text, proposals: result.proposals },
      ]);
    } catch (e) {
      setError(
        controller.current.signal.aborted
          ? en
            ? "Stopped"
            : "已停止生成"
          : e instanceof Error
            ? e.message
            : String(e),
      );
    } finally {
      setBusy(false);
      setStage("");
    }
  }
  return (
    <aside className="ai-panel">
      <header className="panel-header">
        <div>
          <Sparkles size={18} />
          <strong>Taple AI</strong>
          <span className="beta">BETA</span>
        </div>
        <button className="icon-btn" title="关闭 AI" onClick={onClose}>
          <X size={18} />
        </button>
      </header>
      <div className="panel-tabs">
        <button
          className={tab === "chat" ? "active" : ""}
          onClick={() => setTab("chat")}
        >
          <MessageSquare size={14} />
          {en ? "Chat" : "AI 模式"}
        </button>
        <button
          className={tab === "settings" ? "active" : ""}
          onClick={() => setTab("settings")}
        >
          <Settings2 size={14} />
          {en ? "Settings" : "连接设置"}
        </button>
      </div>
      {tab === "settings" ? (
        <div className="ai-settings">
          <h3>{en ? "Bring your own model" : "连接你喜欢的模型"}</h3>
          <p className="muted">
            OpenAI-compatible API ·{" "}
            {en ? "Browser-side requests" : "请求直接从浏览器发送"}
          </p>
          <label>
            Base URL
            <input
              value={settings.baseURL}
              onChange={(e) =>
                setSettings({ ...settings, baseURL: e.target.value })
              }
              placeholder="https://api.openai.com/v1"
            />
          </label>
          <label>
            API Key
            <div className="key-field">
              <input
                type={showKey ? "text" : "password"}
                autoComplete="off"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="sk-…"
              />
              <button className="icon-btn" onClick={() => setShowKey(!showKey)}>
                {showKey ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </label>
          <p className="micro">
            {en
              ? "Key is held in memory only and removed when the panel closes."
              : "密钥仅存于此面板内存，关闭面板后清除。"}
          </p>
          <label>
            {en ? "Model" : "模型 ID"}
            <input
              value={settings.model}
              onChange={(e) =>
                setSettings({ ...settings, model: e.target.value })
              }
            />
          </label>
          <details>
            <summary>CORS Proxy</summary>
            <select
              value={settings.proxy}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  proxy: e.target.value as Config["ai"]["proxy"],
                })
              }
            >
              <option value="none">直连 / None</option>
              <option value="author">作者实例</option>
              <option value="hoppscotch">Hoppscotch Proxyscotch</option>
              <option value="custom">自定义前缀</option>
            </select>
            {settings.proxy === "custom" && (
              <input
                placeholder="https://proxy.example/?url={full_url}"
                value={settings.proxyURL}
                onChange={(e) =>
                  setSettings({ ...settings, proxyURL: e.target.value })
                }
              />
            )}
            <p className="warning">
              {settings.proxy !== "none"
                ? "代理服务可读取密钥、聊天和表格内容，仅使用可信服务。"
                : "若 API 不允许跨域，可使用你信任的代理。"}
            </p>
          </details>
          {!valid && (
            <p className="error">
              请输入有效的 http(s) URL、模型名；自定义代理须包含 {"{full_url}"}
              。
            </p>
          )}
          <button
            disabled={!valid}
            className="primary"
            onClick={() => {
              setConfig({ ...config, ai: settings });
              setSaved(true);
              setError("");
            }}
          >
            {saved ? <Check size={15} /> : null}
            {en ? "Save connection settings" : "保存连接设置"}
          </button>
          <p className="micro">
            <ShieldCheck size={13} />
            {en
              ? "The API key is never saved."
              : "不会把 API Key 写入 localStorage。"}
          </p>
        </div>
      ) : (
        <>
          <div className="chat-scroll">
            {messages.length === 0 && (
              <div className="ai-welcome">
                <div className="ai-orb">
                  <Sparkles size={25} />
                </div>
                <h3>
                  {en ? "A little help for big ideas." : "让灵感，先成形。"}
                </h3>
                <p>
                  {en
                    ? "Describe a table or refine the current one. Preview every change before applying."
                    : "描述想要的表格，或让 AI 帮你调整当前设计。所有修改先预览，再由你决定。"}
                </p>
                <button
                  className="suggestion"
                  onClick={() =>
                    send(
                      "读取当前表格，将所有文字颜色改为深绿色，并保留现有内容和合并形状。",
                    )
                  }
                >
                  ↗{" "}
                  {en
                    ? "Give this table a green palette"
                    : "给当前表格换一套绿色配色"}
                </button>
                <button
                  className="suggestion"
                  onClick={() =>
                    send(
                      "生成一个简约的 5 天阅读计划表，包含书名、目标和感想，使用中文。",
                    )
                  }
                >
                  ↗{" "}
                  {en ? "Create a weekly reading plan" : "制作一张每周阅读计划"}
                </button>
                <button className="text-btn" onClick={() => setTab("settings")}>
                  {en ? "Configure model →" : "先设置模型连接 →"}
                </button>
              </div>
            )}
            {messages.map((m, i) => (
              <div key={i} className={`chat-message ${m.role}`}>
                <span className="message-role">
                  {m.role === "user" ? (en ? "YOU" : "你") : "TAPLE AI"}
                </span>
                <p>{m.text}</p>
                {m.proposals?.map((p, j) => (
                  <Preview key={j} proposal={p} en={en} onApply={onApply} />
                ))}
              </div>
            ))}
            {busy && (
              <div className="generating">
                <span className="pulse" />
                {stage}
              </div>
            )}
            {error && (
              <p role="alert" className="error">
                {error}
              </p>
            )}
            <div ref={bottom} />
          </div>
          <form
            className="chat-input"
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            <textarea
              aria-label="AI 消息"
              placeholder={en ? "Describe your table…" : "描述你的表格…"}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing
                ) {
                  e.preventDefault();
                  void send();
                }
              }}
            />
            <footer>
              <span>
                {en ? "Changes stay in preview" : "修改先预览，不会自动覆盖"}
              </span>
              {busy ? (
                <button
                  type="button"
                  className="send"
                  aria-label="停止生成"
                  onClick={() => controller.current?.abort()}
                >
                  <Square size={14} />
                </button>
              ) : (
                <button
                  className="send"
                  disabled={!input.trim()}
                  aria-label="发送"
                >
                  <ArrowUp size={17} />
                </button>
              )}
            </footer>
          </form>
          <p className="ai-disclaimer">
            {en
              ? "Sending shares the current table with your configured model."
              : "发送即将当前表格交给你配置的模型。请勿包含敏感数据。"}
          </p>
        </>
      )}
    </aside>
  );
}
