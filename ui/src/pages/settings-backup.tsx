import { ArchiveRestore, Download, FileUp, RotateCcw } from 'lucide-react';
import { useRef, useState } from 'react';
import type { SettingsBackup, SettingsChangeResult, SettingsImportPreview, SettingsSkip } from '../../../src/shared/api';
import { ConfirmDialog } from '../components/dialog';
import { Field } from '../components/field';
import { Button, Card } from '../components/ui';
import { useI18n, type MessageKey } from '../i18n';
import { download, postJson } from '../lib/api';
import { useFmt } from '../lib/hooks';
import { usePrefs } from '../lib/prefs';
import { invalidate, useResource } from '../lib/resource';
import { useToast } from '../lib/toast';
import { entryForKey, type SettingEntry } from './settings-index';

/** A settings file is small; anything bigger is not one. */
const FILE_MAX_BYTES = 1_000_000;

type Pending = { kind: 'import'; file: unknown; preview: SettingsImportPreview } | { kind: 'reset'; changed: string[] };

/** Where a setting lives, in words: its page or settings section, then its group. */
function useWhere() {
  const { t } = useI18n();
  return (e: SettingEntry): string => {
    const place = e.page ? t(`nav.${e.page}` as MessageKey) : t(`settings.${e.section}` as MessageKey);
    const group = e.group && e.group !== e.label ? t(e.group) : '';
    // A group named like its section adds nothing ("外观 · 外观").
    return group && group !== place ? `${place} · ${group}` : place;
  };
}

export interface ChangeRow {
  id: string;
  label: string;
  where: string;
  known: boolean;
}

/** One row per setting a change touches: keys stored together (a table and its note) are one setting. */
export function useChangeRows(keys: readonly string[]): ChangeRow[] {
  const { t } = useI18n();
  const where = useWhere();
  const seen = new Set<string>();
  const rows: ChangeRow[] = [];
  for (const key of keys) {
    const e = entryForKey(key);
    const id = e?.id ?? key;
    if (seen.has(id)) continue;
    seen.add(id);
    const label = e ? t(e.label) : key;
    const place = e ? where(e) : '';
    rows.push({ id, label, where: place === label ? '' : place, known: !!e });
  }
  return rows;
}

/** The settings a change touches, by name; a setting this page does not know is shown by its key. */
function ChangeList({ rows }: { rows: readonly ChangeRow[] }) {
  return (
    <ul className="set-changes">
      {rows.map((r) => (
        <li key={r.id}>
          <span className={r.known ? undefined : 'mono'}>{r.label}</span>
          {r.where && <span className="set-changes__where">{r.where}</span>}
        </li>
      ))}
    </ul>
  );
}

const SKIP_KEY: Record<SettingsSkip['reason'], MessageKey> = { local: 'settings.skipLocal', unknown: 'settings.skipUnknown', invalid: 'settings.skipInvalid' };

