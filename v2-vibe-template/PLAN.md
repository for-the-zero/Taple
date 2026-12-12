以下是来自其它AI的两个不同PLAN以供参考，你需要以此为参考做出自己的PLAN而不是照做

---

## 1. 概述

重写为两个独立包：`@taple/core`（平台无关渲染核心库）与 `@taple/web`（Web 应用）。不兼容旧版，采用全新数据结构。参考旧版手绘稿（见附件图）确定视觉语言：无完整网格线，仅角刻度 + 表头/表体分隔直线。

三大特色：
1. 表体异形（polyomino，4-连通）合并单元格，文本严格约束在异形容器内。
2. 简约边框系统：表头-表体分隔直线 + 交点角刻度（┌┬┐├┼┤└┴┘，无 ─│）。
3. 四周可开关表头 + 堆叠层 + 受约束的双向扩展表头。

## 2. 术语

- slot：表体网格中的一个格子位置 `(r, c)`。
- cell：占据一个 4-连通 slot 集合（shape）的内容容器。
- band：某一侧表头（top/bottom/left/right）。
- layer：band 内一层堆叠；layer 内由若干 header cell（各占主轴连续 span）组成，允许空缺（null）。
- tick：从交点/边界向内突出的短线段（默认 10px）。
- unit：异形 cell 文本排版单位 = `(表体行, 该行内 cell 的一个连续列 span)`。

## 3. 数据结构（core/types.ts）

```ts
export interface RichTextRun {
    id: string;
    text: string;              // 可含 \n 硬换行
    bold?: boolean;
    italic?: boolean;
    underline?: boolean;
    strike?: boolean;
    code?: boolean;
    color?: string;
    bg?: string;
    fontFamily?: 'wanted' | 'noto' | string;
    fontSize?: number;
    link?: string;
};

export interface CellStyle {
    align?: 'left' | 'center' | 'right';
    valign?: 'top' | 'middle' | 'bottom';
    padding?: number;
    bg?: string;
};

export interface Cell {
    id: string;
    runs: RichTextRun[];
    style: CellStyle;
};

export interface HeaderCell {
    id: string;
    span: number;              // 主轴跨格数
    runs: RichTextRun[];
    style: CellStyle;
};

export interface HeaderLayer {
    cells: (HeaderCell | null)[];   // 允许空缺，sum(span)+nulls = 主轴长
};

export interface HeaderBand {
    enabled: boolean;
    layers: HeaderLayer[];          // 堆叠，靠表体侧为最后一层
    thickness: number;              // 每层厚度 px
    extendBefore: number;           // 垂直轴负向扩展格数（top/bottom=左；left/right=上）
    extendAfter: number;            // 垂直轴正向扩展格数（top/bottom=右；left/right=下）
};

export interface TableDocument {
    version: 2;
    body: {
        rows: number;
        cols: number;
        slots: (string | null)[][]; // slots[r][c] = cellId | null（洞）
        colWidths: number[];
        rowHeights: number[];
    };
    cells: Record<string, Cell>;
    headers: {
        top: HeaderBand;
        bottom: HeaderBand;
        left: HeaderBand;
        right: HeaderBand;
    };
};

export interface UIConfig {
    font: 'wanted' | 'noto';
    theme: 'light' | 'dark';
    tick: number;
    ai: { baseURL: string; apiKey: string; model: string };
    toolbarCollapsed: boolean;
};
```

设计要点：
- shape 不冗余存储：由 `body.slots` 反查（`shapeOf(cellId)` 缓存 + 失效版本号）。
- `slots` 允许 `null` 洞，支持 O 形环状合并。
- 扩展格不存入 band.layers，几何上挂靠"对着的表头"网格（见 §6.3）。

## 4. 核心库架构（packages/core）

零运行时依赖。模块：

```
types.ts          数据结构
validate.ts       文档校验 / headers 约束校验
geometry.ts       坐标累计、shape 提取、交点 tick 计算
headers.ts        band 几何、扩展区几何、层边界断线计算
layout-text.ts    polyomino 文本排版（§5）
scene.ts          文档 -> SceneNode[]
adapters/svg.ts   Scene -> SVG string / DOM
adapters/canvas.ts（可选，预览缩略图用）
ops.ts            merge / split / insertRow / deleteRow / insertCol / deleteCol / undo 栈
controllers/      reactive.ts / edit.ts / drag.ts
index.ts          createTable(options)
```

### 4.1 Scene 输出（平台无关）

```ts
export type SceneNode =
    | { kind: 'line'; x1: number; y1: number; x2: number; y2: number; w: number; role: 'sep' | 'tick' | 'head-seg' }
    | { kind: 'rect'; id: string; x: number; y: number; w: number; h: number; fill: string }
    | { kind: 'clip'; id: string; path: string; children: SceneNode[] }
    | { kind: 'text'; unit: string; x: number; y: number; maxWidth: number; runId: string; slice: [number, number] };
```

adapter 只消费 Scene，保证 core 与 Web 解耦。

### 4.2 四种模式

`createTable({ mode, document, measurer?, adapter? })`，controller 叠加：

| 模式 | 能力 |
|---|---|
| render | 一次性 `scene()` / `render(el)` |
| reactive | + 内部 store、`subscribe(cb)`、变更自动重渲染、`on('change')` |
| editable | + hit-test、选区（cell / run-range）、`beginEdit/commitEdit`、`applyStyle` |
| draggable | + 拖拽：行高/列宽 edge handle、表头层厚 handle、整行/整列换位、cell shape 平移 |

API 摘要：

```ts
export interface TableCore {
    mode: Mode;
    doc(): TableDocument;
    scene(): SceneNode[];
    mount(el: Element): () => void;
    subscribe(fn: (doc: TableDocument) => void): () => void;
    on(ev: 'select' | 'edit' | 'drag' | 'change', fn: (p: any) => void): () => void;
    ops: Ops;                    // merge/split/insert/delete/setRuns/setStyle...
    selection: Selection | null; // editable+
    beginEdit(cellId: string): void;
    hitTest(x: number, y: number): Hit | null;
};
```

### 4.3 TextMeasurer 抽象

```ts
export interface TextMeasurer {
    measure(run: RichTextRun, text: string): number;   // px 宽
    lineHeight(run: RichTextRun): number;
};
```

Web 注入 canvas `measureText` 实现（`document.fonts.ready` 后失效缓存）；core 内置估算 fallback（CJK=1.0em, ASCII=0.55em）。

## 5. 特色算法规格

### 5.1 异形合并单元格文本布局（layout-text.ts）

输入：cell shape、`rowHeights/colWidths`、measurer、style。
1. shape 按表体行分组 → `spans[r] = [{c0,c1}, ...]`（行内可多段，支持 O/U 形）。
2. units = 行优先、行内左优先展开；unit 宽 = ΣcolWidths(span) − 2·padding；unit 容量行数 = floor((rowHeight − 2·padding) / lineHeight)。
3. 贪心断行：runs 拼接成逻辑流（`\n` 强制断行），逐 unit 填充；软换行由 measurer 决定。
4. valign：先算总占用 unit 数与总容量，按 top/middle/bottom 偏移起始 unit；align 在每个 unit 内独立应用。
5. 溢出：末行截断 + `…`（run 级 slice 标记），不越界。
6. 输出每文本行 = `{unit, x, y, maxWidth, runId, slice}`；渲染层再套 shape clip-path 双保险。

阅读顺序约定：行优先、行内左优先（报纸栏式），docs 中明示。

### 5.2 边框 / 刻度（geometry.ts）

- 表体-表头分隔：启用侧画完整直线（role='sep'），贴表体四边。
- 表体外框：不画。
- 表体交点 `(r,c)`（r∈0..rows, c∈0..cols）：取四象限 slot 归属（越界=null）：
  - 四象限同 cell → 不画。
  - 方向 d∈{up,down,left,right}：d 两侧归属不同 → 画 tick（长=tick，role='tick'）。组合自然形成 ┌┬┐├┼┤└┴┘。
  - null 与 null 视为同；null 与 cell 视为不同。
- 同一合并 cell 内部交点四象限同 → 自动无分割，满足规格。

### 5.3 表头层边界断线（headers.ts）

对 band 内相邻层 L（外）/ L+1（内，靠表体）：
- 线由 L 层每个非 null cell 的底边段拼成（span 范围），相邻 cell 间留 gap=6px（断线）。
- 在 L+1 层 cell 边界落在某段内处：自该段向下画 tick（向内）。
- L 层 cell 边界处：仅 gap，不画向下 tick。
- band 最内边（贴表体）= 完整 sep 直线；最外边不画。
- 左右 band 旋转 90° 同规则。

