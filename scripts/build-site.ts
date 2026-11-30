/**
 * Static site & Markdown-to-HTML docs builder for GitHub Pages.
 *
 * Uses Bun's built-in `Bun.markdown.html()` (zero npm dependencies, runs in
 * <150ms in CI without `bun install`). Copies `site/` + `docs/screenshots/`
 * and compiles the 6-group single-topic documentation tree from `docs/` into
 * `_site/docs/` (plus lightweight per-language JSON search indexes).
 */
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";

const ROOT = join(import.meta.dir, "..");
const OUT = join(ROOT, "_site");
const REPO_BLOB = "https://github.com/Chengchcc/crewdesk/blob/master";

interface DocSpec {
  /** Repo-relative path to the source Markdown file (e.g. `docs/guides/quickstart.md`). */
  readonly source: string;
  /** Output route relative to `_site/` (e.g. `docs/quickstart/`). */
  readonly route: string;
  readonly lang: "en" | "zh";
  readonly navLabel: string;
  readonly group: string;
  /** Route of the counterpart page in the other language (if translated). */
  readonly counterpart?: string;
}

const DOCS: readonly DocSpec[] = [
  // ── English Documentation (6 groups, 21 pages — omp.sh/docs structure) ──
  // Start
  {
    source: "docs/guides/user-guide.md",
    route: "docs/",
    lang: "en",
    navLabel: "Overview",
    group: "Start",
    counterpart: "docs/zh/",
  },
  {
    source: "docs/guides/quickstart.md",
    route: "docs/quickstart/",
    lang: "en",
    navLabel: "Quickstart",
    group: "Start",
    counterpart: "docs/zh/quickstart/",
  },
  {
    source: "docs/guides/chat.md",
    route: "docs/chat/",
    lang: "en",
    navLabel: "Today & Chat",
    group: "Start",
    counterpart: "docs/zh/chat/",
  },
  {
    source: "docs/guides/slash-commands.md",
    route: "docs/slash/",
    lang: "en",
    navLabel: "Slash commands",
    group: "Start",
    counterpart: "docs/zh/slash/",
  },

  // Capabilities
  {
    source: "docs/guides/team-model.md",
    route: "docs/team/",
    lang: "en",
    navLabel: "PA + Worker team",
    group: "Capabilities",
    counterpart: "docs/zh/team/",
  },
  {
    source: "docs/guides/requirements.md",
    route: "docs/requirements/",
    lang: "en",
    navLabel: "Requirements & gate",
    group: "Capabilities",
    counterpart: "docs/zh/requirements/",
  },
  {
    source: "docs/guides/artifacts.md",
    route: "docs/artifacts/",
    lang: "en",
    navLabel: "Artifacts & previews",
    group: "Capabilities",
    counterpart: "docs/zh/artifacts/",
  },
  {
    source: "docs/guides/wiki.md",
    route: "docs/wiki/",
    lang: "en",
    navLabel: "Git Wiki",
    group: "Capabilities",
    counterpart: "docs/zh/wiki/",
  },
  {
    source: "docs/guides/coding.md",
    route: "docs/coding/",
    lang: "en",
    navLabel: "Projects & coding",
    group: "Capabilities",
    counterpart: "docs/zh/coding/",
  },

  // Models
  {
    source: "docs/guides/harnesses.md",
    route: "docs/harnesses/",
    lang: "en",
    navLabel: "Harnesses (ACP)",
    group: "Models",
    counterpart: "docs/zh/harnesses/",
  },
  {
    source: "docs/guides/providers.md",
    route: "docs/providers/",
    lang: "en",
    navLabel: "Providers & models.yml",
    group: "Models",
    counterpart: "docs/zh/providers/",
  },

  // Customization
  {
    source: "docs/guides/skills.md",
    route: "docs/skills/",
    lang: "en",
    navLabel: "Skills & SOUL.md",
    group: "Customization",
    counterpart: "docs/zh/skills/",
  },
  {
    source: "docs/guides/mcp.md",
    route: "docs/mcp/",
    lang: "en",
    navLabel: "MCP servers",
    group: "Customization",
    counterpart: "docs/zh/mcp/",
  },
  {
    source: "docs/guides/workflows.md",
    route: "docs/workflows/",
    lang: "en",
    navLabel: "Workflows & reminders",
    group: "Customization",
    counterpart: "docs/zh/workflows/",
  },

  // Surfaces
  {
    source: "docs/guides/lark.md",
    route: "docs/lark/",
    lang: "en",
    navLabel: "Lark / Feishu bot",
    group: "Surfaces",
    counterpart: "docs/zh/lark/",
  },
  {
    source: "docs/guides/cli.md",
    route: "docs/cli/",
    lang: "en",
    navLabel: "oma CLI & Gateway",
    group: "Surfaces",
    counterpart: "docs/zh/cli/",
  },

  // Reference
  {
    source: "docs/guides/approvals.md",
    route: "docs/approvals/",
    lang: "en",
    navLabel: "Approvals & Ask HITL",
    group: "Reference",
    counterpart: "docs/zh/approvals/",
  },
  {
    source: "docs/guides/observability.md",
    route: "docs/observability/",
    lang: "en",
    navLabel: "Observability & evals",
    group: "Reference",
    counterpart: "docs/zh/observability/",
  },
  {
    source: "docs/guides/security-env.md",
    route: "docs/security/",
    lang: "en",
    navLabel: "Security & env",
    group: "Reference",
    counterpart: "docs/zh/security/",
  },
  {
    source: "docs/guides/development.md",
    route: "docs/development/",
    lang: "en",
    navLabel: "Development guide (ZH)",
    group: "Reference",
    counterpart: "docs/zh/development/",
  },
  {
    source: "docs/architecture/design-philosophy.md",
    route: "docs/philosophy/",
    lang: "en",
    navLabel: "Design philosophy",
    group: "Reference",
    counterpart: "docs/zh/philosophy/",
  },

  // ── 简体中文文档（6 组 21 页，与英文一一对应） ──
  // 快速开始
  {
    source: "docs/guides/user-guide.zh-CN.md",
    route: "docs/zh/",
    lang: "zh",
    navLabel: "文档总览",
    group: "快速开始",
    counterpart: "docs/",
  },
  {
    source: "docs/guides/quickstart.zh-CN.md",
    route: "docs/zh/quickstart/",
    lang: "zh",
    navLabel: "快速安装与启动",
    group: "快速开始",
    counterpart: "docs/quickstart/",
  },
  {
    source: "docs/guides/chat.zh-CN.md",
    route: "docs/zh/chat/",
    lang: "zh",
    navLabel: "Today 与对话控制台",
    group: "快速开始",
    counterpart: "docs/chat/",
  },
  {
    source: "docs/guides/slash-commands.zh-CN.md",
    route: "docs/zh/slash/",
    lang: "zh",
    navLabel: "斜杠命令与技能",
    group: "快速开始",
    counterpart: "docs/slash/",
  },

  // 核心能力
  {
    source: "docs/guides/team-model.zh-CN.md",
    route: "docs/zh/team/",
    lang: "zh",
    navLabel: "PA + Worker 协作",
    group: "核心能力",
    counterpart: "docs/team/",
  },
  {
    source: "docs/guides/requirements.zh-CN.md",
    route: "docs/zh/requirements/",
    lang: "zh",
    navLabel: "事项与交付门",
    group: "核心能力",
    counterpart: "docs/requirements/",
  },
  {
    source: "docs/guides/artifacts.zh-CN.md",
    route: "docs/zh/artifacts/",
    lang: "zh",
    navLabel: "产物与实时预览",
    group: "核心能力",
    counterpart: "docs/artifacts/",
  },
  {
    source: "docs/guides/wiki.zh-CN.md",
    route: "docs/zh/wiki/",
    lang: "zh",
    navLabel: "Git 共享 Wiki",
    group: "核心能力",
    counterpart: "docs/wiki/",
  },
  {
    source: "docs/guides/coding.zh-CN.md",
    route: "docs/zh/coding/",
    lang: "zh",
    navLabel: "项目与 Coding 终端",
    group: "核心能力",
    counterpart: "docs/coding/",
  },

  // 引擎与模型
  {
    source: "docs/guides/harnesses.zh-CN.md",
    route: "docs/zh/harnesses/",
    lang: "zh",
    navLabel: "四引擎接入（ACP）",
    group: "引擎与模型",
    counterpart: "docs/harnesses/",
  },
  {
    source: "docs/guides/providers.zh-CN.md",
    route: "docs/zh/providers/",
    lang: "zh",
    navLabel: "厂商与 models.yml",
    group: "引擎与模型",
    counterpart: "docs/providers/",
  },

  // 定制与扩展
  {
    source: "docs/guides/skills.zh-CN.md",
    route: "docs/zh/skills/",
    lang: "zh",
    navLabel: "技能包与 SOUL.md",
    group: "定制与扩展",
    counterpart: "docs/skills/",
  },
  {
    source: "docs/guides/mcp.zh-CN.md",
    route: "docs/zh/mcp/",
    lang: "zh",
    navLabel: "MCP 服务集成",
    group: "定制与扩展",
    counterpart: "docs/mcp/",
  },
  {
    source: "docs/guides/workflows.zh-CN.md",
    route: "docs/zh/workflows/",
    lang: "zh",
    navLabel: "Workflow 与提醒",
    group: "定制与扩展",
    counterpart: "docs/workflows/",
  },

  // 多端与命令行
  {
    source: "docs/guides/lark.zh-CN.md",
    route: "docs/zh/lark/",
    lang: "zh",
    navLabel: "飞书 / Lark 机器人",
    group: "多端与命令行",
    counterpart: "docs/lark/",
  },
  {
    source: "docs/guides/cli.zh-CN.md",
    route: "docs/zh/cli/",
    lang: "zh",
    navLabel: "oma CLI 与 Gateway",
    group: "多端与命令行",
    counterpart: "docs/cli/",
  },

  // 参考与安全
  {
    source: "docs/guides/approvals.zh-CN.md",
    route: "docs/zh/approvals/",
    lang: "zh",
    navLabel: "审批与 Ask 问答",
    group: "参考与安全",
    counterpart: "docs/approvals/",
  },
  {
    source: "docs/guides/observability.zh-CN.md",
    route: "docs/zh/observability/",
    lang: "zh",
    navLabel: "可观测与评测套件",
    group: "参考与安全",
    counterpart: "docs/observability/",
  },
  {
    source: "docs/guides/security-env.zh-CN.md",
    route: "docs/zh/security/",
    lang: "zh",
    navLabel: "安全、环境变量与排障",
    group: "参考与安全",
    counterpart: "docs/security/",
  },
  {
    source: "docs/guides/development.md",
    route: "docs/zh/development/",
    lang: "zh",
    navLabel: "开发环境指南",
    group: "参考与安全",
    counterpart: "docs/development/",
  },
  {
    source: "docs/architecture/design-philosophy.zh-CN.md",
    route: "docs/zh/philosophy/",
    lang: "zh",
    navLabel: "设计哲学",
    group: "参考与安全",
    counterpart: "docs/philosophy/",
  },
];

