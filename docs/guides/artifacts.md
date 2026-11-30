---
title: Artifacts & Live Previews
description: Address deliverables with artifacts://, inspect inline chips and sandboxed HTML/SVG/image previews right inside chat, and manage files in the Evidence Gallery (/artifacts).
---

# Artifacts & Live Previews

> **Language:** **English** · [简体中文](./artifacts.zh-CN.md)

Workers, PA turns, and workflows publish typed deliverables via `artifact_upload` under `artifacts://<folder>/<filename>`, backed by a SHA-256 content ledger on disk.

## Inline Entity Chips in Prose

Whenever an agent mentions `artifacts://e2e-demo/status-card.html` inside Markdown prose (bare URL, Markdown link, or inline code span), CrewDesk strips the noisy protocol prefix and renders a compact clickable chip:

- Displays `[TYPE] filename · size` (e.g. `HTML status-card.html 1.1K`) with the full URI preserved in the tooltip.
- Stays cleanly inline inside paragraphs and bullet lists without breaking reading flow.
- Clicking any chip opens the full preview in the right-hand **Inspector** drawer.

## Live Visual Previews in Chat

Deliverables produced by a turn render directly underneath the reply in the chat timeline:

| File Type | In-Chat Display | Inspector Drawer Display |
|---|---|---|
| **HTML (`.html`, `.htm`)** | Capped `280px` sandboxed `<iframe sandbox="allow-scripts">` with inline **Preview / Source** toggle, **Expand**, and **Download** (lazy-mounted via `IntersectionObserver`). | Full-height (`72vh`) sandboxed iframe + **Preview / Source** toggle. |
| **SVG & Images (`.svg`, `.png`, `.jpg`, `.gif`, `.webp`)** | Centered inline image (`max-h: 260px`) at natural proportions + **Expand** & **Download**. | Centered padded preview (`max-h: 70vh`) with proper MIME metadata (`image/svg+xml`, `image/png`, etc.). |
| **JSON (`.json`)** | Compact row card (`folder · size`, **Preview**, **Download**). | Automatic 2-space pretty-printed JSON. |
| **Markdown (`.md`)** | Compact row card. | Full rendered editorial Markdown. |
| **PDF / Audio / Video / Plain Text** | Compact row card. | Embedded PDF frame, HTML5 media controls, or monospace text viewer (capped at 256 KB preview; full bytes on download). |

> **Security**: HTML previews strictly use `sandbox="allow-scripts"` *without* `allow-same-origin`, isolating interactive scripts into an opaque null origin that cannot read console cookies or DOM state.

## Evidence Gallery (`/artifacts`)

Open **Work → Artifacts** to browse every artifact stored across the workspace:

- Filter by kind (**All**, **Documents**, **Changes**, **Visual**, **Other**), folder dropdown, or text search.
- Upload local files manually via **Upload** to pass them into conversations or workflows.
- Inspect provenance (which agent, run, conversation, or requirement produced the file) and SHA-256 verification status (`GET /api/artifacts/verify`).
