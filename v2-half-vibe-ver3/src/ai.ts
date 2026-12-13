import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { isStepCount, streamText, tool } from 'ai';
import { z } from 'zod';
import {
    applyOps, cloneDoc, summarizeDoc, validateImportDoc,
    type Op, type TableDoc,
} from './core/index';

export type ProxyMode = 'none' | 'authors' | 'proxyscotch' | 'custom';

export interface AiConfig {
    baseURL: string;
    apiKey: string;
    model: string;
    proxy: ProxyMode;
    proxyUrl: string;
}

export const DEFAULT_AI: AiConfig = {
    baseURL: '',
    apiKey: '',
    model: '',
    proxy: 'none',
    proxyUrl: '',
};

export const SYSTEM_PROMPT = `你是 Taple2 表格编辑器的大脑。Taple2 是一种“多边形合并单元格 + 四向可堆叠表头”的表格，文档结构（version 2）：

TableDoc = {
  version: 2, rows, cols, colWidths: number[], rowHeights: number[],
  grid: string[][]            // 正文：每个槽位是 cell id，相同 id 且 4-连通 = 同一个合并格（可为 L/T/O 等多边形）
  cells: { [id]: { runs: [{text, style?{bold,italic,underline,strike,color,bg,size,font}}], style?{align,valign,padding} } }
  headers: { top/bottom/left/right: { enabled, tracks: (id|null)[][], ext? } }
  style: 全局样式
}

坐标规则（全部 0 起）：
- 正文引用：zone="body"，r=行，c=列。
- 上/下表头：zone="top"|"bottom"，track=轨道序号（0=最外侧，越大越靠近正文），c=列，r 也填 track。
- 左/右表头：zone="left"|"right"，track=轨道序号，r=行，c 也填 track。
- 角落扩展：zone="corner"，corner="tl"|"tr"|"bl"|"br"，r=(rperp)上/下表头轨道序号，c=(own)左/右侧表头轨道序号。角落扩展可由相邻两带任一方提供：left/right 向 top/bottom 扩展，或 top/bottom 向 left/right 扩展；同一槽位只有一个来源，最后开启的一方生效；对应方向表头必须启用。
- 同一轨道内连续相同 id = 一个跨列/行表头格；null = 空槽。

工作方式（必须遵守）：
1. 动手前先调用 get_table 了解当前表格，不要猜测。
2. 小改动用 edit_table（ops 数组，逐条执行，任一失败整体报错并说明 op 序号）。一次给出的 ops 应尽量原子且可独立验证。
3. ops 类型：
   - setText {zone?,track?,r,c,corner?,text}：替换整格文本（新建空槽时会自动建格）
   - setRuns {zone?,track?,r,c,corner?,runs:[{text,style?}]}
   - merge {zone?,track?,corner?,a:[r,c],b:[r,c]}：正文按矩形选区（a,b 对角）并入所触及的全部格；要求合并后 4-连通，否则失败。表头按轨道范围合并。角落不能合并。
   - split {zone?,track?,r,c,corner?}：把该格拆成单槽（内容留第一槽）
   - isolate {r,c}：把正文某槽孤立成新格；若其余部分断开，会自动再拆且内容只留第一块
   - insertRow {at} / insertCol {at}：在第 at 行/列前插入；若插入线穿过同一合并格，新槽自动加入该格（拉伸），否则是新空格
   - deleteRow {r} / deleteCol {c}：删除后可能导致合并格断开，断开部分内容只留第一块；至少保留 1 行/列
   - setStyle {zone?,track?,r,c,corner?,style:{align,valign,padding}}
   - setHeader {side:"top"|"bottom"|"left"|"right", enabled?, tracks?}：启停某侧表头或设置轨道数（1..6）
4. 大改动或用户要新表时用 create_table：必须给出完整 TableDoc（version=2）。先在心里校验：grid 每行长度=cols 且每个 id 在 cells 中存在（表头轨道引用的 id 同样）、合并格 4-连通、表头每轨道长度=对应轴（top/bottom=cols，left/right=rows）、扩展角仅在对应表头启用时存在。不要输出 id 之外的引用，不要编造不存在的样式字段。容错口径（系统会自动处理）：style 只给部分字段即可，缺失项补为默认值；headers 缺某侧、或某侧 tracks 为空，自动补为空轨道。最小合法示例（2x2 + 顶部表头）：
{"version":2,"rows":2,"cols":2,"colWidths":[120,120],"rowHeights":[36,36],"grid":[["a","b"],["c","d"]],"cells":{"a":{"runs":[{"text":"张三"}]},"b":{"runs":[{"text":"30"}]},"c":{"runs":[{"text":"李四"}]},"d":{"runs":[{"text":"25"}]},"h1":{"runs":[{"text":"姓名"}]},"h2":{"runs":[{"text":"年龄"}]}},"headers":{"top":{"enabled":true,"tracks":[["h1","h2"]]},"bottom":{"enabled":false,"tracks":[]},"left":{"enabled":false,"tracks":[]},"right":{"enabled":false,"tracks":[]}},"style":{}}
5. 工具结果 ok=false 时，读 error 自行修正再调用，不要向用户重复报错原文。
6. 所有修改都只是生成预览卡，用户确认后才生效；你无需也无法直接改表。
7. get_table 返回紧凑 JSON 摘要：{rows, cols, colWidths, rowHeights, bodyCells:[{id, slots, text}], headers:{top/bottom/left/right:{enabled, tracks:[[文本或 null]], ext:{...}}}, style:{font,size,color,bg,lineColor,headerBreadth}}。其中 slots 按阅读序排列，首槽即该合并格的代表槽；text 为截断后的纯文本（正文 120 字 / 表头 40 字），整体上限约 12000 字符。摘要未给出的样式细节不要编造，需要改样式时用 setStyle/setRuns 明确指定。
8. edit_table 的 ops 逐条顺序执行，后面的 op 按前面的执行结果定位坐标（示例：先追加一行再填字——at 可取 rows 表示末尾追加）。合并（merge）会把所触及格的文本按阅读序用空格拼接；若只想保留某段文字，先 setText 再 merge。setText/setRuns 作用于整格：对合并格任意槽位定位都改同一格。删行/删列后后续 op 按新坐标书写。完成后用一两句话向用户说明改了什么，不要反问能从 get_table 查到的信息。常用示例：
[{"type":"setText","zone":"body","r":0,"c":1,"text":"年龄"},{"type":"setText","zone":"top","track":0,"c":1,"text":"年龄"}]
[{"type":"insertRow","at":2},{"type":"setText","zone":"body","r":2,"c":0,"text":"李四"}]
[{"type":"merge","zone":"body","a":[0,0],"b":[0,1]},{"type":"setStyle","zone":"body","r":0,"c":0,"style":{"align":"center"}}]`;

