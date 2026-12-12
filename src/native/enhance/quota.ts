// Quota in the window's cards: the selected model's group and the account's others, each window as a
// meter, and the way to a saved account that still had room once this one runs out.
import type { NativeAccountPick, NativeQuotaGroup } from '../../shared/api.js';
import { el } from './dom.js';
import type { EnhanceCtx } from './feature.js';
import { haloRings } from './halo.js';

export const minRemaining = (q: NativeQuotaGroup) => Math.min(...q.buckets.map((b) => b.remaining));
/** At or below this, the quota chip shows its number beside the battery. */
export const QUOTA_NUMBER_AT = 0.5;
export const quotaTone = (f: number) => (f <= 0.05 ? 'critical' : f <= 0.2 ? 'warn' : 'ok');

export function createQuota(ctx: EnhanceCtx) {
  const { cfg, feed, rpc, errText, closePop, meter, toast, confirmBox } = ctx;
  const { t, num, pct, until, resetClock, ago } = ctx.fmt;
  function quotaFor(model: string | Element): NativeQuotaGroup | null {
    // A trigger's accessible description can also mention other models.
    const label = typeof model === 'string' ? model : model.getAttribute('data-model-label') || model.getAttribute('aria-label') || model.textContent || '';
    const l = label.toLowerCase();
    let best: NativeQuotaGroup | null = null;
    let length = 0;
    for (const q of feed()?.quota ?? []) {
      for (const m of q.models) {
        if (m.length <= length || !l.includes(m.toLowerCase())) continue;
        best = q;
        length = m.length;
      }
    }
    return best;
  }
  /** At or below this, the quota card offers a saved account that had room at its last reading. */
  const QUOTA_SWITCH_AT = 0.05;
  const SWITCH_ROOM_AT = 0.2;
  function windowName(w: string): string {
    return w === '5h' ? t('q5h') : w === 'weekly' ? t('qWeekly') : w === 'daily' ? t('qDaily') : w;
  }
  /**
   * The quota card: the selected model's group, then the account's other groups (Claude and
   * GPT beside Gemini), each under its name with its windows. When quotaView is 'gemini-dual',
   * hides Claude/GPT and renders Gemini's 5h + Weekly windows side-by-side.
   */
  function quotaPop(name: string) {
    return (box: HTMLElement) => {
      const groups = (feed()?.quota ?? []).filter((g) => g.buckets.length);
      const q = groups.find((g) => g.name === name);
      if (!q) return;
      if (cfg().quotaView === 'gemini-dual') {
        const gemini = groups.find((g) => /gemini/i.test(g.name)) ?? q;
        const part = box.appendChild(el('div', { class: 'zg-qgroup' }));
        const label = part.appendChild(el('div', { class: 'zg-qgroup__name' }));
        label.appendChild(el('span', { title: gemini.models.join('\n') }, gemini.name));
        const dual = part.appendChild(el('div', { class: 'zg-qdual' }));
        for (const b of gemini.buckets) bucketMeter(dual, b);
        swapRow(part, gemini);
        return;
      }
      for (const g of [q, ...groups.filter((g) => g !== q)]) {
        const part = box.appendChild(el('div', { class: 'zg-qgroup' }));
        const label = part.appendChild(el('div', { class: 'zg-qgroup__name' }));
        label.appendChild(el('span', { title: g.models.join('\n') }, g.name));
        if (g === q && groups.length > 1) label.appendChild(el('span', { class: 'zg-qgroup__now' }, t('ovModelNow')));
        for (const b of g.buckets) bucketMeter(part, b);
        if (g !== q) continue;
        if (cfg().features.quotaHalo && cfg().halo?.rings === 'two' && q.buckets.length > 1) {
          const [inner, outer] = haloRings(cfg(), q);
          part.appendChild(el('div', { class: 'zg-pop__line' }, t('haloTwoNote', { inner: windowName(inner!.window), outer: windowName(outer!.window) })));
        }
        swapRow(part, q);
      }
    };
  }
  /** Used up: an account with a saved sign-in that had room at its last reading, one click away. Never automatic. */
  function swapRow(box: HTMLElement, q: NativeQuotaGroup): void {
    const left = Math.min(...q.buckets.map((b) => b.remaining));
    const alt = left <= QUOTA_SWITCH_AT ? roomierAccount(q.name) : null;
    if (!alt) return;
    const row = el('div', { class: 'zg-swap' });
    const text = el('span', {}, t('quotaSwitch', { name: alt.pick.label, pct: pct(alt.remaining) }));
    const when = ago(alt.pick.quota?.at);
    if (when) text.title = t('quotaSwitchTitle', { t: when });
    const btn = el('button', { class: 'zg-pop__more', type: 'button' }, t('quotaSwitchBtn'));
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      closePop();
      switchAccount(alt.pick).catch((err) => toast(t('actionFailed', { error: errText(err) }), 'bad'));
    });
    row.append(text, btn);
    box.appendChild(row);
  }
  /** One bucket of a quota group as a meter: remaining, and the reset time once some is used. */
  function bucketMeter(box: HTMLElement, b: NativeQuotaGroup['buckets'][number]): void {
    const back = until(b.resetAt);
    const at = resetClock(b.resetAt);
    const wr = b.window === 'weekly' ? b.weeklyRef : undefined;
    const diffText = wr ? `${wr.delta >= 0 ? '+' : '−'}${pct(Math.abs(wr.delta))}` : '';
    const refText = wr ? t('weeklyRef', { exp: pct(wr.expectedRemaining), diff: diffText }) : undefined;
    meter(box, {
      label: windowName(b.window),
      ...(at && back && b.remaining < 1 ? { detail: t('quotaResetAt', { t: at }), detailTitle: t('quotaReset', { t: back }) } : {}),
      value: pct(b.remaining),
      fraction: b.remaining,
      tone: quotaTone(b.remaining),
      ...(wr ? { ref: { fraction: wr.expectedRemaining, ticks: 7, title: refText } } : {}),
      ...(refText ? { sub: { text: refText, ...(wr && wr.delta < -0.1 ? { tone: 'warn' } : {}) } } : {}),
    });
  }
  /** The saved account whose last reading of this group left the most room, if any had enough. */
  function roomierAccount(group: string): { pick: NativeAccountPick; remaining: number } | null {
    const a = feed()?.accounts;
    if (!a || a.busy) return null;
    let best: { pick: NativeAccountPick; remaining: number } | null = null;
    for (const pick of a.others) {
      const g = pick.quota?.groups.find((x) => x.name === group);
      if (g && g.remaining >= SWITCH_ROOM_AT && (!best || g.remaining > best.remaining)) best = { pick, remaining: g.remaining };
    }
    return best;
  }
  /**
   * Asks in the window's own dialog, saying what a restart interrupts, then hands the
   * switch to ZeroG: Antigravity closes and opens again signed in to the other account.
   */
  async function switchAccount(to: NativeAccountPick | null): Promise<void> {
    const check = await rpc<{ running: number }>('accountCheck', {}).catch(() => ({ running: 0 }));
    const body = [to ? t('switchBody', { name: to.label }) : t('addBody')];
    if (check.running) body.push(t('switchRunning', { n: num(check.running) }));
    if (!(await confirmBox(to ? t('switchTitle', { name: to.label }) : t('addTitle'), body, to ? t('switchOk') : t('addOk')))) return;
    const r = await rpc<{ ok: boolean; code?: string }>('switchAccount', { mode: to ? 'switch' : 'add', ...(to ? { to: to.id } : {}), force: check.running > 0 });
    if (r.ok) toast(t('switchStarted'));
    else toast(r.code === 'busy' ? t('switchBusy') : r.code === 'not_saved' ? t('switchNotSaved') : t('actionFailed', { error: r.code ?? '' }), 'bad');
  }
  return { quotaFor, windowName, quotaPop, bucketMeter, switchAccount };
}

export type Quota = ReturnType<typeof createQuota>;
