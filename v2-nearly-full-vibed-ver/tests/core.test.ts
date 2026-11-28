import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createTable,
  validateDocument,
  connected,
  mergeCells,
  splitCells,
  changeAxis,
  ownerGrid,
  styleRange,
  demoDocument,
  buildScene,
  textRectangle,
  toSVG,
  hitTest,
  clone,
} from "../packages/core/src/index";
import { applyOperations, chatWithTable, providerFetch } from "../src/web/ai";
import { defaultConfig } from "../src/web/storage";

test("blank table is a complete, unique grid", () => {
  const d = validateDocument(createTable());
  assert.equal(d.cells.length, 20);
  assert.equal(ownerGrid(d).flat().length, 20);
});
test("L and T merges preserve all positions and rich runs", () => {
  let d = createTable(3, 3);
  d.cells[0].runs = [{ text: "hello", style: { bold: true } }];
  d = mergeCells(d, ["c-0-0", "c-1-0", "c-2-0", "c-2-1"]);
  assert.equal(d.cells.at(-1)?.spots.length, 4);
  assert.equal(d.cells.at(-1)?.runs[0].style?.bold, true);
  assert.equal(d.cells.length, 6);
  assert.ok(connected(d.cells.at(-1)!.spots));
});
test("O-shaped merges preserve an independently editable hole", () => {
  const d = mergeCells(createTable(3, 3), [
    "c-0-0",
    "c-0-1",
    "c-0-2",
    "c-1-0",
    "c-1-2",
    "c-2-0",
    "c-2-1",
    "c-2-2",
  ]);
  assert.equal(d.cells.length, 2);
  assert.equal(ownerGrid(d)[1][1], "c-1-1");
  const s = buildScene(d),
    ring = s.cells.find((c) => c.cell.spots.length === 8)!;
  const r = ring.textRect,
    center = { x: (s.xs[1] + s.xs[2]) / 2, y: (s.ys[1] + s.ys[2]) / 2 };
  assert.ok(
    !(
      center.x > r.x &&
      center.x < r.x + r.width &&
      center.y > r.y &&
      center.y < r.y + r.height
    ),
  );
});
test("diagonal and disconnected merges are rejected without mutating input", () => {
  const d = createTable(2, 2),
    before = JSON.stringify(d);
  assert.throws(() => mergeCells(d, ["c-0-0", "c-1-1"]), /相连/);
  assert.equal(JSON.stringify(d), before);
  assert.equal(
    connected([
      { row: 0, col: 0 },
      { row: 1, col: 1 },
    ]),
    false,
  );
});
test("split puts content in first constituent only", () => {
  const d = createTable(2, 2);
  d.cells[0].runs = [{ text: "Keep" }];
  const s = splitCells(mergeCells(d, ["c-0-0", "c-0-1", "c-1-0"]), ["c-0-0"]);
  assert.equal(s.cells.length, 4);
  assert.equal(
    s.cells.filter((c) => c.runs.some((r) => r.text === "Keep")).length,
    1,
  );
  validateDocument(s);
});
test("validator rejects overlap, missing coverage, duplicate IDs and out-of-range spots", () => {
  let d = createTable(2, 2);
  d.cells.pop();
  assert.throws(() => validateDocument(d), /必须/);
  d = createTable(2, 2);
  d.cells[1].spots = [{ row: 0, col: 0 }];
  assert.throws(() => validateDocument(d), /重叠/);
  d = createTable(2, 2);
  d.cells[1].id = d.cells[0].id;
  assert.throws(() => validateDocument(d), /重复/);
  d = createTable(2, 2);
  d.cells[1].spots = [{ row: 99, col: 99 }];
  assert.throws(() => validateDocument(d), /超出/);
});
test("insertions and deletions leave a valid partition", () => {
  for (const axis of ["row", "col"] as const) {
    let d = demoDocument();
    for (let i = 0; i < 3; i++) {
      d = changeAxis(d, axis, 1, "insert");
      validateDocument(d);
    }
    for (let i = 0; i < 3; i++) {
      d = changeAxis(d, axis, 1, "delete");
      validateDocument(d);
    }
  }
});
test("deleting a bridge separates disconnected merged components", () => {
  let d = createTable(3, 3);
  d = mergeCells(d, [
    "c-0-0",
    "c-0-1",
    "c-0-2",
    "c-1-0",
    "c-1-2",
    "c-2-0",
    "c-2-2",
  ]);
  d = changeAxis(d, "row", 0, "delete");
  validateDocument(d);
  assert.equal(d.cells.filter((c) => c.spots.length === 2).length, 2);
});
test("cannot remove last row or last column; index bounds checked", () => {
  assert.throws(() => changeAxis(createTable(1, 1), "row", 0, "delete"));
  assert.throws(() => changeAxis(createTable(1, 1), "col", 0, "delete"));
  assert.throws(() => changeAxis(createTable(2, 2), "row", 3, "delete"));
});
test("rich ranges split runs at UTF-16 offsets without changing text", () => {
  const r = styleRange(
    [
      { text: "Hello ", style: { italic: true } },
      { text: "世界", style: { color: "#123456" } },
    ],
    2,
    7,
    { bold: true },
  );
  assert.equal(r.map((r) => r.text).join(""), "Hello 世界");
  assert.equal(r[1].text, "llo ");
  assert.equal(r[1].style?.bold, true);
  assert.equal(r[2].text, "世");
  assert.equal(r[2].style?.color, "#123456");
  assert.equal(r[3].style?.bold, undefined);
});
test("interior 2x2 individual cells form four corner arms", () => {
  const d = createTable(2, 2),
    s = buildScene(d),
    x = s.xs[1],
    y = s.ys[1];
  assert.equal(s.lines.filter((l) => l.x1 === x && l.y1 === y).length, 4);
});
test("pure straight seams are not drawn", () => {
  let d = createTable(2, 2);
  d = mergeCells(d, ["c-0-0", "c-1-0"]);
  d = mergeCells(d, ["c-0-1", "c-1-1"]);
  const s = buildScene(d);
  assert.equal(
    s.lines.filter((l) => l.x1 === s.xs[1] && l.y1 === s.ys[1]).length,
    0,
  );
});
test("merged interior has no tick, disabling dividers retains header lines", () => {
  let d = createTable(2, 2);
  d = mergeCells(
    d,
    d.cells.map((c) => c.id),
  );
  let s = buildScene(d);
  assert.equal(
    s.lines.filter((l) => l.x1 === s.xs[1] && l.y1 === s.ys[1]).length,
    0,
  );
  d.canvas.dividers = false;
  s = buildScene(d);
  assert.equal(s.lines.length, 2);
});
test("hit-testing accounts for irregular ownership and header bounds", () => {
  const d = demoDocument(),
    s = buildScene(d);
  assert.equal(hitTest(s, 0, 0), null);
  assert.equal(hitTest(s, s.xs[0] + 1, s.ys[2] + 1)?.id, "c-0-0");
  assert.equal(hitTest(s, s.xs[1] + 1, s.ys[1] + 1)?.id, "c-1-1");
  assert.equal(hitTest(s, s.width + 1, s.height + 1), null);
});
test("largest rectangle has no holes even with variable-size axes", () => {
  const d = demoDocument();
  d.rows[1].size = 73;
  d.columns[1].size = 137;
  const s = buildScene(d);
  for (const c of s.cells) {
    const r = textRectangle(c.cell, s.xs, s.ys);
    for (let y = r.y + 1; y < r.y + r.height; y += 7)
      for (let x = r.x + 1; x < r.x + r.width; x += 7)
        assert.equal(hitTest(s, x, y)?.id, c.cell.id);
  }
});
test("SVG serializes safely without markup injection", () => {
  const d = createTable(1, 1);
  d.title = '"><script>x</script>';
  d.cells[0].runs = [{ text: '<img onerror="alert(1)">&' }];
  const svg = toSVG(d);
  assert.ok(!svg.includes("<script>"));
  assert.ok(!svg.includes("<img"));
  assert.ok(svg.includes("&lt;"));
  assert.ok(svg.includes("clipPath"));
});
test("text fragments are concatenated and styled individually", () => {
  const d = createTable(1, 1);
  d.cells[0].runs = [
    { text: "A", style: { bold: true } },
    { text: "B", style: { color: "#ff0000" } },
  ];
  const g = buildScene(d).cells[0].glyphs;
  assert.equal(g.map((c) => c.text).join(""), "AB");
  assert.ok(g[0].style.bold);
  assert.equal(g[1].style.color, "#ff0000");
  assert.ok(g[1].x > g[0].x);
});
test("all demo data is valid and functional AI edits are atomic", () => {
  const d = demoDocument(),
    before = JSON.stringify(d);
  const result = applyOperations(d, [
    { type: "setCell", id: d.cells[0].id, runs: [{ text: "AI" }] },
    { type: "title", title: "AI demo" },
  ]);
  assert.equal(result.title, "AI demo");
  assert.equal(result.cells[0].runs[0].text, "AI");
  assert.equal(JSON.stringify(d), before);
  assert.throws(() =>
    applyOperations(d, [
      { type: "title", title: "not committed" },
      { type: "setCell", id: "missing", runs: [] },
    ]),
  );
  assert.equal(JSON.stringify(d), before);
});
test("random connected merges and axis edits preserve coverage", () => {
  let seed = 12345;
  const rand = (n: number) => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed % n;
  };
  let d = createTable(8, 7);
  for (let i = 0; i < 70; i++) {
    const g = ownerGrid(d),
      r = rand(d.rows.length),
      c = rand(d.columns.length),
      neighbor = g[r]?.[c + 1] || g[r + 1]?.[c];
    if (neighbor && neighbor !== g[r][c])
      d = mergeCells(d, [g[r][c], neighbor]);
    if (i % 9 === 0)
      d = changeAxis(d, "row", Math.min(2, d.rows.length - 1), "delete");
    if (i % 10 === 0) d = changeAxis(d, "row", 1, "insert");
    validateDocument(d);
    assert.equal(ownerGrid(d).flat().length, d.rows.length * d.columns.length);
  }
});
test("AI SDK 7 OpenAI-compatible tools execute and produce a non-mutating preview (mock HTTP)", async () => {
  const originalFetch = globalThis.fetch;
  let call = 0;
  const input = demoDocument(),
    before = JSON.stringify(input),
    calls: string[][] = [];
  globalThis.fetch = async (_url, init) => {
    const body = JSON.parse(String(init?.body));
    calls.push(body.messages.map((m: { role: string }) => m.role));
    const content =
      call++ === 0
        ? {
            role: "assistant",
            content: null,
            tool_calls: [
              {
                id: "call_get",
                type: "function",
                function: { name: "getCurrentTable", arguments: "{}" },
              },
            ],
          }
        : call === 2
          ? {
              role: "assistant",
              content: null,
              tool_calls: [
                {
                  id: "call_edit",
                  type: "function",
                  function: {
                    name: "editTable",
                    arguments: JSON.stringify({
                      label: "Mock preview",
                      operations: [{ type: "title", title: "Mock title" }],
                    }),
                  },
                },
              ],
            }
          : { role: "assistant", content: "预览已就绪，请确认。" };
    return new Response(
      JSON.stringify({
        id: "chatcmpl-mock",
        object: "chat.completion",
        created: 1,
        model: "mock",
        choices: [
          {
            index: 0,
            message: content,
            finish_reason: content.tool_calls ? "tool_calls" : "stop",
          },
        ],
        usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
      }),
      { headers: { "Content-Type": "application/json" } },
    );
  };
  try {
    const result = await chatWithTable({
      settings: {
        ...defaultConfig.ai,
        baseURL: "https://mock.invalid/v1",
        model: "mock",
      },
      apiKey: "fake-test-key",
      document: input,
      messages: [{ role: "user", content: "Change title" }],
      signal: new AbortController().signal,
      onStage: () => {},
    });
    assert.equal(result.proposals.length, 1);
    assert.equal(result.proposals[0].document.title, "Mock title");
    assert.equal(JSON.stringify(input), before);
    assert.ok(result.text.includes("预览"));
    assert.ok(calls[1].includes("tool"));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("SVG instances use distinct clip IDs to avoid cross-preview interference", () => {
  const a = toSVG(createTable(1, 1)),
    b = toSVG(createTable(1, 1));
  assert.notEqual(
    a.match(/clipPath id="([^"]+)/)?.[1],
    b.match(/clipPath id="([^"]+)/)?.[1],
  );
});
test("Proxyscotch wraps request body as a string and unwraps upstream response", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async (_url, init) => {
    const payload = JSON.parse(String(init?.body));
    assert.equal(typeof payload.data, "string");
    assert.equal(payload.url, "https://api.example/v1/chat/completions");
    return Response.json({
      success: true,
      status: 200,
      isBinary: false,
      data: '{"choices":[]}',
      headers: { "content-type": "application/json" },
    });
  };
  try {
    const res = await providerFetch({
      ...defaultConfig.ai,
      proxy: "hoppscotch",
    })("https://api.example/v1/chat/completions", {
      method: "POST",
      body: '{"model":"mock"}',
    });
    assert.deepEqual(await res.json(), { choices: [] });
  } finally {
    globalThis.fetch = original;
  }
});