function Skipped({ skipped }: { skipped: readonly SettingsSkip[] }) {
  const { t } = useI18n();
  if (!skipped.length) return null;
  return (
    <details className="set-skipped">
      <summary>{t('settings.importSkipped', { n: skipped.length })}</summary>
      <ul>
        {skipped.map((s) => (
          <li key={s.key}>
            <span className="mono">{s.key}</span>
            <span className="subtle">{t(SKIP_KEY[s.reason])}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** What a settings file (imported, or pulled from another computer) would change, before anything is taken. */
export function ImportPreview({ preview, rows }: { preview: SettingsImportPreview; rows: readonly ChangeRow[] }) {
  const { t } = useI18n();
  const fmt = useFmt();
  return (
    <>
      {(preview.app || preview.exportedAt) && (
        <p className="subtle set-from">{t('settings.importFrom', { app: preview.app ?? '?', time: preview.exportedAt ? fmt.dateTime(preview.exportedAt) : '—' })}</p>
      )}
      {rows.length ? (
        <>
          <p>{t('settings.importBody', { n: rows.length })}</p>
          <ChangeList rows={rows} />
        </>
      ) : (
        <p>{t('settings.importNone')}</p>
      )}
      <Skipped skipped={preview.skipped} />
    </>
  );
}

/** Says what a settings change did, with an undo from the copy taken first; reloads the settings. */
export function useSettingsChanged() {
  const { t } = useI18n();
  const toast = useToast();
  const { reload } = usePrefs();
  return async (r: SettingsChangeResult, done: MessageKey = 'settings.importDone'): Promise<void> => {
    await reload().catch(() => {});
    invalidate('/api/settings/backups');
    if (!r.changed.length) {
      toast(t('settings.nothingChanged'));
      return;
    }
    const backup = r.backup;
    const undo = async () => {
      try {
        const back = await postJson<SettingsChangeResult>('/api/settings/restore', { id: backup!.id });
        await reload().catch(() => {});
        invalidate('/api/settings/backups');
        toast(t('settings.undone', { n: back.changed.length }), 'ok');
      } catch (error) {
        toast((error as Error).message, 'bad');
      }
    };
    toast(t(done, { n: r.changed.length }), 'ok', backup ? { label: t('settings.undo'), onClick: () => void undo() } : undefined);
  };
}

/**
 * Settings to a file and back, and back to the defaults. Every replacement keeps a copy
 * first, kept on this computer only, and can be undone from the notice or the list.
 */
export function BackupCard() {
  const { t } = useI18n();
  const fmt = useFmt();
  const toast = useToast();
  const { reload } = usePrefs();
  const list = useResource<{ backups: SettingsBackup[] }>('/api/settings/backups');
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);

  const finish = async (r: SettingsChangeResult, done: MessageKey) => {
    await reload().catch(() => {});
    void list.reload();
    if (!r.changed.length) {
      toast(t('settings.nothingChanged'));
      return;
    }
    const backup = r.backup;
    toast(t(done, { n: r.changed.length }), 'ok', backup ? { label: t('settings.undo'), onClick: () => void restore(backup.id, 'settings.undone') } : undefined);
  };

  const run = async (what: string, work: () => Promise<void>) => {
    setBusy(what);
    try {
      await work();
    } catch (error) {
      toast((error as Error).message, 'bad');
    } finally {
      setBusy(null);
    }
  };

  const restore = (id: string, done: MessageKey = 'settings.restoreDone') => run(id, async () => finish(await postJson<SettingsChangeResult>('/api/settings/restore', { id }), done));

  const exportFile = () =>
    run('export', async () => {
      const name = await download('/api/settings/export', 'zerog-settings.json');
      toast(t('settings.exportSettingsDone', { file: name }));
    });

  const pick = async (file: File | undefined) => {
    if (input.current) input.current.value = '';
    if (!file) return;
    if (file.size > FILE_MAX_BYTES) {
      toast(t('settings.importTooBig'), 'bad');
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      toast(t('settings.importNotJson'), 'bad');
      return;
    }
    await run('import', async () => {
      try {
        const preview = await postJson<SettingsImportPreview>('/api/settings/import', { file: parsed });
        setPending({ kind: 'import', file: parsed, preview });
      } catch (error) {
        throw new Error((error as { code?: string }).code === 'not_settings' ? t('settings.importBad') : (error as Error).message);
      }
    });
  };

  const askReset = () => run('reset', async () => setPending({ kind: 'reset', changed: (await postJson<{ changed: string[] }>('/api/settings/reset', {})).changed }));

  const confirm = () => {
    const p = pending;
    if (!p) return;
    void run('confirm', async () => {
      if (p.kind === 'import') await finish(await postJson<SettingsChangeResult>('/api/settings/import', { file: p.file, apply: true }), 'settings.importDone');
      else await finish(await postJson<SettingsChangeResult>('/api/settings/reset', { apply: true }), 'settings.resetDone');
      setPending(null);
    });
  };

  const changed = useChangeRows(pending ? (pending.kind === 'import' ? pending.preview.changed : pending.changed) : []);
  const backups = list.data?.backups ?? [];

  return (
    <Card title={t('settings.backupTitle')} icon={ArchiveRestore} className="mt" id="backupTitle">
      <Field id="exportSettings" label={t('settings.exportSettings')} hint={t('settings.exportSettingsHint')}>
        <Button size="sm" icon={Download} loading={busy === 'export'} onClick={() => void exportFile()}>
          {t('settings.exportSettingsButton')}
        </Button>
      </Field>
      <Field id="importSettings" label={t('settings.importSettings')} hint={t('settings.importSettingsHint')}>
        <Button size="sm" icon={FileUp} loading={busy === 'import'} onClick={() => input.current?.click()}>
          {t('settings.importSettingsButton')}
        </Button>
        <input ref={input} type="file" accept=".json,application/json" hidden onChange={(e) => void pick(e.target.files?.[0])} />
      </Field>
      <Field id="resetSettings" label={t('settings.resetSettings')} hint={t('settings.resetSettingsHint')}>
        <Button size="sm" variant="ghost" icon={RotateCcw} loading={busy === 'reset'} onClick={() => void askReset()}>
          {t('settings.resetSettingsButton')}
        </Button>
      </Field>
      <Field id="backups" label={t('settings.backups')} hint={t('settings.backupsHint')} stack>
        {backups.length ? (
          <ul className="set-backups">
            {backups.map((b) => (
              <li key={b.id}>
                <span className="num">{fmt.dateTime(b.at)}</span>
                <span className="subtle">{t(`settings.backupReason_${b.reason}` as MessageKey)}</span>
                <Button size="sm" variant="ghost" loading={busy === b.id} disabled={!!busy && busy !== b.id} onClick={() => void restore(b.id)}>
                  {t('settings.restoreButton')}
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="subtle set-backups__empty">{list.loading ? '' : t('settings.backupsEmpty')}</p>
        )}
      </Field>

      <ConfirmDialog
        open={!!pending}
        title={pending?.kind === 'reset' ? t('settings.resetTitle') : t('settings.importTitle')}
        confirmLabel={pending?.kind === 'reset' ? t('settings.resetConfirm') : t('settings.importConfirm', { n: changed.length })}
        cancelLabel={t('common.cancel')}
        busy={busy === 'confirm'}
        confirmDisabled={!changed.length}
        onConfirm={confirm}
        onClose={() => setPending(null)}
      >
        {pending?.kind === 'import' ? (
          <ImportPreview preview={pending.preview} rows={changed} />
        ) : changed.length ? (
          <>
            <p>{t('settings.resetBody', { n: changed.length })}</p>
            <ChangeList rows={changed} />
          </>
        ) : (
          <p>{t('settings.resetNone')}</p>
        )}
      </ConfirmDialog>
    </Card>
  );
}
