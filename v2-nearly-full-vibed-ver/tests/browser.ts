import { createElement, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { AIChat } from "../src/web/AIChat";
import { defaultConfig } from "../src/web/storage";
import {
  TableRenderer,
  createTable,
  exportPNG,
  type RenderMode,
} from "../packages/core/src/index";
const output = document.querySelector("#result")!,
  fixtures = document.querySelector("#fixtures")!;
const results: string[] = [];
function check(ok: unknown, label: string) {
  if (!ok) throw Error(label);
  results.push("✓ " + label);
  output.textContent = results.join("\n");
}
async function main() {
  const doc = createTable(2, 2);
  doc.cells[0].runs = [{ text: "Browser test" }];
  for (const mode of [
    "render",
    "reactive",
    "editable",
    "draggable",
    "html-in-canvas",
  ] as RenderMode[]) {
    const host = document.createElement("div");
    fixtures.append(host);
    let selected = 0,
      edited = 0,
      pan = 0;
    const r = new TableRenderer(host, doc, {
      mode,
      selection: [doc.cells[0].id],
      onSelect: () => selected++,
      onEdit: () => edited++,
      onPan: (dx) => (pan += dx),
    });
    const w = host.firstElementChild as HTMLElement;
    w.setPointerCapture = () => {};
    const b = w.getBoundingClientRect(),
      x = b.left + 100,
      y = b.top + 80;
    w.dispatchEvent(
      new PointerEvent("pointerdown", { clientX: x, clientY: y, pointerId: 1 }),
    );
    check(
      mode === "render" ? selected === 0 : selected === 1,
      `${mode}: ${mode === "render" ? "no interaction listeners" : "selection listener fires"}`,
    );
    w.dispatchEvent(
      new PointerEvent("pointermove", {
        clientX: x + 12,
        clientY: y,
        pointerId: 1,
      }),
    );
    if (mode === "draggable")
      check(pan === 12, "draggable: pan delta is in screen pixels");
    w.dispatchEvent(new PointerEvent("pointerup", { pointerId: 1 }));
    const b2 = w.getBoundingClientRect();
    w.dispatchEvent(
      new MouseEvent("dblclick", {
        clientX: b2.left + 100,
        clientY: b2.top + 80,
      }),
    );
    if (["editable", "draggable", "html-in-canvas"].includes(mode)) {
      const input = w.querySelector("textarea");
      check(!!input, `${mode}: editor opens`);
      input!.value = "Edited";
      input!.dispatchEvent(new Event("blur"));
      check(
        edited === 1 && r.getDocument().cells[0].runs[0].text === "Edited",
        `${mode}: editor commits to library document`,
      );
    } else check(!w.querySelector("textarea"), `${mode}: read-only`);
    if (mode === "html-in-canvas")
      check(
        !!w.dataset.htmlInCanvas,
        "HTML-in-Canvas reports native/fallback status",
      );
    const old = selected;
    r.destroy();
    w.dispatchEvent(
      new PointerEvent("pointerdown", { clientX: x, clientY: y, pointerId: 1 }),
    );
    check(
      selected === old && !host.children.length,
      `${mode}: destroy removes listeners and owned DOM`,
    );
    host.remove();
  }
  const host = document.createElement("div");
  fixtures.append(host);
  const r = new TableRenderer(host, doc, { mode: "render" });
  r.update(doc, { mode: "editable" });
  const w = host.firstElementChild as HTMLElement,
    b = w.getBoundingClientRect();
  w.dispatchEvent(
    new MouseEvent("dblclick", { clientX: b.left + 100, clientY: b.top + 80 }),
  );
  check(
    !!w.querySelector("textarea"),
    "update: render → editable rebinds listeners",
  );
  r.destroy();
  const h2 = document.createElement("div");
  fixtures.append(h2);
  const draggable = new TableRenderer(h2, doc, { mode: "draggable" }),
    wrap = h2.firstElementChild as HTMLElement;
  wrap.setPointerCapture = () => {};
  wrap.dispatchEvent(
    new PointerEvent("pointerdown", {
      clientX: 100,
      clientY: 100,
      pointerId: 1,
    }),
  );
  wrap.dispatchEvent(
    new PointerEvent("pointermove", {
      clientX: 120,
      clientY: 130,
      pointerId: 1,
    }),
  );
  check(
    wrap.style.translate === "20px 30px",
    "draggable: works without a custom pan handler",
  );
  draggable.destroy();
  const png = await exportPNG(doc);
  const bytes = new Uint8Array(await png.arrayBuffer());
  check(
    png.type === "image/png" &&
      bytes[0] === 137 &&
      bytes[1] === 80 &&
      png.size > 500,
    "PNG export: actual PNG bytes and nonempty raster",
  );
  const aiHost = document.createElement("div");
  fixtures.append(aiHost);
  const errors: unknown[] = [];
  let closes = 0,
    applies = 0;
  const root = createRoot(aiHost, {
    onUncaughtError: (error) => errors.push(error),
  });
  flushSync(() =>
    root.render(
      createElement(
        StrictMode,
        null,
        createElement(AIChat, {
          document: doc,
          config: defaultConfig,
          setConfig: () => {},
          onApply: () => {
            applies++;
          },
          onClose: () => {
            closes++;
          },
          en: false,
        }),
      ),
    ),
  );
  check(
    aiHost.textContent?.includes("Taple AI") && !errors.length,
    "AI panel: mounts in React StrictMode without effect cleanup errors",
  );
  const settingsButton = [...aiHost.querySelectorAll("button")].find((b) =>
    b.textContent?.includes("连接设置"),
  )!;
  flushSync(() => settingsButton.click());
  check(
    !!aiHost.querySelector("input[type=password]"),
    "AI panel: settings tab renders the key input",
  );
  check(
    applies === 0,
    "AI panel: opening/settings never applies a table or calls a model",
  );
  flushSync(() => root.unmount());
  await new Promise((resolve) => setTimeout(resolve, 0));
  check(
    !errors.length && !aiHost.children.length,
    "AI panel: unmount and request cleanup do not crash",
  );
  aiHost.remove();
  output.textContent =
    results.join("\n") + `\n\nPASS: ${results.length} browser checks.`;
}
main().catch((e) => {
  output.textContent = results.join("\n") + "\nFAIL: " + String(e);
  throw e;
});
