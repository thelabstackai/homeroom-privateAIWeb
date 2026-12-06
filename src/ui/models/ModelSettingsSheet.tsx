import { useEffect, useState } from 'react';
import { useObservable, useSession } from '../hooks';
import { Sheet, VerdictBadge, Banner, Button, Segmented, Field, useFeedback } from '../kit';
import { DEFAULT_MODEL_SETTINGS, type LocalModelRecord, type LocalModelSettings } from '../../core/models/localModel';

export function ModelSettingsSheet({ modelId, onClose }: { modelId: string; onClose: () => void }) {
  const session = useSession();
  const lib = useObservable(session.library);
  const record = lib.models.find((m) => m.id === modelId);
  // The model was deleted while the sheet was open.
  useEffect(() => { if (!record) onClose(); }, [record, onClose]);
  return record ? <SettingsForm record={record} loaded={lib.loadedId === modelId} onClose={onClose} /> : null;
}

function SettingsForm({ record, loaded, onClose }: { record: LocalModelRecord; loaded: boolean; onClose: () => void }) {
  const session = useSession();
  const { toast } = useFeedback();
  const modelId = record.id;
  const [s, setS] = useState<LocalModelSettings>(() => ({ ...record.settings }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = <K extends keyof LocalModelSettings>(key: K, val: LocalModelSettings[K]) => setS(prev => ({ ...prev, [key]: val }));

  const verdict = session.library.estimate(record, s.contextLength);

  return (
    <Sheet title={`${record.name} settings`} onClose={onClose}
      footer={
        <>
          <Button onClick={() => setS({ ...DEFAULT_MODEL_SETTINGS, contextLength: Math.min(record.trainedContext ?? 4096, 4096) })}>Reset to defaults</Button>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" busy={busy} onClick={async () => {
            setBusy(true); setError(null);
            try {
              await session.library.saveSettings(modelId, s);
              toast('Settings saved');
              onClose();
            } catch (e) {
              setError(e instanceof Error ? e.message : String(e));
            } finally { setBusy(false); }
          }}>Save</Button>
        </>
      }>
      <div className="stack">
        {loaded && <Banner kind="info">Saving unloads the model; it reloads with the new settings on your next message.</Banner>}
        {error && <Banner kind="danger">{error}</Banner>}

        <Field label="Context length" hint={`${512} … ${record.trainedContext ?? 32768}`}>
          {(id) => (
            <input id={id} type="number" className="input" min={512} max={record.trainedContext ?? 32768} step={512} value={s.contextLength}
              onChange={(e) => update('contextLength', Number(e.target.value))} />
          )}
        </Field>
        <div className="row" style={{ gap: 8 }}><VerdictBadge verdict={verdict.verdict} /><span className="faint">{verdict.explanation}</span></div>

        <Field label="Max response tokens" hint="16 … 32768">
          {(id) => (
            <input id={id} type="number" className="input" min={16} max={32768} value={s.maxTokens}
              onChange={(e) => update('maxTokens', Number(e.target.value))} />
          )}
        </Field>

        <Field label="Temperature" hint="0 … 2">
          {(id) => (
            <input id={id} type="number" className="input" min={0} max={2} step={0.05} value={s.temperature}
              onChange={(e) => update('temperature', Number(e.target.value))} />
          )}
        </Field>

        <Field label="Top P" hint="0 … 1">
          {(id) => (
            <input id={id} type="number" className="input" min={0} max={1} step={0.01} value={s.topP}
              onChange={(e) => update('topP', Number(e.target.value))} />
          )}
        </Field>

        <Field label="Top K" hint="0 … 200">
          {(id) => (
            <input id={id} type="number" className="input" min={0} max={200} value={s.topK}
              onChange={(e) => update('topK', Number(e.target.value))} />
          )}
        </Field>

        <Field label="Min P" hint="0 … 1">
          {(id) => (
            <input id={id} type="number" className="input" min={0} max={1} step={0.01} value={s.minP}
              onChange={(e) => update('minP', Number(e.target.value))} />
          )}
        </Field>

        <Field label="Repeat penalty" hint="0.5 … 2">
          {(id) => (
            <input id={id} type="number" className="input" min={0.5} max={2} step={0.05} value={s.repeatPenalty}
              onChange={(e) => update('repeatPenalty', Number(e.target.value))} />
          )}
        </Field>

        <Field label="GPU acceleration">
          {() => (
            <Segmented<'' | 'cpu'> value={s.gpuLayers === null ? '' : 'cpu'}
              options={[{ value: '', label: 'Automatic' }, { value: 'cpu', label: 'CPU only' }]}
              onChange={(v) => update('gpuLayers', v === '' ? null : 0)}
              label="GPU acceleration" />
          )}
        </Field>

        <Field label="CPU threads">
          {(id) => (
            <select id={id} className="select" value={s.threads ?? ''} onChange={(e) => update('threads', e.target.value ? Number(e.target.value) : null)}>
              <option value="">Automatic</option>
              {Array.from({ length: 16 }, (_, i) => i + 1).map(n => (
                <option key={n} value={n}>{n}</option>
              ))}
            </select>
          )}
        </Field>

        <Field label="System prompt">
          {(id) => (
            <textarea id={id} className="textarea" rows={3} value={s.systemPrompt ?? ''}
              onChange={(e) => update('systemPrompt', e.target.value || null)} />
          )}
        </Field>

        <details>
          <summary>Advanced: chat template</summary>
          <Field label="Chat template override" hint="Jinja template. Leave empty to use the one in the model file.">
            {(fid) => (
              <textarea id={fid} className="textarea" rows={4} value={s.chatTemplateOverride ?? ''}
                onChange={(e) => update('chatTemplateOverride', e.target.value || null)} />
            )}
          </Field>
        </details>
      </div>
    </Sheet>
  );
}