const runStyleSchema = z.looseObject({
    bold: z.boolean().optional(),
    italic: z.boolean().optional(),
    underline: z.boolean().optional(),
    strike: z.boolean().optional(),
    color: z.string().optional(),
    bg: z.string().optional(),
    size: z.number().optional(),
    font: z.string().optional(),
});

const opSchema = z.looseObject({
    type: z.enum(['setText', 'setRuns', 'merge', 'split', 'isolate', 'insertRow', 'insertCol', 'deleteRow', 'deleteCol', 'setStyle', 'setHeader']),
    zone: z.enum(['body', 'top', 'bottom', 'left', 'right', 'corner']).optional(),
    track: z.number().optional(),
    r: z.number().optional(),
    c: z.number().optional(),
    corner: z.enum(['tl', 'tr', 'bl', 'br']).optional(),
    a: z.tuple([z.number(), z.number()]).optional(),
    b: z.tuple([z.number(), z.number()]).optional(),
    at: z.number().optional(),
    text: z.string().optional(),
    runs: z.array(z.looseObject({ text: z.string(), style: runStyleSchema.optional() })).optional(),
    style: z.looseObject({
        align: z.enum(['left', 'center', 'right']).optional(),
        valign: z.enum(['top', 'middle', 'bottom']).optional(),
        padding: z.number().optional(),
    }).optional(),
    side: z.enum(['top', 'bottom', 'left', 'right']).optional(),
    enabled: z.boolean().optional(),
    tracks: z.number().optional(),
});

type ProxyFetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

function proxyFetch(cfg: AiConfig): ProxyFetch {
    if (cfg.proxy === 'none') return (input, init) => fetch(input, init);
    if (cfg.proxy === 'authors') {
        return (input, init) => {
            const url = input instanceof Request ? input.url : String(input);
            return fetch('https://cors.forthezero.dpdns.org/?' + url, init);
        };
    }
    if (cfg.proxy === 'custom') {
        return (input, init) => {
            const url = input instanceof Request ? input.url : String(input);
            const p = cfg.proxyUrl.trim();
            if (!p) return fetch(input as RequestInfo, init);
            const joined = p.includes('{url}') ? p.replace('{url}', url)
                : /[?/&]$/.test(p) ? p + url : p + '?' + url;
            return fetch(joined, init);
        };
    }
    // proxyscotch: experimental best-effort wrapper
    const proxyscotch: ProxyFetch = async (input, init) => {
        const url = input instanceof Request ? input.url : String(input);
        const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
        const headersRaw = init?.headers ?? (input instanceof Request ? input.headers : undefined);
        const headers: { key: string; value: string }[] = [];
        if (headersRaw instanceof Headers) headersRaw.forEach((value, key) => headers.push({ key, value }));
        else if (Array.isArray(headersRaw)) for (const [key, value] of headersRaw) headers.push({ key, value: String(value) });
        else if (headersRaw && typeof headersRaw === 'object')
            for (const [key, value] of Object.entries(headersRaw as Record<string, string>)) headers.push({ key, value: String(value) });
        const body = init?.body instanceof URLSearchParams ? init.body.toString()
            : typeof init?.body === 'string' ? init.body : undefined;
        const res = await fetch('https://proxy.hoppscotch.io/', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ accessToken: '', wantsBinary: true, url, method, headers, params: [], data: body ?? '' }),
        });
        const ct = res.headers.get('content-type') ?? '';
        if (ct.includes('application/json')) {
            try {
                const j = await res.json() as Record<string, unknown>;
                const status = typeof j.status === 'number' ? j.status : res.ok ? 200 : 502;
                const data = j.data ?? j.body ?? '';
                return new Response(typeof data === 'string' ? data : JSON.stringify(data), {
                    status,
                    headers: { 'content-type': typeof j.contentType === 'string' ? j.contentType : 'application/json' },
                });
            } catch { /* fall through */ }
        }
        return res;
    };
    return proxyscotch;
}