规格图（top band，3 层）：

```
    z
─────────          ← z 底边段（单 cell 连续）
  a      b
──── ────┬────     ← a 段 gap b 段；b 段内 ba|bb 边界向下 tick
 aa   ba    bb   c
═════════════      ← 贴表体 sep 直线
```

### 5.4 扩展表头约束（validate.ts）

规则（固化模糊需求）：
1. 方向启用：`left.extendBefore>0 ⇒ top.enabled`；`left.extendAfter>0 ⇒ bottom.enabled`；`top.extendBefore>0 ⇒ left.enabled`；`top.extendAfter>0 ⇒ right.enabled`；余对称。
2. 轴互斥：垂直轴扩展（left/right 的 before/after）与水平轴扩展（top/bottom 的 before/after）不得同时 >0。⇒ "左扩展时右可、上下不可"。
3. 单侧上限：`extendBefore + extendAfter ≤ 对应垂直侧 band 的 layers 数`（无格可对齐则禁止）。
4. 归属与几何：扩展格属于发起 band，但其分割网格对齐"对着的 band"（如 left 向上扩展对齐 top 的列分割与层厚），渲染风格随对着的 band；校验失败时 `validate()` 返回错误码，UI 禁用对应开关。

## 6. 编辑操作语义（ops.ts）

- merge(ids)：校验 4-连通（不连通 → 报错拒绝）；内容按阅读顺序拼接 runs，块间插 `\n` run；样式取首个 cell；slots 重写。
- split(cellId, slot)：被点 slot 独立成新 cell；剩余 shape 按连通块拆分；内容归属 = 包含文本首 unit 的块，其余块 runs=[]。
- insertRow(r, stretch=true)：stretch 时跨 r-1/r 边界的 cell 在新行并入对应列槽（shape 拉伸）；Alt/modifier 或 stretch=false 时新行全为独立新 cell。insertCol 对称。
- deleteRow(r)：移除槽位后 shape 断连 → 按连通块拆分；空 shape cell 删除；layout 自动重排。
- 所有 ops 经 `apply(op)` 单入口 → 推 undo 栈（structuredClone 快照，cap 100）→ 触发 reactive。

## 7. Web 应用（apps/web）

技术栈：Vite + React 19 + TypeScript + zustand（状态）+ zod（schema）+ ai/@ai-sdk/react/@ai-sdk/openai-compatible（AI）+ @fontsource/noto-sans-sc（内置 Noto）+ 本地 `public/fonts/WantedSansStd.otf`（@font-face 内置 Wanted Sans Std）。core 经 workspace 引用。

### 7.1 存储（仅 2 键）

- `taple2`：TableDocument JSON。
- `taple2_config`：UIConfig JSON（含 AI 连接、字体、tick、工具栏状态）。
zustand 中间件 debounce 300ms 落盘。

### 7.2 交互矩阵（全新）

| 操作 | 鼠标 | 键盘 | 触屏 |
|---|---|---|---|
| 选 cell | 单击 | 方向键移动 | tap |
| 选多 cell | Shift+单击 / 框拖 | Shift+方向键 | 双指框选 |
| 编辑文本 | 双击 | Enter | double-tap |
| 退出编辑 | 单击外部 | Esc | tap 外部 |
| 选 run 片段 | 编辑态拖选 | Shift+←→ | 编辑态长按拖选 |
| 上下文菜单（合并/分离/插删行列） | 右键 | Ctrl+M 合并 / Ctrl+Shift+M 分离 | long-press |
| 撤销/重做 | 工具栏 | Ctrl+Z / Ctrl+Y | 三指轻扫 |
| 调行高列宽 | 拖 edge handle（draggable） | Alt+方向键 | 拖 handle |
| 缩放画布 | Ctrl+滚轮 | Ctrl+± | pinch |
| 清内容 | — | Del | 菜单项 |
| 粗/斜/下划线 | 工具栏 | Ctrl+B/I/U | 工具栏 |

### 7.3 工具栏状态机

`selection=null` → 全局区：默认行高/列宽、tick、四表头开关+扩展配置、字体、主题。
`selection={cells}` → 局部区：align/valign/padding/bg + 合并/分离按钮。
`selection={runs}` → 文本区：fontFamily/size/B/I/U/S/色/link。
三区互斥切换，Inspector 面板复用同一组件树。

### 7.4 WYSIWYG 编辑

- 编辑态在 cell bbox 上叠加 contenteditable 层：DOM = layout 输出的 unit block 序列（每 block 宽=unit 宽），block 内每 run slice 一个 styled span；外层 `clip-path` = shape polygon。
- 输入：`beforeinput` 映射为 runs 编辑 op → 重跑 layout → 重建 block DOM → 依据 (runId, offset) 锚恢复 caret。
- IME：compositionstart→end 期间仅记录、不重建 DOM。
- 拖选 run → 生成 `{cellId, range}` 选区供工具栏局部样式。

### 7.5 AI（Vercel AI SDK，仅 OpenAI 兼容）

```ts
const provider = createOpenAICompatible({
    name: 'custom',
    baseURL: cfg.ai.baseURL,
    apiKey: cfg.ai.apiKey,
});
```

工具（zod schema）：

```ts
const tools = {
    getTable: tool({
        description: '返回当前表格文档 JSON 摘要',
        inputSchema: z.object({}),
        execute: async () => summarize(doc()),
    }),
    editTable: tool({
        description: '以 op 序列增量编辑表格（merge/split/setRuns/insertRow...）',
        inputSchema: z.object({ ops: z.array(OpSchema), note: z.string() }),
        execute: async ({ ops }) => stage(applyOps(ops)),
    }),
    generateTable: tool({
        description: '生成全量新表格文档替换当前（进入预览）',
        inputSchema: z.object({ document: DocSchema, note: z.string() }),
        execute: async ({ document }) => stage(validate(document)),
    }),
};
```

- staging 预览：execute 不直接 commit，写入 `store.staging`；画布叠加虚线预览层；聊天消息内渲染 `<TablePreview>` 缩略卡（canvas adapter）+ [应用]/[丢弃] 按钮；应用后入 undo 栈。
- 系统提示词（自写，内置于 ai.ts）：角色=表格编辑助手；说明 polyomino/headers/ticks 数据模型与 op 语义；要求先 getTable 再 editTable；生成时保证 validate 通过。
- 流式：`useChat({ transport: new DefaultChatTransport({ api: '/api/ai' }) })`？→ 无服务端：前端直连 baseURL（docs 注明 CORS 需提供方允许；否则可选 vite dev proxy `/ai-proxy`）。

### 7.6 目录结构

```
taple2/
├─ PLAN.md / README.md
├─ package.json (pnpm workspace)
├─ packages/core/src/*.ts + docs/core.md
└─ apps/web/src/{main.tsx, store.ts, ai.ts, wysiwyg.ts,
    components/{Canvas,Toolbar,Inspector,ChatPanel,TablePreview}.tsx, fonts.css}
```

## 8. 里程碑

| # | 内容 | 估时 |
|---|---|---|
| M0 | workspace 脚手架、字体、存储骨架 | 0.5d |
| M1 | types/validate/geometry/headers 几何与 ticks | 1.5d |
| M2 | layout-text + scene + svg adapter（render 模式） | 1.5d |
| M3 | reactive + ops + undo | 1.5d |
| M4 | editable：选区、WYSIWYG、工具栏联动 | 2d |
| M5 | draggable | 1d |
| M6 | web UI 整合、 Inspector、存储 | 1.5d |
| M7 | AI 聊天 + staging 预览 | 1d |
| M8 | docs/core.md、README、测试、收尾 | 1d |

## 9. 验收清单

- L/T/O 形合并渲染，文本不越界（含 O 形洞）。
- 交点刻度九形态正确；合并区内部无刻度；无 ─│ 完整线（sep 除外）。
- 四表头开关/堆叠空缺/断线+内向 tick 正确；扩展约束四条全部生效且 UI 同步禁用。
- 四模式 API 可独立调用；core 无 DOM 硬依赖（jsdom 可跑单测）。
- merge 内容拼接、split 连通块与内容归属、插删行列 stretch 行为符合 §6。
- 键/鼠/触三套交互全可用；工具栏三态切换正确。
- 仅 `taple2`、`taple2_config` 两键；刷新不丢。
- AI 三工具 + 预览卡 + 应用/丢弃闭环。

## 10. 风险与开放问题

