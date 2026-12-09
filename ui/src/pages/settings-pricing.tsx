import { CopyPlus, Coins, ExternalLink, Receipt, RefreshCw } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { CURRENCIES, ECB_MISSING, displayCurrency, wantedCurrency, type Currency, type CurrencyCode, type FxRefreshResponse, type PresetModel, type PresetPrice, type PricingMode, type PricingSource, type UsageReport } from '../../../src/shared/api';
import { activePricing, launchInEffect, presetModelFor, PRICE_PRESET } from '../../../src/shared/pricing';
import { Field } from '../components/field';
import { Badge, Button, Card, Segmented } from '../components/ui';
import { useI18n } from '../i18n';
import { postJson } from '../lib/api';
import { useFmt } from '../lib/hooks';
import { usePrefs } from '../lib/prefs';
import { useResource } from '../lib/resource';
import { useToast } from '../lib/toast';

/** Currency names in the interface language, from the browser's own data. */
function useCurrencyName() {
  const { locale } = useI18n();
  return useMemo(() => {
    let names: Intl.DisplayNames | undefined;
    try {
      names = new Intl.DisplayNames([locale], { type: 'currency' });
    } catch {
      names = undefined;
    }
    return (c: CurrencyCode) => names?.of(c) ?? c;
  }, [locale]);
}

const rateText = (n: number) => String(Number(n.toPrecision(6)));

export function CurrencyCard() {
  const { t } = useI18n();
  const fmt = useFmt();
  const toast = useToast();
  const name = useCurrencyName();
  const { settings, update, reload, loaded } = usePrefs();
  const want = wantedCurrency(settings);
  const shown = displayCurrency(settings);
  const current = want === 'USD' ? undefined : settings.fxRates[want];
  const [rate, setRate] = useState(current ? rateText(current.rate) : '');
  // biome-ignore lint/correctness/useExhaustiveDependencies: resets the field when the currency or its saved rate changes, not when the settings object is replaced
  useEffect(() => setRate(current ? rateText(current.rate) : ''), [want, current?.rate]);
  const [fetching, setFetching] = useState(false);

  const parsed = Number(rate);
  const valid = rate.trim() !== '' && Number.isFinite(parsed) && parsed >= 0.0001 && parsed <= 1_000_000;
  const commit = () => {
    if (want === 'USD' || !valid || parsed === current?.rate) return;
    void update({ fxRates: { ...settings.fxRates, [want]: { rate: parsed, source: 'manual' } } }).catch(() => {});
  };
  const fetchRates = async () => {
    setFetching(true);
    try {
      const r = await postJson<FxRefreshResponse>('/api/fx/refresh', {});
      await reload().catch(() => {});
      toast(t('settings.fxFetched', { n: r.updated.length, date: r.date }));
    } catch (error) {
      toast(t('settings.fxFetchFailed', { error: (error as Error).message }), 'bad');
    } finally {
      setFetching(false);
    }
  };

  const ecbHasIt = want !== 'USD' && !ECB_MISSING.includes(want);
  const basis = !current
    ? ecbHasIt
      ? t('settings.rateMissing', { currency: name(want) })
      : t('settings.rateEcbMissing', { currency: name(want) })
    : current.source === 'ecb'
      ? t('settings.rateEcb', { date: current.date ?? '—' })
      : ecbHasIt
        ? t('settings.rateManual')
        : `${t('settings.rateManual')} · ${t('settings.rateEcbMissing', { currency: name(want) })}`;

  return (
    <Card id="currencyCard" title={t('settings.currency')} icon={Coins} actions={<Badge tone="warn">{t('tier.estimated')}</Badge>}>
      <Field id="currency" label={t('settings.currencyShow')} hint={t('settings.currencyHint', { now: `${name(shown)} (${shown})` })}>
        <select className="select" value={settings.currency} disabled={!loaded} onChange={(e) => void update({ currency: e.target.value as Currency }).catch(() => {})} aria-label={t('settings.currencyShow')}>
          {CURRENCIES.map((c) => (
            <option key={c} value={c}>
              {name(c)} ({c})
            </option>
          ))}
        </select>
      </Field>
      {want !== 'USD' && (
        <Field id="fxRates" label={t('settings.rateFor', { currency: name(want) })} hint={<span className={current ? undefined : 'warn-text'}>{basis}</span>}>
          <span className="fx-rate">
            <span className="subtle num">1 USD =</span>
            <input
              className={`input input--num num ${rate === '' || valid ? '' : 'is-invalid'}`}
              inputMode="decimal"
              value={rate}
              placeholder="0.00"
              disabled={!loaded}
              onChange={(e) => setRate(e.target.value)}
              onBlur={commit}
              onKeyDown={(e) => e.key === 'Enter' && commit()}
              aria-label={t('settings.rateFor', { currency: name(want) })}
              aria-invalid={rate !== '' && !valid}
            />
            <span className="subtle num">{want}</span>
          </span>
        </Field>
      )}
      <Field
        id="fxAuto"
        label={t('settings.fxAuto')}
        hint={
          <>
            {t('settings.fxAutoHint')}
            {settings.fxFetchedAt && <span className="fx-last">{t('settings.fxLast', { time: fmt.dateTime(settings.fxFetchedAt) })}</span>}
          </>
        }
      >
        <div className="fx-actions">
          <Segmented<'on' | 'off'>
            value={settings.fxAuto ? 'on' : 'off'}
            onChange={(v) => void update({ fxAuto: v === 'on' }).catch(() => {})}
            label={t('settings.fxAuto')}
            options={[
              { value: 'on', label: t('native.on') },
              { value: 'off', label: t('native.off') },
            ]}
          />
          <Button size="sm" variant="ghost" icon={RefreshCw} loading={fetching} disabled={!loaded} onClick={() => void fetchRates()}>
            {t('settings.fxFetch')}
          </Button>
        </div>
      </Field>
    </Card>
  );
}

