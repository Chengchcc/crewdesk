/* global window, document, navigator, URLSearchParams */
(() => {
  const DEMO_VIDEO_URL =
    "https://github.com/Chengchcc/crewdesk/releases/download/media-assets/demo-main-flow.mp4";

  const I18N = {
    en: {
      "nav.pillars": "Product Model",
      "nav.model": "Team Model",
      "nav.showcase": "Showcase",
      "nav.skills": "Skills & MCP",
      "nav.architecture": "Architecture",
      "nav.quickstart": "Quick Start",
      "nav.docs": "Docs",
      "nav.blog": "Blog",
      "nav.search": "Search",
      "btn.copy": "Copy",
      "btn.copied": "Copied ✓",
      "btn.expand": "Expand ↗",
      "hero.kicker": "AI-NATIVE ENGINEERING TEAM · ATTENTION MANAGEMENT · BUN + SQLITE",
      "hero.title":
        "Guard Your Attention at the Front Desk.<br />Run an AI-Native Team in the Workshop.",
      "hero.lead":
        "Stop babysitting isolated terminal tabs or scanning raw agent logs. CrewDesk pairs a <strong>Personal Assistant</strong> that triages blockers and surfaces only high-leverage decisions with an <strong>AI-native engineering loop</strong> — mixing <code>oma</code>, Claude Code, <code>pi</code>, and <code>omp</code> over one ACP rail, with <code>@ Cite</code> live previews, Rewind/Replay knob-tuning, and Auto-Tune eval regression gates.",
      "hero.ctaStart": "Quick Start",
      "hero.ctaDemo": "Watch HD Walkthrough",
      "hero.ctaDocs": "User Guide →",
      "hero.windowTitle":
        "crewdesk — Today · Chat (Live Previews & Ask) · Requirements · 4-Harness Team · Workflow DAG · Observability & Evals",
      "hero.playMp4": "▶ HD MP4",
      "metric.harnesses": "Coding Harnesses (oma · Claude · pi · omp)",
      "metric.uris": "Domain Resource URIs (@ Cite & Live Previews)",
      "metric.skills": "Role-Scoped Slash Skills over Product MCP",
      "metric.silent": "Silent Writes (Propose ≠ Save + Eval Gate)",
      "pillars.kicker": "PRODUCT MODEL · TWO CORE PILLARS",
      "pillars.title": "Attention Management Meets an AI-Native Loop",
      "pillars.desc":
        "Scaling from one coding agent to an engineering team breaks human attention first — not token limits. CrewDesk treats operator attention as a scarce resource while closing the loop from chat execution to self-improving evaluations.",
      "pillars.att.kicker": "PILLAR 01 · ATTENTION MANAGEMENT",
      "pillars.att.title": "Spend Attention Only on Irreducible Decisions",
      "pillars.att.lead":
        "Keep noisy tool output, worker back-and-forth, and raw telemetry out of your way — surface only goals, approvals, and verified deliveries.",
      "pillars.ai.kicker": "PILLAR 02 · AI-NATIVE ENGINEERING LOOP",
      "pillars.ai.title": "Operate, Replay, Evaluate & Auto-Tune in One Loop",
      "pillars.ai.lead":
        "Every resource is addressable by URI, editable via chat proposals, replayable with knob overrides, and guarded by versioned regression suites.",
      "model.kicker": "ORGANIZATIONAL BOUNDARY IN CODE",
      "model.title": "The PA + Worker Team Model",
      "model.desc":
        "Putting chat, planning, shell execution, and git writes inside one omnipotent loop lets one misunderstanding silently mutate your repository. CrewDesk enforces a hard tool-layer boundary between the front desk and isolated workshops.",
      "flow.nodeHumanTag": "OPERATOR",
      "flow.nodeHumanTitle": "You (Web / Lark)",
      "flow.nodeHumanSub": "Goals · Approvals · Merge",
      "flow.nodePaTag": "FRONT DESK",
      "flow.nodePaTitle": "Personal Assistant (PA)",
      "flow.nodePaSub": "No bash · No repo writes",
      "flow.nodeCoderTitle": "Isolated Git Copy",
      "flow.nodeReviewerTitle": "Two-Agent Delivery Gate",
      "flow.nodeReviewerSub": "Independent audit · pi / oma",
      "flow.nodeWikiTitle": "Compiled Knowledge",
      "flow.nodeWikiSub": "Source-cited pages in git",
      "step.1.title": "Talk to PA",
      "step.2.title": "Track & Dispatch",
      "step.3.title": "Fail-Closed Gates",
      "step.4.title": "Two-Agent Gate",
      "step.5.title": "Compound in Wiki",
      "role.boundaryLabel": "HARD BOUNDARY",
      "role.human.kicker": "ROLE 01 · OPERATOR",
      "role.human.title": "You (Human)",
      "role.human.owns":
        "Own the team roster, permissions, irreversible approvals, and final merge & acceptance decisions across Web and Lark.",
      "role.human.boundary":
        "Agents can propose new projects, workflows, or member configs — nothing is saved or merged without your explicit confirmation.",
      "role.pa.kicker": "ROLE 02 · FRONT DESK",
      "role.pa.title": "Personal Assistant (PA)",
      "role.pa.owns":
        "Protects your attention: clarifies intent, tracks real goals as Requirements, dispatches workers, answers worker blockers from Wiki, and compiles lessons.",
      "role.pa.boundary":
        "Physically has zero execution tools (<code>bash</code>, <code>read</code>, <code>write</code>, <code>edit</code>, <code>eval</code>). Cannot silently hack your codebase — any repo work must be dispatched.",
      "role.worker.kicker": "ROLE 03 · ISOLATED WORKSHOPS",
      "role.worker.title": "Specialist Workers",
      "role.worker.owns":
        "Coder, Reviewer, and Researcher execute inside isolated child sessions and git copies using any harness (<code>oma</code>, Claude Code, <code>pi</code>, <code>omp</code>) with per-agent <code>SOUL.md</code> & MCPs.",
      "role.worker.boundary":
        "<code>project_push</code> only pushes <code>agent/&lt;runId&gt;</code> branches (pushing <code>main</code>/<code>master</code> is rejected); <code>deny_write_paths</code> & <code>deny_commands</code> block escape.",
      "showcase.kicker": "LIVE PRODUCT SURFACES",
      "showcase.title": "One Ledger, Every Surface in Sync",
      "showcase.desc":
        "Web Console, Lark/Feishu IM bot, Oma TUI, and in-browser Coding worktree terminals all project the same canonical SQLite ledger.",
      "shot.today.tab": "Today Inbox",
      "shot.chat.tab": "Chat Console",
      "shot.workflow.tab": "Workflow DAG",
      "shot.requirements.tab": "Requirements",
      "shot.team.tab": "4-Harness Team",
      "shot.observability.tab": "Observability",
      "shot.evals.tab": "Functional Evals",
      "shot.wiki.tab": "Git Wiki",
      "shot.tui.tab": "Oma TUI",
      "skills.kicker": "CONTROL PLANE VIA CHAT",
      "skills.title": "Operate the Console with Skills + Product MCP",
      "skills.desc":
        "Every resource editor embeds a live PA side-panel. Type <code>/</code> to invoke role-scoped progressive skills backed by per-Run Product MCP servers with single-Run bearer tokens revoked on settle.",
      "skills.proposeBadge": "PROPOSE ≠ SAVE",
      "skills.proposeText":
        "Agents never silently overwrite team configs, project bindings, workflow DAGs, or Auto-Tune patches. Every mutation returns a field-by-field Proposal Card — backed by an Eval Regression Gate for agent changes — before explicit Save.",
      "skills.filterAll": "All (11)",
      "skills.filterPa": "PA Control Plane (8)",
      "skills.filterWorker": "Worker Execution (5)",
      "arch.kicker": "SYSTEM INVARIANTS & GUARDRAILS",
      "arch.title": "Built for Long-Term Integrity, Not Demo Magic",
      "arch.desc":
        "Single-operator self-hosted architecture: minimal domain ontology, atomic commits, isolated one-shot child processes, and fail-closed security boundaries.",
      "arch.invKicker": "6 ENGINEERING INVARIANTS",
      "arch.invTitle": "How Reliability Holds Under Concurrency",
      "arch.secKicker": "SINGLE-OPERATOR SECURITY MODEL",
      "arch.secTitle": "Enforced Runtime Guardrails",
      "arch.stackLabel": "STACK",
      "qs.kicker": "ZERO-INFRA SELF-HOSTING",
      "qs.title": "Up and Running in Two Minutes",
      "qs.desc":
        "No Docker Compose sprawl, no Postgres, no Redis. Code and state live in separate directories so upgrades never touch your data.",
      "qs.tabGateway": "Prebuilt CLI + Gateway (Fastest)",
      "qs.tabSource": "Run from Source",
      "qs.gatewayStep": "Install oma + prebuilt backend & web bundle",
      "qs.gatewayNote":
        "Open <code>http://127.0.0.1:3001/login</code> and sign in with the password printed by <code>oma gateway up</code> (stored <code>0600</code> in <code>~/.oma/gateway-secrets.json</code>).",
      "qs.cmdUp": "Start backend + web in background, returns once healthy",
      "qs.cmdStatus": "Show installed version, process health, and login password",
      "qs.cmdDown": "Stop background gateway",
      "qs.cmdUpdate": "Upgrade CLI and gateway bundle together (--check to inspect)",
      "qs.cmdPrompt": "Run a standalone one-shot CLI prompt with oma",
      "qs.sourceStep": "Clone, install, and start backend (:3000) + web (:3001)",
      "qs.sourceNote":
        "Requires Bun ≥ 1.3.14, <code>ripgrep</code>, <code>bubblewrap</code>, and <code>openssl</code>. Built-in providers: Anthropic, OpenAI, DeepSeek, Groq, OpenRouter, plus custom endpoints in <code>~/.oma/models.yml</code>.",
      "footer.license": "MIT License",
      "footer.wiki": "Project Wiki",
      "footer.philosophy": "Design Philosophy",
    },
    zh: {
      "nav.pillars": "产品模型",
      "nav.model": "团队模型",
      "nav.showcase": "界面预览",
      "nav.skills": "Skills 与 MCP",
      "nav.architecture": "架构与安全",
      "nav.quickstart": "快速开始",
      "nav.docs": "使用文档",
      "nav.blog": "博客",
      "nav.search": "搜索",
      "btn.copy": "复制",
      "btn.copied": "已复制 ✓",
      "btn.expand": "放大查看 ↗",
      "hero.kicker": "AI-NATIVE 工程团队控制台 · 注意力管理 · BUN + SQLITE",
      "hero.title": "前台守住你的注意力。<br />后台跑起 AI-Native 工程团队。",
      "hero.lead":
        "别再盯十几个终端标签页，也别逐页翻原始日志。CrewDesk 用<strong>超级助理（PA）</strong>替你挡住执行噪音、只把关键决策推到面前；同时在单机 Bun + SQLite 上闭环 <strong>AI-Native 研发飞轮</strong>——统一编排 <code>oma</code> / Claude Code / <code>pi</code> / <code>omp</code> 四引擎，配合 <code>@ Cite</code> 实时预览、Rewind/Replay 调参回放与 Auto-Tune 评测回归门。",
      "hero.ctaStart": "两分钟启动",
      "hero.ctaDemo": "观看高清主流程演示",
      "hero.ctaDocs": "使用指南 →",
      "hero.windowTitle":
        "crewdesk — Today · 对话实时预览与问答 · 事项 · 四引擎团队 · Workflow DAG · 可观测与回归评测",
      "hero.playMp4": "▶ 播放高清 MP4",
      "metric.harnesses": "统一接入的 Coding 引擎（oma · Claude · pi · omp）",
      "metric.uris": "统一领域资源协议（@ Cite 与实时内嵌预览）",
      "metric.skills": "按角色分流的斜杠技能 + Product MCP",
      "metric.silent": "零静默改配置（提议 ≠ 保存 + 评测回归门）",
      "pillars.kicker": "最新产品模型 · 双核心支柱",
      "pillars.title": "注意力管理 × AI-Native 自进化闭环",
      "pillars.desc":
        "当开发从单个 Agent 扩展成一支多引擎团队，最先到达瓶颈的不是 Token 额度，而是人的注意力。CrewDesk 把「人类注意力」当作最稀缺资源来设计交互，同时用 AI-Native 手段打通对话、回放调参、回归评测与知识复利。",
      "pillars.att.kicker": "支柱 01 · 注意力管理",
      "pillars.att.title": "把精力只花在不可替代的决策上",
      "pillars.att.lead":
        "把冗长的工具日志、Worker 内部来回和原始监控指标挡在视野之外——只在需要你拍板、审批或验收时触达。",
      "pillars.ai.kicker": "支柱 02 · AI-NATIVE 工程闭环",
      "pillars.ai.title": "对话操控、回放调参、回归评测与自动调优一气呵成",
      "pillars.ai.lead":
        "所有领域对象统一 URI 可寻址、支持对话提案编辑、任意节点回溯调参，并由版本化评测集与回归门守护每一次演化。",
      "model.kicker": "代码级强制的组织边界",
      "model.title": "PA + Worker 团队协作模型",
      "model.desc":
        "把聊天、规划、跑命令和改代码全塞进一个全能循环，一次理解偏差就可能改坏仓库。CrewDesk 在工具层与运行时强制隔离前台助理与隔离车间。",
      "flow.nodeHumanTag": "操作员",
      "flow.nodeHumanTitle": "你（Web / 飞书）",
      "flow.nodeHumanSub": "目标 · 决策审批 · 合并验收",
      "flow.nodePaTag": "前台",
      "flow.nodePaTitle": "超级助理 PA",
      "flow.nodePaSub": "无 bash · 无代码仓读写",
      "flow.nodeCoderTitle": "独立 Git 副本",
      "flow.nodeReviewerTitle": "二号成员交付门",
      "flow.nodeReviewerSub": "独立复核 · pi / oma",
      "flow.nodeWikiTitle": "共享知识沉淀",
      "flow.nodeWikiSub": "带来源引用的 Git Wiki",
      "step.1.title": "找 PA 提目标",
      "step.2.title": "建事项并派单",
      "step.3.title": "Fail-Closed 审批",
      "step.4.title": "二号成员核验门",
      "step.5.title": "知识复利入库",
      "role.boundaryLabel": "硬边界（代码级强制）",
      "role.human.kicker": "角色 01 · 操作员",
      "role.human.title": "你（人类决策者）",
      "role.human.owns":
        "掌控团队成员与权限、批准不可逆风险动作，并在 Web 与飞书上做最终合并与验收决策。",
      "role.human.boundary":
        "Agent 可提议新增项目、修改流程或成员配置，但「采纳建议」≠「保存」，所有变更必须由你确认保存。",
      "role.pa.kicker": "角色 02 · 前台",
      "role.pa.title": "超级助理（PA）",
      "role.pa.owns":
        "守护你的注意力与主会话：澄清意图、沉淀事项（Requirement）、按能力选人派单、据 Wiki 回复 Worker 提问并维护共享知识库。",
      "role.pa.boundary":
        "物理上无任何执行工具（无 <code>bash</code> / <code>read</code> / <code>write</code> / <code>edit</code> / <code>eval</code>），不会擅自改代码——任何仓库任务必须派单给 Worker。",
      "role.worker.kicker": "角色 03 · 隔离车间",
      "role.worker.title": "专职 Worker 成员",
      "role.worker.owns":
        "开发、评审、调研等成员在独立子会话与隔离 Git 副本里执行，按成员混用 <code>oma</code> / Claude Code / <code>pi</code> / <code>omp</code>，各自拥有独立 <code>SOUL.md</code> 与 MCP。",
      "role.worker.boundary":
        "<code>project_push</code> 只允许推送 <code>agent/&lt;runId&gt;</code> 分支（禁止直推 <code>main</code>/<code>master</code>）；<code>deny_write_paths</code> 与 <code>deny_commands</code> 阻止写逃逸。",
      "showcase.kicker": "多端实时产品界面",
      "showcase.title": "单一账本，多端实时同步",
      "showcase.desc":
        "Web 控制台、飞书机器人、Oma TUI 以及浏览器内的 Coding worktree 终端，全部投影同一份 SQLite 对话账本。",
      "shot.today.tab": "Today 收件箱",
      "shot.chat.tab": "对话控制台",
      "shot.workflow.tab": "Workflow DAG",
      "shot.requirements.tab": "事项追踪",
      "shot.team.tab": "四引擎团队",
      "shot.observability.tab": "可观测性",
      "shot.evals.tab": "回归评测",
      "shot.wiki.tab": "Git Wiki",
      "shot.tui.tab": "Oma TUI",
      "skills.kicker": "用对话操控控制台",
      "skills.title": "Skills + Product MCP 对话式编排",
      "skills.desc":
        "成员、项目、工作流编辑页均内置侧边 PA 面板。输入 <code>/</code> 点名调用按角色分流的渐进式技能，后端按 Run 签发临时 Product MCP token，结束即吊销。",
      "skills.proposeBadge": "提议 ≠ 保存",
      "skills.proposeText":
        "Agent 永远不会偷偷覆盖你的团队配置、项目绑定、工作流 DAG 或 Auto-Tune 调优补丁。每次修改都生成逐字段对比的 Proposal 卡片（成员变更附带 Eval 回归门禁），经你显式保存才落盘。",
      "skills.filterAll": "全部 (11)",
      "skills.filterPa": "PA 控制面 (8)",
      "skills.filterWorker": "Worker 执行面 (5)",
      "arch.kicker": "工程不变量与安全围栏",
      "arch.title": "为长期可靠性而设计，而非 Demo 戏法",
      "arch.desc":
        "单人自托管架构：极简领域本体、原子事务落账、单次隔离 ACP 子进程与默认拒绝（fail-closed）的运行时护栏。",
      "arch.invKicker": "6 条工程不变量",
      "arch.invTitle": "并发与多端同步下如何不漂移",
      "arch.secKicker": "单人自托管安全模型",
      "arch.secTitle": "运行时强制执行的安全边界",
      "arch.stackLabel": "技术栈",
      "qs.kicker": "零额外基础设施自托管",
      "qs.title": "两分钟本地跑通",
      "qs.desc":
        "无需 Docker Compose、无需 Postgres、无需 Redis。程序目录与数据目录分离落盘，升级不动已有数据。",
      "qs.tabGateway": "预编译 CLI + Gateway（推荐）",
      "qs.tabSource": "从源码运行",
      "qs.gatewayStep": "一条命令安装 oma 与预编译 backend + web 产物",
      "qs.gatewayNote":
        "打开 <code>http://127.0.0.1:3001/login</code>，使用 <code>oma gateway up</code> 打印的口令登录（口令以 <code>0600</code> 权限保存在 <code>~/.oma/gateway-secrets.json</code>）。",
      "qs.cmdUp": "后台启动 backend + web，待健康检查通过后返回",
      "qs.cmdStatus": "查看已装版本、进程健康状态与登录口令",
      "qs.cmdDown": "停止后台运行的 gateway",
      "qs.cmdUpdate": "同步升级 CLI 与 gateway 产物（加 --check 仅检查）",
      "qs.cmdPrompt": "使用 oma 直接跑一次命令行问答",
      "qs.sourceStep": "克隆仓库、安装依赖并同时启动 backend (:3000) 与 web (:3001)",
      "qs.sourceNote":
        "需 Bun ≥ 1.3.14、<code>ripgrep</code>、<code>bubblewrap</code>、<code>openssl</code>。内置支持 Anthropic、OpenAI、DeepSeek、Groq、OpenRouter，及 <code>~/.oma/models.yml</code> 自定义模型。",
      "footer.license": "MIT 开源协议",
      "footer.wiki": "项目 Wiki",
      "footer.philosophy": "设计哲学",
    },
  };

  const FLOW_STEPS = [
    {
      nodes: ["human", "pa"],
      en: "<strong>1. You talk to the PA</strong> in Web or Lark/Feishu — e.g. <em>“Harden /webhooks/stripe with atomic idempotency keys and have Security Reviewer verify it.”</em>",
      zh: "<strong>1. 找 PA 提目标</strong>：在 Web 控制台或飞书里说清楚要解决的问题（例如「给 /webhooks/stripe 补原子幂等校验，并让评审成员复核」）。",
    },
    {
      nodes: ["pa", "coder"],
      en: "<strong>2. Track &amp; Dispatch</strong> — The PA records a durable <strong>Requirement</strong> (goal, constraints, acceptance criteria) and dispatches a Coder into an isolated child session and isolated git worktree.",
      zh: "<strong>2. 建事项并派单</strong>：PA 把目标沉淀为<strong>事项（Requirement）</strong>，记录目标、约束与验收标准，并向开发 Worker 派发独立子会话与隔离 Git 工作区。",
    },
    {
      nodes: ["coder", "pa", "human"],
      en: "<strong>3. Escalation &amp; Fail-Closed Approvals</strong> — Missing context escalates to the PA (answered from brief/Wiki or escalated to you as a persistent Q&amp;A card); high-risk shell/file actions pause on fail-closed approval cards (timeout = deny).",
      zh: "<strong>3. 遇阻升级与 Fail-Closed 审批</strong>：Worker 缺上下文时先向 PA 提问，必要时升级为持久化问答卡片交给你；高风险命令/写操作停在审批卡上，超时默认拒绝。",
    },
    {
      nodes: ["coder", "reviewer", "human"],
      en: "<strong>4. Two-Agent Delivery Gate</strong> — The Coder pushes only to <code>agent/&lt;runId&gt;</code> and emits typed <code>artifacts://</code>. Until an independent second worker verifies diff &amp; tests, delivery is automatically stamped <em>Unverified</em>.",
      zh: "<strong>4. 二号成员交付门</strong>：开发 Worker 只把改动推到 <code>agent/&lt;runId&gt;</code> 并上传产物；未经第二位成员（如评审 Worker）独立核验前，后端自动标注「未经核验」，最终由你决定是否合并。",
    },
    {
      nodes: ["pa", "wiki"],
      en: "<strong>5. Knowledge Compounds in Git</strong> — Architectural decisions, root causes, and operational lessons are committed to the shared <strong>Git Wiki</strong> with source citations instead of decaying inside chat logs.",
      zh: "<strong>5. 知识复利入库</strong>：过程中的架构决策、根因分析与踩坑经验按来源引用写入共享 <strong>Git Wiki</strong>，不再随聊天记录沉底。",
    },
  ];

  const SCREENSHOTS = {
    today: {
      src: "./screenshots/today.png",
      enTitle: "Today Inbox — Attention for What Needs You",
      zhTitle: "Today 收件箱 — 只聚焦真正需要你拍板的事项",
      enDesc:
        "Pending human approval gates, active Requirements, recent work sessions, and live team roster status in one calm overview.",
      zhDesc:
        "集中呈现待决人工审批门、进行中事项、近期工作会话与团队成员实时状态，不再翻几十个终端窗口。",
    },
    chat: {
      src: "./screenshots/chat.png",
      enTitle: "Chat Run Console — Inline Chips, Live Previews & Inspector",
      zhTitle: "对话控制台 — 行内事项/产物胶囊、内嵌实时预览与右侧面板",
      enDesc:
        "PA dispatch summaries, settled Ask Q&A cards, inline Requirement & Artifact chips, live sandboxed HTML/SVG previews, and a resizable right-rail Inspector.",
      zhDesc:
        "展示 PA 派单汇总、持久化 Ask 问答记录、行内事项与产物胶囊、沙箱 HTML/SVG 内嵌实时预览以及可拖拽右侧检查面板。",
    },
    workflow: {
      src: "./screenshots/workflow-execution.png",
      enTitle: "Agentic Workflow DAG — Agent, Sandboxed Script & Human Gates",
      zhTitle: "Agentic Workflow — Agent / 沙箱脚本 / 人工确认节点编排",
      enDesc:
        "Declarative JSON DAG orchestrator with JSON-Logic conditional routing, cron triggers, bubblewrap-sandboxed script nodes, and typed artifact handoffs.",
      zhDesc:
        "可视化 DAG 编排器，支持 agent、bubblewrap 沙箱 script 与 human 三类节点、JSON-Logic 条件路由、cron 定时触发与带类型产物接力。",
    },
    requirements: {
      src: "./screenshots/requirements.png",
      enTitle: "Tracked Requirements — Goals, Constraints & Evidence",
      zhTitle: "事项追踪 — 目标、约束、验收标准与交付证据",
      enDesc:
        "Durable goals with acceptance criteria, linked agent runs, isolated worktrees, and verifiable artifacts across conversations.",
      zhDesc:
        "跨会话追踪真实目标、约束条件与验收标准，自动串联关联的 Agent Run、独立工作区与可核验产物。",
    },
    team: {
      src: "./screenshots/team.png",
      enTitle: "Multi-Harness Team — oma · Claude Code · pi · omp",
      zhTitle: "多引擎团队 — 同一团队混用 oma · Claude Code · pi · omp",
      enDesc:
        "Assign different harnesses, models, SOUL.md personas, skill packs, MCP servers, and write-path guardrails per teammate behind one ACP rail.",
      zhDesc:
        "按成员自由指派不同引擎、模型、SOUL.md 人设、技能包、MCP 服务与路径权限护栏，底层统一走 ACP 协议轨。",
    },
    observability: {
      src: "./screenshots/observability.png",
      enTitle: "Observability — AI Health Brief, Token Telemetry & Run Traces",
      zhTitle: "可观测性面板 — AI 健康摘要、Token 趋势与 Run 追踪",
      enDesc:
        "Live AI Health Brief, active latency (with human wait stripped), prompt cache hit rate, TTFT percentiles, and 24h token telemetry across every run.",
      zhDesc:
        "一屏查看 AI 健康摘要、扣除人工等待后的真实耗时、Prompt 缓存命中率、TTFT 分位与 24 小时 Token 消耗趋势。",
    },
    evals: {
      src: "./screenshots/evals.png",
      enTitle: "Functional Evals & Auto-Tune — Experiment Pass-Rate Trend",
      zhTitle: "回归评测与自动调优 — 实验通过率趋势与多轮对比",
      enDesc:
        "Versioned regression suites for Members, Skills, and Workflows — tune models, prompts, and reasoning effort and track pass-rate gains (63% → 100%) across experiments.",
      zhDesc:
        "针对成员、技能与工作流维护版本化评测集，调整模型、提示词与推理强度并直观追踪实验通过率提升（63% → 100%）与 P95 延迟。",
    },
    wiki: {
      src: "./screenshots/wiki.png",
      enTitle: "Git-Backed LLM Wiki — Compounding Team Memory",
      zhTitle: "Git 驱动的共享 Wiki — 可复利的团队长期记忆",
      enDesc:
        "Plain Markdown pages with raw source citations, optimistic CAS patching, and automated lint checks — stored right in git.",
      zhDesc:
        "带 raw 来源引用、CAS 并发安全更新与自动巡检的纯 Markdown 知识库，直接落在 Git 仓库里可审阅、可回溯。",
    },
    tui: {
      src: "./screenshots/oma-tui-mermaid.png",
      enTitle: "Oma TUI — Standalone CLI Runtime with Inline Mermaid & Tool Cards",
      zhTitle: "Oma TUI — 独立命令行运行时，原生渲染 Mermaid 与工具卡片",
      enDesc:
        "Run oma standalone in your terminal or spawn it as CrewDesk's built-in ACP harness — complete with interactive editor, Markdown, and Mermaid rendering.",
      zhDesc:
        "既可独立作为终端 TUI 运行，也可作为 CrewDesk 内置 ACP 引擎拉起，内置富交互编辑器、Markdown 与 Mermaid 图表渲染。",
    },
  };

  const SKILLS = [
    {
      cmd: "/member_manage",
      roles: ["pa"],
      roleEn: "PA",
      roleZh: "PA",
      tools: "team_list · agent_read · agent_write · agent_create",
      en: "Inspect the team roster and propose adding or updating a member's harness, model, role, or write-path policy.",
      zh: "查看团队花名册与能力，提议新增成员或调整某个成员的引擎、模型、角色与路径权限。",
    },
    {
      cmd: "/project_manage",
      roles: ["pa"],
      roleEn: "PA",
      roleZh: "PA",
      tools: "project_list · project_detail · project_propose · project_attach",
      en: "Register or edit Git projects and bind repositories to workers with human approval.",
      zh: "注册或编辑 Git 项目，经人工确认给 Worker 绑定或解绑代码仓库。",
    },
    {
      cmd: "/requirement_memory",
      roles: ["pa"],
      roleEn: "PA",
      roleZh: "PA",
      tools: "requirement_track · requirement_query",
      en: "Create, update, and recall durable Requirements (goals, constraints, acceptance criteria) across conversations.",
      zh: "跨会话持续记录、更新与召回事项（Requirement）的目标、约束与验收标准。",
    },
    {
      cmd: "/team_dispatch",
      roles: ["pa"],
      roleEn: "PA",
      roleZh: "PA",
      tools: "dispatch · steer_worker · cancel_worker · answer_worker_request · ask_question",
      en: "Decompose multi-step plans, dispatch or steer live workers, answer worker blockers with evidence, and inspect artifacts.",
      zh: "拆解多步计划、派发或中途纠偏/中止运行中的 Worker、凭证据回复阻塞并检查交付产物。",
    },
    {
      cmd: "/wiki_manage",
      roles: ["pa"],
      roleEn: "PA",
      roleZh: "PA",
      tools: "wiki_query · wiki_read · wiki_create · wiki_patch · wiki_lint",
      en: "Search, ingest source citations, safely CAS-patch pages, and run health checks across the shared Git Wiki.",
      zh: "检索、按来源引用沉淀、带 CAS 版本号安全更新并定期巡检共享 Git Wiki。",
    },
    {
      cmd: "/reminder_manage",
      roles: ["pa"],
      roleEn: "PA",
      roleZh: "PA",
      tools: "remind_me · reminder_list · reminder_cancel",
      en: "Schedule, inspect, or cancel one-shot and recurring UTC cron reminders right inside a conversation.",
      zh: "在当前会话内创建、查看或取消一次性提醒与 UTC cron 周期巡检任务。",
    },
    {
      cmd: "/workflow_design",
      roles: ["pa", "worker"],
      roleEn: "PA & Worker",
      roleZh: "PA / Worker",
      tools: "workflow_read · workflow_write",
      en: "Generate and schema-validate *.workflow.json DAGs, surfaced in the visual editor as an unsaved proposal.",
      zh: "生成并强校验 *.workflow.json 节点图，以未保存提案形式直接送进可视化工作流编辑器。",
    },
    {
      cmd: "/worker_delivery",
      roles: ["worker"],
      roleEn: "Worker",
      roleZh: "Worker",
      tools: "report · handback · project_push · artifact_upload · todo_write",
      en: "Report progress/blockers with verification status, hand back out-of-scope work, and deliver agent/<runId> branches + typed artifacts.",
      zh: "按核验标准汇报进展或阻塞、退回越界任务、安全推回 agent/<runId> 分支与带类型产物。",
    },
    {
      cmd: "/agent_doctor",
      roles: ["worker"],
      roleEn: "Worker",
      roleZh: "Worker",
      tools: "workspace memory · canonical ledger comparison",
      en: "Diagnose another teammate's context drift against canonical ledger facts and propose targeted fixes without mutating its memory.",
      zh: "对照账本事实为“跑偏/失忆”的队友做体检，定位记忆漂移并给出定向修复建议。",
    },
    {
      cmd: "/agent_fanout",
      roles: ["worker"],
      roleEn: "Worker",
      roleZh: "Worker",
      tools: "task (up to 64 items / 8 concurrent) · workflow_run",
      en: "Run parallel subagent audits, migrations, multi-source research, and fix-until-pass scripts inside a sandboxed VM.",
      zh: "发起大规模子 Agent 并行扇出（批量审计、迁移、多源调研）或在沙箱 VM 中执行修到通过的编排脚本。",
    },
    {
      cmd: "/skills_about",
      roles: ["pa", "worker"],
      roleEn: "PA & Worker",
      roleZh: "PA / Worker",
      tools: "skill_load · ${SKILL_DIR} progressive index",
      en: "Inspect how two-stage progressive skill discovery works, load skill bodies on demand, and resolve bundled script paths.",
      zh: "说明两阶段渐进式技能发现机制，按需调用 skill_load 加载技能正文并解析配套脚本目录。",
    },
  ];

  const PILLAR_ATTENTION = [
    {
      tagEn: "FRONT DESK",
      tagZh: "前台防火墙",
      titleEn: "PA Attention Firewall & /today Triage",
      titleZh: "PA 注意力防火墙与 /today 待决收件箱",
      en: "Your PA absorbs multi-worker chatter, answers routine worker escalations from Requirements & Git Wiki, and surfaces only irreducible approvals and Ask Q&A cards in <code>/today</code>.",
      zh: "PA 替你消化多 Worker 过程噪音，优先查事项与 Git Wiki 回复 Worker 疑问，只在 <code>/today</code> 呈现真正需要你拍板的审批与持久化 Ask 问答卡。",
    },
    {
      tagEn: "ZERO LOGS",
      tagZh: "零日志巡检",
      titleEn: "AI Health Brief Instead of Raw Log Scanning",
      titleZh: "AI 健康摘要取代人工翻日志",
      en: "Observability compresses each window into the Top 1–3 actionable anomalies (<code>Ask PA to diagnose / tune</code>) with active latency stripping human wait — healthy windows collapse to one green line.",
      zh: "可观测面板自动将整个时间窗压缩为 Top 1–3 条高价值异常并支持一键唤起 PA 诊断调优，剔除人工等待计算真实耗时；系统健康时收起为一行绿灯摘要。",
    },
    {
      tagEn: "VERIFIED ONLY",
      tagZh: "先核验再打扰",
      titleEn: "Two-Agent Delivery Gate & Propose ≠ Save",
      titleZh: "二号成员交付门与「提议 ≠ 保存」",
      en: "Coder branches stay stamped <em>Unverified</em> until an independent second worker audits the diff and tests; config, workflow, and Auto-Tune changes land as diffable Proposal Cards guarded by an Eval Regression Gate.",
      zh: "开发分支未经二号成员独立核验前自动标注「未经核验」；团队配置、工作流与自动调优补丁一律以可对比 Proposal 卡片呈交，附带 Eval 回归门禁后再由你保存。",
    },
  ];

  const PILLAR_AINATIVE = [
    {
      tagEn: "7 URIS · PREVIEW",
      tagZh: "7 类协议 · 实时预览",
      titleEn: "Chat Control Plane, @ Cite URIs & Live HTML Previews",
      titleZh: "对话控制面、@ Cite 统一协议与内嵌 HTML 预览",
      en: "Operate every editor from an embedded PA side-panel, cite 7 first-class URIs (<code>artifacts://</code>, <code>requirements://</code>, <code>wiki://</code>, <code>workflows://</code>, <code>projects://</code>, <code>chats://</code>, <code>agents://</code>), paste images, and render sandboxed HTML/SVG previews right in chat.",
      zh: "每个配置页均内嵌 PA 侧边对话；输入框 <code>@ Cite</code> 直引 7 类领域协议并支持图片粘贴持久化，正文自动渲染紧凑胶囊 Chip 与沙箱 HTML/SVG 实时预览。",
    },
    {
      tagEn: "REWIND → EVAL",
      tagZh: "回溯调参 → 沉淀用例",
      titleEn: "Rewind & Replay Knob-Tuning Workbench",
      titleZh: "Rewind / Replay 旋钮调参工作台",
      en: "Rewind any chat turn, fork an experiment branch, override model, prompt, reasoning effort, or tool mocks, replay side-by-side, and solidify winning runs straight into versioned <code>*.eval.json</code> suites.",
      zh: "在任意历史轮次一键分叉回放，现场切换模型、提示词、推理强度或工具 Mock 对比效果，并直接固化为 Git 版本化的 <code>*.eval.json</code> 回归用例。",
    },
    {
      tagEn: "CLOSED LOOP",
      tagZh: "自进化飞轮",
      titleEn: "Feedback → Evals → Auto-Tune → Git Wiki Flywheel",
      titleZh: "反馈 → 评测 → Auto-Tune → Wiki 闭环飞轮",
      en: "One-click run feedback promotes production misses into regression suites with tool sandboxing and <code>mockAnswers</code>; <code>eval_auto_tune</code> proposes targeted fixes tracked on Experiment Pass-Rate Trends (<code>63% → 100%</code>), while root causes compound in Git Wiki.",
      zh: "消息反馈一键把线上失误转成带工具沙箱与 <code>mockAnswers</code> 的回归用例；<code>eval_auto_tune</code> 产出可对比调优提案并在趋势图追踪通过率爬坡（<code>63% → 100%</code>），根因持续沉淀到 Git Wiki。",
    },
  ];

  const INVARIANTS = [
    {
      en: "<strong>Single source of truth:</strong> the backend owns <code>conversation_ledger</code>; Web, Lark, and TUI are pure projections of the same canonical facts.",
      zh: "<strong>单一事实源：</strong>后端唯一持有 <code>conversation_ledger</code>，Web、飞书与 TUI 都是同一账本的纯投影。",
    },
    {
      en: "<strong>Atomic terminal commits:</strong> every Run settles into one <code>BackendRunOutcome</code> and commits History + Context in a single SQLite transaction.",
      zh: "<strong>原子终态落账：</strong>每次 Run 结算为唯一 <code>BackendRunOutcome</code>，单次 SQLite 事务提交历史与上下文，流式碎片绝不污染账本。",
    },
    {
      en: "<strong>One-shot isolated ACP processes:</strong> each Run spawns one child process over ACP and resumes via native harness session refs without daemon drift.",
      zh: "<strong>单次隔离 ACP 子进程：</strong>每次 Run 按需拉起独立子进程，借各引擎原生 session ref 续接上下文，避免长驻进程状态漂移。",
    },
    {
      en: "<strong>Fail-closed HITL:</strong> approvals and user questions persist in <code>pending_action</code> before surfacing; timeouts default to deny.",
      zh: "<strong>默认拒绝的人在环：</strong>审批与提问先落库 <code>pending_action</code> 再透出界面，刷新不丢、超时默认拒绝。",
    },
    {
      en: "<strong>Frozen workflow routing:</strong> conditional JSON-Logic edges evaluate at node completion and freeze into <code>CompletionRecord.routedTo</code>.",
      zh: "<strong>冻结工作流路由：</strong>条件边在节点完成瞬间求值并冻结进 <code>CompletionRecord.routedTo</code>，回放结果确定不变。",
    },
    {
      en: "<strong>Workspace-as-config:</strong> every agent's persona, skills, MCPs, and memory live in plain files and freeze once per Run.",
      zh: "<strong>工作区即配置：</strong>成员人设、技能、MCP 与记忆都是工作区里的普通文件，每次 Run 开始时冻结快照。",
    },
  ];

  const SECURITY = [
    {
      en: "<strong>Localhost by default:</strong> backend and web bind strictly to <code>127.0.0.1</code> for a single-operator self-hosted threat model.",
      zh: "<strong>默认仅监听本机：</strong>面向单人自托管威胁模型，前后端默认绑定 <code>127.0.0.1</code>，不裸露公网。",
    },
    {
      en: "<strong>Worker repo isolation:</strong> isolated git copies, push restricted to <code>agent/&lt;runId&gt;</code>, plus <code>deny_write_paths</code> &amp; <code>deny_commands</code>.",
      zh: "<strong>Worker 仓库隔离：</strong>独立 Git 副本、禁止直推主分支（只推 <code>agent/&lt;runId&gt;</code>），配合路径与命令黑名单。",
    },
    {
      en: "<strong>Sandboxed workflow scripts:</strong> opt-in (<code>WORKFLOW_SCRIPTS_ENABLED=1</code>); runs inside <code>bwrap</code> / <code>sandbox-exec</code> with no network or <code>.env</code> read access.",
      zh: "<strong>沙箱脚本节点：</strong>默认关闭（需显式开启），启用后跑在 <code>bwrap</code> / <code>sandbox-exec</code> 中，断网且不可读 <code>dataDir</code> 与 <code>.env</code>。",
    },
    {
      en: "<strong>Lark sender allowlist:</strong> inbound messages restricted to configured <code>open_id</code>s; bot-authored messages are dropped.",
      zh: "<strong>飞书发件人白名单：</strong>仅接收 <code>allowed_senders</code> 中授权的 <code>open_id</code>，自动丢弃机器人自身消息防回环。",
    },
    {
      en: "<strong>Server-side secret masking:</strong> API keys and MCP auth headers stay on the backend and are masked on every HTTP read.",
      zh: "<strong>服务端密钥脱敏：</strong>模型 API Key 与 MCP 鉴权头只留后端，所有 HTTP 读取接口默认掩码返回。",
    },
    {
      en: "<strong>Provider config isolation:</strong> child processes read model configs strictly from <code>$OMA_HOME/models.yml</code>, never from agent-writable workspaces.",
      zh: "<strong>模型配置隔离：</strong>子进程仅从 <code>$OMA_HOME/models.yml</code> 读取模型与网关地址，防止一次 Run 篡改后续 Run 的 provider。",
    },
  ];

  let lang = "en";
  let activeStep = 0;
  let activeShot = "today";
  let skillFilter = "all";

  function detectInitialLang() {
    const param = new URLSearchParams(window.location.search).get("lang");
    if (param === "zh" || param === "en") return param;
    try {
      const saved = window.localStorage.getItem("crewdesk-site-lang");
      if (saved === "zh" || saved === "en") return saved;
    } catch {
      // Ignore storage failures in private browsing.
    }
    return "en";
  }

  function applyLanguage(nextLang) {
    lang = nextLang;
    document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
    try {
      window.localStorage.setItem("crewdesk-site-lang", lang);
    } catch {
      // Ignore storage failures.
    }

    const dict = I18N[lang];
    for (const el of document.querySelectorAll("[data-i18n]")) {
      const key = el.getAttribute("data-i18n");
      if (key && dict[key]) {
        el.innerHTML = dict[key];
      }
    }

    for (const btn of document.querySelectorAll("[data-lang-btn]")) {
      btn.setAttribute("aria-pressed", String(btn.getAttribute("data-lang-btn") === lang));
    }

    for (const link of document.querySelectorAll("[data-docs-link]")) {
      link.setAttribute("href", lang === "zh" ? "./docs/zh/" : "./docs/");
    }

    for (const link of document.querySelectorAll("[data-blog-link]")) {
      link.setAttribute("href", lang === "zh" ? "./blog/zh/" : "./blog/");
    }

    renderPillars();
    renderFlowStep(activeStep);
    renderShowcase(activeShot);
    renderSkills();
    renderLists();
  }

  function renderPillars() {
    const renderItems = (items) =>
      items
        .map(
          (item) => `
      <li class="pillar-item">
        <div class="pillar-item-head">
          <strong>${lang === "zh" ? item.titleZh : item.titleEn}</strong>
          <span class="pillar-item-tag">${lang === "zh" ? item.tagZh : item.tagEn}</span>
        </div>
        <p>${lang === "zh" ? item.zh : item.en}</p>
      </li>`,
        )
        .join("");

    const attEl = document.getElementById("pillar-attention-list");
    if (attEl) attEl.innerHTML = renderItems(PILLAR_ATTENTION);
    const aiEl = document.getElementById("pillar-ainative-list");
    if (aiEl) aiEl.innerHTML = renderItems(PILLAR_AINATIVE);
  }

  function renderFlowStep(index) {
    activeStep = index;
    const step = FLOW_STEPS[index];
    const detail = document.getElementById("flow-detail-text");
    if (detail && step) {
      detail.innerHTML = lang === "zh" ? step.zh : step.en;
    }
    for (const btn of document.querySelectorAll(".flow-step")) {
      const isCurrent = Number(btn.getAttribute("data-step")) === index;
      btn.classList.toggle("active", isCurrent);
      btn.setAttribute("aria-selected", String(isCurrent));
    }
    for (const node of document.querySelectorAll("[data-flow-node]")) {
      const name = node.getAttribute("data-flow-node");
      node.classList.toggle("active-node", Boolean(step && name && step.nodes.includes(name)));
    }
  }

  function renderShowcase(key) {
    activeShot = key;
    const shot = SCREENSHOTS[key];
    if (!shot) return;
    const img = document.getElementById("showcase-img");
    const title = document.getElementById("showcase-title");
    const desc = document.getElementById("showcase-desc");
    if (img) {
      img.src = shot.src;
      img.alt = lang === "zh" ? shot.zhTitle : shot.enTitle;
    }
    if (title) title.textContent = lang === "zh" ? shot.zhTitle : shot.enTitle;
    if (desc) desc.textContent = lang === "zh" ? shot.zhDesc : shot.enDesc;

    for (const tab of document.querySelectorAll("[data-shot]")) {
      const isCurrent = tab.getAttribute("data-shot") === key;
      tab.classList.toggle("active", isCurrent);
      tab.setAttribute("aria-selected", String(isCurrent));
    }
  }

  function renderSkills() {
    const grid = document.getElementById("skills-grid");
    if (!grid) return;
    const filtered = SKILLS.filter((s) => skillFilter === "all" || s.roles.includes(skillFilter));
    grid.innerHTML = filtered
      .map(
        (s) => `
      <article class="skill-card">
        <div class="skill-top">
          <code class="skill-cmd">${s.cmd}</code>
          <span class="skill-role">${lang === "zh" ? s.roleZh : s.roleEn}</span>
        </div>
        <p class="skill-desc">${lang === "zh" ? s.zh : s.en}</p>
        <div class="skill-tools">${s.tools}</div>
      </article>`,
      )
      .join("");
  }

  function renderLists() {
    const inv = document.getElementById("invariants-list");
    if (inv) {
      inv.innerHTML = INVARIANTS.map(
        (item) => `<li><span>${lang === "zh" ? item.zh : item.en}</span></li>`,
      ).join("");
    }
    const sec = document.getElementById("security-list");
    if (sec) {
      sec.innerHTML = SECURITY.map(
        (item) => `<li><span>${lang === "zh" ? item.zh : item.en}</span></li>`,
      ).join("");
    }
  }

  function openModal(titleText, contentNode) {
    const modal = document.getElementById("media-modal");
    const title = document.getElementById("modal-title");
    const body = document.getElementById("modal-body");
    if (!modal || !title || !body) return;
    title.textContent = titleText;
    body.innerHTML = "";
    body.appendChild(contentNode);
    modal.hidden = false;
    document.body.style.overflow = "hidden";
  }

  function closeModal() {
    const modal = document.getElementById("media-modal");
    const body = document.getElementById("modal-body");
    if (!modal || !body) return;
    modal.hidden = true;
    body.innerHTML = "";
    document.body.style.overflow = "";
  }

  function openVideoDemo() {
    const video = document.createElement("video");
    video.src = DEMO_VIDEO_URL;
    video.controls = true;
    video.autoplay = true;
    video.playsInline = true;
    openModal(
      lang === "zh" ? "CrewDesk 全流程高清演示（MP4）" : "CrewDesk End-to-End Walkthrough (HD MP4)",
      video,
    );
  }

  function openScreenshotLightbox() {
    const shot = SCREENSHOTS[activeShot];
    if (!shot) return;
    const img = document.createElement("img");
    img.src = shot.src;
    img.alt = lang === "zh" ? shot.zhTitle : shot.enTitle;
    openModal(lang === "zh" ? shot.zhTitle : shot.enTitle, img);
  }

  function wireEvents() {
    for (const btn of document.querySelectorAll("[data-lang-btn]")) {
      btn.addEventListener("click", () => {
        const next = btn.getAttribute("data-lang-btn");
        if (next === "en" || next === "zh") applyLanguage(next);
      });
    }

    for (const btn of document.querySelectorAll(".flow-step")) {
      btn.addEventListener("click", () => {
        renderFlowStep(Number(btn.getAttribute("data-step") || 0));
      });
    }

    for (const tab of document.querySelectorAll("[data-shot]")) {
      tab.addEventListener("click", () => {
        const key = tab.getAttribute("data-shot");
        if (key) renderShowcase(key);
      });
    }

    for (const btn of document.querySelectorAll("[data-skill-filter]")) {
      btn.addEventListener("click", () => {
        skillFilter = btn.getAttribute("data-skill-filter") || "all";
        for (const other of document.querySelectorAll("[data-skill-filter]")) {
          other.classList.toggle("active", other === btn);
        }
        renderSkills();
      });
    }

    for (const tab of document.querySelectorAll("[data-qs-tab]")) {
      tab.addEventListener("click", () => {
        const target = tab.getAttribute("data-qs-tab");
        for (const other of document.querySelectorAll("[data-qs-tab]")) {
          const isCurrent = other === tab;
          other.classList.toggle("active", isCurrent);
          other.setAttribute("aria-selected", String(isCurrent));
        }
        for (const panel of document.querySelectorAll("[data-qs-panel]")) {
          panel.classList.toggle("active", panel.getAttribute("data-qs-panel") === target);
        }
      });
    }

    for (const btn of document.querySelectorAll("[data-copy-target]")) {
      btn.addEventListener("click", async () => {
        const targetId = btn.getAttribute("data-copy-target");
        const code = targetId ? document.getElementById(targetId) : null;
        if (!code) return;
        const text = code.textContent?.trim() || "";
        try {
          await navigator.clipboard.writeText(text);
          btn.classList.add("copied");
          btn.textContent = I18N[lang]["btn.copied"];
          window.setTimeout(() => {
            btn.classList.remove("copied");
            btn.textContent = I18N[lang]["btn.copy"];
          }, 1600);
        } catch {
          // Fallback selection if clipboard API is unavailable.
        }
      });
    }

    document.getElementById("open-demo-video")?.addEventListener("click", openVideoDemo);
    document.getElementById("hero-play-pill")?.addEventListener("click", openVideoDemo);
    document.getElementById("hero-preview-trigger")?.addEventListener("click", openVideoDemo);
    document.getElementById("showcase-zoom")?.addEventListener("click", openScreenshotLightbox);
    document.querySelector(".showcase-stage")?.addEventListener("click", openScreenshotLightbox);

    document.getElementById("modal-close")?.addEventListener("click", closeModal);
    document.getElementById("media-modal")?.addEventListener("click", (e) => {
      if (e.target === e.currentTarget) closeModal();
    });
    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeModal();
    });
  }

  wireEvents();
  applyLanguage(detectInitialLang());
})();
