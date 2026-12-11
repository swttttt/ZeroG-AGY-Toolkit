// Per-call figures for the charts in the cards, asked for when a card opens, and the part of a card
// that fills in once they come.
import type { NativeCallsReply, NativeConversationFeed } from '../../shared/api.js';
import { createCharts } from './charts.js';
import { el } from './dom.js';
import type { EnhanceCtx, Part } from './feature.js';

export function createCalls(ctx: EnhanceCtx) {
  const { rpc, fail, pop, place } = ctx;
  const { t } = ctx.fmt;
  let callsCache: { key: string; value: Promise<NativeCallsReply> } | null = null;
  function callsFor(conv: NativeConversationFeed): Promise<NativeCallsReply> {
    const key = `${conv.id}|${conv.tokens?.calls ?? 0}|${conv.stepCount}`;
    if (callsCache && callsCache.key === key) return callsCache.value;
    const value = rpc<NativeCallsReply>('calls', { id: conv.id });
    callsCache = { key, value };
    value.catch(() => {
      if (callsCache?.value === value) callsCache = null;
    });
    return value;
  }
  /**
   * A part of a card that fills in once its data arrives. It keeps the room it will need while
   * loading, so the card does not jump, and says so when the data cannot be read.
   */
  function later<T>(box: HTMLElement, load: Promise<T>, height: number, fill: (slot: HTMLElement, data: T) => void): void {
    const slot = el('div', { class: 'zg-later' });
    slot.style.minHeight = `${height}px`;
    slot.appendChild(el('span', { class: 'zg-later__msg' }, t('loading')));
    box.appendChild(slot);
    const failed = () => slot.replaceChildren(el('span', { class: 'zg-later__msg' }, t('loadFailed')));
    load.then(
      (data) => {
        if (!slot.isConnected) return;
        const before = box.offsetHeight;
        slot.replaceChildren();
        try {
          fill(slot, data);
        } catch (error) {
          fail('chart', error);
          failed();
        }
        slot.style.minHeight = '';
        const open = pop();
        if (open && open.el === box && box.offsetHeight !== before) place(box, open.anchor, open.prefer);
      },
      () => {
        if (slot.isConnected) failed();
      },
    );
  }
  const { cacheChart, speedChart } = createCharts(ctx.fmt);

  const parts: Part[] = [];
  return {
    parts,
    dispose(): void {
      callsCache = null;
    },
    callsFor,
    later,
    cacheChart,
    speedChart,
  };
}

export type Calls = ReturnType<typeof createCalls>;
