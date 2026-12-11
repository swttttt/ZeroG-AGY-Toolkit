// Long pastes: a log or a file's worth pasted into the input box is saved as a file in the workspace,
// and the message gets one line with its path. Also how ZeroG itself puts text into the input box.
import type { EnhanceCtx } from './feature.js';
import { relativeTo } from './files.js';

export function createPaste(ctx: EnhanceCtx) {
  const { cfg, rpc, errText, setDraft, schedule, currentId, currentConv, toast, copy } = ctx;
  const { t, num } = ctx.fmt;
  const PASTE_MIN_CHARS = 4000;
  const PASTE_MIN_LINES = 40;
  let pasting = false;
  /** Set while ZeroG pastes into the input box itself (a template, a path, a saved paste's line). */
  let ownPaste = false;
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  /** Antigravity's editor takes a paste as typed text. Ours are never taken for the user's own. */
  function firePaste(ed: HTMLElement, data: DataTransfer): void {
    ownPaste = true;
    try {
      ed.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    } finally {
      ownPaste = false;
    }
  }
  /** Pastes text into the input box where the range is (else where the caret is), as typing would. */
  async function pasteInto(ed: HTMLElement, text: string, at: Range | null): Promise<void> {
    ed.focus();
    if (at && ed.contains(at.startContainer)) {
      const sel = getSelection();
      sel?.removeAllRanges();
      sel?.addRange(at);
      document.dispatchEvent(new Event('selectionchange'));
      await sleep(30);
    }
    const data = new DataTransfer();
    data.setData('text/plain', text);
    firePaste(ed, data);
    await sleep(40);
    setDraft(ed.innerText ?? '');
    schedule();
  }
  function findText(root: Element, text: string): Range | null {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const at = (n.textContent ?? '').indexOf(text);
      if (at < 0) continue;
      const r = document.createRange();
      r.setStart(n, at);
      r.setEnd(n, at + text.length);
      return r;
    }
    return null;
  }
  /** Undo: the original text back in place of its path, and the saved file removed. */
  async function undoPaste(ed: HTMLElement, ref: string, original: string, path: string): Promise<void> {
    const range = ed.isConnected ? findText(ed, ref) : null;
    if (!range) {
      // The path was edited or the message sent: the text goes to the clipboard and the file stays.
      await copy(original).catch(() => {});
      toast(t('pasteUndoGone'), 'bad');
      return;
    }
    await pasteInto(ed, original, range);
    rpc('pasteUndo', { path }).catch(() => {});
  }
  /**
   * A long paste (a log, a stack dump, a file's worth) into the input box: saved under the workspace's
   * .zerog/pasted folder, and the message gets one line with its path for the agent to read. Images and
   * files, short text and pastes ZeroG makes itself go through untouched; so does a second long paste
   * while the first is still being saved. If saving fails, the text is pasted as usual: nothing is lost.
   */
  const LARGE_FILE_BYTES = 100 * 1024;
  /**
   * A file's bytes as base64, read and encoded by the browser itself: built a character at a time in
   * script, a file of a few megabytes held up Antigravity's window while it was pasted.
   */
  function base64Of(file: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        // data:[type];base64,…: an empty file may come back as no more than "data:".
        const url = typeof reader.result === 'string' ? reader.result : '';
        const comma = url.indexOf(',');
        resolve(comma < 0 ? '' : url.slice(comma + 1));
      };
      reader.onerror = () => reject(reader.error ?? new Error('the file could not be read'));
      reader.readAsDataURL(file);
    });
  }
  const REF_FILE_EXT = /\.(log|txt|md|json|jsonl|csv|tsv|xlsx|docx|html|htm|xml|yaml|yml|sql|ts|tsx|js|jsx|py|go|rs|java|c|cpp|h|sh)$/i;
  function handleLargeFiles(files: FileList, ed: HTMLElement, ev: Event): boolean {
    if (!cfg().features.pasteToFile || !files.length) return false;
    const conv = currentConv();
    const id = currentId();
    const candidates = [...files].filter((f) => !f.type.startsWith('image/') && (f.size >= LARGE_FILE_BYTES || REF_FILE_EXT.test(f.name)));
    if (!candidates.length) return false;
    ev.preventDefault();
    ev.stopImmediatePropagation();
    const sel = getSelection();
    const at = sel && sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
    for (const file of candidates) {
      const hostPath = (file as File & { path?: string }).path;
      if (hostPath) {
        const rel = relativeTo(hostPath, conv?.workspace?.path);
        const ref = `@${rel ?? hostPath}`;
        void pasteInto(ed, `${ref} `, at).then(() => toast(t('fileRefInserted', { name: file.name })));
      } else if (id && file.size <= 5_000_000) {
        void base64Of(file)
          .then((contentBase64) => rpc<{ ok: boolean; path?: string; rel?: string }>('pasteFile', { id, name: file.name, contentBase64 }, 30_000))
          .then(async (r) => {
            if (!r.ok || !r.path) return;
            const ref = `@${r.rel ?? r.path}`;
            await pasteInto(ed, `${ref} `, at);
            toast(t('fileRefInserted', { name: file.name }), 'ok', { label: t('pasteUndo'), run: () => void rpc('pasteUndo', { path: r.path }).catch(() => {}) });
          })
          .catch((err) => toast(t('actionFailed', { error: errText(err) }), 'bad'));
      } else if (id) {
        // The paste was already taken over: a file past ZeroG's limit has to say so, not vanish.
        toast(t('actionFailed', { error: `${file.name}: ${t('tooLarge')}` }), 'bad');
      }
    }
    return true;
  }
  function onPaste(ev: Event): void {
    const e = ev as ClipboardEvent;
    // Only the user's own paste: one a script in the page made up never becomes a file in the workspace.
    if (!ev.isTrusted || !cfg().features.pasteToFile || ownPaste || pasting) return;
    const ed = (e.target as Element | null)?.closest?.('[data-testid="agent-input-box"] [contenteditable="true"]') as HTMLElement | null;
    const data = e.clipboardData;
    if (!ed || !data) return;
    if (data.files.length) {
      handleLargeFiles(data.files, ed, ev);
      return;
    }
    const text = data.getData('text/plain');
    const lines = text.split('\n').length;
    if (text.length < PASTE_MIN_CHARS && lines < PASTE_MIN_LINES) return;
    const id = currentId();
    if (!id) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const sel = getSelection();
    const at = sel && sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
    pasting = true;
    rpc<{ ok: boolean; path?: string; lines?: number; code?: string }>('paste', { id, text }, 30_000)
      .then(async (r) => {
        if (!r.ok || !r.path) {
          await pasteInto(ed, text, at);
          if (r.code === 'no_workspace') toast(t('pasteNoWorkspace'));
          return;
        }
        const path = r.path;
        const ref = t('pasteRef', { lines: num(r.lines ?? lines), path });
        await pasteInto(ed, ref, at);
        toast(t('pasteSaved', { name: path.split(/[\\/]/).pop() ?? path }), 'ok', { label: t('pasteUndo'), run: () => void undoPaste(ed, ref, text, path) });
      })
      .catch(async (err) => {
        await pasteInto(ed, text, at);
        toast(t('actionFailed', { error: errText(err) }), 'bad');
      })
      .finally(() => {
        pasting = false;
      });
  }

  return {
    parts: [],
    firePaste,
    pasteInto,
    handleLargeFiles,
    onPaste,
    /** A paste of ZeroG's own is going on, or a long one is being saved. */
    busy: () => ownPaste || pasting,
    dispose(): void {
      pasting = false;
      ownPaste = false;
    },
  };
}

export type Paste = ReturnType<typeof createPaste>;