function PriceCells({ price }: { price: PresetPrice }) {
  const { locale } = useI18n();
  const f = useMemo(() => new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 3 }), [locale]);
  const n = (v: number) => f.format(v);
  return (
    <>
      <span className="r num">{n(price.inputPerMTok)}</span>
      <span className="r num">{n(price.outputPerMTok)}</span>
      <span className="r num">{n(price.cacheReadPerMTok)}</span>
    </>
  );
}

/** Built-in official prices, or the user's own table (edited in the card below). */
export function PricingSourceCard() {
  const { t, locale } = useI18n();
  const fmt = useFmt();
  const toast = useToast();
  const { settings, update, loaded } = usePrefs();
  const usage = useResource<UsageReport>('/api/usage?range=30d');
  const now = new Date();
  const launches = PRICE_PRESET.models.filter((m) => launchInEffect(m, now));
  const seen = useMemo(() => new Set(usage.data?.byModel.map((m) => m.key) ?? []), [usage.data]);
  const unpriced = usage.data?.unpricedModels ?? [];
  // Only the models this computer has used, unless none are known yet.
  const usedModels = useMemo(() => new Set([...seen].map(presetModelFor).filter((m): m is PresetModel => !!m)), [seen]);
  const [showAll, setShowAll] = useState(false);
  const list = showAll || !seen.size ? PRICE_PRESET.models : PRICE_PRESET.models.filter((m) => usedModels.has(m));

  const customize = () => {
    const rules = activePricing({ ...settings, pricingSource: 'preset' }).map(({ longContext: _drop, ...r }) => r);
    const note = t('settings.presetCopiedNote', { date: PRICE_PRESET.checkedAt });
    void update({ pricing: rules.slice(0, 100), pricingNote: note, pricingSource: 'custom' })
      .then(() => toast(t('settings.presetCustomized')))
      .catch(() => {});
  };

  return (
    <Card
      id="pricingSource"
      title={t('settings.pricingSourceTitle')}
      icon={Receipt}
      className="mt"
      actions={
        <Segmented<PricingSource>
          value={settings.pricingSource}
          onChange={(pricingSource) => void update({ pricingSource }).catch(() => {})}
          label={t('settings.pricingSourceTitle')}
          options={[
            { value: 'preset', label: t('settings.pricingSourcePreset') },
            { value: 'custom', label: t('settings.pricingSourceCustom') },
          ]}
        />
      }
      footer={
        settings.pricingSource === 'preset' ? (
          <>
            <span className="preset-sources">
              {t('settings.presetChecked', { date: PRICE_PRESET.checkedAt })}
              {PRICE_PRESET.sources.map((s) => (
                <a key={s.provider} className="inline-link" href={s.url} target="_blank" rel="noreferrer noopener">
                  {t(s.provider === 'google' ? 'settings.presetSourceGoogle' : 'settings.presetSourceAnthropic')} <ExternalLink size={11} aria-hidden />
                </a>
              ))}
            </span>
            <span className="foot-sep" />
            <Button size="sm" variant="ghost" icon={CopyPlus} disabled={!loaded} onClick={customize}>
              {t('settings.presetCustomize')}
            </Button>
          </>
        ) : undefined
      }
    >
      {settings.pricingSource === 'custom' ? (
        <p className="prose">{t('settings.pricingCustomNote')}</p>
      ) : (
        <>
          <Field id="pricingMode" label={t('settings.pricingMode')} hint={launches.length ? t('settings.pricingLaunchNow', { models: new Intl.ListFormat(locale, { type: 'conjunction' }).format(launches.map((m) => m.label)), until: launches[0]!.launch!.until }) : t('settings.pricingNoLaunch')}>
            <Segmented<PricingMode>
              value={settings.pricingMode}
              onChange={(pricingMode) => void update({ pricingMode }).catch(() => {})}
              label={t('settings.pricingMode')}
              options={[
                { value: 'current', label: t('settings.pricingModeCurrent') },
                { value: 'standard', label: t('settings.pricingModeStandard') },
              ]}
            />
          </Field>
          <div className="preset-table" role="table" aria-label={t('settings.pricingSourcePreset')}>
            <div className="preset-row preset-row--head" role="row">
              <span role="columnheader">{t('settings.presetModel')}</span>
              <span role="columnheader" className="r">{t('settings.inputPrice')}</span>
              <span role="columnheader" className="r">{t('settings.outputPrice')}</span>
              <span role="columnheader" className="r">{t('settings.cachePrice')}</span>
            </div>
            {list.map((m) => {
              const onLaunch = settings.pricingMode === 'current' && launchInEffect(m, now);
              const price = onLaunch ? m.launch! : m.standard;
              return (
                <div className="preset-row" role="row" key={m.label + m.patterns[0]}>
                  <span className="preset-model">
                    <span className="preset-model__name">
                      {m.label}
                      {m.basis === 'host-label' && (
                        <span className="preset-mark" title={t('settings.presetHostLabel')}>
                          †
                        </span>
                      )}
                      {onLaunch && (
                        <Badge tone="info" title={t('settings.presetStandardTip', { input: m.standard.inputPerMTok, output: m.standard.outputPerMTok, cache: m.standard.cacheReadPerMTok })}>
                          {t('settings.presetLaunchTag', { until: m.launch!.until })}
                        </Badge>
                      )}
                    </span>
                    <span className="preset-model__ids mono">{m.patterns.join(' · ')}</span>
                    {m.longContext && (
                      <span className="preset-model__ids">
                        {t('settings.presetLong', { n: fmt.compact(m.longContext.above), input: m.longContext.inputPerMTok, output: m.longContext.outputPerMTok, cache: m.longContext.cacheReadPerMTok })}
                      </span>
                    )}
                  </span>
                  <PriceCells price={price} />
                </div>
              );
            })}
          </div>
          <div className="preset-foot">
            {seen.size > 0 && (
              <button type="button" className="inline-link" onClick={() => setShowAll((v) => !v)}>
                {showAll ? t('settings.presetShowUsed') : t('settings.presetShowAll', { n: PRICE_PRESET.models.length })}
              </button>
            )}
            <span className="subtle">{t('settings.perMTok')}</span>
          </div>
          {unpriced.length > 0 ? <p className="footnote warn-text">{t('settings.presetUncovered', { models: unpriced.join(', ') })}</p> : seen.size > 0 && <p className="footnote">{t('settings.presetCovered')}</p>}
          {(list.some((m) => m.basis === 'host-label') || list.some((m) => m.provider === 'anthropic')) && (
            <p className="footnote">
              {[list.some((m) => m.basis === 'host-label') && `† ${t('settings.presetHostLabel')}`, list.some((m) => m.provider === 'anthropic') && t('settings.presetClaudeNote')].filter(Boolean).join(' · ')}
            </p>
          )}
        </>
      )}
    </Card>
  );
}
