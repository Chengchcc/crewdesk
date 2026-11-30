---
title: 产物系统、统一资源协议与实时预览
description: 用 7 类统一领域资源 URI（@ Cite）精准寻址产物与上下文，在对话内嵌沙箱 HTML/SVG/图片实时预览，并在证据库（/artifacts）统一溯源管理。
---

# 产物系统、统一资源协议与实时预览

> **语言：** [English](./artifacts.md) · **简体中文**

CrewDesk 中的所有核心领域对象——产物、事项、工作流、Wiki 页面、项目、会话与成员——全部遵循一套**统一领域资源 URI 协议**，在前端 `@ Cite` 选择器、Markdown 渲染器和 PA 的 `resource_read` 工具之间无缝互通。

## 7 类统一领域资源 URI

在输入框通过 **`@ Cite`** 插入，或由 Agent 在正文中直接引用：

| 协议 | 示例 URI | 指向对象 |
|---|---|---|
| `artifacts://` | `artifacts://reviews/delivery-gate-report.html` | 落盘并经 SHA-256 校验的带类型产物（支持 `#L1-L40` 行区间）。 |
| `requirements://` | `requirements://req_demo_idempotency` | 事项（目标、约束、验收标准及关联运行记录）。 |
| `workflows://` | `workflows://nightly-quality-gate` 或 `.../runs/<execId>` | 工作流 DAG 定义或某次具体执行记录。 |
| `wiki://` | `wiki://decisions/idempotency-keys.md#overview` | Git 共享 Wiki 页面（支持小节锚点）。 |
| `projects://` | `projects://<projectId>`（可附 `/branch/...` 或 `/path/...`） | 已注册 Git 项目、分支或仓内文件路径。 |
| `chats://` | `chats://<conversationId>`（支持 `#seq=12-18`） | 历史会话或指定账本序号片段。 |
| `agents://` | `agents://default` | 团队成员配置（PA 或 Worker）。 |

正文里所有合法的领域 URI 都会自动剥离冗长协议前缀，渲染为**紧凑可点击的行内胶囊（Chip）**（悬停保留完整 URI）。点击任意胶囊即可在右侧 **Inspector / Cite 预览抽屉**中即时查看内容，不打断当前阅读流。

## 对话内嵌实时视觉预览

由 `artifact_upload` 生成的交付物（以及对话中粘贴持久化为产物的截图）会直接展示在对应回复下方：

| 文件类型 | 对话时间线展示 | Inspector 抽屉展示 |
|---|---|---|
| **HTML（`.html` / `.htm`）** | 限高 `280px` 沙箱 `<iframe sandbox="allow-scripts">`，自带行内 **Preview / Source** 切换、**Expand** 与 **Download**（基于 `IntersectionObserver` 懒加载）。 | `72vh` 全高沙箱预览 + **Preview / Source** 源码切换。 |
| **SVG 与图片（`.svg` / `.png` / `.jpg` / `.gif` / `.webp`）** | 居中按自然比例渲染（`max-h: 260px`），附 **Expand** 与 **Download**。 | 带留白的大图预览（`max-h: 70vh`）与完整 MIME 元信息。 |
| **JSON（`.json`）** | 紧凑文件卡（目录 · 大小、**Preview**、**Download**）。 | 自动 2 空格格式化高亮展示。 |
| **Markdown（`.md`）** | 紧凑文件卡。 | 完整排版渲染视图。 |
| **PDF / 音频 / 视频 / 纯文本** | 紧凑文件卡。 | 内嵌 PDF 阅读框、HTML5 音视频控件或等宽文本阅读器（预览上限 256 KB，下载为完整原文件）。 |

> **安全隔离**：HTML 预览严格使用 `sandbox="allow-scripts"` 且**不开启** `allow-same-origin`，脚本运行在独立 null 源中，无法读取控制台 Cookie 或宿主 DOM。

## 产物证据库（`/artifacts`）

进入 **Work → Artifacts** 浏览全工作区沉淀的所有产物：

- 按类型（**All** / **Documents** / **Changes** / **Visual** / **Other**）、目录或关键字过滤。
- 点击 **Upload** 手动上传本地文件供会话或 Workflow 引用。
- 查看完整溯源信息（产出成员、Run、会话、事项）与 SHA-256 完整性校验结果（`GET /api/artifacts/verify`）。
