// A newer ZeroG, in the title bar: a button with the version, a card with what is new and "update
// now", "later" and "skip", the progress of an update under way, and a card once it is done.
import type { NativeUpdate } from '../../shared/api.js';
import { el, icon, mark, setText } from './dom.js';
import type { EnhanceCtx, Part } from './feature.js';
import { SVG_NS } from './icons.js';

export function createUpdate(ctx: EnhanceCtx, deps: { paletteOpen(): boolean }) {
  const { cfg, feed, rpc, errText, schedule, inputBox, ensureRoot, pop, openPop, closePop, place, toast, modal, openZeroG } = ctx;
  const { t, nf, pct, duration, ago } = ctx.fmt;
  const { paletteOpen } = deps;
  /** What this window already showed by itself: once per version and state while it stays open. */
  const updOffered = new Set<string>();
  /** "Update now" was clicked here: the card stays busy until ZeroG's answer shows in the feed. */
  let updAsking: { at: number; done: boolean } | null = null;
  /** "Later" or "skip" was clicked for this version: hidden here before the feed catches up. */
  let updPutOff: string | null = null;
  /** The card in the window's corner: opens by itself, stays until it is answered or closed. */
  let updDock: HTMLElement | null = null;
  /** Closes the "updated" card a while after it opened, unless the pointer is on it. */
  let updDockTimer: ReturnType<typeof setTimeout> | null = null;
  const UPD_STEPS = ['download', 'verify', 'install', 'restart'] as const;
  const UPD_STEP_KEY: Record<string, string> = { download: 'updStepDownload', verify: 'updStepVerify', install: 'updStepInstall', restart: 'updStepRestart' };
  const UPD_KIND_KEY: Record<string, string> = { added: 'updKindAdded', changed: 'updKindChanged', fixed: 'updKindFixed', security: 'updKindSecurity', removed: 'updKindRemoved' };
  /** How far the whole update is, for one bar: the download is most of the time. */
  const UPD_STAGE_AT: Record<string, number> = { verify: 0.78, install: 0.88, restart: 0.96 };
  const UPD_RING = 2 * Math.PI * 6;
  const updBusy = (u: NativeUpdate) => u.state === 'updating' || !!updAsking;
  const mb = (bytes: number) => nf({ style: 'unit', unit: 'megabyte', unitDisplay: 'short', maximumFractionDigits: bytes < 10 * 1048576 ? 1 : 0 }).format(bytes / 1048576);
  /** ZeroG's mark ("Drift Z"), as on the panel's icon: static markup, never user text. */
  function zerogMark(size: number): SVGSVGElement {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 32 32');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('aria-hidden', 'true');
    svg.innerHTML =
      '<defs><linearGradient id="zg-mark-bg" x1="0" y1="0" x2="32" y2="32" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#1f212a"/><stop offset="1" stop-color="#0c0d11"/></linearGradient>' +
      '<linearGradient id="zg-mark-ac" x1="6" y1="2" x2="26" y2="14" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#b1b4ff"/><stop offset="1" stop-color="#6d70f5"/></linearGradient></defs>' +
      '<rect width="32" height="32" rx="8" fill="url(#zg-mark-bg)"/><rect x="0.25" y="0.25" width="31.5" height="31.5" rx="7.75" fill="none" stroke="#fff" stroke-opacity="0.1" stroke-width="0.5"/>' +
      '<g transform="matrix(0.78 0 0 0.78 3.52 3.52)"><rect x="6" y="22.9" width="20" height="4.6" rx="1.1" fill="#ecedef"/><path d="M17.41 13.05H24.41L15.19 20.85H8.19Z" fill="#ecedef"/>' +
      '<rect x="6" y="6" width="20" height="4.6" rx="1.1" fill="url(#zg-mark-ac)" transform="translate(0.4 -0.2) rotate(-8 16 8.3)"/></g>';
    return svg;
  }
  /** The corner card sits above Antigravity's input box when it would cover it. */
  function updDockPlace(box: HTMLElement): void {
    box.style.bottom = '20px';
    const input = inputBox()?.getBoundingClientRect();
    if (!input || !input.height) return;
    const r = box.getBoundingClientRect();
    if (r.left < input.right && r.right > input.left && r.bottom > input.top && r.top < input.bottom) {
      box.style.bottom = `${Math.max(20, Math.round(innerHeight - input.top + 12))}px`;
    }
  }
  function updLabel(u: NativeUpdate): string {
    if (!updBusy(u)) return `v${u.version}`;
    return u.stage === 'download' && u.progress !== undefined && u.progress < 1 ? pct(u.progress) : t('updUpdating');
  }
  /** What makes the card look different; progress and time left are updated in place. */
  const updSig = (u: NativeUpdate) =>
    // The notes' text too: their translation can arrive after the card opened.
    [u.state, u.version, u.current, u.installable, u.error ?? '', u.stage ?? '', (u.notes ?? []).map((n) => n.text).join('\u0001'), u.noteCount ?? 0, updAsking ? 1 : 0, cfg().lang].join('|');
  /** A failure in the window's words; the technical message stays in the tooltip. */
  function updErrLine(u: NativeUpdate): string {
    const code = u.errorCode ?? '';
    if (['offline', 'timeout', 'rate_limited', 'not_found', 'http', 'bad_response', 'stalled', 'blocked_host'].includes(code)) return t('updErrNetwork');
    if (code === 'disk_space') return t('updErrDisk');
    if (['checksum', 'signature', 'bad_package', 'size_mismatch', 'too_large'].includes(code)) return t('updErrVerify');
    return (u.error ?? '').slice(0, 140);
  }
  async function updNow(): Promise<void> {
    const ask = { at: Date.now(), done: false };
    updAsking = ask;
    schedule();
    try {
      await rpc('updateNow', {}, 30_000);
      ask.done = true;
    } catch (e) {
      if (updAsking === ask) updAsking = null;
      toast(t('actionFailed', { error: errText(e) }), 'bad');
    }
    schedule();
  }
  /** "Later" (a day) or "skip this version": hidden here at once, then told to ZeroG. */
  async function updPutAway(u: NativeUpdate, op: 'updateLater' | 'updateSkip'): Promise<void> {
    updCloseAll();
    // Installed already: nothing to put off, the button stays until the restart.
    if (u.state !== 'available') return;
    updPutOff = u.version;
    schedule();
    try {
      await rpc(op, { version: u.version });
    } catch (e) {
      updPutOff = null;
      toast(t('actionFailed', { error: errText(e) }), 'bad');
      schedule();
    }
  }
  function updCloseAll(): void {
    if (pop()?.owner === 'upd') closePop();
    updDockClose();
  }
  function updDockClose(): void {
    if (updDockTimer) clearTimeout(updDockTimer);
    updDockTimer = null;
    updDock?.remove();
    updDock = null;
  }
  function updDockOpen(u: NativeUpdate): void {
    if (updDock) return;
    const box = mark(el('div', { tabindex: '-1' }), 'upd-dock');
    updCard(box, u);
    box.addEventListener('keydown', (e) => {
      if ((e as KeyboardEvent).key !== 'Escape') return;
      e.stopPropagation();
      updDockClose();
    });
    box.addEventListener('mouseenter', () => {
      if (updDockTimer) clearTimeout(updDockTimer);
      updDockTimer = null;
    });
    ensureRoot().appendChild(box);
    updDock = box;
    updDockPlace(box);
  }
  function updButton(cls: string, text: string, run: () => void): HTMLButtonElement {
    const b = el('button', { class: cls, type: 'button' }, text);
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      run();
    });
    return b;
  }
  /** The update card: in the window's corner, or under the title bar button. */
  function updCard(box: HTMLElement, u: NativeUpdate): void {
    const busy = updBusy(u);
    const done = u.state === 'updated';
    const ready = u.state === 'ready' && !busy;
    const failed = !!u.error && u.state === 'available' && !busy;
    const title = done ? t('updDone', { version: u.version }) : ready ? t('updReadyTitle', { version: u.version }) : t('notifyUpdate');
    box.setAttribute('data-sig', updSig(u));
    box.setAttribute('data-state', u.state);
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', title);

    const head = el('div', { class: 'zg-uc__head' });
    const badge = el('div', { class: 'zg-uc__badge', ...(done ? { 'data-tone': 'ok' } : failed ? { 'data-tone': 'bad' } : { 'data-tone': 'mark' }) });
    badge.appendChild(done || failed ? icon(done ? 'check' : 'alert', 18) : zerogMark(36));
    const titles = el('div', { class: 'zg-uc__titles' });
    titles.appendChild(el('div', { class: 'zg-uc__title' }, title));
    const sub = el('div', { class: 'zg-uc__sub' });
    if (!done) {
      const ver = el('span', { class: 'zg-uc__ver', dir: 'ltr' });
      ver.append(el('s', {}, u.current), el('span', { 'aria-hidden': 'true' }, '→'), el('b', {}, u.version));
      sub.appendChild(ver);
    }
    if (u.channel === 'beta') sub.appendChild(el('span', { class: 'zg-uc__tag' }, t('updBeta')));
    if (!done && (u.importance === 'important' || u.importance === 'critical')) {
      sub.appendChild(el('span', { class: 'zg-uc__tag', ...(u.importance === 'critical' ? { 'data-tone': 'bad' } : {}) }, t('updImportant')));
    }
    const when = ago(u.publishedAt);
    if (when) sub.appendChild(el('span', {}, t('updPublished', { when })));
    if (sub.childElementCount) titles.appendChild(sub);
    const close = el('button', { class: 'zg-uc__x', type: 'button', title: t('updClose'), 'aria-label': t('updClose') });
    close.appendChild(icon('x', 15));
    close.addEventListener('click', (e) => {
      e.stopPropagation();
      if (box === updDock) updDockClose();
      else if (pop()?.el === box) closePop();
    });
    head.append(badge, titles, close);
    box.appendChild(head);

    // What is new: each entry's lead, with what kind of change it is; the rest is one click away.
    const notes = u.notes ?? [];
    if (notes.length) {
      const list = el('ul', { class: 'zg-uc__notes' });
      for (const n of notes) {
        const li = el('li', { class: 'zg-uc__note' });
        li.append(el('span', { class: 'zg-uc__kind', 'data-kind': n.kind }, t(UPD_KIND_KEY[n.kind] ?? 'updKindChanged')), el('span', { class: 'zg-uc__text', title: n.text }, n.text));
        list.appendChild(li);
      }
      box.appendChild(list);
    }
    const more = el('div', { class: 'zg-uc__more' });
    const rest = Math.max(0, (u.noteCount ?? notes.length) - notes.length);
    if (rest) more.appendChild(el('span', {}, t('updMoreNotes', { n: rest })));
    const link = el('button', { class: 'zg-uc__link', type: 'button' });
    link.append(document.createTextNode(t('updNotes')), icon('arrow', 12));
    link.addEventListener('click', (e) => {
      e.stopPropagation();
      updCloseAll();
      void openZeroG('updates');
    });
    more.appendChild(link);
    box.appendChild(more);

    if (failed) {
      const err = el('div', { class: 'zg-uc__err', title: u.error ?? '' });
      const text = el('div');
      text.append(el('b', {}, t('updFailed')), el('span', {}, updErrLine(u)));
      err.append(icon('alert', 14), text);
      box.appendChild(err);
    }
    if (done) return;

    const foot = el('div', { class: 'zg-uc__foot' });
    if (busy) {
      // Under way: one bar for the whole update, the four steps under it.
      const prog = el('div', { class: 'zg-uc__prog' });
      const line = el('div', { class: 'zg-uc__progline', role: 'status', 'aria-live': 'polite' });
      line.append(el('span', { 'data-p': 'label' }), el('span', { 'data-p': 'eta' }));
      const bar = el('div', { class: 'zg-uc__bar' });
      bar.appendChild(el('i'));
      const steps = el('div', { class: 'zg-uc__steps' });
      const at = u.stage ? UPD_STEPS.indexOf(u.stage) : 0;
      UPD_STEPS.forEach((id, k) => {
        const step = el('div', { class: 'zg-uc__step', 'data-s': k < at ? 'done' : k === at ? 'active' : 'pending' });
        const dot = el('i');
        if (k < at) dot.appendChild(icon('check', 9));
        step.append(dot, el('span', {}, t(UPD_STEP_KEY[id]!)));
        steps.appendChild(step);
      });
      prog.append(line, bar, steps);
      foot.appendChild(prog);
      box.appendChild(foot);
      updFill(box, u);
      return;
    }
    if (ready) {
      foot.appendChild(el('div', { class: 'zg-uc__note-line' }, t('updReadyBody')));
    } else if (u.installable) {
      const trust = el('div', { class: 'zg-uc__trust' });
      if (u.signed) {
        const s = el('span', { 'data-tone': 'ok' });
        s.append(icon('shield', 13), document.createTextNode(t('updSigned')));
        trust.appendChild(s);
      }
      if (u.size) trust.appendChild(el('span', {}, mb(u.size)));
      trust.appendChild(el('span', {}, t('updNoInterrupt')));
      foot.appendChild(trust);
    } else {
      foot.appendChild(el('div', { class: 'zg-uc__note-line' }, t('updManual')));
    }
    const actions = el('div', { class: 'zg-uc__actions' });
    if (u.state === 'available') actions.appendChild(updButton('zg-uc__skip', t('updSkip'), () => void updPutAway(u, 'updateSkip')));
    actions.appendChild(
      updButton('zg-btn', t('updLater'), () => {
        if (u.state === 'available') void updPutAway(u, 'updateLater');
        else updCloseAll();
      }),
    );
    if (ready) actions.appendChild(updButton('zg-btn zg-btn--primary', t('updRestart'), () => void updNow()));
    else if (u.installable) actions.appendChild(updButton('zg-btn zg-btn--primary', failed ? t('updRetry') : t('updNow'), () => void updNow()));
    foot.appendChild(actions);
    box.appendChild(foot);
  }
  /** Progress, step text and time left, without drawing the card again. */
  function updFill(box: HTMLElement, u: NativeUpdate): void {
    const label = box.querySelector('[data-p="label"]');
    if (!label) return;
    const stage = u.stage ?? (updAsking ? 'download' : undefined);
    const downloading = stage === 'download' && u.progress !== undefined;
    const fraction = downloading ? Math.min(1, u.progress!) * 0.72 : stage ? (UPD_STAGE_AT[stage] ?? 0.04) : 0.04;
    setText(
      label,
      stage === 'verify' ? t('updVerifying') : stage === 'install' ? t('updInstalling') : stage === 'restart' ? t('updRestarting') : t('updDownloading', { pct: pct(downloading ? u.progress! : 0) }),
    );
    setText(box.querySelector('[data-p="eta"]')!, downloading && u.eta !== undefined && u.eta > 0 ? t('updEta', { time: duration(u.eta * 1000) }) : '');
    const bar = box.querySelector('.zg-uc__bar') as HTMLElement | null;
    // Before the first answer there is nothing to measure: the bar moves without a number.
    bar?.toggleAttribute('data-indet', !stage || (!downloading && stage === 'download'));
    const fill = bar?.firstElementChild as HTMLElement | null;
    if (fill) fill.style.width = bar!.hasAttribute('data-indet') ? '' : `${Math.round(fraction * 1000) / 10}%`;
  }
  /** Redraws an open card when it should look different, else only its progress. */
  function updSync(box: HTMLElement, u: NativeUpdate): void {
    if (box.getAttribute('data-sig') !== updSig(u)) {
      box.replaceChildren();
      updCard(box, u);
    } else updFill(box, u);
  }
  /** The button's icon while it updates: a ring that fills with the download, spinning before that. */
  function updRing(btn: HTMLElement, fraction: number | null): void {
    let svg = btn.querySelector('svg.zg-ring') as SVGSVGElement | null;
    if (!svg) {
      svg = document.createElementNS(SVG_NS, 'svg');
      svg.setAttribute('class', 'zg-ring');
      svg.setAttribute('viewBox', '0 0 16 16');
      svg.setAttribute('width', '14');
      svg.setAttribute('height', '14');
      svg.setAttribute('aria-hidden', 'true');
      for (let i = 0; i < 2; i++) {
        const c = document.createElementNS(SVG_NS, 'circle');
        c.setAttribute('cx', '8');
        c.setAttribute('cy', '8');
        c.setAttribute('r', '6');
        svg.appendChild(c);
      }
      (svg.lastChild as SVGCircleElement).setAttribute('stroke-dasharray', UPD_RING.toFixed(2));
      btn.querySelector('svg')?.replaceWith(svg);
    }
    svg.toggleAttribute('data-spin', fraction === null);
    (svg.lastChild as SVGCircleElement).setAttribute('stroke-dashoffset', (UPD_RING * (fraction === null ? 0.7 : 1 - fraction)).toFixed(2));
  }
  function renderUpdate(): void {
    const bar = document.querySelector('[data-testid="pane-titlebar-toolbar"]');
    let btn = document.querySelector('[data-zg="upd"]') as HTMLElement | null;
    let u = feed()?.update;
    if (updAsking && ((updAsking.done && (u?.state !== 'available' || u.error)) || Date.now() - updAsking.at > 15_000)) updAsking = null;
    if (u && u.state === 'available' && u.version === updPutOff) u = undefined;
    else if (updPutOff && u?.version !== updPutOff) updPutOff = null;
    const free = !document.hidden && document.hasFocus() && !paletteOpen() && !modal();
    // Just switched to a new version: the corner card says so once, with what is new; no button.
    if (u?.state === 'updated') {
      if (pop()?.owner === 'upd') closePop();
      btn?.remove();
      const key = `updated:${u.version}`;
      if (!updOffered.has(key) && free) {
        updOffered.add(key);
        updDockClose();
        updDockOpen(u);
        updDockTimer = setTimeout(updDockClose, 12_000);
      } else if (updDock) updSync(updDock, u);
      return;
    }
    if (!u) {
      if (pop()?.owner === 'upd') closePop();
      // The "updated" card closes on its own timer; any other card has nothing left to show.
      if (updDock && updDock.getAttribute('data-state') !== 'updated') updDockClose();
      btn?.remove();
      return;
    }
    if (updDock?.getAttribute('data-state') === 'updated') updDockClose();
    // The button, where the title bar has room for it (not on Antigravity's welcome page).
    if (bar) {
      const holder = bar.firstElementChild ?? bar;
      if (!btn || btn.parentElement !== holder) {
        btn?.remove();
        btn = mark(el('button', { type: 'button', 'aria-haspopup': 'dialog', 'aria-expanded': 'false' }), 'upd');
        btn.append(icon('up', 14), el('span', { class: 'zg-t' }));
        const self = btn;
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          // The card in the corner moves under the button; a second click closes it.
          updDockClose();
          if (pop()?.owner === 'upd') {
            closePop();
            return;
          }
          openPop(
            self,
            'upd',
            (b) => {
              const cur = feed()?.update;
              if (!cur || cur.state === 'updated') return;
              b.classList.add('zg-uc-pop');
              updCard(b, cur);
            },
            { pinned: true, prefer: 'below' },
          );
        });
      }
      // Right after ZeroG's other title bar buttons (today's usage, then quick actions), so neither moves for it.
      const prev = holder.querySelector(':scope > [data-zg="qa"]') ?? holder.querySelector(':scope > [data-zg="today"]');
      if (prev ? btn.previousElementSibling !== prev : btn !== holder.firstElementChild) {
        if (prev) prev.after(btn);
        else holder.insertBefore(btn, holder.firstChild);
      }
      const busy = updBusy(u);
      btn.toggleAttribute('data-busy', busy);
      if (busy) updRing(btn, u.stage === 'download' && u.progress !== undefined ? Math.min(1, u.progress) : u.stage && u.stage !== 'download' ? 1 : null);
      else if (btn.querySelector('svg.zg-ring')) btn.querySelector('svg.zg-ring')!.replaceWith(icon('up', 14));
      setText(btn.querySelector('.zg-t') as HTMLElement, updLabel(u));
      const label = busy ? t('updUpdating') : `${t('notifyUpdate')}: ${t('notifyUpdateBody', { version: u.version })}`;
      if (btn.getAttribute('aria-label') !== label) {
        btn.setAttribute('aria-label', label);
        btn.title = label;
      }
    } else btn?.remove();
    // An open card follows the update as it goes.
    const open = pop();
    if (open?.owner === 'upd') {
      if (!btn || open.anchor !== btn) closePop();
      else if (open.el.getAttribute('data-sig') !== updSig(u)) {
        const p = open;
        p.el.replaceChildren();
        updCard(p.el, u);
        place(p.el, p.anchor, p.prefer);
      } else updFill(open.el, u);
    }
    if (updDock) {
      updSync(updDock, u);
      updDockPlace(updDock);
    }
    // Found while you are in this window: the corner card opens by itself, once per version and
    // state (the system notification is for when you are not).
    const key = `${u.state}:${u.version}`;
    if ((u.state === 'available' || u.state === 'ready') && !updOffered.has(key) && pop()?.owner !== 'upd' && !updDock && free) {
      updOffered.add(key);
      updDockOpen(u);
    }
  }

  const parts: Part[] = [{ name: 'update', on: ['titlebar', 'sidebar', 'feed'], run: renderUpdate, off: ctx.removeOwn('[data-zg="upd"],[data-zg="upd-dock"]') }];
  return {
    parts,
    dispose(): void {
      if (updDockTimer) clearTimeout(updDockTimer);
      updDockTimer = null;
      updDock = null;
      updOffered.clear();
      updAsking = null;
      updPutOff = null;
    },
  };
}
