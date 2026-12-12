export * from "./types";
export {
  cellKey,
  parseCellKey,
  createDefaultTable,
  computeTableLayout,
  getCellIdentity,
  hitTestLayout,
  getSelectedCellKeys,
  getSelectedUniqueGroups,
  validateTableData,
} from "./geometry";
export { layoutCellRuns, runBoxesToSVG, escapeXML } from "./text";
export {
  renderTableToCanvas,
  type CanvasRenderOptions,
} from "./canvas-renderer";
export {
  renderTableToSVG,
  type SVGRenderOptions,
} from "./svg-renderer";
export {
  renderTableHTML,
  renderHTMLInCanvas,
} from "./html-in-canvas";
export { TapleCore, type TapleCoreOptions, type TapleEvent } from "./core";