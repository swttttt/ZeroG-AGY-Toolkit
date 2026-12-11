import { Plus, Receipt, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { PriceRule, UsageReport } from '../../../src/shared/api';
import { SkeletonRows } from '../components/states';
import { Badge, Button, Card } from '../components/ui';
import { useI18n } from '../i18n';
import { usePrefs } from '../lib/prefs';
import { useResource } from '../lib/resource';
import { useToast } from '../lib/toast';

type DraftRule = { pattern: string; inputPerMTok: string; outputPerMTok: string; cacheReadPerMTok: string };
const toDraft = (r: PriceRule): DraftRule => ({ pattern: r.pattern, inputPerMTok: String(r.inputPerMTok), outputPerMTok: String(r.outputPerMTok), cacheReadPerMTok: String(r.cacheReadPerMTok) });
const PRICE_KEYS = ['inputPerMTok', 'outputPerMTok', 'cacheReadPerMTok'] as const;

function validPrice(v: string): boolean {
  if (v.trim() === '') return false;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 && n <= 10_000;
}

/** The custom price rules, shown when the pricing source is "custom". */
export function Pricing() {
  const { t } = useI18n();
  const toast = useToast();
  const { settings, loaded, update } = usePrefs();
  // The usage page's key for its default 30 days, so the two share one cached report.
  const usage = useResource<UsageReport>('/api/usage?range=30d');
  const [rules, setRules] = useState<DraftRule[]>(() => settings.pricing.map(toDraft));
  const [note, setNote] = useState(settings.pricingNote);
  const [saving, setSaving] = useState(false);

  // Server settings arrive after first paint; adopt them until the user edits.
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    if (!touched) {
      setRules(settings.pricing.map(toDraft));
      setNote(settings.pricingNote);
    }
  }, [settings.pricing, settings.pricingNote, touched]);

  const invalid = rules.some((r) => !r.pattern.trim() || PRICE_KEYS.some((k) => !validPrice(r[k])));
  const dirty = touched && JSON.stringify({ rules, note }) !== JSON.stringify({ rules: settings.pricing.map(toDraft), note: settings.pricingNote });
  const seen = useMemo(() => (usage.data?.byModel ?? []).map((m) => m.key).filter(Boolean), [usage.data]);
  const unpriced = new Set(usage.data?.unpricedModels ?? []);

  const edit = (i: number, patch: Partial<DraftRule>) => {
    setTouched(true);
    setRules((list) => list.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  };
  const add = (pattern = '') => {
    setTouched(true);
    setRules((list) => [...list, { pattern, inputPerMTok: '', outputPerMTok: '', cacheReadPerMTok: '0' }]);
  };

  const save = async () => {
    setSaving(true);
    try {
      await update({
        pricing: rules.map((r) => ({ pattern: r.pattern.trim(), inputPerMTok: Number(r.inputPerMTok), outputPerMTok: Number(r.outputPerMTok), cacheReadPerMTok: Number(r.cacheReadPerMTok) })),
        pricingNote: note.trim(),
      });
      setTouched(false);
      toast(t('common.saved'));
    } catch {
      // PrefsProvider already reported the error
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card
      id="pricing"
      title={t('settings.pricing')}
      icon={Receipt}
      className="mt"
      actions={<Badge tone="warn">{t('tier.estimated')}</Badge>}
      footer={
        <>
          <span className="truncate">{t('settings.perMTok')}</span>
          <span className="foot-sep" />
          <Button
            size="sm"
            variant="ghost"
            disabled={!dirty || saving}
            onClick={() => {
              setTouched(false);
            }}
          >
            {t('common.cancel')}
          </Button>
          <Button size="sm" variant="primary" loading={saving} disabled={!dirty || invalid} onClick={save}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <p className="prose">{t('settings.pricingDesc')}</p>
      {!loaded ? (
        <SkeletonRows rows={3} />
      ) : (
        <>
          {rules.length === 0 ? (
            <div className="price-empty">{t('settings.noRules')}</div>
          ) : (
            <div className="price-table" role="table">
              <div className="price-row price-row--head" role="row">
                <span role="columnheader">{t('settings.pattern')}</span>
                <span role="columnheader">{t('settings.inputPrice')}</span>
                <span role="columnheader">{t('settings.outputPrice')}</span>
                <span role="columnheader">{t('settings.cachePrice')}</span>
                <span />
              </div>
              {rules.map((r, i) => (
                <div className="price-row" role="row" key={i}>
                  <input className={`input mono ${r.pattern.trim() ? '' : 'is-invalid'}`} value={r.pattern} placeholder={t('settings.patternHint')} onChange={(e) => edit(i, { pattern: e.target.value })} aria-label={t('settings.pattern')} maxLength={120} />
                  {PRICE_KEYS.map((k) => (
                    <input
                      key={k}
                      className={`input input--num num ${validPrice(r[k]) ? '' : 'is-invalid'}`}
                      inputMode="decimal"
                      value={r[k]}
                      placeholder="0.00"
                      onChange={(e) => edit(i, { [k]: e.target.value })}
                      aria-label={t(k === 'inputPerMTok' ? 'settings.inputPrice' : k === 'outputPerMTok' ? 'settings.outputPrice' : 'settings.cachePrice')}
                    />
                  ))}
                  <Button
                    variant="ghost"
                    size="sm"
                    iconOnly
                    icon={Trash2}
                    aria-label={t('common.remove')}
                    title={t('common.remove')}
                    onClick={() => {
                      setTouched(true);
                      setRules((list) => list.filter((_, j) => j !== i));
                    }}
                  />
                </div>
              ))}
            </div>
          )}
          <div className="price-actions">
            <Button size="sm" icon={Plus} onClick={() => add()} disabled={rules.length >= 100}>
              {t('settings.addRule')}
            </Button>
            {seen.length > 0 && (
              <div className="chips">
                <span className="subtle">{t('settings.seenModels')}</span>
                {seen.map((m) => (
                  <button key={m} type="button" className={`chip chip--btn ${unpriced.has(m) ? 'chip--warn' : ''}`} onClick={() => add(m)} title={t('settings.addRule')}>
                    <Plus size={11} />
                    <span className="mono">{m}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <label className="stack-field">
            <span className="field__label">{t('settings.pricingNote')}</span>
            <input
              className="input"
              value={note}
              maxLength={500}
              placeholder={t('settings.pricingNotePlaceholder')}
              onChange={(e) => {
                setTouched(true);
                setNote(e.target.value);
              }}
            />
          </label>
        </>
      )}
    </Card>
  );
}