- 扩展格"作为对着表头的表头"的细节渲染以 §5.4 规格为准，如与预期不符在 M1 末评审调整。
- O 形多 span 阅读顺序为约定值，docs 明示。
- 前端直连 AI 的 CORS 依赖提供方；预留 vite proxy 方案。
- Wanted Sans Std 授权文件需用户自备放入 `public/fonts/`。

---

```
taple2/
├── package.json
├── tsconfig.base.json
├── PLAN.md
├── README.md
├── packages/core/
│   ├── package.json
│   ├── tsconfig.json
│   ├── docs/CORE.md
│   └── src/
│       ├── types.ts
│       ├── geometry.ts
│       ├── text.ts
│       ├── model.ts
│       ├── render.ts
│       ├── core.ts
│       └── index.ts
└── apps/web/
    ├── package.json
    ├── tsconfig.json
    ├── vite.config.ts
    ├── index.html
    ├── public/fonts/README.md
    └── src/
        ├── main.tsx
        ├── styles.css
        ├── state.ts
        ├── seed.ts
        ├── ai.ts
        ├── ui.tsx
        ├── Toolbar.tsx
        ├── Panel.tsx
        └── App.tsx
```

#### `package.json`

```json
{
    "name": "taple2",
    "private": true,
    "version": "2.0.0",
    "type": "module",
    "workspaces": ["packages/*", "apps/*"],
    "scripts": {
        "dev": "npm run dev -w @taple2/web",
        "build": "npm run build -w @taple2/core && npm run build -w @taple2/web",
        "typecheck": "tsc -p packages/core/tsconfig.json --noEmit && tsc -p apps/web/tsconfig.json --noEmit"
    }
}
```

#### `tsconfig.base.json`

```json
{
    "compilerOptions": {
        "target": "ES2022",
        "module": "ESNext",
        "moduleResolution": "Bundler",
        "lib": ["ES2022", "DOM", "DOM.Iterable"],
        "strict": true,
        "skipLibCheck": true,
        "esModuleInterop": true,
        "resolveJsonModule": true,
        "isolatedModules": true,
        "forceConsistentCasingInFileNames": true,
        "noUnusedLocals": false
    }
}
```

#### `PLAN.md`

```markdown
# Taple² 开发计划（PLAN）

> 特色简约表格：核心渲染库（`@taple2/core`，纯 TypeScript，与网页解耦）+ Web 应用（`@taple2/web`）。
> 不兼容旧版（old/ 仅作视觉参考：角刻度表体、堆叠表头、断线式分隔）。全新数据结构，围绕「多联骨牌（Polyomino）合并」设计。

## 1. 目标与验收
- 表体任意四连通（上下左右，不含对角）格子可合并为 L / T / O / 环形等异形；文本必须完整落在异形容器内（自研流式排版引擎，逐行带区间的贪心断行，含 CJK 逐字、拉丁按词、硬拆超长词、溢出省略号、垂直/水平对齐）。
- 表体内部无长直线，仅在格点绘制 ┌┬┐├┼┤└┴┘ 角刻度：某臂存在 ⇔ 该臂两侧格子属于不同单元格（同合并域不分割）。
- 表头/表体之间为直线；表头轨道内部分隔「向内突出为刻度、向外表现为断线（gap）」。
- 四向表头（上/下/左/右）独立开关、可堆叠多轨、每轨允许空格（null）。
- 扩展表头：仅左/右表头可向上/下角部扩展；扩展方向上的表头必须启用；扩展格作为该侧表头的「表头」（角部标签）。上/下表头不可扩展。
- 核心库 4 模式：render（仅渲染）⊂ reactive（事件监听）⊂ editable（选区/编辑）⊂ draggable（拖移/行列宽调整）。
- 富文本链 `RichTextRun[]` 拼接渲染；编辑 WYSIWYG（画布内插字、光标、IME 组合实时上屏）。
- Web：内置 Wanted Sans Std（本地 OTF）+ Noto Sans SC；localStorage 仅 `taple2`、`taple2_config` 两键；未选中→工具栏调全局，选中单元格/文本片段→调局部；AI 用 Vercel AI SDK（仅 OpenAI 兼容端点），工具 get_table / edit_table / create_table，聊天内画布预览 + 可撤销。
- 验收：首屏种子表即展示全部特色；合并/孤立/增删行列语义正确且可 undo；四种模式可切换演示；桌面/移动布局无遮挡溢出；重复交互不泄漏监听器/循环。

## 2. 数据结构（全新）
```ts
TableDoc {
    version: 2; rows; cols;
    colWidths: number[]; rowHeights: number[];
    grid: ID[][];                    // 每个槽位存单元格 ID；同 ID 的槽位集合 = 一个（异形）单元格
    cells: Record<ID, Cell>;         // Cell = { runs: RichTextRun[], style?, runStyle? }
    headers: { top|bottom|left|right: HeaderConfig };
    style: GlobalStyle;              // 字体/字号/线色/线宽/刻度长/断口宽/边距/表头宽/强调色…
}
HeaderConfig { enabled; tracks: (ID|null)[][]; extend?; ext?: { top: (ID|null)[][]; bottom: (ID|null)[][] } }
```
- 合并 = 把槽位指向同一 ID；形状由槽位集合导出（轮廓 marching-edges、行游程分解）。天然支持任意 polyomino，无需 anchor+span。
- 表头轨道是一维同款结构：连续同 ID = 跨格；null = 空格。
- `ext[ownTrack][perpTrack]` 存角部扩展格；渲染时拼接为「延长轨道」，复用同一套画线算法。

## 3. 关键算法
| 主题 | 方案 |
|---|---|
| 连通性 | 4 邻域 BFS；`components()` 求连通分量 |
| 轮廓 | 每槽外边生成有向边 → 起点映射链接（分歧点按右转优先）→ Path2D；填充用槽位矩形 nonzero 并集（O 形洞自动留空） |
| 异形文本 | 行游程矩形 → 按行分组生成候选「行带」（每带含 1..n 个水平区间）→ 词元贪心流入；valign 两遍法（先计占用带数再偏移）；水平对齐按区间组平移；测量缓存 font+text |
| 表头画线 | 每条线：基线 − 外侧轨道分隔处的 gap + 内侧轨道分隔处向内 tick；表体分隔线只画 gap（tick 由表体角刻度层的边缘内臂承担，避免重复） |
| 表体刻度 | 遍历 (rows+1)×(cols+1) 格点，四臂各自判断两侧 ID 是否不同；臂长 clamp 到相邻格尺寸的一半 |
| 拖移 | 源域整体平移；被目标区触碰的外域整体让位；空出的槽位按行主序回填让位内容，多余并入末格；normalize 收尾 |

## 4. 操作语义（必须实现）
- **合并**：选区触到的域整体吸收；并集必须四连通否则拒绝；内容按行主序拼接（空格连接），保留首域 ID/样式。
- **孤立**（Alt+点击 / 按钮）：该槽脱离原域成为新空格；剩余部分若断连 → 拆分连通分量，内容留在行主序首分量，其余为空。
- **拆分**：选中域全部还原为单格，内容留首槽。
- **插入行/列**：逐列/行看两侧槽位，若同 ID → 新槽加入该域（域随插入生长）；否则新建独立格。表头轨道同规则（同 ID 延续，否则 null）。
- **删除行/列**：域失去全部槽位 → 删除单元格；断连 → 分量拆分（内容留首）。表头轨道 splice 后同 ID 自然重新相邻 = 跨度自动愈合。
- **历史**：快照式 undo/redo（80 步）；滑杆/连续编辑按 label+900ms 合并；编辑会话整体一步；AI 应用记录 mark，可一键回滚。

## 5. 交互设计
| 输入 | 行为 |
|---|---|
| 鼠标 | 点击选中；拖拽框选；Shift 扩选；Ctrl/Cmd 加选；双击进入编辑；编辑内拖动选文本；Alt+点击孤立；draggable 下按住拖移域；表头分隔线 ±5px 拖拽调行高/列宽；滚轮平移，Ctrl+滚轮缩放（指向锚点）；中键/空格拖拽平移；自绘滚动条可拖 |
| 键盘 | 方向键移动/Shift 扩选/Ctrl 跳边缘；Enter/F2 编辑；编辑内 Enter 结束、Shift+Enter 换行；Tab 下一格；Esc 退出/清选；Delete 清空；直接打字替换进入编辑；Ctrl+A/B/I/U/M/Shift+M/C/V/X/Z/Y/±；IME 组合实时上屏 |
| 触屏 | 点按选中；双击编辑；editable 拖动框选；render/reactive 单指平移；双指捏合缩放+平移；draggable 长按 380ms 起拖（震动反馈）；编辑时隐藏 textarea 唤起系统键盘 |
| 作用域 | 无选区→全局工具栏；有选区→单元格局部；编辑中有文本范围→片段局部（工具栏显示作用域徽标） |

## 6. 渲染与性能
- Canvas2D，单 rAF 循环 + 脏标记（空闲不重绘；编辑光标闪烁/拖拽时才连续）；DPR 上限 2；测量缓存上限 6000；文本布局按 doc 版本缓存供命中测试。
- 缩放 0.35–3；内容超出视口时绘制主题化滚动条（轨道/滑块/悬停态取自调色板）。
- 导出 PNG（2x 离屏静态渲染）与 JSON；导入校验 + normalize。

## 7. Web 应用
- 布局：顶栏（品牌┼/撤销重做/缩放/导出/主题/AI 开关）→ 工具栏（作用域感知，横向滚动，>7 个实时调节器 + 随机/重置/导出）→ 画布主区 + 右侧面板（结构 / AI）→ 状态栏（行列、选区、悬停回显＝reactive 证明、模式切换、保存指示）。
- 存储：`taple2`（doc，防抖 450ms）、`taple2_config`（主题/模式/AI 配置/面板态）。载入失败回退种子表。
- 字体：`@font-face` Wanted Sans Std 指向 `public/fonts/WantedSansStd-Regular.otf`（OFL，用户放置文件，缺失时回退链不破坏）；Noto Sans SC 走 Google Fonts CSS；`document.fonts.ready` 后重绘。
- AI：`ai@5` + `@ai-sdk/openai-compatible`，浏览器内 `streamText`（`createOpenAICompatible({baseURL,apiKey}).chatModel(model)`，`stopWhen: stepCountIs(6)`，工具 `inputSchema: jsonSchema(...)` 免 zod）。工具在客户端 execute：edit_table 走 `core.transact` 批量 op（校验失败返回错误供模型自纠）；create_table 全文档替换；预览用核心 render 模式静态绘制缩略图；每卡带「回滚」。系统提示词自写（中文，含 schema 摘要/四连通约束/0 基索引/配色纪律）。CORS 需端点放行（文档注明）。
- 调色板（纸墨印刷 × 工程制图）：纸白 #f4efe4 / 墨 #1c1e22 主导；朱红 #e34234（强调/危险）、电蓝 #2456e6（信息）、竹绿 #178a4c（成功）、琥珀 #d97706（警告）、洋红 #c9367f（标签）；暖中性分层 surface/overlay/scrim；暗色「墨」主题整套切换。纹理颗粒 + 点阵背景 + 分级入场动画（respect reduced-motion）。

## 8. 里程碑
1. M1 核心：types/geometry/text/model（含全部语义 + 单测式自检种子）。
2. M2 渲染：布局/表头画线/角刻度/异形文本/选区/滚动条/静态导出。
3. M3 交互：四模式、编辑+IME、拖移、调宽、剪贴板、历史。
4. M4 Web：布局/工具栏/面板/存储/字体/主题/种子。
5. M5 AI：SDK 接线/三工具/预览/回滚/错误面。
6. M6 打磨与测试清单： resize/重复交互/重放/移动端/导入导出/断连修复/空表/极端字号；修复后回归。

## 9. 风险与对策
- 异形文本溢出 → 构造性保证（区间内放置）+ 合并域 Path2D 裁剪双保险。
- IME 差异 → compositionstart/update/end 全量重排 + 隐藏输入框跟随光标。
- AI 生成非法 doc → validate/normalize + 错误回传重试；应用前快照可回滚。
- 字体缺失 → 回退链 + fonts.ready 重绘，不阻塞首屏。
```

