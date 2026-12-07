# ZeroG-AGY-Toolkit 第三方扩展接口规范（Extension Contract v1）

本文档定义面向第三方开发者编写 Antigravity / ZeroG 配套扩展时的统一接口约定，确保多个窗口增强或主题扩展能够**零冲突共存**、不触发 `MutationObserver` 风暴、不污染宿主 DOM，并可直接复用 ZeroG 的主题色变量与插件收录目录。

---

## 1. 命名规范（Naming Conventions）

| 作用域 | 规则 | 示例 |
|---|---|---|
| 扩展唯一 ID | 小写字母、数字、连字符，长度 2–40 (`^[a-z0-9][a-z0-9-]{1,39}$`) | `my-code-notes` |
| DOM 根标记 | 必须在每个注入根节点上同时声明 `data-zg-ext-root` 和 `data-zg-ext="<id>"` | `<div data-zg-ext-root data-zg-ext="my-code-notes">` |
| CSS 类名前缀 | 统一使用 `zgx-<id>-*`，禁止占用 ZeroG 保留前缀 `zg-*` / `data-zg` | `.zgx-my-code-notes-card` |
| 全局挂载对象 | 仅在独立隔离世界（Isolated World）挂载，或挂在 `globalThis.__zerogExtensions["<id>"]` | `globalThis.__zerogExtensions['my-code-notes']` |
| 样式表节点 | 注入的 `<style>` 必须标记 `data-zg-ext-root` 与 `data-zg-ext="<id>"` | `<style data-zg-ext-root data-zg-ext="my-code-notes">` |

> **保留声明**：`data-zg`、`data-zg-*`（除 `data-zg-ext` / `data-zg-ext-root`）、`__zerogNative`、`__zerogEnhance` 为 ZeroG 核心保留命名空间，第三方扩展不得读写或覆写。

---

## 2. 注入节点约定与无冲突共存（DOM Injection & Coexistence）

1. **自动忽略保障**：ZeroG 的翻译运行时 (`src/native/runtime.ts`) 与增强运行时 (`src/native/enhance-runtime.ts`) 均已将 `[data-zg-ext-root]` 加入 `MutationObserver` 忽略名单，因此任何标记了 `data-zg-ext-root` 的子树都**不会被 ZeroG 误翻译、也不会触发 ZeroG 重新渲染**。
2. **严禁高频改写共享节点**：
   - 禁止在 `MutationObserver` 回调中无节流改写 `document.title` 或宿主 React 控制的文本节点。
   - 若扩展也监听 DOM 变更，**必须**忽略 `[data-zg]` 与 `[data-zg-ext-root]`，避免相互唤醒导致 CPU 100% 卡死。
3. **可逆卸载 (`dispose()`)**：
   - 所有通过脚本注入的节点、样式表、事件监听器、定时器必须在卸载时彻底清理（`document.querySelectorAll('[data-zg-ext="<id>"]').forEach(e => e.remove())`）。
4. **绝不修改宿主文件**：扩展严禁修改 `Antigravity.app` / 安装目录或手改 `~/.gemini/config/config.json`。

---

## 3. 可复用主题变量（Reusable Theme Variables）

ZeroG 在窗口运行时已将以下语义化 CSS 变量导出至 `:root`，自动跟随 Antigravity 原生明暗主题及 ZeroG 主题预设（OLED / 灰阶 / Nord / 暖调 / 自定义强调色与圆角）：

| CSS 变量 | 用途 | 默认回退 |
|---|---|---|
| `--zg-surface` | 卡片 / 浮层主背景 | `var(--card)` |
| `--zg-surface-2` | 次级表面 / 悬停背景 | `var(--secondary)` |
| `--zg-fg` | 主要前景文字 | `var(--foreground)` |
| `--zg-muted` | 次要说明文字 | `var(--muted-foreground)` |
| `--zg-border` | 分割线与边框 | `var(--border)` |
| `--zg-accent` | 主题强调色（支持自定义强调色） | `var(--primary)` |
| `--zg-ok` | 正常 / 成功状态色 | `#22c55e` |
| `--zg-warn` | 提醒 / 警告状态色 | `var(--warning)` |
| `--zg-bad` | 错误 / 危险状态色 | `var(--error)` |
| `--zg-radius` | 统一圆角（支持自定义圆角） | `10px` |

示例：

```css
[data-zg-ext="my-code-notes"] .zgx-my-code-notes-panel {
  background: var(--zg-surface, #141418);
  color: var(--zg-fg, #f4f4f5);
  border: 1px solid var(--zg-border, #27272a);
  border-radius: var(--zg-radius, 10px);
}
```

---

## 4. 插件收录目录（Plugin Registry）

收录清单位于仓库 [plugins/registry.json](../plugins/registry.json)，并由 `src/shared/extensions.ts` 中的 `ExtensionRegistrySchema` 严格校验，同时可通过运行中 ZeroG 的 `GET /api/extensions/registry` 接口读取。

### 提交收录要求
1. 在 `plugins/registry.json` 的 `extensions` 数组中追加一条符合 `ExtensionEntrySchema` 的条目。
2. 明确声明 `capabilities`（`window-ui` / `theme` / `mcp` / `cli` / `telemetry`）。
3. 通过仓库单测校验（`vitest run tests/m5-interactive-preview.test.ts`）。
4. 开源可审计，不采集或外传用户的对话内容、邮箱、OAuth 令牌或代理凭据。
