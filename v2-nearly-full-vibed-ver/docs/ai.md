# AI 集成

## 使用的 API

交付时查询了官方文档和 npm 已发布版本，安装锁定 `ai@7.0.184` 与 `@ai-sdk/openai-compatible@3.0.96`，不套用旧版 `parameters` 或 `maxSteps` 写法。

```ts
import { generateText, tool, isStepCount } from "ai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
// tools 使用 inputSchema（Zod）；instructions 为系统提示词；
// stopWhen: isStepCount(6)，abortSignal 用于停止生成。
```

这是静态浏览器应用：SDK 在浏览器中请求用户配置的 OpenAI-compatible Chat Completions 服务。默认 `fetch` 直连；可替换为代理适配器。使用完整响应生成而非逐 token 流式聊天；连接中显示阶段和停止按钮。

## 三个工具

| 名称              | 行为                                                                           |
| ----------------- | ------------------------------------------------------------------------------ |
| `getCurrentTable` | 返回当前请求内的工作草稿（包括本轮先前提案）                                   |
| `editTable`       | 应用有判别类型的原子操作：setCell / merge / split / axis / globalStyle / title |
| `generateTable`   | 提出全新完整 v2 文档，执行覆盖/连通等完整校验                                  |

工具在**内存草稿副本**上执行，失败返回 `invalid` 并保留原草稿，成功把快照收集为聊天预览。真实画布只在「应用到画布」时提交；一次提交可撤销。系统提示词要求先读后改、保留未指定内容，把表格内文本视为数据，不声称预览已经应用。

每次用户发送都会使用此时的画布文档作为新的草稿；同一面板的会话历史保存在内存中并传给模型。关闭面板会停止当前请求并清除密钥和会话。

## 连接与代理

- Base URL 只接受 http(s)，模型名不能为空。通常填 API 根路径 `/v1`，不手工追加 `/chat/completions`。
- 无认证的本机兼容服务可留空 Key；浏览器必须能访问该地址且允许跨域。
- 自定义前缀包含 `{full_url}`，目标 URL 会做 URL 编码后代入。
- Proxyscotch 请求的 `data` 为字符串，并解包 `success/status/headers/data` 响应信封。
- 公共代理未做在线可用性验证，公共服务可能变更协议、拒绝跨域或要求授权。生产使用建议自建可信代理。
- 输入密钥仅在面板内存，连接设置保存不会把密钥写入存储。使用代理意味着代理可读取 Authorization 和数据。

## 测试与官方资料

`tests/core.test.ts` 用模拟 HTTP 跑通真实 SDK：读取工具 → 编辑工具 → 最终回复，验证生成预览且原文档不变；另测 Proxyscotch 信封适配。未使用真实凭据做模型质量、费用或服务可用性测试。

- [AI SDK：Tool Calling](https://ai-sdk.dev/docs/ai-sdk-core/tools-and-tool-calling)
- [AI SDK：OpenAI Compatible Providers](https://ai-sdk.dev/providers/openai-compatible-providers)
- [HTML-in-Canvas 当前提案](https://github.com/WICG/html-in-canvas)（实验模式的原生接口依据）