#### `README.md`

```markdown
# 表² Taple²

特色简约表格：异形合并（L/T/O/环）、角刻度分隔、四向可堆叠表头 + 角部扩展表头。

## 运行
```bash
npm install
npm run dev        # http://localhost:5173
```

## 结构
- `packages/core` — 独立 TypeScript 渲染库（render / reactive / editable / draggable），文档见 `packages/core/docs/CORE.md`。
- `apps/web` — 编辑器应用（WYSIWYG、全局/局部样式工具栏、AI 助手、localStorage 持久化）。
- `PLAN.md` — 完整开发计划。

## 字体
将 `WantedSansStd-Regular.otf` 放入 `apps/web/public/fonts/`（见该目录 README）；Noto Sans SC 在线加载，均带回退。

## AI
右侧面板 → AI → 设置：填 OpenAI 兼容 `Base URL / API Key / Model`（端点需允许浏览器 CORS）。
```

#### `packages/core/package.json`

```json
{
    "name": "@taple2/core",
    "version": "2.0.0",
    "type": "module",
    "main": "./src/index.ts",
    "types": "./src/index.ts",
    "exports": { ".": "./src/index.ts" },
    "scripts": {
        "build": "tsc -p tsconfig.json",
        "typecheck": "tsc -p tsconfig.json --noEmit"
    },
    "devDependencies": { "typescript": "^5.6.3" }
}
```

#### `packages/core/tsconfig.json`

```json
{
    "extends": "../../tsconfig.base.json",
    "compilerOptions": { "outDir": "dist", "declaration": true, "noEmit": false },
    "include": ["src"]
}
```

#### `packages/core/src/types.ts`

```ts
export type ID = string;
export type Mode = 'render' | 'reactive' | 'editable' | 'draggable';
export type Zone = 'body' | 'top' | 'bottom' | 'left' | 'right' | 'corner';
export type Corner = 'tl' | 'tr' | 'bl' | 'br';
export type HAlign = 'left' | 'center' | 'right';
export type VAlign = 'top' | 'middle' | 'bottom';

export interface RunStyle {
    bold?: boolean;
    italic?: boolean;
    underline?: boolean;
    strike?: boolean;
    color?: string;
    bg?: string;
    size?: number;
    font?: string;
}

export interface RichTextRun {
    text: string;
    style?: RunStyle;
}

export interface CellStyle {
    align?: HAlign;
    valign?: VAlign;
    bg?: string;
    padding?: number;
}

export interface Cell {
    runs: RichTextRun[];
    style?: CellStyle;
    runStyle?: RunStyle;
}

export interface HeaderConfig {
    enabled: boolean;
    tracks: (ID | null)[][];
    extend?: boolean;
    ext?: { top: (ID | null)[][]; bottom: (ID | null)[][] };
}

export interface GlobalStyle {
    font: string;
    size: number;
    color: string;
    bg: string;
    lineColor: string;
    lineWidth: number;
    tick: number;
    gap: number;
    padding: number;
    cellPadding: number;
    headerBreadth: number;
    headerBg: string;
    headerColor: string;
    headerSize: number;
    accent: string;
    align: HAlign;
    valign: VAlign;
    rowHeight: number;
    colWidth: number;
    showGrid: boolean;
}

export interface TableDoc {
    version: 2;
    rows: number;
    cols: number;
    colWidths: number[];
    rowHeights: number[];
    grid: ID[][];
    cells: Record<ID, Cell>;
    headers: { top: HeaderConfig; bottom: HeaderConfig; left: HeaderConfig; right: HeaderConfig };
    style: GlobalStyle;
}

export interface Sel {
    zone: Zone;
    track: number;
    corner?: Corner;
    a: [number, number];
    b: [number, number];
    extra: string[];
}

export interface Ref {
    zone: Zone;
    track: number;
    r: number;
    c: number;
    id: ID | null;
    corner?: Corner;
}

export interface Rect { x: number; y: number; w: number; h: number; }

export const DEFAULT_STYLE: GlobalStyle = {
    font: "'Wanted Sans Std','Noto Sans SC',system-ui,sans-serif",
    size: 13,
    color: '#1c1e22',
    bg: '#f7f3ea',
    lineColor: '#2a2c30',
    lineWidth: 1.4,
    tick: 12,
    gap: 10,
    padding: 28,
    cellPadding: 8,
    headerBreadth: 40,
    headerBg: 'rgba(28,30,34,0.035)',
    headerColor: '#6b675c',
    headerSize: 12,
    accent: '#e34234',
    align: 'left',
    valign: 'middle',
    rowHeight: 68,
    colWidth: 96,
    showGrid: false
};
```

#### `packages/core/src/geometry.ts`

