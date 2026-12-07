import { enumValue, type HostEnumKind } from './contract.js';

/** Enum names only; anything else (a stray string, free text) is never kept. */
const NAME = /^[A-Z0-9_]{1,64}$/;
const MAX_PER_KIND = 200;

/**
 * Every value of the host's enum families this process has met, so the
 * compatibility record can list values an Antigravity update added: ZeroG
 * maps the values it knows, and a new one would otherwise fall through to a
 * default without anyone noticing. Only enum names are kept.
 */
export class HostEnums {
  private readonly seen = new Map<HostEnumKind, Set<string>>();
  private pending = new Map<HostEnumKind, Set<string>>();

  /** CORTEX_STEP_STATUS_DONE → DONE, remembered under its family. */
  note(kind: HostEnumKind, raw: string | undefined): string {
    const value = enumValue(kind, raw);
    if (!value || !NAME.test(value)) return value;
    let all = this.seen.get(kind);
    if (!all) this.seen.set(kind, (all = new Set()));
    if (all.has(value) || all.size >= MAX_PER_KIND) return value;
    all.add(value);
    let fresh = this.pending.get(kind);
    if (!fresh) this.pending.set(kind, (fresh = new Set()));
    fresh.add(value);
    return value;
  }

  /** Values met since the last call, by family. */
  take(): Partial<Record<HostEnumKind, string[]>> {
    const out: Partial<Record<HostEnumKind, string[]>> = {};
    for (const [kind, values] of this.pending) out[kind] = [...values].sort();
    this.pending = new Map();
    return out;
  }
}

export const hostEnums = new HostEnums();
