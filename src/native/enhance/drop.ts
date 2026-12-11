// Drops: a folder dropped on the sidebar becomes a project; files dropped on the input box go the way
// a pasted file does.
import { el, mark } from './dom.js';
import type { EnhanceCtx } from './feature.js';
import { fileBaseName } from './files.js';
import type { Paste } from './paste.js';

export function createDrop(ctx: EnhanceCtx, deps: Pick<Paste, 'handleLargeFiles'>) {
  const { cfg, rpc, errText, ensureRoot, toast } = ctx;
  const { t } = ctx.fmt;
  const { handleLargeFiles } = deps;
  let dropOverlay: HTMLElement | null = null;
  function isSidebarNode(node: EventTarget | null): boolean {
    const elNode = node as Element | null;
    if (!elNode?.closest) return false;
    return Boolean(elNode.closest('aside') || elNode.closest('[data-testid="conversation-row-sidebar"]')?.parentElement || elNode.closest('[data-testid="new-conversation-button"]'));
  }
  function extractDroppedPath(dt: DataTransfer | null): string | null {
    if (!dt) return null;
    for (const f of [...(dt.files ?? [])]) {
      const p = (f as File & { path?: string }).path;
      if (p) return p;
    }
    const uriList = dt.getData('text/uri-list') || dt.getData('text/plain') || '';
    for (const raw of uriList.split(/\r?\n/)) {
      const line = raw.trim();
      if (line.startsWith('file://')) {
        try {
          let p = decodeURIComponent(new URL(line).pathname);
          if (/^\/[a-zA-Z]:/.test(p)) p = p.slice(1);
          return p;
        } catch {
          // ignore
        }
      }
    }
    return null;
  }
  function clearDropOverlay(): void {
    dropOverlay?.remove();
    dropOverlay = null;
  }
  function onDragOver(ev: Event): void {
    const e = ev as DragEvent;
    const ed = (e.target as Element | null)?.closest?.('[data-testid="agent-input-box"] [contenteditable="true"]');
    if (ed && cfg().features.pasteToFile && e.dataTransfer?.types?.includes('Files')) {
      e.preventDefault();
      return;
    }
    if (!cfg().features.sidebar || !isSidebarNode(e.target)) return;
    if (!e.dataTransfer?.types?.some((x) => x === 'Files' || x === 'text/uri-list')) return;
    e.preventDefault();
    if (!dropOverlay) {
      dropOverlay = mark(el('div', {}, t('dropProjectHint')), 'drop-project');
      ensureRoot().appendChild(dropOverlay);
    }
  }
  function onDragLeave(ev: Event): void {
    const e = ev as DragEvent;
    if (!e.relatedTarget) clearDropOverlay();
  }
  function onDrop(ev: Event): void {
    const e = ev as DragEvent;
    clearDropOverlay();
    // Only what the user dropped: a drop a script in the page made up saves no file and opens no folder.
    if (!ev.isTrusted) return;
    const ed = (e.target as Element | null)?.closest?.('[data-testid="agent-input-box"] [contenteditable="true"]') as HTMLElement | null;
    if (ed && e.dataTransfer?.files?.length && handleLargeFiles(e.dataTransfer.files, ed, ev)) return;
    if (!cfg().features.sidebar || !isSidebarNode(e.target)) return;
    const path = extractDroppedPath(e.dataTransfer);
    if (!path) return;
    e.preventDefault();
    e.stopPropagation();
    void rpc<{ ok: boolean; name?: string; code?: string }>('createProject', { path })
      .then((res) => {
        if (res.ok) toast(t('dropProjectOk', { name: res.name ?? fileBaseName(path) }));
        else if (res.code === 'not_dir') toast(t('dropProjectNotDir'), 'bad');
        else toast(t('actionFailed', { error: res.code ?? 'failed' }), 'bad');
      })
      .catch((err) => toast(t('actionFailed', { error: errText(err) }), 'bad'));
  }

  return {
    parts: [],
    onDragOver,
    onDragLeave,
    onDrop,
    dispose(): void {
      clearDropOverlay();
    },
  };
}
