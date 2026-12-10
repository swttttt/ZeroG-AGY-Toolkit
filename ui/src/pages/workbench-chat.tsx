import { Copy, CornerDownLeft, Loader2, RotateCw, Send, SlidersHorizontal, Sparkles } from 'lucide-react';
import { useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import type { AiProviderSummary } from '../../../src/shared/api';
import { EmptyState } from '../components/states';
import { Button } from '../components/ui';
import { useI18n } from '../i18n';
import { copyText } from '../lib/api';
import { navigate } from '../lib/router';
import { useToast } from '../lib/toast';
import { useInsertIntoAgy } from './workbench-shared';
import { chatStore, loadProviderModels, loadProviderModelsOnce, sendChat, useStore } from './workbench-store';

/**
 * The Workbench with a custom API model picked: the bar's model controls and a multi-turn chat.
 * Everything it shows lives in chatStore, so the conversation survives leaving the page.
 */
export function WorkbenchChat({ picker, provider }: { picker: ReactNode; provider: AiProviderSummary | null }) {
  const { t } = useI18n();
  const toast = useToast();
  const insertIntoAgy = useInsertIntoAgy();
  const chat = useStore(chatStore, (s) => s);
  const endRef = useRef<HTMLDivElement>(null);
  const providerId = provider?.id;

  useEffect(() => {
    if (providerId) loadProviderModelsOnce(providerId);
  }, [providerId]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: scrolls to the end when a turn is added or a reply starts or ends
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [chat.turns.length, chat.busy]);

  if (!provider) {
    return (
      <>
        <div className="wb-bar">
          {picker}
          <div className="wb-bar__actions" />
        </div>
        <EmptyState
          icon={Sparkles}
          title={t('workbench.noProviderTitle')}
          desc={t('workbench.noProviderBody')}
          actions={
            <Button size="sm" variant="primary" onClick={() => navigate('settings', { section: 'ai' })}>
              {t('workbench.manageModels')}
            </Button>
          }
        />
      </>
    );
  }

  const models = chat.models[provider.id] ?? [];
  // A model picked on an earlier visit counts while the provider still offers it.
  const picked = chat.modelChoice[provider.id];
  const model = picked && (picked === provider.model || models.some((m) => m.id === picked)) ? picked : provider.model;
  const draft = chat.draft.trim();

  const send = () => {
    void sendChat({ providerId: provider.id, ...(model !== provider.model ? { model } : {}) }, (message) => toast(message, 'bad'));
  };

  const onKeyDown = (e: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      send();
    }
  };

  return (
    <>
      <div className="wb-bar">
        {picker}
        <div className="wb-bar__actions">
          <select
            className="select select--sm wb-model-select"
            aria-label={t('workbench.cliModelLabel')}
            value={model}
            onChange={(e) => chatStore.set((s) => ({ modelChoice: { ...s.modelChoice, [provider.id]: e.target.value } }))}
          >
            {!models.some((m) => m.id === provider.model) && <option value={provider.model}>{provider.model} ★</option>}
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label && m.label !== m.id ? `${m.label} (${m.id})` : m.id}
              </option>
            ))}
          </select>
          <Button
            size="sm"
            variant="ghost"
            iconOnly
            icon={RotateCw}
            loading={chat.loadingModels.includes(provider.id)}
            aria-label={t('workbench.fetchModels')}
            onClick={() => void loadProviderModels(provider.id, (message, kind) => toast(message, kind))}
          />
          <Button size="sm" variant="ghost" icon={SlidersHorizontal} onClick={() => chatStore.set((s) => ({ showSystem: !s.showSystem }))}>
            {t('workbench.systemPrompt')}
          </Button>
          <Button size="sm" variant="ghost" icon={RotateCw} disabled={!chat.turns.length || chat.busy} onClick={() => chatStore.set({ turns: [] })}>
            {t('workbench.newChat')}
          </Button>
        </div>
      </div>

      <div className="wb-chat">
        {chat.showSystem && (
          <div className="wb-sys">
            <textarea
              className="input wb-sys__area"
              rows={2}
              value={chat.system}
              placeholder={t('workbench.systemPromptPlaceholder')}
              onChange={(e) => chatStore.set({ system: e.target.value })}
            />
          </div>
        )}

        <div className="wb-messages">
          {chat.turns.length === 0 ? (
            <EmptyState icon={Sparkles} title={t('workbench.chatEmptyTitle', { model })} desc={t('workbench.chatEmptyBody')} />
          ) : (
            chat.turns.map((m) => (
              <div key={m.id} className={`wb-msg wb-msg--${m.role}`}>
                <div className="wb-msg__head">
                  <span className="wb-msg__role">{m.role === 'user' ? t('workbench.you') : m.providerName || provider.name}</span>
                  {m.model && <span className="subtle mono">{m.model}</span>}
                  {m.latencyMs !== undefined && <span className="subtle num">{m.latencyMs} ms</span>}
                  {m.usage && (m.usage.input || m.usage.output) && (
                    <span className="subtle num">
                      {m.usage.input ?? 0}↑ / {m.usage.output ?? 0}↓
                    </span>
                  )}
                  <div className="wb-msg__btns">
                    <Button
                      size="sm"
                      variant="ghost"
                      iconOnly
                      icon={Copy}
                      aria-label={t('common.copy')}
                      onClick={() => void copyText(m.content).then(() => toast(t('common.copied')))}
                    />
                    {m.role === 'assistant' && (
                      <Button size="sm" variant="ghost" icon={CornerDownLeft} onClick={() => void insertIntoAgy(m.content)}>
                        {t('workbench.insertAgy')}
                      </Button>
                    )}
                  </div>
                </div>
                <pre className="wb-msg__body">{m.content}</pre>
              </div>
            ))
          )}
          {chat.busy && (
            <div className="wb-msg wb-msg--assistant wb-msg--pending">
              <Loader2 size={14} className="spin" />
              <span>{t('workbench.thinking')}</span>
            </div>
          )}
          <div ref={endRef} />
        </div>

        <div className="wb-composer">
          <textarea
            className="input wb-composer__area"
            rows={3}
            value={chat.draft}
            placeholder={t('workbench.chatPlaceholder')}
            onKeyDown={onKeyDown}
            onChange={(e) => chatStore.set({ draft: e.target.value })}
          />
          <div className="wb-composer__foot">
            <span className="subtle">{t('workbench.zeroQuotaHint')}</span>
            {/* While a reply is on its way the button waits; a new message typed meanwhile can be sent, and replaces that request. */}
            <Button size="sm" variant="primary" icon={Send} loading={chat.busy && !draft} disabled={!draft} onClick={send}>
              {t('workbench.send')}
            </Button>
          </div>
        </div>
      </div>
    </>
  );
}
