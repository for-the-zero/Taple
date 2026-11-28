# Taple2 Core (`src/core`)

独立、零框架依赖的 TypeScript 简约异形表格渲染与交互核心库。

## 1. 数据结构 (`TableData`)

```ts
export interface TextStyle {
  fontFamily?: string;
  fontSize?: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strikethrough?: boolean;
  color?: string;
  backgroundColor?: string;
  textAlign?: "left" | "center" | "right";
  direction?: "ltr" | "rtl" | "ttb" | "btt";
  lineHeight?: number;
}

export interface RichTextRun {
  id?: string;
  text: string;
  style?: TextStyle;
}

export interface CellStyle extends TextStyle {
  paddingX?: number;
  paddingY?: number;
}

export interface TableCell {
  row: number;
  col: number;
  groupId?: string; // 相同非空 groupId 且 4-连通的单元格合并为一个异形单元格
  runs: RichTextRun[]; // 富文本链，渲染时连续拼接
  style?: CellStyle;
}

export interface TableData {
  version: "2.0";
  rows: number;
  cols: number;
  rowHeaderWidth: number;
  colHeaderHeight: number;
  rowHeaders: TableHeaderItem[];
  colHeaders: TableHeaderItem[];
  cells: Record<string, TableCell>; // 键为 `${row}-${col}`
  globalStyle: CellStyle;
  divider: TableDividerConfig;
  backgroundColor: string;
}
```

## 2. 特色功能

- **异形合并单元格**：凡上下左右（4-连通）相邻的单元格共享相同 `groupId` 即合并为 `L`、`T`、`O` 等任意连通形状，左上角锚点单元格 (`minRow, minCol`) 承载 `runs` 与 `style`。
- **分割线 / 边框 / 刻度 (`┌ ┬ ┐ ├ ┼ ┤ └ ┴ ┘`)**：在每个网格顶点 `(0..rows, 0..cols)` 检查上下左右四个相邻单元格归属，仅在不同单元格交界处绘制短刻度线，同一合并单元格内部不绘制任何分割线；表头与表体之间绘制贯穿分割直线。
- **富文本链 (`runs: RichTextRun[]`)**：单元格内多个 `RichTextRun` 按行内连续排版拼接，支持粗体、斜体、下划线、删除线、颜色、背景色、字号、字体、对齐与文本方向。

## 3. 五种库级渲染模式 (`TableMode`)

1. `render`：纯静态渲染，不绑定任何事件。
2. `reactive`：响应式监听与重绘，支持外部订阅 `change` / `selectionChange` / `viewChange`。
3. `editable`：支持鼠标、键盘、触屏选择、框选、文本片段 (`runs`) 选择、合并/拆分与样式修改。
4. `draggable`：在 `editable` 基础上支持画布拖拽平移 (`view` 工具 / 空格拖拽 / 中键) 与滚轮/双指缩放。
5. `html-in-canvas`：实验性 HTML-in-Canvas 渲染模式（基于 `html-to-image` 将 DOM 层合成至 Canvas）。

## 4. 快速使用

```ts
import { TapleCore, createDefaultTable } from "@/core";

const core = new TapleCore({
  data: createDefaultTable(),
  mode: "draggable",
  engine: "canvas",
});

core.mount(document.getElementById("table-container")!);
core.on("selectionChange", () => {
  console.log("Selection:", core.getSelection());
});
```