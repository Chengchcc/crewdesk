/* global window, document, URL, setTimeout, clearTimeout */
(() => {
  const scriptEl = document.currentScript;
  const ROOT_PREFIX = scriptEl?.getAttribute("data-root-prefix") ?? "./";
  const isZhPage = () => (document.documentElement.lang || "").toLowerCase().startsWith("zh");

  let pagefindMod = null;
  let pagefindLang = null;
  let activeFilter = "all";
  let activeIndex = 0;
  let currentHits = [];
  let debounceTimer = null;

  const SEARCH_ICON =
    '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="7" cy="7" r="4.8"/><path d="M10.8 10.8 14 14"/></svg>';

  function copy() {
    const zh = isZhPage();
    return {
      placeholder: zh ? "搜索全站文档、博客与特性…" : "Search docs, blog posts, and features…",
      all: zh ? "全部" : "All",
      docs: zh ? "文档" : "Docs",
      blog: zh ? "博客" : "Blog",
      home: zh ? "首页" : "Home",
      idle: zh
        ? "输入关键词即可全文搜索（支持中英文）"
        : "Type to search full-text across Docs, Blog & Home",
      loading: zh ? "正在加载全站搜索索引…" : "Loading search index…",
      empty: zh ? "没有找到匹配内容，换个关键词试试" : "No matching results found",
      unavailable: zh
        ? "搜索索引未就绪（本地请通过 HTTP 服务预览 _site/）"
        : "Search index unavailable (serve _site/ over HTTP to test locally)",
      count: (n) => (zh ? `${n} 条结果` : `${n} result${n === 1 ? "" : "s"}`),
      hints: zh ? "↑↓ 切换 · Enter 打开 · Esc 关闭" : "↑↓ Navigate · Enter Open · Esc Close",
      powered: "Powered by Pagefind",
    };
  }

  function resolveUrl(rawUrl) {
    if (!rawUrl) return ROOT_PREFIX;
    if (/^https?:\/\//i.test(rawUrl)) return rawUrl;
    const clean = rawUrl.replace(/^\/+/, "");
    return ROOT_PREFIX + clean;
  }

  function inferSection(url, meta) {
    const m = (meta?.section || "").toLowerCase();
    if (m.includes("blog") || m.includes("博客") || url.includes("/blog/")) return "blog";
    if (m.includes("doc") || m.includes("文档") || url.includes("/docs/")) return "docs";
    return "home";
  }

  function sectionLabel(sec) {
    const c = copy();
    if (sec === "blog") return c.blog;
    if (sec === "docs") return c.docs;
    return c.home;
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  async function loadPagefind() {
    const lang = (document.documentElement.lang || "en").toLowerCase();
    if (!pagefindMod) {
      const moduleUrl = new URL(`${ROOT_PREFIX}pagefind/pagefind.js`, window.location.href).href;
      pagefindMod = await import(moduleUrl);
    }
    if (pagefindLang !== lang) {
      if (pagefindLang && typeof pagefindMod.destroy === "function") {
        await pagefindMod.destroy();
      }
      if (typeof pagefindMod.init === "function") {
        await pagefindMod.init();
      }
      pagefindLang = lang;
    }
    return pagefindMod;
  }

  // Create modal DOM lazily once
  let modal = null;
  let inputEl = null;
  let resultsEl = null;
  let countEl = null;
  let pillEls = [];

  function ensureModal() {
    if (modal) return;
    const c = copy();
    const wrap = document.createElement("div");
    wrap.className = "pf-backdrop";
    wrap.id = "site-search-modal";
    wrap.hidden = true;
    wrap.innerHTML = `
      <div class="pf-dialog" role="dialog" aria-modal="true" aria-label="Site Search">
        <div class="pf-input-row">
          ${SEARCH_ICON}
          <input class="pf-input" type="search" autocomplete="off" spellcheck="false" placeholder="${escapeHtml(c.placeholder)}" />
          <button type="button" class="pf-esc" data-pf-close>ESC</button>
        </div>
        <div class="pf-filters">
          <div class="pf-filter-pills" role="group">
            <button type="button" class="pf-pill" data-pf-filter="all" aria-pressed="true">${escapeHtml(c.all)}</button>
            <button type="button" class="pf-pill" data-pf-filter="blog" aria-pressed="false">${escapeHtml(c.blog)}</button>
            <button type="button" class="pf-pill" data-pf-filter="docs" aria-pressed="false">${escapeHtml(c.docs)}</button>
          </div>
          <span class="pf-count"></span>
        </div>
        <div class="pf-results" role="listbox">
          <div class="pf-state">${escapeHtml(c.idle)}</div>
        </div>
        <div class="pf-footer">
          <span>${escapeHtml(c.hints)}</span>
          <span>${escapeHtml(c.powered)}</span>
        </div>
      </div>
    `;
    document.body.appendChild(wrap);
    modal = wrap;
    inputEl = wrap.querySelector(".pf-input");
    resultsEl = wrap.querySelector(".pf-results");
    countEl = wrap.querySelector(".pf-count");
    pillEls = [...wrap.querySelectorAll("[data-pf-filter]")];

    wrap.addEventListener("click", (e) => {
      if (e.target === wrap || e.target.closest("[data-pf-close]")) closeModal();
    });

    for (const pill of pillEls) {
      pill.addEventListener("click", () => {
        activeFilter = pill.getAttribute("data-pf-filter") || "all";
        for (const p of pillEls) {
          p.setAttribute("aria-pressed", String(p === pill));
        }
        runSearch(inputEl.value);
      });
    }

    inputEl.addEventListener("input", () => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => runSearch(inputEl.value), 120);
    });

    inputEl.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIndex(activeIndex + 1);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIndex(activeIndex - 1);
      } else if (e.key === "Enter") {
        const hit = currentHits[activeIndex];
        if (hit) {
          e.preventDefault();
          window.location.href = hit.href;
        }
      }
    });
  }

  function syncLabels() {
    if (!modal) return;
    const c = copy();
    inputEl.placeholder = c.placeholder;
    const map = { all: c.all, blog: c.blog, docs: c.docs };
    for (const p of pillEls) {
      const key = p.getAttribute("data-pf-filter");
      if (key && map[key]) p.textContent = map[key];
    }
    const footerSpans = modal.querySelectorAll(".pf-footer span");
    if (footerSpans[0]) footerSpans[0].textContent = c.hints;
  }

  function setActiveIndex(next) {
    if (currentHits.length === 0) return;
    activeIndex = (next + currentHits.length) % currentHits.length;
    const items = resultsEl.querySelectorAll(".pf-hit");
    items.forEach((el, idx) => {
      const on = idx === activeIndex;
      el.classList.toggle("is-active", on);
      if (on) el.scrollIntoView({ block: "nearest" });
    });
  }

  async function runSearch(rawQuery) {
    const q = rawQuery.trim();
    const c = copy();
    if (!q) {
      currentHits = [];
      countEl.textContent = "";
      resultsEl.innerHTML = `<div class="pf-state">${escapeHtml(c.idle)}</div>`;
      return;
    }

    try {
      const pf = await loadPagefind();
      const search = await pf.search(q);
      const loaded = await Promise.all(search.results.slice(0, 20).map((r) => r.data()));

      const items = loaded
        .map((data) => {
          const sec = inferSection(data.url || "", data.meta);
          return {
            title: (data.meta?.title || data.url || "").replace(/\s+—\s+CrewDesk.*$/, ""),
            excerpt: data.excerpt || "",
            href: resolveUrl(data.url || ""),
            displayUrl: data.url || "",
            section: sec,
          };
        })
        .filter((item) => activeFilter === "all" || item.section === activeFilter);

      // Prefer current language pages first while keeping both languages discoverable
      const zhNow = isZhPage();
      items.sort((a, b) => {
        const aZh = a.displayUrl.includes("/zh/");
        const bZh = b.displayUrl.includes("/zh/");
        if (aZh === bZh) return 0;
        return aZh === zhNow ? -1 : 1;
      });

      currentHits = items.slice(0, 12);
      activeIndex = 0;
      countEl.textContent = c.count(currentHits.length);

      if (currentHits.length === 0) {
        resultsEl.innerHTML = `<div class="pf-state">${escapeHtml(c.empty)}</div>`;
        return;
      }

      resultsEl.innerHTML = currentHits
        .map(
          (hit, idx) => `
          <a class="pf-hit${idx === 0 ? " is-active" : ""}" href="${escapeHtml(hit.href)}" role="option">
            <div class="pf-hit-head">
              <span class="pf-hit-title">${escapeHtml(hit.title)}</span>
              <span class="pf-hit-badge">${escapeHtml(sectionLabel(hit.section))}</span>
            </div>
            <p class="pf-hit-excerpt">${hit.excerpt}</p>
            <div class="pf-hit-url">${escapeHtml(hit.displayUrl)}</div>
          </a>`,
        )
        .join("");
    } catch {
      currentHits = [];
      countEl.textContent = "";
      resultsEl.innerHTML = `<div class="pf-state">${escapeHtml(c.unavailable)}</div>`;
    }
  }

  function openModal(initialQuery = "") {
    ensureModal();
    syncLabels();
    modal.hidden = false;
    document.body.style.overflow = "hidden";
    if (initialQuery) inputEl.value = initialQuery;
    inputEl.focus();
    inputEl.select();
    if (inputEl.value.trim()) {
      runSearch(inputEl.value);
    } else {
      loadPagefind().catch(() => {});
    }
  }

  function closeModal() {
    if (!modal || modal.hidden) return;
    modal.hidden = true;
    document.body.style.overflow = "";
  }

  // Bind all trigger buttons
  for (const btn of document.querySelectorAll("[data-search-open]")) {
    btn.addEventListener("click", () => openModal());
  }

  // Cmd/Ctrl+K or '/' shortcut
  document.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      if (modal && !modal.hidden) closeModal();
      else openModal();
      return;
    }
    if (e.key === "Escape" && modal && !modal.hidden) {
      e.preventDefault();
      closeModal();
      return;
    }
    if (
      e.key === "/" &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey &&
      (!modal || modal.hidden) &&
      !["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName || "")
    ) {
      e.preventDefault();
      openModal();
    }
  });
})();