interface Frontmatter {
  title?: string;
  description?: string;
  body: string;
}

interface SearchEntry {
  readonly route: string;
  readonly group: string;
  readonly title: string;
  readonly description: string;
  readonly headings: readonly string[];
}

function parseFrontmatter(raw: string): Frontmatter {
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
  if (!m) return { body: raw };
  const meta: Record<string, string> = {};
  for (const line of m[1]!.split(/\r?\n/)) {
    const kv = line.match(/^([a-zA-Z0-9_-]+):\s*(.*)$/);
    if (kv) meta[kv[1]!] = kv[2]!.trim().replace(/^["']|["']$/g, "");
  }
  return {
    ...(meta.title ? { title: meta.title } : {}),
    ...(meta.description ? { description: meta.description } : {}),
    body: m[2]!,
  };
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function stripTags(s: string): string {
  return s
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

/** Relative prefix from a route like `docs/zh/quickstart/` back to `_site/`. */
function rootPrefixOf(route: string): string {
  const depth = route.split("/").filter(Boolean).length;
  return depth === 0 ? "./" : "../".repeat(depth);
}

function compiledRouteFor(repoPath: string, preferredLang: "en" | "zh"): string | undefined {
  const exact = DOCS.find((d) => d.source === repoPath && d.lang === preferredLang);
  if (exact) return exact.route;
  return DOCS.find((d) => d.source === repoPath)?.route;
}

function rewriteRelativeLinks(html: string, doc: DocSpec, rootPrefix: string): string {
  const sourceDir = posix.dirname(doc.source);

  const resolveAttr = (rawHref: string, isImg: boolean): string => {
    if (
      rawHref.startsWith("http://") ||
      rawHref.startsWith("https://") ||
      rawHref.startsWith("mailto:") ||
      rawHref.startsWith("#") ||
      rawHref.startsWith("data:")
    ) {
      return rawHref;
    }
    const [pathPart = "", hashPart] = rawHref.split("#");
    const hash = hashPart ? `#${hashPart}` : "";
    const resolved = posix.normalize(posix.join(sourceDir, pathPart));

    if (resolved.startsWith("docs/screenshots/")) {
      return `${rootPrefix}${resolved.slice("docs/".length)}${hash}`;
    }
    if (!isImg) {
      const targetRoute = compiledRouteFor(resolved, doc.lang);
      if (targetRoute) return `${rootPrefix}${targetRoute}${hash}`;
      if (!resolved.startsWith("..")) return `${REPO_BLOB}/${resolved}${hash}`;
    }
    return rawHref;
  };

  return html
    .replace(/href="([^"]+)"/g, (_, href: string) => `href="${resolveAttr(href, false)}"`)
    .replace(/src="([^"]+)"/g, (_, src: string) => `src="${resolveAttr(src, true)}"`);
}

function extractToc(html: string): Array<{ id: string; text: string }> {
  const toc: Array<{ id: string; text: string }> = [];
  for (const m of html.matchAll(/<h2\s+id="([^"]+)"[^>]*>([\s\S]*?)<\/h2>/g)) {
    const id = m[1]!;
    const text = stripTags(m[2]!);
    if (id && text) toc.push({ id, text });
  }
  return toc;
}

function renderSidebar(doc: DocSpec, rootPrefix: string): string {
  const isZh = doc.lang === "zh";
  const siblings = DOCS.filter((d) => d.lang === doc.lang);
  const groups = new Map<string, DocSpec[]>();
  for (const item of siblings) {
    const list = groups.get(item.group) ?? [];
    list.push(item);
    groups.set(item.group, list);
  }

  const sections: string[] = [
    `<div class="docs-sidebar-kicker">${isZh ? "文档目录" : "DOCUMENTATION"}</div>`,
    `<div class="docs-search-box">
      <input
        type="search"
        id="docs-search-input"
        placeholder="${isZh ? "搜索文档… (/)" : "Search docs… (/)"}"
        aria-label="${isZh ? "搜索文档" : "Search documentation"}"
        autocomplete="off"
      />
      <div class="docs-search-results" id="docs-search-results" hidden></div>
    </div>`,
  ];

  for (const [group, items] of groups) {
    const links = items
      .map((item) => {
        const active = item.route === doc.route ? ' class="active" aria-current="page"' : "";
        return `<li><a href="${rootPrefix}${item.route}"${active}>${escapeHtml(item.navLabel)}</a></li>`;
      })
      .join("");
    sections.push(`<div class="docs-nav-group">
      <div class="docs-nav-title">${escapeHtml(group)}</div>
      <ul class="docs-rail-list">${links}</ul>
    </div>`);
  }

  const extraTitle = isZh ? "仓库完整 Wiki" : "Repository Wiki";
  const extraLinks = isZh
    ? [
        { label: "系统总览", href: `${REPO_BLOB}/docs/architecture/system-overview.zh-CN.md` },
        { label: "安全模型", href: `${REPO_BLOB}/docs/architecture/security-model.md` },
        { label: "架构索引", href: `${REPO_BLOB}/docs/architecture/README.zh-CN.md` },
        { label: "ADR 决策记录", href: `${REPO_BLOB}/docs/adr/README.md` },
      ]
    : [
        { label: "System Overview", href: `${REPO_BLOB}/docs/architecture/system-overview.md` },
        { label: "Security Model", href: `${REPO_BLOB}/docs/architecture/security-model.md` },
        { label: "Architecture Index", href: `${REPO_BLOB}/docs/architecture/README.md` },
        { label: "ADR Archive", href: `${REPO_BLOB}/docs/adr/README.md` },
      ];
  sections.push(`<div class="docs-nav-group">
    <div class="docs-nav-title docs-nav-title-muted">${extraTitle}</div>
    <ul class="docs-rail-list">${extraLinks.map((l) => `<li><a href="${l.href}" target="_blank" rel="noreferrer">${escapeHtml(l.label)} ↗</a></li>`).join("")}</ul>
  </div>`);
  return sections.join("\n");
}

function renderPager(doc: DocSpec, rootPrefix: string): string {
  const siblings = DOCS.filter((d) => d.lang === doc.lang);
  const idx = siblings.findIndex((d) => d.route === doc.route);
  const prev = idx > 0 ? siblings[idx - 1] : undefined;
  const next = idx >= 0 && idx < siblings.length - 1 ? siblings[idx + 1] : undefined;
  if (!prev && !next) return "";
  const isZh = doc.lang === "zh";
  const prevHtml = prev
    ? `<a class="docs-pager-card" href="${rootPrefix}${prev.route}">
        <span class="docs-pager-dir">← ${isZh ? "上一篇" : "Previous"}</span>
        <span class="docs-pager-title">${escapeHtml(prev.navLabel)}</span>
      </a>`
    : `<span class="docs-pager-spacer"></span>`;
  const nextHtml = next
    ? `<a class="docs-pager-card docs-pager-next" href="${rootPrefix}${next.route}">
        <span class="docs-pager-dir">${isZh ? "下一篇" : "Next"} →</span>
        <span class="docs-pager-title">${escapeHtml(next.navLabel)}</span>
      </a>`
    : `<span class="docs-pager-spacer"></span>`;
  return `<nav class="docs-pager" aria-label="${isZh ? "翻页导航" : "Pagination"}">${prevHtml}${nextHtml}</nav>`;
}

function compileDoc(doc: DocSpec): { html: string; searchEntry: SearchEntry } {
  const raw = readFileSync(join(ROOT, doc.source), "utf8");
  const { title: fmTitle, description: fmDesc, body } = parseFrontmatter(raw);
  const h1Match = body.match(/^#\s+(.+)$/m);
  const title = fmTitle ?? h1Match?.[1]?.trim() ?? doc.navLabel;
  const description =
    fmDesc ??
    (doc.lang === "zh"
      ? "CrewDesk 官方使用文档与指南"
      : "CrewDesk official documentation and user guide");
  const rootPrefix = rootPrefixOf(doc.route);

  const renderedRaw = Bun.markdown.html(body, {
    tables: true,
    headings: { ids: true },
    autolinks: true,
    strikethrough: true,
    tasklists: true,
  });
  const htmlBody = rewriteRelativeLinks(renderedRaw, doc, rootPrefix);
  const toc = extractToc(htmlBody);
  const isZh = doc.lang === "zh";
  const homeHref = isZh ? `${rootPrefix}?lang=zh` : rootPrefix;
  const enHref =
    doc.lang === "en" ? `${rootPrefix}${doc.route}` : `${rootPrefix}${doc.counterpart ?? "docs/"}`;
  const zhHref =
    doc.lang === "zh"
      ? `${rootPrefix}${doc.route}`
      : `${rootPrefix}${doc.counterpart ?? "docs/zh/"}`;
  const editUrl = `${REPO_BLOB}/${doc.source}`;
  const searchIndexPath = `${rootPrefix}docs/search-${doc.lang}.json`;

  const tocHtml =
    toc.length > 0
      ? `<aside class="docs-toc" aria-label="${isZh ? "本页目录" : "On this page"}">
          <div class="docs-toc-title">${isZh ? "本页目录" : "ON THIS PAGE"}</div>
          <ul class="docs-toc-list">${toc.map((h) => `<li><a href="#${escapeHtml(h.id)}" data-toc-id="${escapeHtml(h.id)}">${escapeHtml(h.text)}</a></li>`).join("")}</ul>
        </aside>`
      : "";

  const html = `<!doctype html>
<html lang="${isZh ? "zh-CN" : "en"}">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(title)} — CrewDesk Docs</title>
    <meta name="description" content="${escapeHtml(description)}" />
    <meta name="theme-color" content="#101214" />
    <link rel="icon" href="${rootPrefix}icon.svg" type="image/svg+xml" />
    <link rel="stylesheet" href="${rootPrefix}styles.css" />
    <link rel="stylesheet" href="${rootPrefix}docs.css" />
  </head>
  <body>
    <div class="top-accent" aria-hidden="true"></div>

    <header class="site-header">
      <div class="container header-inner">
        <div class="header-left">
          <button
            type="button"
            class="mobile-nav-btn"
            id="mobile-nav-toggle"
            aria-expanded="false"
            aria-controls="docs-sidebar"
            aria-label="${isZh ? "打开文档目录" : "Toggle documentation menu"}"
          >
            ☰
          </button>
          <a class="brand" href="${homeHref}">
            <img src="${rootPrefix}icon.svg" alt="" width="24" height="24" />
            <span class="brand-name">CrewDesk</span>
            <span class="brand-tag">DOCS</span>
          </a>
        </div>

        <nav class="nav-links" aria-label="Primary">
          <a href="${homeHref}">${isZh ? "首页" : "Home"}</a>
          <a href="${rootPrefix}${isZh ? "docs/zh/" : "docs/"}" class="nav-active">${isZh ? "文档" : "Docs"}</a>
          <a href="${rootPrefix}${isZh ? "docs/zh/quickstart/" : "docs/quickstart/"}">${isZh ? "快速开始" : "Quickstart"}</a>
          <a href="${rootPrefix}${isZh ? "docs/zh/cli/" : "docs/cli/"}">CLI</a>
        </nav>

        <div class="header-actions">
          <div class="lang-toggle" role="group" aria-label="Language">
            <a href="${enHref}" aria-current="${!isZh ? "true" : "false"}">EN</a>
            <a href="${zhHref}" aria-current="${isZh ? "true" : "false"}">中文</a>
          </div>
          <a class="btn btn-ghost" href="https://github.com/Chengchcc/crewdesk" target="_blank" rel="noreferrer">
            GitHub ↗
          </a>
        </div>
      </div>
    </header>

    <div class="container docs-shell">
      <aside class="docs-sidebar" id="docs-sidebar" aria-label="${isZh ? "文档导航" : "Documentation navigation"}">
        ${renderSidebar(doc, rootPrefix)}
      </aside>

      <main class="docs-main">
        <div class="docs-crumb">${escapeHtml(doc.group)} <span aria-hidden="true">/</span> ${escapeHtml(doc.navLabel)}</div>
        <article class="docs-prose">
          ${htmlBody}
        </article>
        ${renderPager(doc, rootPrefix)}
        <div class="docs-meta-footer">
          <span>${isZh ? "源文件：" : "Source:"} <code>${escapeHtml(doc.source)}</code></span>
          <a href="${editUrl}" target="_blank" rel="noreferrer">${isZh ? "在 GitHub 查看 / 编辑 ↗" : "View / Edit on GitHub ↗"}</a>
        </div>
      </main>

      ${tocHtml}
    </div>

    <footer class="site-footer">
      <div class="container footer-inner">
        <div class="footer-brand">
          <img src="${rootPrefix}icon.svg" alt="" width="20" height="20" />
          <span>CrewDesk</span>
          <span class="footer-sep">·</span>
          <span>${isZh ? "MIT 开源协议" : "MIT License"}</span>
        </div>
        <div class="footer-links">
          <a href="${homeHref}">${isZh ? "官网首页" : "Website"}</a>
          <a href="https://github.com/Chengchcc/crewdesk" target="_blank" rel="noreferrer">GitHub</a>
          <a href="${REPO_BLOB}/docs/README.md" target="_blank" rel="noreferrer">${isZh ? "项目 Wiki" : "Project Wiki"}</a>
        </div>
      </div>
    </footer>

    <script>
      (() => {
        const ROOT_PREFIX = ${JSON.stringify(rootPrefix)};
        const SEARCH_INDEX_URL = ${JSON.stringify(searchIndexPath)};
        const COPY_LABEL = ${JSON.stringify(isZh ? "复制" : "Copy")};
        const COPIED_LABEL = ${JSON.stringify(isZh ? "已复制 ✓" : "Copied ✓")};
        const EMPTY_LABEL = ${JSON.stringify(isZh ? "未找到匹配文档" : "No matching pages")};

        // 1. Code block language bar + Copy button
        for (const pre of document.querySelectorAll(".docs-prose pre")) {
          const code = pre.querySelector("code");
          if (!code) continue;
          const wrap = document.createElement("div");
          wrap.className = "prose-code-block";
          const bar = document.createElement("div");
          bar.className = "prose-code-bar";
          const langMatch = (code.className || "").match(/language-([a-z0-9_-]+)/i);
          const label = document.createElement("span");
          label.className = "prose-code-lang";
          label.textContent = langMatch ? langMatch[1] : "text";
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "copy-btn";
          btn.textContent = COPY_LABEL;
          btn.addEventListener("click", async () => {
            try {
              await navigator.clipboard.writeText(code.textContent || "");
              btn.classList.add("copied");
              btn.textContent = COPIED_LABEL;
              setTimeout(() => {
                btn.classList.remove("copied");
                btn.textContent = COPY_LABEL;
              }, 1500);
            } catch {}
          });
          bar.appendChild(label);
          bar.appendChild(btn);
          pre.parentNode?.insertBefore(wrap, pre);
          wrap.appendChild(bar);
          wrap.appendChild(pre);
        }

        // 2. Mobile sidebar toggle
        const toggleBtn = document.getElementById("mobile-nav-toggle");
        const sidebar = document.getElementById("docs-sidebar");
        if (toggleBtn && sidebar) {
          toggleBtn.addEventListener("click", () => {
            const open = sidebar.classList.toggle("open");
            toggleBtn.setAttribute("aria-expanded", String(open));
          });
        }

        // 3. Instant client-side doc search (press "/" or Cmd/Ctrl+K)
        const input = document.getElementById("docs-search-input");
        const results = document.getElementById("docs-search-results");
        let indexCache = null;

        async function loadIndex() {
          if (indexCache) return indexCache;
          try {
            const res = await fetch(SEARCH_INDEX_URL);
            indexCache = await res.json();
          } catch {
            indexCache = [];
          }
          return indexCache;
        }

        if (input && results) {
          input.addEventListener("input", async () => {
            const q = input.value.trim().toLowerCase();
            if (!q) {
              results.hidden = true;
              results.innerHTML = "";
              return;
            }
            const items = await loadIndex();
            const terms = q.split(/\\s+/).filter(Boolean);
            const hits = items
              .map((it) => {
                const t = it.title.toLowerCase();
                const g = it.group.toLowerCase();
                const d = it.description.toLowerCase();
                const h = it.headings.join(" ").toLowerCase();
                const hay = t + " " + g + " " + d + " " + h;
                if (!terms.every((w) => hay.includes(w))) return null;
                let score = 0;
                for (const w of terms) {
                  if (t.includes(w)) score += 100;
                  if (h.includes(w)) score += 30;
                  if (g.includes(w)) score += 15;
                  if (d.includes(w)) score += 5;
                }
                return { it, score };
              })
              .filter(Boolean)
              .sort((a, b) => b.score - a.score)
              .slice(0, 8)
              .map((x) => x.it);
            results.hidden = false;
            if (hits.length === 0) {
              results.innerHTML = '<div class="docs-search-empty">' + EMPTY_LABEL + "</div>";
              return;
            }
            results.innerHTML = hits
              .map(
                (h) =>
                  '<a class="docs-search-hit" href="' +
                  ROOT_PREFIX +
                  h.route +
                  '"><strong>' +
                  h.title +
                  "</strong><span>" +
                  h.group +
                  "</span></a>",
              )
              .join("");
          });

          window.addEventListener("keydown", (e) => {
            if (
              (e.key === "/" && document.activeElement?.tagName !== "INPUT") ||
              ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k")
            ) {
              e.preventDefault();
              if (sidebar && !sidebar.classList.contains("open")) {
                sidebar.classList.add("open");
              }
              input.focus();
            } else if (e.key === "Escape" && document.activeElement === input) {
              input.value = "";
              results.hidden = true;
              input.blur();
            }
          });
        }

        // 4. Right TOC active heading highlight
        const tocLinks = [...document.querySelectorAll("[data-toc-id]")];
        if (tocLinks.length > 0 && "IntersectionObserver" in window) {
          const byId = new Map(tocLinks.map((a) => [a.getAttribute("data-toc-id"), a]));
          const observer = new IntersectionObserver(
            (entries) => {
              for (const entry of entries) {
                if (entry.isIntersecting) {
                  for (const a of tocLinks) a.classList.remove("active");
                  byId.get(entry.target.id)?.classList.add("active");
                }
              }
            },
            { rootMargin: "-76px 0px -70% 0px" },
          );
          for (const id of byId.keys()) {
            const el = id ? document.getElementById(id) : null;
            if (el) observer.observe(el);
          }
        }
      })();
    </script>
  </body>
</html>
`;

  return {
    html,
    searchEntry: {
      route: doc.route,
      group: doc.group,
      title,
      description,
      headings: toc.map((h) => h.text),
    },
  };
}

function build() {
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(join(OUT, "screenshots"), { recursive: true });
  cpSync(join(ROOT, "site"), OUT, { recursive: true });
  cpSync(join(ROOT, "docs/screenshots"), join(OUT, "screenshots"), { recursive: true });
  writeFileSync(join(OUT, ".nojekyll"), "");

  const searchByLang: Record<"en" | "zh", SearchEntry[]> = { en: [], zh: [] };

  for (const doc of DOCS) {
    const { html, searchEntry } = compileDoc(doc);
    searchByLang[doc.lang].push(searchEntry);
    const outFile = join(OUT, doc.route, "index.html");
    mkdirSync(dirname(outFile), { recursive: true });
    writeFileSync(outFile, html, "utf8");
  }

  for (const lang of ["en", "zh"] as const) {
    writeFileSync(
      join(OUT, "docs", `search-${lang}.json`),
      JSON.stringify(searchByLang[lang]),
      "utf8",
    );
  }

  console.log(
    `Built static site into _site/ (${DOCS.length} Markdown docs + 2 search indexes compiled via Bun.markdown.html)`,
  );
}

build();
