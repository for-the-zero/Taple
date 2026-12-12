# Taple2 Core

与框架/UI 解耦的表格核心库：文档模型、几何、文本排版、操作语义、渲染、交互。
零运行时依赖；仅在浏览器中用 canvas 做文本测量（`setMeasurer` 可注入，
无 DOM 环境时自动退回估算测量，见 `text.ts`）。

## 快速开始

```ts
import { createTable } from './index'; // 或 './core'

const table = createTable({ mode: 'editable', doc });
const dispose = table.mount(hostElement); // 在宿主内创建 canvas + 编辑 textarea

table.on('change', doc => { /* 持久化 */ });
table.transact('格式化', d => { /* 直接改 d，成功入撤销栈，抛错回滚 */ });
table.undo(); table.redo();
table.setDoc(newDoc, '打开文件');
dispose();
```

## 交互模式（由弱到强）

| 模式 | 能力 |
|---|---|
| `render` | 显示 + 平移/缩放 |
| `reactive` | + 选区显示、hover、`subscribe/on` 事件 |
| `editable` | + 文本编辑（双击）、框选、Shift/Ctrl 多选、键盘导航与操作、列边拖拽改尺寸 |
| `draggable` | + 单元格拖动移动（移动后由 `moveRegions` 按规则填补空位）|

事件：`change`（文档变更）、`select`、`edit`（{ref, range}|null）、`hover`（Ref|null）、
`view`（{zoom, pan}）、`error`（string）、`formatGlobal`（全局样式补丁）、
`saveRequest`（Ctrl+S 时发出，由宿主决定是否保存）。

编辑：双击进入 WYSIWYG 文本编辑（隐藏 textarea 叠在格子上，原生输入法/ IME 由 textarea 处理，
每次输入即按原 runs 逐字样式重建并实时重绘）。`commitEdit/cancelEdit` 在
`beginEdit` 时快照，取消即回滚该次编辑。

## 文档模型（TableDoc, version 2）

```ts
interface TableDoc {
  version: 2;
  rows: number; cols: number;
  colWidths: number[]; rowHeights: number[];   // 像素尺寸
  grid: ID[][];                                // rows×cols，同 ID 的槽位构成一个正文单元格
  cells: Record<ID, Cell>;                     // Cell { runs: RichTextRun[]; style?: CellStyle }
  headers: { top: HeaderConfig; bottom: HeaderConfig; left: HeaderConfig; right: HeaderConfig };
  style: GlobalStyle;
}
type RichTextRun = { text: string; style?: RunStyle }; // RunStyle: bold/italic/underline/strike/color/bg/size/font
interface HeaderConfig {
  enabled: boolean;
  tracks: (ID | null)[][];   // 外→内排序（最后一个轨道贴着正文）；连续相同 ID = 同一格；null = 空槽
  ext?: { top: (ID|null)[][], bottom: (ID|null)[][] }; // 仅 left/right 有：角格。ext.top[perp轨道][自身轨道]
}
```

- 正文格子形状 = `grid` 中同 ID 槽位的并集，**必须是四连通的**（对角相邻不算）。
- 表头格子形状 = 同一轨道内连续相同 ID 的区间；跨轨道同 ID 视为两个格子。
- 选区 `Sel { zone, track?, corner?, a:[r,c], b:[r,c], extra }`：
  `zone` ∈ body/top/bottom/left/right/corner；矩形由 a/b 两角定义，`extra` 为 Ctrl 点选的额外槽位。

## 布局与渲染规则

- 正文区四周是各启用表头面的全部轨道厚度之和；坐标原点在左上 padding 处。
- **分隔线**：只有三种线 —— ① 表头与正文之间、角格与正文之间的整边直线；
  ② 不同正文格交界点（格网交叉点）处的角落短刻度（长度 = `style.tick` 与相邻行/列尺寸之半的较小者）；
  ③ 表头轨道内边界线（仅覆盖外侧格子投影区间，端点留 `style.gap/2` 间隙，
  内侧边界点处向内补短刻度）。同一格内部（含合并格跨槽处）没有任何线条。
- **角扩展（ext）**：仅 left/right 表头可向 top/bottom 延伸占角，且必须对应方向表头启用。
  上下表头永不横向延伸。关闭某面表头会自动清除指向它的全部 ext 格（`setHeaderEnabled`）。
  `validateExtensions(doc)` 可检查残余的越界扩展。
- **文本排版**（`text.ts`）：合并格按行拆带，每行带交集为若干区间，
  文本流跨带排版；硬换行跳到下一个行带；长单词在本行带放不下整体顺延、
  超过整行带宽才拆分；放不下时以省略号截断并标记溢出；支持左/中/右对齐与上/中/下垂直对齐。
  每个字形（glyph）带回在原文中的起止偏移，供编辑选区与命中测试。

## 操作语义（model.ts，均为纯函数，直接改 doc）

| 操作 | 语义 |
|---|---|
| `mergeSel` | 正文：把选区涉及的格子（含 `extra`）并为一格，要求并集**四连通**，否则抛错；内容按首次出现阅读顺序拼接（空格连接，空文本跳过）。表头：区间（含 null 槽）填入首个/新格并拼接内容。角格合并禁止。|
| `splitIds` | 正文多槽格拆为单槽（内容留第一槽）；表头轨道内重复 ID 拆开（内容留首段）。|
| `isolate` (r,c) | 该槽独立成空格；其余部分若断开，按连通分量拆分，内容只留首分量。|
| `insertRow/insertCol` | 在锚点插入；若上下（左右）同属一格，新槽加入该格（拉伸），否则新空格。表头轨道同理。|
| `removeRow/removeCol` | 删后触及的格子：变空则删除；断开则拆分（内容留首分量）。最后一行/列禁止删除（抛错）。|
| `moveRegions` | 整体搬移；目标处非源格子被挤出后按阅读序填入腾空的连通空位，尺寸不合时在首个分片留内容、其余新建空格。越界抛错。|
| `addHeaderTrack/removeHeaderTrack` | 新增轨道在最外侧（unshift 空轨道）；删除删最外侧。|
| `normalize` | 修复任意文档：尺寸钳制、格子补齐/清理孤儿、正文断开合并格拆分、表头不连续 ID 换新空格、ext 维度对齐与越界清除。**导入不可信 JSON 必走此路**（`validateImportDoc` = 形状检查 + clone + normalize）。|
| `applyOps` | AI 用：按 op 列表（setText/setRuns/merge/split/isolate/insertRow/…/setStyle）顺序应用，任一失败抛带序号的错，整体不落盘（调用方在克隆上操作）。|
| `summarizeDoc` | 供 AI 读取的紧凑文本摘要（尺寸、表头文字栅格、正文格子清单，带截断上限）。|

## 渲染 API（render.ts）

- `computeLayout(doc)` → 绝对坐标布局（所有格子 rects/轮廓/字形/线条）。纯计算，不碰 DOM。
- `drawLayoutCanvas(ctx, layout, opts)` → Canvas 绘制；`opts` 含选中/悬停/编辑光标/拖动残影。
- `renderSvgString(layout, opts)` → SVG 字符串（文本转义、每格独立 clip），供只读预览与导出。

## 兼容性

- 无旧版数据兼容：`version: 2` 与旧格式（`old/` 页面）不互通。
- 核心不依赖 zod/React；导入校验与 AI 参数校验在 Web 层（`src/ai.ts`、`App.tsx`）。
