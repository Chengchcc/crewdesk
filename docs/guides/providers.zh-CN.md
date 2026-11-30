---
title: 模型厂商与 models.yml
description: 配置 Anthropic、OpenAI、DeepSeek、Groq、OpenRouter 以及 ~/.oma/models.yml 自定义网关，并在对话中按轮临时切换模型。
---

# 模型厂商与 `models.yml`

> **语言：** [English](./providers.md) · **简体中文**

CrewDesk 同时支持主流云端模型厂商与自定义兼容网关，并将模型凭据与 Agent 可写工作区严格隔离。

## 内置模型厂商

既可以在 Web **System → Settings**（`/system/settings`）页面直接配置，也可在源码运行时通过环境变量注入：

| 模型厂商 | 环境变量 |
|---|---|
| **Anthropic** | `ANTHROPIC_API_KEY`（或 `ANTHROPIC_AUTH_TOKEN`） |
| **OpenAI** | `OPENAI_API_KEY` |
| **DeepSeek** | `DEEPSEEK_API_KEY` |
| **Groq** | `GROQ_API_KEY` |
| **OpenRouter** | `OPENROUTER_API_KEY` |

在 **Settings** 中保存的密钥仅存于后端，所有 HTTP 读取接口一律掩码脱敏。

## 自定义网关与 `~/.oma/models.yml`

如需接入私有代理、自托管兼容端点或自定义模型别名，编辑 `$OMA_HOME/models.yml`（默认 `~/.oma/models.yml`）：

```yaml
providers:
  my-gateway:
    api: anthropic-messages   # 或 openai-completions / openai-responses
    baseUrl: https://gateway.example.com/v1
    apiKey: ${MY_GATEWAY_API_KEY}
    models:
      - id: claude-sonnet-5
        name: Claude Sonnet 5 (Internal)
        contextWindow: 200000
```

> **配置安全隔离**：拉起的子进程严格只从 `$OMA_HOME/models.yml` 读取模型与网关配置，绝不读取 Agent 可写的工作区目录，防止某次 Run 篡改后续 Run 的 `baseUrl` 或密钥。

## 对话内按轮临时切换模型

想对单个复杂问题临时换强模型，不必改成员默认配置：

1. 点击 `/chat` 输入框左下角的 **Model** 选择器；
2. 保持 **Agent default** 或选择任意引擎 + 模型覆盖（如 `oma · anthropic/claude-opus-4-8`）；
3. 该覆盖仅随本次发送生效，真实使用的模型与消耗会准确记录在 `/system` 观测面板，随时可一键切回 **Agent default**。
