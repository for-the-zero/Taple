# 核心库

`packages/core` 不依赖 React、网页状态、本地存储或 AI。模型与场景可在 Node.js 中使用，DOM 适配器和 PNG 导出需要浏览器。

## 构建与接入

```sh
npm ci
npx tsc -p packages/core/tsconfig.json
cd packages/core && npm pack
# 其他项目：npm install /path/to/taple2-core-2.0.0.tgz
```

```ts
import {
  TableRenderer,
  createTable,
  mergeCells,
  validateDocument,
  type TableDocument,
} from "@taple2/core";

let document = createTable(3, 3, "My table");
document = mergeCells(document, ["c-0-0", "c-1-0", "c-2-0", "c-2-1"]);

const renderer = new TableRenderer(container, document, {
  mode: "editable",
  backend: "canvas",
  zoom: 1,
  selection: [],
  onSelect(id, event, spot) {
    /* 由宿主维护选择 */
  },
  onEdit(id, runs) {
    /* 默认编辑器已经更新库内文档；可在此同步应用状态 */
  },
});
renderer.update(document, { selection: ["c-0-0"] });
const snapshot = renderer.getDocument();
renderer.destroy(); // 清除节点、指针/键盘/实验 paint 监听
```

注意：如果应用自己提供 `onActivate(id)`，双击/F2/Enter 会转给应用打开富文本编辑器，不使用库内置的 textarea。`update(document)` 会用传入文档替换库内状态，宿主应同步 `onEdit` 产生的变化，或使用 `getDocument()`。

## 五种模式

| mode             | 行为                                                                     |
| ---------------- | ------------------------------------------------------------------------ |
| `render`         | 默认；仅绘制，不绑定交互监听                                             |
| `reactive`       | 选择、悬停、拖选回调；不提供编辑                                         |
| `editable`       | 同上，双击/F2/Enter 打开编辑器；Ctrl Enter/失焦提交，Esc 取消            |
| `draggable`      | 可编辑，同时允许指针平移；有 `onPan(dx,dy)` 时交给宿主，无回调则内部平移 |
| `html-in-canvas` | 富文本 DOM；尝试实验原生绘制，不支持或出错则 DOM-over-Canvas 回退        |

`backend: 'canvas' | 'svg'` 与模式解耦，HTML-in-Canvas 模式忽略 SVG 后端。`panEnabled: true` 可为实验模式额外启用平移。模式通过 `update` 改变时会重新绑定监听。

实验接口参考当前 WICG explainer 的 `content="drawable"`、子元素 `drawable`、`paint`、`drawElementImage()`、`requestPaint()`；同时保留早期 `layoutsubtree` 标记。原生快照未就绪前保留可见回退。实际路径可读取宿主子节点的 `data-html-in-canvas="native|dom-fallback"`。这不是所有浏览器都支持的标准功能；本次真实浏览器仅验证了回退路径，未验证启用实验特性的原生路径。

## 数据

```ts
type Spot = { row: number; col: number }; // 从 0 开始
interface Cell {
  id: string;
  spots: Spot[]; // 任意四向连通集合，可有孔洞
  runs: RichTextRun[];
  style?: TextStyle;
}
interface RichTextRun {
  text: string;
  style?: TextStyle;
}
```

完整结构由导出的 Zod `documentSchema` / `styleSchema` / `runSchema` 和 TypeScript `TableDocument` 描述：

- `version: 2`、`title`；`rows / columns: {label,size}[]`。
- `cells` 是网格的严格分区，ID 唯一，不存储容易冲突的矩形 `rowspan/colspan`。
- `style` 为全局默认，`cell.style` 为单元格覆盖，`run.style` 为文本片段覆盖。
- `canvas` 包括背景、刻度开关/长度/线宽/颜色、行列表头尺寸。
- `TextStyle`：`fontFamily/fontSize/bold/italic/underline/strike/color/background/align`；颜色为 `#rrggbb`。
- 对齐是整个文本块的单元格级属性；run 的 `align` 不单独改变某行的位置。

外部 JSON 应调用 **`validateDocument`**，不能只用 `documentSchema.parse`：后者只检查结构，前者还检查连通、覆盖、重复和资源预算。所有文档操作返回新文档，不修改传入对象。

## 主要 API

```ts
createTable(rows?, columns?, title?)
demoDocument()
validateDocument(unknown): TableDocument
mergeCells(document, ids): TableDocument
splitCells(document, ids): TableDocument
changeAxis(document, 'row'|'col', index, 'insert'|'delete'): TableDocument
styleRange(runs, start, end, patch): RichTextRun[]
replaceRichText(runs, newPlainText): RichTextRun[]
ownerGrid(document): string[][]
connected(spots): boolean
buildScene(document, measure?): Scene
hitTest(scene, x, y): {id, spot} | null
toSVG(document, scene?, selection?): string
canvasMeasure(context): (text, style) => number
drawCanvas(context, document, scene, selection?): void
exportPNG(document, scale = 2): Promise<Blob>
safeRasterScale(width, height, requested): number
```

`styleRange` 的区间采用 textarea 相同的 UTF-16 偏移 `[start,end)`。`replaceRichText` 用公共前后缀保留未编辑文字的样式，新插入内容继承插入点附近样式。

`Scene` 包含累计坐标、单元格占用矩形、内部最大矩形、连续排版的字形、表头及线段。SVG/Canvas/命中测试共用场景。自定义 `measure` 可在无 DOM 环境接入字体测量；默认是估算。需要精确 SVG 时传入 `buildScene(document, canvasMeasure(ctx))`。

`toSVG` 输出转义后的纯 SVG，无用户 HTML；多实例使用不同 clip ID。SVG 字体为引用而非嵌入，跨机器保真请用 PNG。PNG 不含选择高亮，始终输出文档本身；超大图按光栅预算自动降低导出倍率。

核心库不内置字体、不注册全局键盘快捷键、不操作 localStorage。宿主应加载自己的字体（或应用提供的 Wanted Sans Std / Noto Sans SC），在 `document.fonts.ready` 后重绘。
