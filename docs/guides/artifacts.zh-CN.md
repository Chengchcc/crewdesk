---
title: 产物与实时预览
description: 使用 artifacts:// 统一寻址交付物，在对话内体验行内胶囊与沙箱 HTML/SVG/图片实时预览，并在 /artifacts 产物画廊溯源管理。
---

# 产物与实时预览

> **语言：** [English](./artifacts.md) · **简体中文**

Worker、PA 与工作流均通过 `artifact_upload` 发布 `artifacts://<folder>/<filename>` 交付物，后端自动维护磁盘字节与 SHA-256 完整性账本。

## 正文行内产物胶囊

当模型在 Markdown 正文中提到 `artifacts://e2e-demo/status-card.html`（无论是裸链接、Markdown 链接还是反引号代码）时，前端会自动隐藏冗长协议前缀并渲染为可点击的行内胶囊：

- 显示 `[类型] 文件名 · 大小`（如 `HTML status-card.html 1.1K`），完整地址保留在悬停 `title` 中。
- 在段落与列表内自然排版，不打断阅读节奏。
- 点击任意胶囊直接在右侧 **Inspector** 抽屉展开完整预览。

## 对话流内嵌实时预览

本轮产出的交付物会展示在回复下方，按文件类型自动匹配最合适的预览方式：

| 文件类型 | 对话流内展示 | 右侧 Inspector 抽屉 |
|---|---|---|
| **HTML（`.html` / `.htm`）** | 限高 `280px` 沙箱 `<iframe sandbox="allow-scripts">` 实时渲染，顶栏自带 **Preview / Source** 切换、**Expand** 与下载（`IntersectionObserver` 懒加载）。 | 全高（`72vh`）沙箱实时预览 + **Preview / Source** 切换。 |
| **SVG 与图片（`.svg` / `.png` / `.jpg` / `.gif` / `.webp`）** | 按自然比例居中内嵌展示（限高 `260px`）+ **Expand** 与下载。 | 居中留白大图预览（限高 `70vh`），完整展示 `image/svg+xml` 等 MIME 信息。 |
| **JSON（`.json`）** | 紧凑单行卡片（显示 `目录 · 大小`、**Preview**、**Download**）。 | 自动 2 空格缩进美化渲染。 |
| **Markdown（`.md`）** | 紧凑单行卡片。 | 完整排版 Markdown 渲染。 |
| **PDF / 音视频 / 纯文本** | 紧凑单行卡片。 | 内嵌 PDF 浏览、原生音视频播放器或等宽文本预览（预览上限 256 KB，下载获取完整字节）。 |

> **安全隔离**：HTML 预览严格使用 `sandbox="allow-scripts"` 且**不授予 `allow-same-origin`**，让交互脚本运行在隔离的透明源中，无法读取控制台 Cookie 或 DOM。

## 产物画廊（`/artifacts`）

进入 **Work → Artifacts** 统一检索和管理全工作区产物：

- 支持按分类（**All** / **Documents** / **Changes** / **Visual** / **Other**）、目录与文件名关键字筛选。
- 点击 **Upload** 手动上传本地文件，供对话或 Workflow 节点消费。
- 每份产物都保留完整溯源（产出成员、Run、会话、事项）以及 SHA-256 核验状态。