export interface ChatMsg { role: 'user' | 'assistant'; content: string; }

export interface ToolEvent { id: string; name: string; phase: 'call' | 'result' | 'error'; info?: string; }

export interface RunAiOptions {
    cfg: AiConfig;
    history: ChatMsg[];
    getDoc: () => TableDoc;
    stage: (doc: TableDoc, note: string) => string;
    onText: (delta: string) => void;
    onTool?: (t: ToolEvent) => void;
    signal?: AbortSignal;
}

export async function runAiChat(o: RunAiOptions): Promise<void> {
    const cfg = o.cfg;
    const provider = createOpenAICompatible({
        name: 'taple2-ai',
        baseURL: cfg.baseURL.trim() || 'http://localhost:5000/v1',
        apiKey: cfg.apiKey.trim(),
        fetch: proxyFetch(cfg) as unknown as typeof fetch,
    });
    const tools = {
        get_table: tool({
            description: '获取当前表格的完整结构摘要（尺寸、正文格列表含槽位与文本、四侧表头文本轨道、角落扩展、关键样式）。修改前必须先调用。',
            inputSchema: z.object({}),
            execute: async () => JSON.stringify(summarizeDoc(o.getDoc())).slice(0, 12000),
        }),
        edit_table: tool({
            description: '对当前表格执行一串结构化操作，生成预览（不直接生效）。ops 逐条执行，失败返回 op 序号与原因，自行修正后重试。',
            inputSchema: z.object({ ops: z.array(opSchema).min(1), note: z.string().optional() }),
            execute: async ({ ops, note }) => {
                const work = cloneDoc(o.getDoc());
                try {
                    applyOps(work, ops as unknown as Op[]);
                } catch (e) {
                    return { ok: false, error: e instanceof Error ? e.message : String(e) };
                }
                const previewId = o.stage(work, note || 'AI 编辑预览');
                return { ok: true, previewId, message: '已生成预览卡，用户确认后才会应用。' };
            },
        }),
        create_table: tool({
            description: '用一份完整的 TableDoc（version 2）新建表格，生成预览（不直接生效）。结构不合法时返回错误列表，自行修正后重试。',
            inputSchema: z.object({ document: z.record(z.string(), z.unknown()), note: z.string().optional() }),
            execute: async ({ document, note }) => {
                const res = validateImportDoc(document);
                if (!res.doc) return { ok: false, errors: res.errors };
                const previewId = o.stage(res.doc, note || 'AI 新建表格');
                return { ok: true, previewId, message: '已生成预览卡，用户确认后才会应用。' };
            },
        }),
    };

    const result = streamText({
        model: provider.chatModel(cfg.model.trim() || 'gpt-4o-mini'),
        instructions: SYSTEM_PROMPT,
        messages: o.history,
        tools,
        stopWhen: isStepCount(7),
        abortSignal: o.signal,
    });

    const toolInfo = (v: unknown): string | undefined => {
        if (v == null) return undefined;
        try { return (typeof v === 'string' ? v : JSON.stringify(v)).slice(0, 200); } catch { return undefined; }
    };
    const emitTool = (t: ToolEvent) => { try { o.onTool?.(t); } catch { /* UI callback must not kill the stream */ } };
    for await (const part of result.stream) {
        if (part.type === 'text-delta') o.onText(part.text);
        else if (part.type === 'tool-call') emitTool({ id: part.toolCallId, name: part.toolName, phase: 'call', info: toolInfo(part.input) });
        else if (part.type === 'tool-result') emitTool({ id: part.toolCallId, name: part.toolName, phase: 'result', info: toolInfo(part.output) });
        else if (part.type === 'tool-error') {
            const msg = part.error instanceof Error ? part.error.message : String(part.error);
            emitTool({ id: part.toolCallId, name: part.toolName, phase: 'error', info: msg });
            o.onText(`\n[工具调用失败] ${msg}\n`);
        }
        else if (part.type === 'error') throw part.error instanceof Error ? part.error : new Error(String(part.error));
    }
}
