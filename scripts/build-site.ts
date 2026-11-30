/**
 * Static site & Markdown-to-HTML docs builder for GitHub Pages.
 *
 * Uses Bun's built-in `Bun.markdown.html()` (zero npm dependencies, runs in
 * <100ms in CI without `bun install`). Copies `site/` + `docs/screenshots/`
 * and compiles feature-by-feature Markdown guides from `docs/` into `_site/docs/`.
 */
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";

const ROOT = join(import.meta.dir, "..");
const OUT = join(ROOT, "_site");
const REPO_BLOB = "https://github.com/Chengchcc/crewdesk/blob/master";

interface DocSpec {
  /** Repo-relative path to the source Markdown file (e.g. `docs/guides/user-guide.md`). */
  readonly source: string;
  /** Output route relative to `_site/` (e.g. `docs/` -> `_site/docs/index.html`). */
  readonly route: string;
  readonly lang: "en" | "zh";
  readonly navLabel: string;
  readonly group: string;
  /** Route of the counterpart page in the other language (if translated). */
  readonly counterpart?: string;
}

const DOCS: readonly DocSpec[] = [
  // ── English Documentation ──
  {
    source: "docs/guides/user-guide.md",
    route: "docs/",
    lang: "en",
    navLabel: "Overview & Quick Start",
    group: "Getting Started",
    counterpart: "docs/zh/",
  },
  {
    source: "docs/guides/chat-and-artifacts.md",
    route: "docs/chat/",
    lang: "en",
    navLabel: "Chat, HITL & Artifacts",
    group: "Feature Guides",
    counterpart: "docs/zh/chat/",
  },
  {
    source: "docs/guides/team-and-coding.md",
    route: "docs/team/",
    lang: "en",
    navLabel: "Team, Projects & Coding",
    group: "Feature Guides",
    counterpart: "docs/zh/team/",
  },
  {
    source: "docs/guides/requirements-and-wiki.md",
    route: "docs/requirements-wiki/",
    lang: "en",
    navLabel: "Requirements & Git Wiki",
    group: "Feature Guides",
    counterpart: "docs/zh/requirements-wiki/",
  },
  {
    source: "docs/guides/workflows-and-reminders.md",
    route: "docs/workflows/",
    lang: "en",
    navLabel: "Workflows & Reminders",
    group: "Feature Guides",
    counterpart: "docs/zh/workflows/",
  },
  {
    source: "docs/guides/channels-and-cli.md",
    route: "docs/channels-cli/",
    lang: "en",
    navLabel: "Lark Channels & oma CLI",
    group: "Feature Guides",
    counterpart: "docs/zh/channels-cli/",
  },
  {
    source: "docs/guides/observability-and-security.md",
    route: "docs/observability-security/",
    lang: "en",
    navLabel: "Observability & Security",
    group: "Feature Guides",
    counterpart: "docs/zh/observability-security/",
  },
  {
    source: "docs/guides/development.md",
    route: "docs/development/",
    lang: "en",
    navLabel: "Development Guide (ZH)",
    group: "Engineering",
    counterpart: "docs/zh/development/",
  },
  {
    source: "docs/architecture/design-philosophy.md",
    route: "docs/philosophy/",
    lang: "en",
    navLabel: "Design Philosophy",
    group: "Engineering",
    counterpart: "docs/zh/philosophy/",
  },

  // ── 简体中文文档 ──
  {
    source: "docs/guides/user-guide.zh-CN.md",
    route: "docs/zh/",
    lang: "zh",
    navLabel: "快速开始与导览",
    group: "快速开始",
    counterpart: "docs/",
  },
  {
    source: "docs/guides/chat-and-artifacts.zh-CN.md",
    route: "docs/zh/chat/",
    lang: "zh",
    navLabel: "对话、人在环与产物",
    group: "功能详解",
    counterpart: "docs/chat/",
  },
  {
    source: "docs/guides/team-and-coding.zh-CN.md",
    route: "docs/zh/team/",
    lang: "zh",
    navLabel: "团队、项目与 Coding 终端",
    group: "功能详解",
    counterpart: "docs/team/",
  },
  {
    source: "docs/guides/requirements-and-wiki.zh-CN.md",
    route: "docs/zh/requirements-wiki/",
    lang: "zh",
    navLabel: "事项、交付门与 Git Wiki",
    group: "功能详解",
    counterpart: "docs/requirements-wiki/",
  },
  {
    source: "docs/guides/workflows-and-reminders.zh-CN.md",
    route: "docs/zh/workflows/",
    lang: "zh",
    navLabel: "Workflow 与定时提醒",
    group: "功能详解",
    counterpart: "docs/workflows/",
  },
  {
    source: "docs/guides/channels-and-cli.zh-CN.md",
    route: "docs/zh/channels-cli/",
    lang: "zh",
    navLabel: "飞书同步与 oma CLI",
    group: "功能详解",
    counterpart: "docs/channels-cli/",
  },
  {
    source: "docs/guides/observability-and-security.zh-CN.md",
    route: "docs/zh/observability-security/",
    lang: "zh",
    navLabel: "可观测、评测与安全",
    group: "功能详解",
    counterpart: "docs/observability-security/",
  },
  {
    source: "docs/guides/development.md",
    route: "docs/zh/development/",
    lang: "zh",
    navLabel: "开发环境指南",
    group: "开发与架构",
    counterpart: "docs/development/",
  },
  {
    source: "docs/architecture/design-philosophy.zh-CN.md",
    route: "docs/zh/philosophy/",
    lang: "zh",
    navLabel: "设计哲学",
    group: "开发与架构",
    counterpart: "docs/philosophy/",
  },
];

