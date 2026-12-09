[English](EXTENSIONS.en.md)

# ZeroG-AGY-Toolkit 第三方扩展接口规范（Extension Contract v1）

本文档定义第三方开发者编写 Antigravity / ZeroG 配套扩展时的接口约定，让多个窗口增强或主题扩展能够共存：互不触发对方的 `MutationObserver`、不污染宿主 DOM，并可复用 ZeroG 的主题色变量与插件收录目录。下文写明 ZeroG v0.6.2 的代码实际做了什么；只是约定、ZeroG 不检查的地方会注明。

---

## 1. 命名规范（Naming Conventions）

| 作用域 | 规则 | 示例 |
|---|---|---|
| 扩展唯一 ID | 小写字母、数字、连字符，长度 2–40 (`^[a-z0-9][a-z0-9-]{1,39}$`，即 `EXT_ID_REGEX`) | `my-code-notes` |
| DOM 根标记 | 必须在每个注入根节点上同时声明 `data-zg-ext-root` 和 `data-zg-ext="<id>"` | `<div data-zg-ext-root data-zg-ext="my-code-notes">` |
| CSS 类名前缀 | 统一使用 `zgx-<id>-*`，禁止占用 ZeroG 保留前缀 `zg-*` / `data-zg` | `.zgx-my-code-notes-card` |
| 全局挂载对象 | 仅在扩展自己的隔离世界（Isolated World）挂载，或挂在 `globalThis.__zerogExtensions["<id>"]`（这只是约定，ZeroG 不读取它） | `globalThis.__zerogExtensions['my-code-notes']` |
| 样式表节点 | 注入的 `<style>` 必须标记 `data-zg-ext-root` 与 `data-zg-ext="<id>"` | `<style data-zg-ext-root data-zg-ext="my-code-notes">` |

> **保留声明**：`data-zg`、`data-zg-*`（除 `data-zg-ext` / `data-zg-ext-root`）、`__zerogNative`、`__zerogEnhance` 为 ZeroG 核心保留命名空间，第三方扩展不得读写或覆写。

---

## 2. 注入节点约定与共存（DOM Injection & Coexistence）

ZeroG 在 Antigravity 窗口里有两个运行时，都只在增强模式下、各自的功能开着时运行：翻译运行时（`src/native/runtime.ts`，界面翻译）和增强运行时（`src/native/enhance-runtime.ts` 和 `src/native/enhance/` 里的模块，窗口里的其他功能）。

1. **ZeroG 对 `[data-zg-ext-root]` 的处理**：
   - 翻译运行时把 `[data-zg-ext-root]` 列为从不翻译的区域：其中的文字和 `placeholder` / `title` 等属性都不翻译。它的 `MutationObserver` 仍会收到这些子树里的变化，但遇到这样的子树直接跳过。
   - 增强运行时的 `MutationObserver` 忽略这些变化：变化发生在 `[data-zg]` 或 `[data-zg-ext-root]` 子树里，或者一次增删的节点本身全都是这样的根节点时，不会因此重新渲染。所以每个直接插入页面的节点（包括 `<style>`）都要带 `data-zg-ext-root`，套在没有标记的外层容器里的节点不算。
   - 除 `[data-zg-ext-root]` 外，ZeroG 还对另外几个已知插件的根节点属性做同样处理（`src/native/enhance.ts` 的 `EXTERNAL_PLUGIN_ROOTS`）。新扩展请使用 `data-zg-ext-root`。
2. **严禁高频改写共享节点**：
   - 禁止在 `MutationObserver` 回调中无节流改写 `document.title` 或宿主 React 控制的文本节点。
   - 若扩展也监听 DOM 变更，**必须**忽略 `[data-zg]` 与 `[data-zg-ext-root]`，避免相互唤醒导致 CPU 100% 卡死。
3. **可逆卸载 (`dispose()`)**：
   - 所有通过脚本注入的节点、样式表、事件监听器、定时器必须在卸载时彻底清理（`document.querySelectorAll('[data-zg-ext="<id>"]').forEach(e => e.remove())`）。
4. **绝不修改宿主文件**：扩展严禁修改 `Antigravity.app` / 安装目录或手改 `~/.gemini/config/config.json`。

---

## 3. 可复用主题变量（Reusable Theme Variables）

ZeroG 的增强运行时在它的样式表（`<style data-zg="style">`）里把以下 CSS 变量定义在 `:root` 上。它们只在增强运行时运行时存在（增强模式下，窗口功能开着时；默认的窗口功能就会让它运行），扩展使用时要写回退值。

除 `--zg-ok` 和 `--zg-radius` 外，这些变量都指向 Antigravity 自己的变量，所以跟随 Antigravity 的明暗主题，以及 ZeroG 的主题预设（原生 / OLED / 灰阶 / Nord / 暖调）和自定义强调色。

| CSS 变量 | 用途 | 定义为 |
|---|---|---|
| `--zg-surface` | 卡片 / 浮层主背景 | `var(--card)` |
| `--zg-surface-2` | 次级表面 / 悬停背景 | `var(--secondary)` |
| `--zg-fg` | 主要前景文字 | `var(--foreground)` |
| `--zg-muted` | 次要说明文字 | `var(--muted-foreground)` |
| `--zg-border` | 分割线与边框 | `var(--border)` |
| `--zg-accent` | 主题强调色（自定义强调色改的是 `--primary`，所以它跟着变） | `var(--primary)` |
| `--zg-ok` | 正常 / 成功状态色 | `#22c55e`（固定） |
| `--zg-warn` | 提醒 / 警告状态色 | `var(--warning)` |
| `--zg-bad` | 错误 / 危险状态色 | `var(--error)` |
| `--zg-radius` | 统一圆角 | `10px`（固定：自定义圆角改的是 Antigravity 的 `--radius`，不改这个变量） |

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

收录清单位于仓库 [plugins/registry.json](../plugins/registry.json)，由 `src/shared/extensions.ts` 中的 `ExtensionRegistrySchema` 校验。运行中的 ZeroG 经 `GET /api/extensions/registry` 提供它（与其他接口一样需要令牌）：依次读取 `<数据目录>/extensions-registry.json`（本机覆盖）和随插件安装的 `plugins/registry.json`，用第一个通过校验的；都不合格时只返回约定，扩展列表为空。这个接口只读本机文件，不联网，ZeroG 也不会下载或运行收录的扩展。

### 提交收录要求
1. 在 `plugins/registry.json` 的 `extensions` 数组中追加一条符合 `ExtensionEntrySchema` 的条目：`id`、`name`、`description`、`author`、`repository`（网址）、`version`、`minZerogVersion`、`capabilities`、`cssPrefix`（形如 `zgx-<id>-`），可选 `rootAttr`（只能是 `data-zg-ext-root`）和 `verified`（默认 `false`）。
2. 明确声明 `capabilities`（`window-ui` / `theme` / `mcp` / `cli` / `telemetry`，至少一项）。
3. 通过仓库单测校验（`pnpm exec vitest run tests/m5-interactive-preview.test.ts`）。
4. 开源可审计，不采集或外传用户的对话内容、邮箱、OAuth 令牌或代理凭据。
