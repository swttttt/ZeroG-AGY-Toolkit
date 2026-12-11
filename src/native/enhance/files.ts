// Files in replies: Antigravity's file pills and file:// links get a right-click menu and, on hover,
// a bar of quick actions (preview, open, show in folder, copy the path, put it in the input box).
import { el, icon, mark } from './dom.js';
import type { EnhanceCtx, MenuItem } from './feature.js';

export function fileBaseName(path: string): string {
  const seg = path.split(/[\\/]/).filter(Boolean).pop();
  return seg ?? '';
}
/** The path inside the workspace folder, with forward slashes; null when it is outside. */
export function relativeTo(path: string, root: string | undefined): string | null {
  if (!root) return null;
  const fold = (p: string) => p.replace(/[\\/]+/g, '/').replace(/\/$/, '');
  const a = fold(path);
  const b = fold(root);
  const inside = /^[a-zA-Z]:/.test(b) ? a.toLowerCase().startsWith(`${b.toLowerCase()}/`) : a.startsWith(`${b}/`);
  return inside ? a.slice(b.length + 1) : null;
}

export function createFiles(
  ctx: EnhanceCtx,
  deps: { putPrompt(text: string, id?: string, inline?: boolean): Promise<void>; openPreviewModal(path: string): void; paletteOpen(): boolean },
) {
  const { cfg, rpc, errText, fail, currentConv, ensureRoot, pop, openPop, place, fillMenu, toast, copy, modal } = ctx;
  const { t } = ctx.fmt;
  const { putPrompt, openPreviewModal, paletteOpen } = deps;
  const FILE_TARGET_SEL = '[data-uri],a[href^="file:"],[data-file-path]';
  let fileBar: { el: HTMLElement; anchor: HTMLElement; hovered?: boolean } | null = null;
  let fileBarShowTimer: ReturnType<typeof setTimeout> | null = null;
  let fileBarHideTimer: ReturnType<typeof setTimeout> | null = null;
  function closeFileBar(): void {
    if (fileBarShowTimer) clearTimeout(fileBarShowTimer);
    fileBarShowTimer = null;
    if (fileBarHideTimer) clearTimeout(fileBarHideTimer);
    fileBarHideTimer = null;
    fileBar?.el.remove();
    fileBar = null;
  }
  function scheduleFileBarHide(): void {
    if (fileBarHideTimer) clearTimeout(fileBarHideTimer);
    fileBarHideTimer = setTimeout(() => {
      fileBarHideTimer = null;
      if (fileBar && !fileBar.hovered) closeFileBar();
    }, 240);
  }
  /** Finds a conversation file pill or file:// link under `target`, excluding ZeroG UI and the composer. */
  function fileTarget(target: EventTarget | null, ev?: Event): HTMLElement | null {
    const fromNode = (n: unknown): HTMLElement | null => {
      const elNode = n instanceof Element ? n : n instanceof Node ? n.parentElement : null;
      const pill = elNode?.closest?.(FILE_TARGET_SEL) as HTMLElement | null;
      if (!pill || pill.closest('[data-zg], [data-testid="agent-input-box"]')) return null;
      return pill;
    };
    const direct = fromNode(target);
    if (direct) return direct;
    if (ev && typeof ev.composedPath === 'function') {
      for (const node of ev.composedPath()) {
        const hit = fromNode(node);
        if (hit) return hit;
      }
    }
    return null;
  }
  /**
   * The file one of Antigravity's file pills or file:// links points at. Its data-uri / href is a
   * file: URI (or an absolute path), with #L12 or #L12-20 for the lines. Web resources are ignored.
   */
  function pillFile(pill: Element): { path: string; line?: string } | null {
    const raw = pill.getAttribute('data-uri') || pill.getAttribute('href') || pill.getAttribute('data-file-path') || '';
    let path = '';
    let hash = '';
    if (/^file:/i.test(raw)) {
      try {
        const u = new URL(raw);
        hash = u.hash;
        path = decodeURIComponent(u.pathname);
        if (u.hostname && u.hostname !== 'localhost') path = `//${u.hostname}${path}`;
      } catch {
        return null;
      }
      if (/^\/[a-zA-Z]:/.test(path)) path = path.slice(1);
    } else if (/^(\/|[a-zA-Z]:[\\/])/.test(raw)) {
      const at = raw.indexOf('#');
      path = at >= 0 ? raw.slice(0, at) : raw;
      hash = at >= 0 ? raw.slice(at) : '';
    } else return null;
    // Windows paths as Windows writes them: D:\dir\file, \\server\share.
    if (/^[a-zA-Z]:[\\/]/.test(path)) path = path[0]!.toUpperCase() + path.slice(1).replace(/\//g, '\\');
    else if (/^\/\/[^/]/.test(path) && /Windows/.test(navigator.userAgent)) path = path.replace(/\//g, '\\');
    if (path.length > 3) path = path.replace(/[\\/]+$/, '');
    if (!path) return null;
    const m = /^#L(\d+)(?:-L?(\d+))?/i.exec(hash);
    if (!m) return { path };
    return { path, line: m[2] && m[2] !== m[1] ? `${m[1]}-${m[2]}` : m[1]! };
  }
  /** A context menu opens at the pointer, inside the window. */
  function placeAt(box: HTMLElement, x: number, y: number): void {
    const w = box.offsetWidth;
    const h = box.offsetHeight;
    box.style.left = `${Math.round(Math.min(Math.max(8, x), innerWidth - w - 8))}px`;
    box.style.top = `${Math.round(y + h + 8 > innerHeight ? Math.max(8, y - h) : y)}px`;
    box.style.bottom = '';
  }
  function fileActionContext(file: { path: string; line?: string }) {
    const conv = currentConv();
    const rel = relativeTo(file.path, conv?.workspace?.path);
    const windows = /^([a-zA-Z]:\\|\\\\)/.test(file.path);
    const name = fileBaseName(file.path);
    const ref = `${rel ?? file.path}${file.line ? `:${file.line}` : ''}`;
    const revealLabel = t(windows ? 'fileRevealWin' : cfg().mac ? 'fileRevealMac' : 'fileRevealLinux');
    const doOpen = async () => {
      const r = await rpc<{ ok: boolean; code?: string; revealed?: boolean }>('openFile', { path: file.path });
      if (!r.ok) toast(t('fileMissing'), 'bad');
      // A program, script or shortcut is shown in its folder rather than run: say so.
      else if (r.revealed) toast(t('fileShownInstead'));
    };
    const doReveal = async () => {
      const r = await rpc<{ ok: boolean; code?: string }>('reveal', { path: file.path });
      if (!r.ok) toast(t('fileMissing'), 'bad');
    };
    return { rel, name, ref, revealLabel, doOpen, doReveal };
  }
  const PREVIEW_EXT = /\.(xlsx|csv|tsv|docx|html|htm)$/i;
  function showFileBar(pill: HTMLElement, file: { path: string; line?: string }): void {
    if (!cfg().features.fileMenu || modal() || paletteOpen() || pop()?.owner === 'file') return;
    if (fileBar?.anchor === pill && fileBar.el.isConnected) return;
    closeFileBar();
    const { rel, ref, revealLabel, doOpen, doReveal } = fileActionContext(file);
    const bar = mark(el('div', { class: 'zg-filebar', role: 'toolbar' }), 'filebar');
    const addBtn = (ic: string, label: string, run: () => void | Promise<void>) => {
      const btn = el('button', { type: 'button', title: label, 'aria-label': label });
      btn.appendChild(icon(ic, 13));
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        closeFileBar();
        void Promise.resolve(run()).catch((err) => toast(t('actionFailed', { error: errText(err) }), 'bad'));
      });
      bar.appendChild(btn);
    };
    if (PREVIEW_EXT.test(file.path)) addBtn('book', t('filePreview'), () => openPreviewModal(file.path));
    addBtn('open', t('fileOpen'), doOpen);
    addBtn('folder', revealLabel, doReveal);
    addBtn('copy', rel ? t('fileCopyRel') : t('fileCopyPath'), () => copy(rel ?? file.path).then(() => toast(t('copied'))));
    addBtn('text', t('fileInsert'), () => putPrompt(ref, undefined, true));
    bar.style.left = '-9999px';
    bar.style.top = '0';
    ensureRoot().appendChild(bar);
    place(bar, pill, 'above');
    const entry = { el: bar, anchor: pill, hovered: false };
    fileBar = entry;
    bar.addEventListener('mouseenter', () => {
      entry.hovered = true;
      if (fileBarHideTimer) clearTimeout(fileBarHideTimer);
    });
    bar.addEventListener('mouseleave', () => {
      entry.hovered = false;
      scheduleFileBarHide();
    });
  }
  function onFileHover(ev: Event): void {
    if (!cfg().features.fileMenu || modal() || paletteOpen() || pop()?.owner === 'file') return;
    const pill = fileTarget(ev.target);
    if (!pill) return;
    if (fileBar?.anchor === pill) {
      if (fileBarHideTimer) clearTimeout(fileBarHideTimer);
      return;
    }
    const file = pillFile(pill);
    if (!file) return;
    if (fileBarShowTimer) clearTimeout(fileBarShowTimer);
    fileBarShowTimer = setTimeout(() => {
      fileBarShowTimer = null;
      if (pill.isConnected) showFileBar(pill, file);
    }, 180);
  }
  function onFileLeave(ev: Event): void {
    const pill = fileTarget(ev.target);
    if (!pill) return;
    const next = (ev as MouseEvent).relatedTarget as Node | null;
    if (next && (pill.contains(next) || fileBar?.el.contains(next))) return;
    if (fileBarShowTimer) {
      clearTimeout(fileBarShowTimer);
      fileBarShowTimer = null;
    }
    if (fileBar?.anchor === pill) scheduleFileBarHide();
  }
  function openFileMenu(pill: HTMLElement, file: { path: string; line?: string }, at?: { x: number; y: number }): void {
    closeFileBar();
    const { rel, name, ref, revealLabel, doOpen, doReveal } = fileActionContext(file);
    const items: MenuItem[] = [
      ...(PREVIEW_EXT.test(file.path) ? [{ icon: 'book', label: t('filePreview'), run: () => openPreviewModal(file.path) }] : []),
      { icon: 'open', label: t('fileOpen'), run: doOpen },
      { icon: 'folder', label: revealLabel, run: doReveal },
      null,
      { icon: 'copy', label: t('fileCopyPath'), run: () => copy(file.path).then(() => toast(t('copied'))) },
    ];
    if (rel) items.push({ icon: 'copy', label: t('fileCopyRel'), run: () => copy(rel).then(() => toast(t('copied'))) });
    if (name && name !== rel && name !== file.path) items.push({ icon: 'copy', label: t('fileCopyName'), run: () => copy(name).then(() => toast(t('copied'))) });
    items.push(null, { icon: 'text', label: t('fileInsert'), run: () => putPrompt(ref, undefined, true) });
    openPop(pill, 'file', (box) => fillMenu(box, items, pill), { pinned: true, prefer: 'below', menu: true });
    // From the keyboard (the context-menu key) there is no pointer: it stays under the pill.
    const open = pop();
    if (open?.owner !== 'file') return;
    // The pill stays lit while its menu is open, as Antigravity's own popups do.
    pill.setAttribute('data-zg-open', '');
    if (at && (at.x || at.y)) placeAt(open.el, at.x + 2, at.y + 2);
  }
  /** Right-click on a file pill or file:// link in the conversation (capture phase on window so Electron's disabled Copy menu is suppressed). */
  function onContextMenu(ev: Event): void {
    if (!cfg().features.fileMenu) return;
    const pill = fileTarget(ev.target, ev);
    if (!pill) return;
    try {
      const file = pillFile(pill);
      if (!file) return;
      ev.preventDefault();
      ev.stopPropagation();
      ev.stopImmediatePropagation();
      const m = ev as MouseEvent;
      openFileMenu(pill, file, { x: m.clientX, y: m.clientY });
    } catch (error) {
      fail('fileMenu', error);
    }
  }

  return {
    parts: [],
    onContextMenu,
    onFileHover,
    onFileLeave,
    closeFileBar,
    dispose(): void {
      closeFileBar();
    },
  };
}