```ts
import type { Rect } from './types';

export type Pt = [number, number];
export const k = (r: number, c: number): string => r + ',' + c;
export const pk = (s: string): Pt => s.split(',').map(Number) as Pt;
const DIRS: Pt[] = [[1, 0], [-1, 0], [0, 1], [0, -1]];

export function components(slots: Pt[]): Pt[][] {
    const set = new Set(slots.map(([r, c]) => k(r, c)));
    const out: Pt[][] = [];
    while (set.size) {
        const first = pk(set.values().next().value as string);
        const comp: Pt[] = [];
        const stack = [first];
        set.delete(k(first[0], first[1]));
        while (stack.length) {
            const [r, c] = stack.pop()!;
            comp.push([r, c]);
            for (const [dr, dc] of DIRS) {
                const kk = k(r + dr, c + dc);
                if (set.has(kk)) { set.delete(kk); stack.push([r + dr, c + dc]); }
            }
        }
        comp.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
        out.push(comp);
    }
    return out;
}

export function connected(slots: Pt[]): boolean {
    return slots.length <= 1 || components(slots).length === 1;
}

export interface RowRun { r: number; c0: number; c1: number; }

export function rowRuns(slots: Pt[]): RowRun[] {
    const byRow = new Map<number, number[]>();
    for (const [r, c] of slots) {
        if (!byRow.has(r)) byRow.set(r, []);
        byRow.get(r)!.push(c);
    }
    const runs: RowRun[] = [];
    for (const [r, cs] of [...byRow.entries()].sort((a, b) => a[0] - b[0])) {
        cs.sort((a, b) => a - b);
        let s = cs[0], p = cs[0];
        for (let i = 1; i <= cs.length; i++) {
            if (i < cs.length && cs[i] === p + 1) { p = cs[i]; continue; }
            runs.push({ r, c0: s, c1: p + 1 });
            if (i < cs.length) { s = cs[i]; p = cs[i]; }
        }
    }
    return runs;
}

export function slotsRect(slots: Pt[], X: number[], Y: number[]): Rect {
    let r0 = Infinity, c0 = Infinity, r1 = -1, c1 = -1;
    for (const [r, c] of slots) { r0 = Math.min(r0, r); c0 = Math.min(c0, c); r1 = Math.max(r1, r); c1 = Math.max(c1, c); }
    return { x: X[c0], y: Y[r0], w: X[c1 + 1] - X[c0], h: Y[r1 + 1] - Y[r0] };
}

export function fillPath(slots: Pt[], X: number[], Y: number[]): Path2D {
    const p = new Path2D();
    for (const [r, c] of slots) p.rect(X[c], Y[r], X[c + 1] - X[c], Y[r + 1] - Y[r]);
    return p;
}

export function outlinePath(slots: Pt[], X: number[], Y: number[]): Path2D {
    const set = new Set(slots.map(([r, c]) => k(r, c)));
    const has = (r: number, c: number): boolean => set.has(k(r, c));
    type E = { x1: number; y1: number; x2: number; y2: number; dx: number; dy: number };
    const starts = new Map<string, E[]>();
    const add = (x1: number, y1: number, x2: number, y2: number): void => {
        const e = { x1, y1, x2, y2, dx: Math.sign(x2 - x1), dy: Math.sign(y2 - y1) };
        const kk = x1 + '|' + y1;
        if (!starts.has(kk)) starts.set(kk, []);
        starts.get(kk)!.push(e);
    };
    for (const [r, c] of slots) {
        const x0 = X[c], x1 = X[c + 1], y0 = Y[r], y1 = Y[r + 1];
        if (!has(r - 1, c)) add(x0, y0, x1, y0);
        if (!has(r, c + 1)) add(x1, y0, x1, y1);
        if (!has(r + 1, c)) add(x1, y1, x0, y1);
        if (!has(r, c - 1)) add(x0, y1, x0, y0);
    }
    const path = new Path2D();
    let total = 0;
    for (const list of starts.values()) total += list.length;
    while (total > 0) {
        let seed: E | null = null;
        for (const list of starts.values()) { if (list.length) { seed = list[0]; break; } }
        if (!seed) break;
        path.moveTo(seed.x1, seed.y1);
        let e: E | null = seed;
        let guard = total + 4;
        while (e && guard-- > 0) {
            const list = starts.get(e.x1 + '|' + e.y1)!;
            list.splice(list.indexOf(e), 1);
            total--;
            path.lineTo(e.x2, e.y2);
            const next = starts.get(e.x2 + '|' + e.y2);
            if (!next || !next.length) break;
            const dx = e.dx, dy = e.dy;
            const score = (n: E): number => (n.dx === -dy && n.dy === dx) ? 0 : (n.dx === dx && n.dy === dy) ? 1 : 2;
            next.sort((a, b) => score(a) - score(b));
            e = next[0];
        }
        path.closePath();
    }
    return path;
}
```

#### `packages/core/src/text.ts`

