[简体中文](EXTENSIONS.md)

# ZeroG-AGY-Toolkit third-party extension contract (Extension Contract v1)

This document sets out the conventions for third-party developers writing companion extensions for Antigravity / ZeroG, so that several window-enhancement or theme extensions can live side by side: they do not set off each other's `MutationObserver`, do not pollute the host DOM, and can reuse ZeroG's theme colour variables and plugin registry. What follows states what the ZeroG v0.6.2 code actually does; where something is only a convention that ZeroG does not check, that is said.

---

## 1. Naming conventions

| Scope | Rule | Example |
|---|---|---|
| Unique extension ID | Lowercase letters, digits and hyphens, 2–40 characters (`^[a-z0-9][a-z0-9-]{1,39}$`, i.e. `EXT_ID_REGEX`) | `my-code-notes` |
| DOM root marker | Every injected root node must carry both `data-zg-ext-root` and `data-zg-ext="<id>"` | `<div data-zg-ext-root data-zg-ext="my-code-notes">` |
| CSS class prefix | Always `zgx-<id>-*`; never use ZeroG's reserved prefixes `zg-*` / `data-zg` | `.zgx-my-code-notes-card` |
| Global object | Only in the extension's own isolated world, or at `globalThis.__zerogExtensions["<id>"]` (a convention only; ZeroG does not read it) | `globalThis.__zerogExtensions['my-code-notes']` |
| Style sheet nodes | An injected `<style>` must carry `data-zg-ext-root` and `data-zg-ext="<id>"` | `<style data-zg-ext-root data-zg-ext="my-code-notes">` |

> **Reserved**: `data-zg`, `data-zg-*` (except `data-zg-ext` / `data-zg-ext-root`), `__zerogNative` and `__zerogEnhance` are ZeroG's core reserved namespace; third-party extensions must not read, write or overwrite them.

---

## 2. DOM injection and coexistence

ZeroG has two runtimes in Antigravity's window, each running only in enhanced mode and only while its features are on: the translation runtime (`src/native/runtime.ts`, interface translation) and the enhancement runtime (`src/native/enhance-runtime.ts` and its modules in `src/native/enhance/`, the other features in the window).

1. **How ZeroG treats `[data-zg-ext-root]`**:
   - The translation runtime lists `[data-zg-ext-root]` among the areas it never translates: neither the text in it nor attributes such as `placeholder` / `title`. Its `MutationObserver` still receives changes in these subtrees, but skips such a subtree straight away.
   - The enhancement runtime's `MutationObserver` ignores these changes: a change inside a `[data-zg]` or `[data-zg-ext-root]` subtree, or one whose added and removed nodes are all such roots themselves, does not make it render again. So every node inserted directly into the page (including `<style>`) must carry `data-zg-ext-root`; nodes wrapped in an unmarked outer container do not count.
   - Besides `[data-zg-ext-root]`, ZeroG treats the root attributes of a few other known plugins the same way (`EXTERNAL_PLUGIN_ROOTS` in `src/native/enhance.ts`). New extensions should use `data-zg-ext-root`.
2. **Never rewrite shared nodes at high frequency**:
   - Do not rewrite `document.title` or text nodes controlled by the host's React inside a `MutationObserver` callback without throttling.
   - If an extension also watches DOM changes, it **must** ignore `[data-zg]` and `[data-zg-ext-root]`, so that the two do not keep waking each other up and lock the CPU at 100 %.
3. **Reversible unloading (`dispose()`)**:
   - Every node, style sheet, event listener and timer injected by script must be cleaned up completely on unload (`document.querySelectorAll('[data-zg-ext="<id>"]').forEach(e => e.remove())`).
4. **Never change host files**: extensions must not modify `Antigravity.app` / the install folder or edit `~/.gemini/config/config.json` by hand.

---

## 3. Reusable theme variables

ZeroG's enhancement runtime defines the CSS variables below on `:root` in its style sheet (`<style data-zg="style">`). They exist only while the enhancement runtime runs (in enhanced mode, with window features on; the default window features are enough to start it), so extensions should give fallback values.

Except `--zg-ok` and `--zg-radius`, these variables point to Antigravity's own variables, so they follow Antigravity's light / dark theme, ZeroG's theme presets (native / OLED / grayscale / Nord / warm) and a custom accent colour.

| CSS variable | Use | Defined as |
|---|---|---|
| `--zg-surface` | Main background of cards / overlays | `var(--card)` |
| `--zg-surface-2` | Secondary surface / hover background | `var(--secondary)` |
| `--zg-fg` | Main foreground text | `var(--foreground)` |
| `--zg-muted` | Secondary text | `var(--muted-foreground)` |
| `--zg-border` | Dividers and borders | `var(--border)` |
| `--zg-accent` | Accent colour (a custom accent colour changes `--primary`, so this follows it) | `var(--primary)` |
| `--zg-ok` | Normal / success colour | `#22c55e` (fixed) |
| `--zg-warn` | Notice / warning colour | `var(--warning)` |
| `--zg-bad` | Error / danger colour | `var(--error)` |
| `--zg-radius` | Common corner radius | `10px` (fixed: a custom radius changes Antigravity's `--radius`, not this variable) |

Example:

```css
[data-zg-ext="my-code-notes"] .zgx-my-code-notes-panel {
  background: var(--zg-surface, #141418);
  color: var(--zg-fg, #f4f4f5);
  border: 1px solid var(--zg-border, #27272a);
  border-radius: var(--zg-radius, 10px);
}
```

---

## 4. Plugin registry

The registry is [plugins/registry.json](../plugins/registry.json) in the repository, checked by `ExtensionRegistrySchema` in `src/shared/extensions.ts`. A running ZeroG serves it at `GET /api/extensions/registry` (which, like every other endpoint, needs the token): it reads `<data folder>/extensions-registry.json` (a local override) and then the `plugins/registry.json` installed with the plugin, and uses the first that passes the check; when none does, it returns only the conventions with an empty extension list. This endpoint reads local files only and uses no network, and ZeroG never downloads or runs a listed extension.

### Requirements for a listing
1. Add an entry matching `ExtensionEntrySchema` to the `extensions` array in `plugins/registry.json`: `id`, `name`, `description`, `author`, `repository` (a URL), `version`, `minZerogVersion`, `capabilities`, `cssPrefix` (of the form `zgx-<id>-`), and optionally `rootAttr` (only `data-zg-ext-root`) and `verified` (`false` by default).
2. Declare `capabilities` explicitly (`window-ui` / `theme` / `mcp` / `cli` / `telemetry`, at least one).
3. Pass the repository's unit test (`pnpm exec vitest run tests/m5-interactive-preview.test.ts`).
4. Be open source and auditable, and never collect or send out users' conversation content, e-mail addresses, OAuth tokens or proxy credentials.
