// The line under the input box: the phase orb, the workspace folder, the Git branch (with a branch
// switcher), the turn's figures in a card, and a warning when a running reply has gone silent.
import type { NativeFeed, NativeGitBranchesReply } from '../../shared/api.js';
import type { Calls } from './calls.js';
import { el, icon, mark, setText } from './dom.js';
import type { EnhanceCtx, Part } from './feature.js';
import type { Visuals } from './visuals.js';

export function createFooter(ctx: EnhanceCtx, deps: Pick<Visuals, 'phaseView' | 'stopOrb'> & Pick<Calls, 'later' | 'callsFor' | 'speedChart'>) {
  const { cfg, feed, rpc, post, errText, inputBox, cssOf, boxOf, currentId, currentConv, livePhase, pop, openPop, closePop, hoverPop, head, tiles, fillMenu, toast, copy, openZeroG } = ctx;
  const { t, num, compact, used, tokenTitle, money, secs, duration } = ctx.fmt;
  const { phaseView, stopOrb, later, callsFor, speedChart } = deps;
  /** When the open conversation last showed activity, and when its silence warning was dismissed. */
  let stall = { convId: '', lastAt: Date.now(), lastSteps: -1, dismissedAt: 0 };
  function positionedAncestor(box: HTMLElement): HTMLElement | null {
    const bottom = boxOf(box).bottom;
    for (let e = box.parentElement; e && e !== document.body; e = e.parentElement) {
      if (cssOf(e, 'position') === 'static') continue;
      return Math.abs(boxOf(e).bottom - bottom) < 4 ? e : null;
    }
    return null;
  }
  function measureFooter(): void {
    const box = inputBox() as HTMLElement | null;
    if (box && (cfg().features.footer || cfg().features.runGlow)) positionedAncestor(box);
  }
  function renderFooter(): void {
    const box = inputBox() as HTMLElement | null;
    const conv = currentConv();
    let host = document.querySelector('[data-zg="footer"]') as HTMLElement | null;
    const showStats = cfg().features.footer && !!conv;
    const phase = box ? phaseView() : null;
    if (!box || (!showStats && !phase)) {
      stopOrb();
      host?.remove();
      return;
    }
    const anchor = positionedAncestor(box);
    const parent = anchor ?? box.parentElement;
    if (!parent) return;
    if (!host || host.parentElement !== parent) {
      host?.remove();
      host = mark(el('div'), 'footer');
      host.classList.toggle('zg-inline', !anchor);
      if (anchor) parent.appendChild(host);
      else box.after(host);
    }
    if (phase && host.firstChild !== phase) host.prepend(phase);
    if (!showStats || !conv) {
      host.removeAttribute('data-sig');
      for (const c of [...host.children]) if (c !== phase) c.remove();
      return;
    }
    const sig = JSON.stringify([conv.id, conv.workspace, conv.git, conv.turns, conv.stepCount, conv.tokens, conv.cost, conv.speed, conv.summaries.reduce((n, s) => n + (s.durationMs ?? 0), 0)]);
    if (host.getAttribute('data-sig') === sig) return;
    // Never pull the stats out from under their open card: the next feed redraws them.
    const open = pop();
    if (open && host.contains(open.anchor)) return;
    host.setAttribute('data-sig', sig);
    // One quiet row under the box, right-aligned like Antigravity's own status text:
    // current workspace folder (clickable for reveal/copy), Git branch when inside a repo, and turn stats.
    const parts: HTMLElement[] = [];
    const ws = conv.workspace;
    if (ws?.name) {
      const dirChip = el('button', { type: 'button', class: 'zg-foot-dir' });
      dirChip.append(icon('folder', 12), el('span', { class: 'zg-trunc' }, ws.name));
      const revealLabel = t(/^([a-zA-Z]:\\|\\\\)/.test(ws.path) ? 'fileRevealWin' : cfg().mac ? 'fileRevealMac' : 'fileRevealLinux');
      dirChip.title = `${ws.path}\n${t('copyPath')}`;
      dirChip.addEventListener('click', (e) => {
        e.stopPropagation();
        openPop(
          dirChip,
          'dir',
          (box) =>
            fillMenu(
              box,
              [
                {
                  icon: 'folder',
                  label: revealLabel,
                  run: async () => {
                    const r = await rpc<{ ok: boolean }>('reveal', { path: ws.path });
                    if (!r.ok) toast(t('fileMissing'), 'bad');
                  },
                },
                {
                  icon: 'copy',
                  label: t('fileCopyPath'),
                  run: () => copy(ws.path).then(() => toast(t('copiedPath'))),
                },
              ],
              dirChip,
            ),
          { pinned: true, prefer: 'above', menu: true },
        );
      });
      parts.push(dirChip);
    }
    const git = conv.git;
    if (git && !('error' in git)) {
      const chip = el('button', { type: 'button', class: 'zg-foot-git' });
      const name = git.detached ? t('gitDetached') : (git.branch ?? '?');
      chip.append(icon('branch', 12), el('span', { class: 'zg-trunc' }, name));
      const extra: string[] = [];
      if (git.changed) extra.push(`±${num(git.changed)}`);
      if (git.ahead) extra.push(`↑${num(git.ahead)}`);
      if (git.behind) extra.push(`↓${num(git.behind)}`);
      if (extra.length) chip.appendChild(el('span', { class: git.conflicts ? 'zg-bad' : git.changed ? 'zg-warn' : '' }, extra.join(' ')));
      const title = [t('gitTitle', { branch: name }), git.changed ? t('gitChanged', { n: num(git.changed) }) : t('gitClean'), git.ahead ? t('gitAhead', { n: num(git.ahead) }) : '', git.behind ? t('gitBehind', { n: num(git.behind) }) : '', git.conflicts ? t('gitConflicts', { n: num(git.conflicts) }) : ''].filter(Boolean);
      if (ws) title.push('', ws.path, t('copyPath'));
      chip.title = title.join('\n');
      chip.addEventListener('click', (e) => {
        e.stopPropagation();
        openPop(
          chip,
          'git',
          (popBox) => {
            head(
              popBox,
              t('gitSwitchTitle'),
              ws
                ? {
                    label: t('fileCopyPath'),
                    run: () =>
                      void copy(ws.path)
                        .then(() => {
                          closePop();
                          toast(t('copiedPath'));
                        })
                        .catch((err) => toast(t('actionFailed', { error: errText(err) }), 'bad')),
                  }
                : undefined,
            );
            const filter = el('input', { type: 'text', class: 'zg-git-filter', placeholder: t('gitFilter'), 'aria-label': t('gitFilter') });
            const listEl = el('div', { class: 'zg-git-list' });
            popBox.append(filter, listEl);
            let branches: NativeGitBranchesReply['branches'] = [];
            let sel = 0;
            const draw = () => {
              const q = filter.value.trim().toLowerCase();
              const matched = q ? branches.filter((b) => b.name.toLowerCase().includes(q) || (b.upstream ?? '').toLowerCase().includes(q)) : branches;
              if (!matched.length) {
                listEl.replaceChildren(el('div', { class: 'zg-git-empty' }, t('gitNoBranch')));
                return;
              }
              sel = Math.max(0, Math.min(sel, matched.length - 1));
              const nodes = matched.map((b, i) => {
                const item = el('button', { type: 'button', class: 'zg-git-item', ...(b.current ? { 'data-cur': '1' } : {}), ...(i === sel ? { 'data-sel': '1' } : {}) });
                item.append(el('span', { class: 'zg-git-item__name' }, `${b.current ? '✓ ' : ''}${b.name}`), el('span', { class: 'zg-git-item__meta' }, b.hash));
                item.addEventListener('click', (ev) => {
                  ev.stopPropagation();
                  if (b.current) {
                    closePop();
                    return;
                  }
                  item.disabled = true;
                  void rpc<{ ok: boolean; branch: string }>('gitSwitch', { id: conv.id, branch: b.name })
                    .then(() => {
                      closePop();
                      toast(t('gitSwitched', { branch: b.name }));
                      post({ op: 'hello', path: location.pathname, id: currentId(), hidden: document.hidden });
                    })
                    .catch((err) => {
                      item.disabled = false;
                      toast(t('actionFailed', { error: errText(err) }), 'bad');
                    });
                });
                return item;
              });
              listEl.replaceChildren(...nodes);
            };
            filter.addEventListener('input', () => {
              sel = 0;
              draw();
            });
            filter.addEventListener('keydown', (ev) => {
              if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
                ev.preventDefault();
                sel += ev.key === 'ArrowDown' ? 1 : -1;
                draw();
              } else if (ev.key === 'Enter') {
                ev.preventDefault();
                (listEl.querySelector('.zg-git-item[data-sel]') as HTMLButtonElement | null)?.click();
              }
            });
            listEl.replaceChildren(el('div', { class: 'zg-git-empty' }, '…'));
            void rpc<NativeGitBranchesReply>('gitBranches', { id: conv.id })
              .then((res) => {
                branches = res.branches;
                draw();
                filter.focus();
              })
              .catch((err) => listEl.replaceChildren(el('div', { class: 'zg-git-empty' }, errText(err))));
          },
          { pinned: true },
        );
      });
      parts.push(chip);
    }
    const tk = conv.tokens && conv.tokens.calls ? conv.tokens : null;
    const summary = [t('steps', { n: num(conv.stepCount) })];
    if (tk) summary.push(t('tokensTotal', { n: compact(used(tk)) }));
    const stats = el('button', { type: 'button', class: 'zg-foot-stats', 'aria-label': t('statsTitle') }, summary.join(' · '));
    const card = (box: HTMLElement) => {
      head(box, t('statsTitle'), { label: t('qaDetails'), run: () => void openZeroG(`sessions?id=${conv.id}`) }, t('statsNote'));
      const active = conv.summaries.reduce((n, s) => n + (s.durationMs ?? 0), 0);
      const sp = conv.speed;
      tiles(box, [
        { label: t('statTurns'), value: num(conv.turns) },
        { label: t('statSteps'), value: num(conv.stepCount) },
        active > 0 ? { label: t('statActive'), value: duration(active) } : null,
        tk
          ? {
              label: t('statTokens'),
              value: compact(used(tk)),
              title: tokenTitle(tk, `${t('statCalls')} ${num(tk.calls)}`),
            }
          : null,
        sp ? { label: t('statSpeed'), value: t('tps', { n: num(Math.round(sp.tps)) }), title: t('speedMedian', { n: num(sp.samples) }) } : null,
        sp?.ttftMs !== undefined ? { label: t('statTtft'), value: secs(sp.ttftMs), title: t('speedMedian', { n: num(sp.samples) }) } : null,
      ]);
      if (conv.cost) {
        const line = el('div', { class: 'zg-pop__line' }, `${t('statCost')} ≈ ${money(conv.cost)}`);
        line.title = t('statCostNote');
        box.appendChild(line);
      }
      if (tk) later(box, callsFor(conv), 150, (slot, data) => speedChart(slot, data.calls));
    };
    hoverPop(stats, 'stats', card);
    stats.addEventListener('click', (e) => {
      e.stopPropagation();
      openPop(stats, 'stats', card, { pinned: true });
    });
    parts.push(stats);
    host.replaceChildren(...(phase ? [phase] : []), ...parts);
    renderStall();
  }

  /** Stream-stall detector: warns when a running response goes silent beyond stallAlertSec. */
  function renderStall(): void {
    const threshold = (cfg().stallAlertSec ?? 60) * 1000;
    const ph = livePhase();
    const id = currentId() ?? '';
    if (id !== stall.convId) {
      stall.convId = id;
      const fd = feed();
      const act = Date.parse(fd?.conversation?.id === id ? (fd.conversation.lastActivityAt ?? '') : '');
      stall.lastAt = Number.isFinite(act) ? act : Date.now();
      stall.lastSteps = fd?.conversation?.id === id ? fd.conversation.stepCount : -1;
      stall.dismissedAt = 0;
    }
    const existing = document.querySelector('[data-zg="stall"]') as HTMLElement | null;
    if (!threshold || !ph || ph.state !== 'running') {
      existing?.remove();
      return;
    }
    const silentMs = Date.now() - stall.lastAt;
    if (silentMs < threshold || stall.dismissedAt >= stall.lastAt) {
      existing?.remove();
      return;
    }
    const footer = document.querySelector('[data-zg="footer"]') as HTMLElement | null;
    const host = footer ?? (document.querySelector('[data-zg="input"]') as HTMLElement | null);
    if (!host) {
      existing?.remove();
      return;
    }
    let badge = existing;
    if (!badge || badge.parentElement !== host) {
      badge?.remove();
      badge = mark(el('button', { type: 'button', title: t('stallHint') }), 'stall');
      badge.append(el('span', { class: 'zg-dot' }), el('span', { class: 'zg-t' }));
      badge.addEventListener('click', (e) => {
        e.stopPropagation();
        stall.dismissedAt = Date.now();
        badge?.remove();
      });
      host.prepend(badge);
    }
    setText(badge.querySelector('.zg-t')!, t('stallWarn', { t: duration(silentMs) }));
  }

  const parts: Part[] = [
    { name: 'footer', on: ['input', 'feed', 'route'], measure: measureFooter, run: renderFooter, off: ctx.removeOwn('[data-zg="footer"]') },
    { name: 'stall', on: ['conversation', 'feed', 'route'], run: renderStall, off: ctx.removeOwn('[data-zg="stall"]') },
  ];
  return {
    parts,
    renderStall,
    /** Something happened in the conversation: the silence starts again. */
    touch(): void {
      stall.lastAt = Date.now();
      stall.dismissedAt = 0;
    },
    feed(next: NativeFeed): void {
      const curConv = next.conversation;
      if (curConv && curConv.id === currentId()) {
        if (curConv.stepCount !== stall.lastSteps) {
          stall.convId = curConv.id;
          stall.lastSteps = curConv.stepCount;
          stall.lastAt = Date.now();
          stall.dismissedAt = 0;
        }
      }
    },
    dispose(): void {
      stall = { convId: '', lastAt: Date.now(), lastSteps: -1, dismissedAt: 0 };
    },
  };
}