```ts
import type { RichTextRun, RunStyle, HAlign, VAlign, GlobalStyle, Rect } from './types';

const mctx = document.createElement('canvas').getContext('2d')!;
const mcache = new Map<string, number>();

export function measure(text: string, font: string): number {
    const key = font + '\u0000' + text;
    let w = mcache.get(key);
    if (w === undefined) {
        mctx.font = font;
        w = mctx.measureText(text).width;
        if (mcache.size > 6000) mcache.clear();
        mcache.set(key, w);
    }
    return w;
}

export function fontOf(st: RunStyle, base: { font: string; size: number }, weight = 400): string {
    return `${st.italic ? 'italic ' : ''}${st.bold ? 700 : weight} ${st.size ?? base.size}px ${st.font ?? base.font}`;
}

export function plainOf(runs: RichTextRun[]): string {
    return runs.map(r => r.text).join('');
}

export function coalesce(runs: RichTextRun[]): RichTextRun[] {
    const out: RichTextRun[] = [];
    for (const r of runs) {
        if (!r.text) continue;
        const last = out[out.length - 1];
        if (last && JSON.stringify(last.style ?? {}) === JSON.stringify(r.style ?? {})) last.text += r.text;
        else out.push({ text: r.text, style: r.style ? { ...r.style } : undefined });
    }
    return out;
}

export function splitAt(runs: RichTextRun[], pos: number): [RichTextRun[], RichTextRun[]] {
    const L: RichTextRun[] = [], R: RichTextRun[] = [];
    let i = 0;
    for (const r of runs) {
        const end = i + r.text.length;
        if (end <= pos) L.push({ ...r });
        else if (i >= pos) R.push({ ...r });
        else {
            const cut = pos - i;
            L.push({ text: r.text.slice(0, cut), style: r.style });
            R.push({ text: r.text.slice(cut), style: r.style });
        }
        i = end;
    }
    return [L, R];
}

export function insertText(runs: RichTextRun[], pos: number, text: string, style?: RunStyle): RichTextRun[] {
    const [L, R] = splitAt(runs, pos);
    const st = style ?? (L.length ? L[L.length - 1].style : R[0]?.style);
    return coalesce([...L, { text, style: st ? { ...st } : undefined }, ...R]);
}

export function deleteRange(runs: RichTextRun[], a: number, b: number): RichTextRun[] {
    if (a > b) [a, b] = [b, a];
    const [L] = splitAt(runs, a);
    const [, R] = splitAt(runs, b);
    return coalesce([...L, ...R]);
}

export function formatRange(runs: RichTextRun[], a: number, b: number, patch: RunStyle): RichTextRun[] {
    if (a > b) [a, b] = [b, a];
    const total = plainOf(runs).length;
    if (a === b || total === 0) return runs;
    a = Math.max(0, a); b = Math.min(total, b);
    const [L, rest] = splitAt(runs, a);
    const [M, R] = splitAt(rest, b - a);
    return coalesce([...L, ...M.map(r => ({ text: r.text, style: { ...r.style, ...patch } })), ...R]);
}

export function styleAt(runs: RichTextRun[], pos: number): RunStyle {
    let i = 0;
    for (const r of runs) {
        if (pos > i && pos <= i + r.text.length) return r.style ?? {};
        i += r.text.length;
    }
    return runs[runs.length - 1]?.style ?? {};
}

export function stepPos(text: string, pos: number, dir: 1 | -1): number {
    if (dir === 1) {
        if (pos >= text.length) return text.length;
        const cp = text.codePointAt(pos)!;
        return pos + (cp > 0xffff ? 2 : 1);
    }
    if (pos <= 0) return 0;
    const cp = text.codePointAt(pos - 2);
    return pos - (cp !== undefined && cp > 0xffff && pos >= 2 ? 2 : 1);
}

export interface Band { y: number; h: number; intervals: { x0: number; x1: number }[]; }
export interface Glyph {
    x: number; y: number; w: number; bandY: number; text: string;
    font: string; fill: string; size: number; st: RunStyle; start: number; end: number;
}
export interface TextLayout { glyphs: Glyph[]; bands: Band[]; used: number; overflow: boolean; total: number; lineH: number; plain: string; }

interface Token { text: string; start: number; end: number; w: number; font: string; fill: string; size: number; st: RunStyle; nl: boolean; sp: boolean; }

function tokenize(runs: RichTextRun[], base: { font: string; size: number; color: string }): { tokens: Token[]; plain: string } {
    const plain = plainOf(runs);
    const chars: { ch: string; st: RunStyle }[] = [];
    for (const r of runs) for (const ch of r.text) chars.push({ ch, st: r.style ?? {} });
    const cls = (ch: string): number => ch === '\n' ? 0 : ch === ' ' || ch === '\t' ? 1 : /[A-Za-z0-9_@#$%&*+\-./:;=?!'"()[\]{}\\<>~^|]/.test(ch) ? 2 : 3;
    const tokens: Token[] = [];
    let i = 0;
    while (i < chars.length) {
        const c0 = chars[i];
        const cl = cls(c0.ch);
        let j = i + 1;
        if (cl === 2) while (j < chars.length && cls(chars[j].ch) === 2 && JSON.stringify(chars[j].st) === JSON.stringify(c0.st)) j++;
        const text = chars.slice(i, j).map(c => c.ch).join('');
        const font = fontOf(c0.st, base);
        tokens.push({
            text, start: i, end: j, w: measure(text, font), font,
            fill: c0.st.color ?? base.color, size: c0.st.size ?? base.size, st: c0.st,
            nl: cl === 0, sp: cl === 1
        });
        i = j;
    }
    return { tokens, plain };
}

export function layoutText(runs: RichTextRun[], bands: Band[], o: { align: HAlign; valign: VAlign; base: { font: string; size: number; color: string }; lineH: number }): TextLayout {
    const { tokens, plain } = tokenize(runs, o.base);
    const total = plain.length;
    if (!bands.length) return { glyphs: [], bands, used: 0, overflow: total > 0, total, lineH: o.lineH, plain };

    const pass = (startBand: number): { glyphs: Glyph[]; used: number; overflow: boolean } => {
        const glyphs: Glyph[] = [];
        let bi = startBand, ii = 0;
        if (bi >= bands.length) return { glyphs, used: 0, overflow: tokens.length > 0 };
        let x = bands[bi].intervals[0].x0;
        let atLineStart = true;
        const advance = (): boolean => {
            ii++;
            if (ii >= bands[bi].intervals.length) { bi++; ii = 0; }
            if (bi >= bands.length) return false;
            x = bands[bi].intervals[ii].x0;
            atLineStart = true;
            return true;
        };
        const nextBand = (): boolean => { bi++; ii = 0; if (bi >= bands.length) return false; x = bands[bi].intervals[0].x0; atLineStart = true; return true; };
        let overflow = false;
        let ti = 0;
        const queue = [...tokens];
        while (ti < queue.length) {
            const t = queue[ti];
            if (t.nl) { ti++; if (!nextBand()) { overflow = ti < queue.length; break; } continue; }
            const iv = bands[bi].intervals[ii];
            const avail = iv.x1 - iv.x0;
            if (t.sp && atLineStart) { ti++; continue; }
            if (x + t.w <= iv.x1 + 0.01) {
                if (!t.sp || x > iv.x0 || !atLineStart) {
                    glyphs.push({ x, y: bands[bi].y + (bands[bi].h - t.size) / 2 + t.size * 0.82, w: t.w, bandY: bands[bi].y, text: t.text, font: t.font, fill: t.fill, size: t.size, st: t.st, start: t.start, end: t.end });
                    atLineStart = false;
                }
                x += t.w;
                ti++;
                continue;
            }
            if (t.text.length > 1 && avail > 0) {
                const parts: Token[] = [];
                let acc = '', accStart = t.start;
                for (const ch of t.text) {
                    const cw = measure(ch, t.font);
                    if (acc && measure(acc + ch, t.font) > avail) {
                        parts.push({ ...t, text: acc, start: accStart, end: accStart + acc.length, w: measure(acc, t.font), nl: false, sp: false });
                        accStart += acc.length;
                        acc = ch;
                    } else acc += ch;
                }
                if (acc) parts.push({ ...t, text: acc, start: accStart, end: accStart + acc.length, w: measure(acc, t.font), nl: false, sp: false });
                queue.splice(ti, 1, ...parts);
                continue;
            }
            if (t.w <= avail && x === iv.x0) {
                glyphs.push({ x, y: bands[bi].y + (bands[bi].h - t.size) / 2 + t.size * 0.82, w: t.w, bandY: bands[bi].y, text: t.text, font: t.font, fill: t.fill, size: t.size, st: t.st, start: t.start, end: t.end });
                x += t.w; ti++; atLineStart = false;
                continue;
            }
            if (!advance()) { overflow = true; break; }
        }
        const groups = new Map<string, Glyph[]>();
        for (const g of glyphs) {
            let key = '';
            for (let b = startBand; b < bands.length; b++) {
                if (Math.abs(bands[b].y - g.bandY) < 0.01) {
                    for (let n = 0; n < bands[b].intervals.length; n++) {
                        const iv = bands[b].intervals[n];
                        if (g.x >= iv.x0 - 0.01 && g.x <= iv.x1 + 0.01) { key = b + ':' + n; break; }
                    }
                }
                if (key) break;
            }
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key)!.push(g);
        }
        if (o.align !== 'left') {
            for (const [key, gs] of groups) {
                if (!key) continue;
                const [b, n] = key.split(':').map(Number);
                const iv = bands[b].intervals[n];
                const minX = Math.min(...gs.map(g => g.x));
                const maxX = Math.max(...gs.map(g => g.x + g.w));
                const shift = o.align === 'center' ? (iv.x0 + iv.x1 - minX - maxX) / 2 : iv.x1 - maxX;
                for (const g of gs) g.x += shift;
            }
        }
        if (overflow && glyphs.length) {
            const last = glyphs[glyphs.length - 1];
            const ew = measure('…', last.font);
            let ivx1 = Infinity;
            for (let b = startBand; b < bands.length; b++) if (Math.abs(bands[b].y - last.bandY) < 0.01) for (const iv of bands[b].intervals) if (last.x >= iv.x0 - 0.01 && last.x <= iv.x1 + 0.01) ivx1 = Math.min(ivx1, iv.x1);
            if (last.x + last.w + ew <= ivx1) glyphs.push({ ...last, x: last.x + last.w, w: ew, text: '…', start: total, end: total });
            else { last.text = '…'; last.w = ew; last.end = last.start; }
        }
        const used = glyphs.length ? Math.round((glyphs[glyphs.length - 1].bandY - bands[startBand].y) / o.lineH) + 1 : 0;
        let usedB = 0;
        for (let b = startBand; b < bands.length; b++) if (glyphs.some(g => Math.abs(g.bandY - bands[b].y) < 0.01)) usedB = b - startBand + 1;
        return { glyphs, used: Math.max(used, usedB), overflow };
    };

    let r = pass(0);
    if (o.valign !== 'top' && !r.overflow && r.used < bands.length) {
        const free = bands.length - r.used;
        const start = o.valign === 'middle' ? Math.floor(free / 2) : free;
        if (start > 0) r = pass(start);
    }
    return { ...r, bands, total, lineH: o.lineH, plain };
}

export function caretRect(l: TextLayout, pos: number, fallback: Rect): { x: number; y: number; h: number } {
    if (!l.glyphs.length) {
        const b = l.bands[0];
        return { x: b ? b.intervals[0].x0 : fallback.x + 4, y: b ? b.y + 2 : fallback.y + 4, h: l.lineH - 4 };
    }
    for (const g of l.glyphs) {
        if (pos >= g.start && pos < g.end) {
            const pre = g.text.slice(0, pos - g.start);
            return { x: g.x + measure(pre, g.font), y: g.bandY + 2, h: l.lineH - 4 };
        }
    }
    const last = l.glyphs[l.glyphs.length - 1];
    if (pos >= last.end) return { x: last.x + last.w, y: last.bandY + 2, h: l.lineH - 4 };
    const first = l.glyphs[0];
    return { x: first.x, y: first.bandY + 2, h: l.lineH - 4 };
}

export function hitIndex(l: TextLayout, px: number, py: number): number {
    if (!l.glyphs.length) return 0;
    let band = l.glyphs.filter(g => py >= g.bandY && py < g.bandY + l.lineH);
    if (!band.length) {
        let best = l.glyphs[0], bd = Infinity;
        for (const g of l.glyphs) { const d = Math.abs(g.bandY + l.lineH / 2 - py); if (d < bd) { bd = d; best = g; } }
        band = l.glyphs.filter(g => g.bandY === best.bandY);
    }
    let target = band[band.length - 1];
    for (const g of band) if (px < g.x + g.w) { target = g; break; }
    if (px <= target.x) return target.start;
    if (px >= target.x + target.w) return target.end;
    let acc = '';
    for (const ch of target.text) {
        const w = measure(acc + ch, target.font);
        if (target.x + w > px) return target.start + acc.length;
        acc += ch;
    }
    return target.end;
}

export function bandsForRects(rects: Rect[], lineH: number, pad: number): Band[] {
    const bands: Band[] = [];
    const byRow = new Map<string, Rect[]>();
    for (const r of rects) {
        const key = r.y + ':' + r.h;
        if (!byRow.has(key)) byRow.set(key, []);
        byRow.get(key)!.push(r);
    }
    for (const [, rs] of [...byRow.entries()].sort((a, b) => parseFloat(a[0]) - parseFloat(b[0]))) {
        rs.sort((a, b) => a.x - b.x);
        const r0 = rs[0];
        const n = Math.max(0, Math.floor((r0.h - pad * 2) / lineH));
        for (let i = 0; i < n; i++) {
            const intervals = rs.map(r => ({ x0: r.x + pad, x1: r.x + r.w - pad })).filter(iv => iv.x1 - iv.x0 > 6);
            if (intervals.length) bands.push({ y: r0.y + pad + i * lineH, h: lineH, intervals });
        }
    }
    return bands;
}

export function maxSize(runs: RichTextRun[], base: number): number {
    let m = base;
    for (const r of runs) if (r.style?.size) m = Math.max(m, r.style.size);
    return m;
}

export function baseOf(s: GlobalStyle): { font: string; size: number; color: string } {
    return { font: s.font, size: s.size, color: s.color };
}
```

