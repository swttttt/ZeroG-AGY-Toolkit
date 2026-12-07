import { Activity, CheckCircle2, Globe, Link2, Radar, Rocket, ShieldCheck, TriangleAlert, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { DetectedProxy, NativeShortcutResult, ProxyStatusResponse, ProxyTestResult } from '../../../src/shared/api';
import { RelaunchDialog } from '../components/RelaunchDialog';
import { Field } from '../components/field';
import { Badge, Button, Card, Segmented } from '../components/ui';
import { useI18n } from '../i18n';
import { ApiError, postJson } from '../lib/api';
import { usePrefs } from '../lib/prefs';
import { useResource } from '../lib/resource';
import { useToast } from '../lib/toast';

const errMsg = (e: unknown) => (e instanceof ApiError ? e.message : String(e));

export function ProxyCard() {
  const { t } = useI18n();
  const toast = useToast();
  const { settings, loaded, update } = usePrefs();
  const status = useResource<ProxyStatusResponse>('/api/proxy');
  const [urlInput, setUrlInput] = useState(settings.proxy.url);
  const [detecting, setDetecting] = useState(false);
  const [detected, setDetected] = useState<DetectedProxy[]>([]);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<ProxyTestResult | null>(null);
  const [applying, setApplying] = useState(false);
  const [relaunchOpen, setRelaunchOpen] = useState(false);

  useEffect(() => {
    if (status.data?.url !== undefined) setUrlInput(status.data.url);
    if (status.data?.detected.length) setDetected(status.data.detected);
  }, [status.data]);

  const saveProxy = async (patch: Partial<typeof settings.proxy>) => {
    const next = { ...settings.proxy, ...patch };
    // Preserve saved credentials when toggling switches without editing a masked URL.
    if (patch.url === undefined && next.url.includes('•••')) {
      next.url = settings.proxy.url;
    }
    try {
      await update({ proxy: next });
      toast(t('settings.proxySaved'), 'ok');
      void status.reload();
    } catch (error) {
      toast(errMsg(error), 'bad');
    }
  };

  const onSaveUrl = () => {
    const trimmed = urlInput.trim();
    if (trimmed.includes('•••')) return;
    void saveProxy({ url: trimmed, enabled: trimmed ? true : settings.proxy.enabled });
  };

  const onDetect = async () => {
    setDetecting(true);
    try {
      const res = await postJson<{ detected: DetectedProxy[] }>('/api/proxy/detect', {});
      setDetected(res.detected);
      if (!res.detected.length) toast(t('settings.proxyDetectedNone'));
    } catch (error) {
      toast(errMsg(error), 'bad');
    } finally {
      setDetecting(false);
    }
  };

  const onTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await postJson<ProxyTestResult>('/api/proxy/test', {
        url: urlInput.trim(),
        forceHttp1: settings.proxy.forceHttp1,
      });
      setTestResult(res);
    } catch (error) {
      toast(errMsg(error), 'bad');
    } finally {
      setTesting(false);
    }
  };

  const onUpdateLauncher = async () => {
    setApplying(true);
    try {
      const res = await postJson<{ results: NativeShortcutResult[] }>('/api/native/shortcuts', { action: 'apply', confirm: true });
      const failed = res.results.filter((r) => !r.ok);
      if (failed[0]) toast(t('native.actionFailed', { error: failed[0].error ?? '' }), 'bad');
      else toast(t('settings.proxySaved'), 'ok');
      void status.reload();
    } catch (error) {
      toast(errMsg(error), 'bad');
    } finally {
      setApplying(false);
    }
  };

  const proxy = settings.proxy;
  const info = status.data;

  return (
    <>
      <Card title={t('settings.proxyTitle')} icon={Globe}>
        <p className="native-intro">{t('settings.proxyIntro')}</p>

        <Field id="proxy.enabled" label={t('settings.proxyEnabled')} hint={t('settings.proxyEnabledHint')}>
          <Segmented<'on' | 'off'>
            value={proxy.enabled ? 'on' : 'off'}
            onChange={(v) => void saveProxy({ enabled: v === 'on' })}
            label={t('settings.proxyEnabled')}
            options={[
              { value: 'on', label: t('native.on') },
              { value: 'off', label: t('native.off') },
            ]}
          />
        </Field>

        <Field id="proxy.url" label={t('settings.proxyUrl')} hint={t('settings.proxyUrlHint')}>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', width: '100%' }}>
            <input
              className="input mono"
              style={{ flex: '1 1 240px', minWidth: '200px' }}
              type="text"
              value={urlInput}
              disabled={!loaded}
              placeholder="http://127.0.0.1:7890"
              aria-label={t('settings.proxyUrl')}
              onChange={(e) => setUrlInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') onSaveUrl();
              }}
            />
            <Button size="sm" variant="primary" disabled={!loaded || urlInput.trim().includes('•••')} onClick={onSaveUrl}>
              {t('settings.proxySave')}
            </Button>
            <Button size="sm" icon={Radar} disabled={detecting} onClick={() => void onDetect()}>
              {t('settings.proxyDetect')}
            </Button>
            <Button size="sm" icon={Activity} disabled={testing || !urlInput.trim()} onClick={() => void onTest()}>
              {t('settings.proxyTest')}
            </Button>
          </div>
        </Field>

        {detected.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', margin: '0 0 12px' }}>
            {detected.map((d) => (
              <Button
                key={d.url}
                size="sm"
                variant={urlInput.trim() === d.url ? 'primary' : 'default'}
                onClick={() => {
                  setUrlInput(d.url);
                  void saveProxy({ url: d.url, enabled: true });
                }}
              >
                {d.label} · {d.url}
              </Button>
            ))}
          </div>
        )}

        {info?.relay.running && info.relay.url && (
          <div className="callout native-notice" role="status">
            <ShieldCheck />
            <p className="mono">{t('settings.proxyRelayActive', { url: info.relay.url })}</p>
          </div>
        )}

        {info?.relay.moved && (
          <div className="callout callout--warn native-notice" role="status">
            <TriangleAlert />
            <p>{t('settings.proxyRelayMoved', { from: String(info.relay.moved.from), to: String(info.relay.moved.to) })}</p>
          </div>
        )}

        {testResult && (
          <div className={`callout ${testResult.ok ? '' : 'callout--warn'} native-notice`} role="status">
            {testResult.ok ? <CheckCircle2 /> : <XCircle />}
            <p>
              {testResult.ok
                ? t('settings.proxyTestOk', { ms: String(testResult.latencyMs ?? 0), status: String(testResult.targetStatus ?? 200) })
                : t('settings.proxyTestFail', { error: testResult.error ?? 'failed' })}
            </p>
          </div>
        )}

        <Field id="proxy.forceHttp1" label={t('settings.proxyForceHttp1')} hint={t('settings.proxyForceHttp1Hint')}>
          <Segmented<'on' | 'off'>
            value={proxy.forceHttp1 ? 'on' : 'off'}
            onChange={(v) => void saveProxy({ forceHttp1: v === 'on' })}
            label={t('settings.proxyForceHttp1')}
            options={[
              { value: 'on', label: t('native.on') },
              { value: 'off', label: t('native.off') },
            ]}
          />
        </Field>

        <Field id="proxy.launch" label={t('settings.proxyLaunchTitle')} hint={t('settings.proxyLaunchHint')}>
          <div className="native-buttons">
            <Button size="sm" icon={Link2} disabled={applying} onClick={() => void onUpdateLauncher()}>
              {t('settings.proxyUpdateLauncher')}
            </Button>
            <Button size="sm" variant="primary" icon={Rocket} onClick={() => setRelaunchOpen(true)}>
              {t('settings.proxyRelaunch')}
            </Button>
          </div>
        </Field>

        {info && info.launchArgs.length > 0 && (
          <div style={{ marginTop: '8px', display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
            {info.launchArgs.map((arg) => (
              <Badge key={arg}>{arg}</Badge>
            ))}
          </div>
        )}
      </Card>

      <RelaunchDialog
        open={relaunchOpen}
        onClose={() => {
          setRelaunchOpen(false);
          void status.reload();
        }}
      />
    </>
  );
}
