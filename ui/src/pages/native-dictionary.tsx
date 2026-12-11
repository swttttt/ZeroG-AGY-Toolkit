import { BookA, Copy, FilePlus2, FolderOpen, ListPlus, RefreshCw, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import type { CustomDictionaryInfo, CustomDictionaryIssue, NativeMissesResponse, NativeStatus } from '../../../src/shared/api';
import { ConfirmDialog } from '../components/dialog';
import { Field } from '../components/field';
import { Button, Card, Segmented } from '../components/ui';
import { LOCALE_NAMES, useI18n, type I18n, type MessageKey } from '../i18n';
import { ApiError, copyText, postJson } from '../lib/api';
import { useFmt, useNow } from '../lib/hooks';
import { usePrefs } from '../lib/prefs';
import { invalidate, primeResource, useResource } from '../lib/resource';
import { useToast } from '../lib/toast';

const DICT_KEY = '/api/native/dictionary';
const MISSES_KEY = '/api/native/misses';
const fileName = (path: string) => path.split(/[\\/]/).pop() ?? path;

const ISSUE_KEY: Record<CustomDictionaryIssue['code'], MessageKey> = {
  unknown_lang: 'native.dictI_unknown_lang',
  not_object: 'native.dictI_not_object',
  empty_key: 'native.dictI_empty_key',
  too_long: 'native.dictI_too_long',
  bad_scope: 'native.dictI_bad_scope',
  bad_value: 'native.dictI_bad_value',
  too_many: 'native.dictI_too_many',
};

function langName(lang: string | undefined): string {
  return lang && lang in LOCALE_NAMES ? LOCALE_NAMES[lang as keyof typeof LOCALE_NAMES] : (lang ?? '');
}

function errorLine(info: CustomDictionaryInfo, t: I18n['t']): string | null {
  const e = info.error;
  if (!e) return null;
  if (e.code === 'syntax') return e.line ? t('native.dictErrSyntax', { line: e.line, column: e.column ?? 1, message: e.message }) : t('native.dictErrSyntaxNoPos', { message: e.message });
  if (e.code === 'not_object') return t('native.dictErrNotObject');
  if (e.code === 'too_large') return t('native.dictErrTooLarge');
  return t('native.dictErrRead', { message: e.message });
}

/**
 * Settings → 原生界面: the user's own custom-i18n.json. It overrides the built-in
 * translation and can cover a language ZeroG ships no table for. Saving the file is
 * enough; the server re-reads it and the window updates. Collected untranslated texts
 * can be listed in it with empty translations, for the user to fill in.
 */
export function DictionaryCard({ s }: { s: NativeStatus }) {
  const { t } = useI18n();
  const fmt = useFmt();
  const now = useNow(15_000);
  const toast = useToast();
  const { settings, loaded, update } = usePrefs();
  const info = useResource<CustomDictionaryInfo>(DICT_KEY, { pollMs: 5000, maxAgeMs: 2000 });
  const collecting = loaded ? settings.nativeTranslate && settings.nativeCollectMisses : s.translate.collecting;
  const misses = useResource<NativeMissesResponse>(collecting ? MISSES_KEY : null, { pollMs: 5000, maxAgeMs: 2000 });
  const [busy, setBusy] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  if (info.error instanceof ApiError && info.error.status === 404) return null;
  const d = info.data;
  const lang = s.translate.language;
  const list = misses.data?.language === lang ? misses.data.misses : [];

  const run = async (what: string, fn: () => Promise<void>) => {
    setBusy(what);
    try {
      await fn();
    } catch (error) {
      toast(error instanceof ApiError && error.code === 'dictionary_invalid' ? t('native.dictInvalid') : (error as Error).message, 'bad');
    } finally {
      setBusy(null);
    }
  };
  const refresh = (next?: CustomDictionaryInfo) => {
    if (next) primeResource(DICT_KEY, next);
    else invalidate(DICT_KEY);
    invalidate('/api/native');
    // The banner's status says whether the language has a translation, which the dictionary can change.
    invalidate('/api/native/brief');
    invalidate(MISSES_KEY);
  };

  const create = () =>
    run('create', async () => {
      const res = await postJson<{ result: 'created' | 'exists'; info: CustomDictionaryInfo }>('/api/native/dictionary/create', { lang, note: t('native.dictNote') });
      refresh(res.info);
      toast(res.result === 'created' ? t('native.dictCreated') : t('native.dictExists'));
    });
  const reveal = () =>
    run('reveal', async () => {
      await postJson('/api/native/dictionary/reveal', {});
    });
  const reload = () =>
    run('reload', async () => {
      refresh(await postJson<CustomDictionaryInfo>('/api/native/dictionary/reload', {}));
      toast(t('native.dictReloaded'));
    });
  const addBlanks = () =>
    run('add', async () => {
      const res = await postJson<{ added: number; info: CustomDictionaryInfo }>('/api/native/dictionary/blanks', { lang, sources: list, note: t('native.dictNote'), confirm: true });
      refresh(res.info);
      setAdding(false);
      toast(res.added ? t('native.dictAdded', { n: res.added }) : t('native.dictAddNone'), res.added ? 'ok' : undefined);
    });
  const copy = () =>
    void copyText(JSON.stringify({ [lang]: Object.fromEntries(list.map((m) => [m, ''])) }, null, 2))
      .then(() => toast(t('common.copied')))
      .catch(() => {});

  const err = d ? errorLine(d, t) : null;
  return (
    <Card title={t('native.dictTitle')} icon={BookA}>
      <p className="subtle native-dict__intro">{t('native.dictIntro')}</p>
      <dl className="kv kv--wide native-kv">
        <div className="kv__row">
          <dt>{t('native.dictFile')}</dt>
          <dd className="native-dict__file">
            <span className="mono" title={d?.path}>
              {d ? fileName(d.path) : '…'}
            </span>
            {d && !d.exists && <span className="subtle">{t('native.dictMissingFile')}</span>}
            <span className="native-dict__actions">
              <Button size="sm" variant="ghost" icon={FolderOpen} loading={busy === 'reveal'} disabled={!d} onClick={() => void reveal()}>
                {t('native.dictReveal')}
              </Button>
              {d?.exists ? (
                <Button size="sm" variant="ghost" icon={RefreshCw} loading={busy === 'reload'} onClick={() => void reload()}>
                  {t('native.dictReload')}
                </Button>
              ) : (
                <Button size="sm" variant="primary" icon={FilePlus2} loading={busy === 'create'} disabled={!d} onClick={() => void create()}>
                  {t('native.dictCreate')}
                </Button>
              )}
            </span>
          </dd>
        </div>
        {d?.exists && (
          <div className="kv__row">
            <dt>{t('native.dictStatus')}</dt>
            <dd className="native-dict__langs">
              {d.languages.length === 0 ? (
                <span className="subtle">{t('native.dictNone')}</span>
              ) : (
                d.languages.map((l) => (
                  <span key={l.lang} className={`native-dict__lang${l.lang === lang ? ' is-current' : ''}`} title={l.lang === lang ? t('native.dictCurrent') : undefined}>
                    <b>{langName(l.lang)}</b>
                    <span className="num">{t('native.dictEntries', { n: l.entries })}</span>
                    {l.blank > 0 && <span className="native-dict__blank num">{t('native.dictBlank', { n: l.blank })}</span>}
                  </span>
                ))
              )}
              {d.loadedAt && <span className="subtle native-dict__at">{t('native.dictReadAt', { time: fmt.relative(d.loadedAt, now) })}</span>}
            </dd>
          </div>
        )}
      </dl>
      {(err || d?.skipped || d?.issues.length) && d ? (
        <div className="callout callout--warn native-dict__problems" role="status">
          <TriangleAlert />
          <div>
            {err && (
              <p>
                {err} {t('native.dictKeepLast')}
              </p>
            )}
            {d.issues.length > 0 && (
              <>
                <p>{t('native.dictSkipped', { n: Math.max(d.skipped, d.issues.length) })}</p>
                <ul>
                  {d.issues.map((i, n) => (
                    <li key={n}>{t(ISSUE_KEY[i.code], { lang: langName(i.lang), key: i.key ?? '' })}</li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </div>
      ) : null}

      <Field id="nativeCollectMisses" label={t('native.dictCollect')} hint={t('native.dictCollectHint')}>
        <Segmented<'on' | 'off'>
          value={collecting ? 'on' : 'off'}
          onChange={(v) => void update({ nativeCollectMisses: v === 'on' }).catch(() => {})}
          label={t('native.dictCollect')}
          options={[
            { value: 'on', label: t('native.on') },
            { value: 'off', label: t('native.off') },
          ]}
        />
      </Field>
      {collecting && (
        <div className="native-dict__misses">
          <div className="native-dict__misses-head">
            <span>
              {t('native.dictCollected', { n: list.length })}
              <span className="subtle"> · {langName(lang)}</span>
            </span>
            {list.length > 0 && (
              <span className="native-dict__actions">
                {d?.error && <span className="native-dict__why">{t('native.dictInvalid')}</span>}
                <Button size="sm" variant="ghost" icon={Copy} onClick={copy}>
                  {t('native.dictCopy')}
                </Button>
                <Button size="sm" icon={ListPlus} onClick={() => setAdding(true)} disabled={!!d?.error}>
                  {t('native.dictAdd')}
                </Button>
              </span>
            )}
          </div>
          {list.length === 0 ? (
            <p className="subtle native-dict__empty">{t('native.dictCollectEmpty')}</p>
          ) : (
            <ul className="native-dict__list">
              {list.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      <details className="native-dict__format">
        <summary>{t('native.dictFormat')}</summary>
        <pre className="mono">{`{
  "${lang}": {
    "Agent Manager": "…",
    "Open": ["…", "menu"],
    "Run": ["…", "control"],
    "Review changes": ""
  }
}`}</pre>
        <p className="subtle">{t('native.dictFormatBody')}</p>
      </details>

      <ConfirmDialog
        open={adding}
        title={t('native.dictAddTitle', { n: list.length })}
        confirmLabel={t('native.dictAddConfirm')}
        cancelLabel={t('common.cancel')}
        busy={busy === 'add'}
        onConfirm={() => void addBlanks()}
        onClose={() => setAdding(false)}
      >
        <p>{t('native.dictAddBody', { language: langName(lang) })}</p>
      </ConfirmDialog>
    </Card>
  );
}