interface Frontmatter {
  title?: string;
  description?: string;
  body: string;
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

/** Relative prefix from a route like `docs/zh/philosophy/` back to `_site/`. */
function rootPrefixOf(route: string): string {
  const depth = route.split("/").filter(Boolean).length;
  return depth === 0 ? "./" : "../".repeat(depth);
}

/** Map repo-relative source path -> compiled route for the active language (fallback any lang). */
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
  const siblings = DOCS.filter((d) => d.lang === doc.lang);
  const groups = new Map<string, DocSpec[]>();
  for (const item of siblings) {
    const list = groups.get(item.group) ?? [];
    list.push(item);
    groups.set(item.group, list);
  }
  const sections: string[] = [];
  for (const [group, items] of groups) {
    const links = items
      .map((item) => {
        const active = item.route === doc.route ? ' class="active" aria-current="page"' : "";
        return `<li><a href="${rootPrefix}${item.route}"${active}>${escapeHtml(item.navLabel)}</a></li>`;
      })
      .join("");
    sections.push(`<div class="docs-nav-group">
      <div class="docs-nav-title">${escapeHtml(group)}</div>
      <ul>${links}</ul>
    </div>`);
  }
  const extraTitle = doc.lang === "zh" ? "仓库完整 Wiki" : "Repository Wiki";
  const extraLinks =
    doc.lang === "zh"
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
    <div class="docs-nav-title">${extraTitle}</div>
    <ul>${extraLinks.map((l) => `<li><a href="${l.href}" target="_blank" rel="noreferrer">${escapeHtml(l.label)} ↗</a></li>`).join("")}</ul>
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

function renderDocPage(doc: DocSpec): string {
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

  const tocHtml =
    toc.length > 0
      ? `<aside class="docs-toc" aria-label="${isZh ? "本页目录" : "On this page"}">
          <div class="docs-toc-title">${isZh ? "本页目录" : "ON THIS PAGE"}</div>
          <ul>${toc.map((h) => `<li><a href="#${escapeHtml(h.id)}">${escapeHtml(h.text)}</a></li>`).join("")}</ul>
        </aside>`
      : "";

  return `<!doctype html>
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
        <a class="brand" href="${homeHref}">
          <img src="${rootPrefix}icon.svg" alt="" width="24" height="24" />
          <span class="brand-name">CrewDesk</span>
          <span class="brand-tag">DOCS</span>
        </a>

        <nav class="nav-links" aria-label="Primary">
          <a href="${homeHref}">${isZh ? "首页" : "Home"}</a>
          <a href="${rootPrefix}${isZh ? "docs/zh/" : "docs/"}" class="nav-active">${isZh ? "使用指南" : "User Guide"}</a>
          <a href="${rootPrefix}${isZh ? "docs/zh/philosophy/" : "docs/philosophy/"}">${isZh ? "设计哲学" : "Philosophy"}</a>
          <a href="${homeHref}#quickstart">${isZh ? "快速开始" : "Quick Start"}</a>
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
      <aside class="docs-sidebar" aria-label="${isZh ? "文档导航" : "Documentation navigation"}">
        ${renderSidebar(doc, rootPrefix)}
      </aside>

      <main class="docs-main">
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
        btn.textContent = ${JSON.stringify(isZh ? "复制" : "Copy")};
        btn.addEventListener("click", async () => {
          try {
            await navigator.clipboard.writeText(code.textContent || "");
            btn.classList.add("copied");
            btn.textContent = ${JSON.stringify(isZh ? "已复制 ✓" : "Copied ✓")};
            setTimeout(() => {
              btn.classList.remove("copied");
              btn.textContent = ${JSON.stringify(isZh ? "复制" : "Copy")};
            }, 1500);
          } catch {}
        });
        bar.appendChild(label);
        bar.appendChild(btn);
        pre.parentNode?.insertBefore(wrap, pre);
        wrap.appendChild(bar);
        wrap.appendChild(pre);
      }
    </script>
  </body>
</html>
`;
}

function build() {
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(join(OUT, "screenshots"), { recursive: true });
  cpSync(join(ROOT, "site"), OUT, { recursive: true });
  cpSync(join(ROOT, "docs/screenshots"), join(OUT, "screenshots"), { recursive: true });
  writeFileSync(join(OUT, ".nojekyll"), "");

  for (const doc of DOCS) {
    const outFile = join(OUT, doc.route, "index.html");
    mkdirSync(dirname(outFile), { recursive: true });
    writeFileSync(outFile, renderDocPage(doc), "utf8");
  }

  console.log(
    `Built static site into _site/ (${DOCS.length} Markdown docs compiled via Bun.markdown.html)`,
  );
}

build();
