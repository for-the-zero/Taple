import { z } from "zod";
import {
  demoDocument,
  validateDocument,
  type TableDocument,
} from "../../packages/core/src/index";
export interface Config {
  language: "zh" | "en";
  zoom: number;
  backend: "canvas" | "svg" | "html-in-canvas";
  ai: {
    baseURL: string;
    model: string;
    proxy: "none" | "author" | "hoppscotch" | "custom";
    proxyURL: string;
  };
}
export const defaultConfig: Config = {
  language: "zh",
  zoom: Math.max(
    0.4,
    Math.min(
      1,
      ((typeof window !== "undefined" ? window.innerHeight : 900) - 460) / 514,
    ),
  ),
  backend: "canvas",
  ai: {
    baseURL: "https://api.openai.com/v1",
    model: "gpt-4.1-mini",
    proxy: "none",
    proxyURL: "",
  },
};
export function loadDocument(): { document: TableDocument; warning: string } {
  try {
    const text = localStorage.getItem("taple2");
    return {
      document: text ? validateDocument(JSON.parse(text)) : demoDocument(),
      warning: "",
    };
  } catch {
    return {
      document: demoDocument(),
      warning: "本地数据无法读取。已载入示例，原始内容尚未覆盖；请先导出备份。",
    };
  }
}
const configSchema = z.object({
  language: z.enum(["zh", "en"]),
  zoom: z.number().min(0.25).max(2.5),
  backend: z.enum(["canvas", "svg", "html-in-canvas"]),
  ai: z.object({
    baseURL: z.string(),
    model: z.string(),
    proxy: z.enum(["none", "author", "hoppscotch", "custom"]),
    proxyURL: z.string(),
  }),
});
export function loadConfig(): Config {
  try {
    const d = JSON.parse(localStorage.getItem("taple2_config") || "{}");
    return configSchema.parse({
      ...defaultConfig,
      ...d,
      zoom: Math.max(0.25, Math.min(2.5, Number(d.zoom) || defaultConfig.zoom)),
      ai: { ...defaultConfig.ai, ...d.ai },
    });
  } catch {
    return defaultConfig;
  }
}
export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}
