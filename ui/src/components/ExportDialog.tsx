import { Copy, Download } from 'lucide-react';
import { useState } from 'react';
import { useI18n } from '../i18n';
import { copyText, download, fetchText } from '../lib/api';
import { useToast } from '../lib/toast';
import { Dialog } from './dialog';
import { Button, Segmented } from './ui';

type Format = 'md' | 'json';

/** What the dialog was last set to, for as long as the page is open. */
const last: { format: Format; tools: boolean; thinking: boolean } = { format: 'md', tools: true, thinking: false };

/** The most conversations one export takes (the server's own limit). */
export const EXPORT_MAX = 50;

/**
 * Export conversations as Markdown or JSON, with or without the tool calls and
 * the agent's thinking, copied or downloaded. File contents and command output
 * are never part of it.
 */
export function ExportDialog({ open, ids, title, onClose }: { open: boolean; ids: readonly string[]; title?: string; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const [format, setFormat] = useState<Format>(last.format);
  const [tools, setTools] = useState(last.tools);
  const [thinking, setThinking] = useState(last.thinking);
  const [busy, setBusy] = useState<'copy' | 'download' | null>(null);
  const picked = ids.slice(0, EXPORT_MAX);
  const capped = ids.length > EXPORT_MAX;

  const remember = (next: Partial<typeof last>) => Object.assign(last, next);
  const path = `/api/explorer/export?ids=${picked.join(',')}&format=${format}&tools=${tools ? 1 : 0}&thinking=${thinking ? 1 : 0}`;

  const run = async (how: 'copy' | 'download') => {
    setBusy(how);
    try {
      if (how === 'copy') {
        await copyText(await fetchText(path));
        toast(t('common.copied'));
      } else {
        const name = await download(path, `zerog-conversation.${format}`);
        toast(capped ? t('sessions.exportCapped', { file: name }) : t('usage.exported', { file: name }));
      }
      onClose();
    } catch (e) {
      toast((e as Error).message, 'bad');
    } finally {
      setBusy(null);
    }
  };

  return (
    <Dialog
      open={open}
      title={picked.length > 1 ? t('sessions.exportTitleMany', { n: picked.length }) : t('sessions.exportTitle')}
      onClose={onClose}
      footer={
        <>
          <span className="export-dialog__note">{t('sessions.exportNote')}</span>
          <Button icon={Copy} loading={busy === 'copy'} disabled={busy !== null} onClick={() => void run('copy')}>
            {t('common.copy')}
          </Button>
          <Button variant="primary" icon={Download} loading={busy === 'download'} disabled={busy !== null} onClick={() => void run('download')}>
            {t('sessions.exportDownload')}
          </Button>
        </>
      }
    >
      {title && (
        <p className="dialog__lead truncate" title={title}>
          {title}
        </p>
      )}
      <div className="export-dialog__row">
        <span>{t('sessions.exportFormat')}</span>
        <Segmented<Format>
          value={format}
          label={t('sessions.exportFormat')}
          options={[
            { value: 'md', label: 'Markdown' },
            { value: 'json', label: 'JSON' },
          ]}
          onChange={(v) => {
            setFormat(v);
            remember({ format: v });
          }}
        />
      </div>
      <label className="check">
        <input
          type="checkbox"
          checked={tools}
          onChange={(e) => {
            setTools(e.target.checked);
            remember({ tools: e.target.checked });
          }}
        />
        <span className="native-components__text">
          <span>{t('sessions.exportTools')}</span>
          <span className="subtle">{t('sessions.exportToolsHint')}</span>
        </span>
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={thinking}
          onChange={(e) => {
            setThinking(e.target.checked);
            remember({ thinking: e.target.checked });
          }}
        />
        <span className="native-components__text">
          <span>{t('sessions.exportThinking')}</span>
          <span className="subtle">{t('sessions.exportThinkingHint')}</span>
        </span>
      </label>
    </Dialog>
  );
}