#### `packages/core/src/model.ts`

```ts
import type { TableDoc, Cell, ID, RichTextRun, RunStyle, CellStyle, GlobalStyle, Zone, Sel, Ref, HeaderConfig, Corner } from './types';
import { DEFAULT_STYLE } from './types';
import { components, connected, k, pk, type Pt } from './geometry';
import { coalesce, plainOf, insertText, deleteRange, formatRange } from './text';

export const uid = (): ID => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3);
export const cloneDoc = (d: TableDoc): TableDoc => structuredClone(d);
export const mkCell = (runs: RichTextRun[] = [], style?: CellStyle): Cell => ({ runs: coalesce(runs), style });

export function mkDoc(rows: number, cols: number, style?: Partial<GlobalStyle>): TableDoc {
    const cells: Record<ID, Cell> = {};
    const grid: ID[][] = [];
    for (let r = 0; r < rows; r++) {
        const row: ID[] = [];
        for (let c = 0; c < cols; c++) { const id = uid(); cells[id] = mkCell(); row.push(id); }
        grid.push(row);
    }
    const hdr = (): HeaderConfig => ({ enabled: false, tracks: [] });
    return {
        version: 2, rows, cols,
        colWidths: Array(cols).fill(style?.colWidth ?? DEFAULT_STYLE.colWidth),
        rowHeights: Array(rows).fill(style?.rowHeight ?? DEFAULT_STYLE.rowHeight),
        grid, cells,
        headers: { top: hdr(), bottom: hdr(), left: hdr(), right: hdr() },
        style: { ...DEFAULT_STYLE, ...style }
    };
}

export function regionSlots(doc: TableDoc, id: ID): Pt[] {
    const out: Pt[] = [];
    for (let r = 0; r < doc.rows; r++) for (let c = 0; c < doc.cols; c++) if (doc.grid[r][c] === id) out.push([r, c]);
    return out;
}

function splitComponents(doc: TableDoc, slots: Pt[], keepContent: boolean): void {
    const comps = components(slots);
    comps.sort((a, b) => a[0][0] - b[0][0] || a[0][1] - b[0][1]);
    const src = doc.cells[doc.grid[comps[0][0][0]][comps[0][0][1]]];
    for (let i = 1; i < comps.length; i++) {
        const id = uid();
        doc.cells[id] = mkCell(keepContent && src ? src.runs.map(r => ({ ...r })) : [], src?.style ? { ...src.style } : undefined);
        for (const [r, c] of comps[i]) doc.grid[r][c] = id;
    }
}

export function normalize(doc: TableDoc): TableDoc {
    doc.rows = Math.max(1, Math.min(200, doc.rows));
    doc.cols = Math.max(1, Math.min(60, doc.cols));
    while (doc.rowHeights.length < doc.rows) doc.rowHeights.push(doc.style.rowHeight);
    while (doc.colWidths.length < doc.cols) doc.colWidths.push(doc.style.colWidth);
    doc.rowHeights.length = doc.rows;
    doc.colWidths.length = doc.cols;
    doc.grid = doc.grid.slice(0, doc.rows).map(r => r.slice(0, doc.cols));
    while (doc.grid.length < doc.rows) doc.grid.push(Array.from({ length: doc.cols }, () => uid()));
    const byId = new Map<ID, Pt[]>();
    for (let r = 0; r < doc.rows; r++) for (let c = 0; c < doc.cols; c++) {
        const id = doc.grid[r][c];
        if (!byId.has(id)) byId.set(id, []);
        byId.get(id)!.push([r, c]);
    }
    for (const [id, slots] of byId) {
        if (!doc.cells[id]) doc.cells[id] = mkCell();
        if (!connected(slots)) splitComponents(doc, slots, false);
    }
    for (const side of ['top', 'bottom', 'left', 'right'] as const) {
        const h = doc.headers[side];
        const axis = side === 'top' || side === 'bottom' ? doc.cols : doc.rows;
        h.tracks = h.tracks.map(t => {
            const tt = t.slice(0, axis);
            while (tt.length < axis) tt.push(null);
            const seen = new Map<ID, number>();
            for (let i = 0; i < tt.length; i++) {
                const id = tt[i];
                if (!id) continue;
                if (!doc.cells[id]) doc.cells[id] = mkCell();
                const last = seen.get(id);
                if (last !== undefined && last !== i - 1) {
                    const nid = uid();
                    doc.cells[nid] = mkCell(doc.cells[id].runs.map(r => ({ ...r })));
                    for (let j = i; j < tt.length && tt[j] === id; j++) tt[j] = nid;
                    seen.set(nid, i);
                } else seen.set(id, i);
            }
            return tt;
        });
        ensureExt(doc, side);
    }
    const used = new Set<ID>();
    for (const row of doc.grid) for (const id of row) used.add(id);
    for (const side of ['top', 'bottom', 'left', 'right'] as const) {
        const h = doc.headers[side];
        for (const t of h.tracks) for (const id of t) if (id) used.add(id);
        if (h.ext) for (const arr of [...h.ext.top, ...h.ext.bottom]) for (const id of arr) if (id) used.add(id);
    }
    for (const id of Object.keys(doc.cells)) if (!used.has(id)) delete doc.cells[id];
    return doc;
}

export function ensureExt(doc: TableDoc, side: 'top' | 'bottom' | 'left' | 'right'): void {
    const h = doc.headers[side];
    if (side !== 'left' && side !== 'right') return;
    if (!h.ext) h.ext = { top: [], bottom: [] };
    const sync = (arr: (ID | null)[][], n: number): (ID | null)[][] => {
        const out = h.tracks.map((_, j) => {
            const a = (arr[j] ?? []).slice(0, n);
            while (a.length < n) a.push(null);
            return a;
        });
        return out;
    };
    h.ext.top = sync(h.ext.top, doc.headers.top.tracks.length);
    h.ext.bottom = sync(h.ext.bottom, doc.headers.bottom.tracks.length);
    for (const arr of [...h.ext.top, ...h.ext.bottom]) for (const id of arr) if (id && !doc.cells[id]) doc.cells[id] = mkCell();
}

export function slotsOfSel(doc: TableDoc, sel: Sel): Pt[] {
    const set = new Map<string, Pt>();
    const [r0, c0] = [Math.min(sel.a[0], sel.b[0]), Math.min(sel.a[1], sel.b[1])];
    const [r1, c1] = [Math.max(sel.a[0], sel.b[0]), Math.max(sel.a[1], sel.b[1])];
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
        if (sel.zone === 'body' && r < doc.rows && c < doc.cols) set.set(k(r, c), [r, c]);
        if (sel.zone !== 'body' && sel.zone !== 'corner' && r === sel.track) set.set(k(r, c), [r, c]);
    }
    for (const e of sel.extra) set.set(e, pk(e));
    if (sel.zone === 'corner') return [sel.a];
    return [...set.values()].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}

export function refId(doc: TableDoc, zone: Zone, track: number, r: number, c: number, corner?: Corner): ID | null {
    if (zone === 'body') return doc.grid[r]?.[c] ?? null;
    if (zone === 'corner' && corner) {
        const side = corner === 'tl' || corner === 'bl' ? 'left' : 'right';
        const v = corner === 'tl' || corner === 'tr' ? 'top' : 'bottom';
        ensureExt(doc, side);
        return doc.headers[side].ext![v][c]?.[r] ?? null;
    }
    return doc.headers[zone as 'top'].tracks[track]?.[c] ?? null;
}

export function selIds(doc: TableDoc, sel: Sel): ID[] {
    const ids = new Set<ID>();
    for (const [r, c] of slotsOfSel(doc, sel)) {
        const id = sel.zone === 'body' ? doc.grid[r]?.[c] : refId(doc, sel.zone, sel.track, r, c, sel.corner);
        if (id) ids.add(id);
    }
    return [...ids];
}

export function mergeSel(doc: TableDoc, sel: Sel): string {
    const slots = slotsOfSel(doc, sel);
    if (slots.length < 2) throw new Error('至少选择两个格子才能合并');
    if (sel.zone === 'corner') throw new Error('角部扩展格不支持合并');
    if (sel.zone === 'body') {
        const ids = new Set(slots.map(([r, c]) => doc.grid[r][c]));
        const all: Pt[] = [];
        for (const id of ids) all.push(...regionSlots(doc, id));
        const uniq = [...new Map(all.map(p => [k(p[0], p[1]), p])).values()].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
        if (!connected(uniq)) throw new Error('选区（含所触合并域）不是四连通形状，无法合并');
        const first = doc.grid[uniq[0][0]][uniq[0][1]];
        const runs: RichTextRun[] = [];
        const seen = new Set<ID>();
        for (const [r, c] of uniq) {
            const id = doc.grid[r][c];
            if (seen.has(id)) continue;
            seen.add(id);
            const cell = doc.cells[id];
            if (plainOf(cell.runs)) {
                if (runs.length) runs.push({ text: ' ' });
                runs.push(...cell.runs.map(x => ({ ...x })));
            }
        }
        doc.cells[first].runs = coalesce(runs);
        for (const [r, c] of uniq) doc.grid[r][c] = first;
        for (const id of seen) if (id !== first) delete doc.cells[id];
        return `合并 ${uniq.length} 格`;
    }
    const h = doc.headers[sel.zone as 'top'];
    const track = h.tracks[sel.track];
    if (!track) throw new Error('表头轨道不存在');
    const idx = slots.map(([, c]) => c).sort((a, b) => a - b);
    const [a, b] = [idx[0], idx[idx.length - 1]];
    const runs: RichTextRun[] = [];
    let first: ID | null = null;
    const seen = new Set<ID>();
    for (let c = a; c <= b; c++) {
        const id = track[c];
        if (!id) { if (!first) { first = uid(); doc.cells[first] = mkCell(); } continue; }
        if (!first) first = id;
        if (seen.has(id)) continue;
        seen.add(id);
        if (plainOf(doc.cells[id].runs)) { if (runs.length) runs.push({ text: ' ' }); runs.push(...doc.cells[id].runs.map(x => ({ ...x }))); }
    }
    if (!first) { first = uid(); doc.cells[first] = mkCell(); }
    doc.cells[first].runs = coalesce(runs);
    for (let c = a; c <= b; c++) track[c] = first;
    return `合并表头 ${b - a + 1} 格`;
}

export function splitIds(doc: TableDoc, ids: ID[]): string {
    let n = 0;
    for (const id of ids) {
        const slots = regionSlots(doc, id);
        if (slots.length > 1) {
            n++;
            for (let i = 1; i < slots.length; i++) {
                const nid = uid();
                doc.cells[nid] = mkCell([], doc.cells[id].style ? { ...doc.cells[id].style } : undefined);
                doc.grid[slots[i][0]][slots[i][1]] = nid;
            }
        }
        for (const side of ['top', 'bottom', 'left', 'right'] as const) {
            for (const t of doc.headers[side].tracks) {
                let first = true;
                for (let i = 0; i < t.length; i++) if (t[i] === id) {
                    if (first) first = false;
                    else { const nid = uid(); doc.cells[nid] = mkCell(); t[i] = nid; n++; }
                }
            }
        }
    }
    return n ? `拆分 ${n} 处` : '没有可拆分的合并域';
}

export function isolate(doc: TableDoc, r: number, c: number): string {
    const id = doc.grid[r][c];
    const slots = regionSlots(doc, id);
    if (slots.length < 2) return '该格已是独立单元格';
    const nid = uid();
    doc.cells[nid] = mkCell([], doc.cells[id].style ? { ...doc.cells[id].style } : undefined);
    doc.grid[r][c] = nid;
    const rest = slots.filter(([rr, cc]) => rr !== r || cc !== c);
    if (!connected(rest)) splitComponents(doc, rest, false);
    return '已孤立该格' + (connected(rest) ? '' : '，原合并域已按连通性拆分');
}

export function insertRow(doc: TableDoc, at: number): string {
    at = Math.max(0, Math.min(doc.rows, at));
    const row: ID[] = [];
    for (let c = 0; c < doc.cols; c++) {
        const above = doc.grid[at - 1]?.[c], below = doc.grid[at]?.[c];
        if (above && below && above === below) row.push(above);
        else { const id = uid(); doc.cells[id] = mkCell(); row.push(id); }
    }
    doc.grid.splice(at, 0, row);
    doc.rowHeights.splice(at, 0, doc.style.rowHeight);
    doc.rows++;
    for (const side of ['left', 'right'] as const) {
        for (const t of doc.headers[side].tracks) {
            const above = t[at - 1], below = t[at];
            t.splice(at, 0, above && below && above === below ? above : null);
        }
    }
    return `插入第 ${at + 1} 行`;
}

export function insertCol(doc: TableDoc, at: number): string {
    at = Math.max(0, Math.min(doc.cols, at));
    for (let r = 0; r < doc.rows; r++) {
        const left = doc.grid[r][at - 1], right = doc.grid[r][at];
        if (left && right && left === right) doc.grid[r].splice(at, 0, left);
        else { const id = uid(); doc.cells[id] = mkCell(); doc.grid[r].splice(at, 0, id); }
    }
    doc.colWidths.splice(at, 0, doc.style.colWidth);
    doc.cols++;
    for (const side of ['top', 'bottom'] as const) {
        for (const t of doc.headers[side].tracks) {
            const left = t[at - 1], right = t[at];
            t.splice(at, 0, left && right && left === right ? left : null);
        }
    }
    return `插入第 ${at + 1} 列`;
}

export function removeRow(doc: TableDoc, at: number): string {
    if (doc.rows <= 1) throw new Error('至少保留一行');
    at = Math.max(0, Math.min(doc.rows - 1, at));
    const touched = new Set(doc.grid[at]);
    doc.grid.splice(at, 1);
    doc.rowHeights.splice(at, 1);
    doc.rows--;
    for (const id of touched) {
        const slots = regionSlots(doc, id);
        if (!slots.length) delete doc.cells[id];
        else if (!connected(slots)) splitComponents(doc, slots, false);
    }
    for (const side of ['left', 'right'] as const) for (const t of doc.headers[side].tracks) t.splice(at, 1);
    return `删除第 ${at + 1} 行`;
}

export function removeCol(doc: TableDoc, at: number): string {
    if (doc.cols <= 1) throw new Error('至少保留一列');
    at = Math.max(0, Math.min(doc.cols - 1, at));
    const touched = new Set<ID>();
    for (let r = 0; r < doc.rows; r++) { touched.add(doc.grid[r][at]); doc.grid[r].splice(at, 1); }
    doc.colWidths.splice(at, 1);
    doc.cols--;
    for (const id of touched) {
        const slots = regionSlots(doc, id);
        if (!slots.length) delete doc.cells[id];
        else if (!connected(slots)) splitComponents(doc, slots, false);
    }
    for (const side of ['top', 'bottom'] as const) for (const t of doc.headers[side].tracks) t.splice(at, 1);
    return `删除第 ${at + 1} 列`;
}

export function moveRegions(doc: TableDoc, ids: ID[], dr: number, dc: number): string {
    if (!dr && !dc) return '未移动';
    const src: Pt[] = [];
    for (const id of ids) src.push(...regionSlots(doc, id));
    const dst = src.map(([r, c]) => [r + dr, c + dc] as Pt);
    if (dst.some(([r, c]) => r < 0 || c < 0 || r >= doc.rows || c >= doc.cols)) throw new Error('目标超