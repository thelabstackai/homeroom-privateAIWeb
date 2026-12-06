import { useState } from 'react';
import { useSession } from '../hooks';
import { Button, Sheet, Field, Segmented, Banner, useFeedback } from '../kit';
import type { ServerRecord } from '../../app/records';
import type { ServerInput } from '../../app/registry';

export function ServerEditorSheet({ server, onClose }: { server: ServerRecord | null; onClose: () => void }) {
  const session = useSession();
  const { confirm, toast } = useFeedback();
  const [name, setName] = useState(server?.name ?? '');
  const [baseURL, setBaseURL] = useState(server?.baseURL ?? '');
  const [kind, setKind] = useState<'ollama' | 'openai'>(server?.kind ?? 'ollama');
  const [auth, setAuth] = useState<ServerRecord['auth']>(server?.auth ?? 'none');
  const enabled = server?.enabled ?? true;
  const [secrets, setSecrets] = useState<{ bearerToken?: string; cfAccessClientId?: string; cfAccessClientSecret?: string }>(
    server?.secrets ?? { bearerToken: '', cfAccessClientId: '', cfAccessClientSecret: '' }
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);

  const input: ServerInput = { name, baseURL, kind, auth, enabled, secrets };

  const handleTest = async () => {
    setBusy(true); setError(null); setResult(null);
    try {
      const n = await session.registry.test(input);
      setResult(`Connected. ${n} models found.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally { setBusy(false); }
  };

  const handleSave = async () => {
    setBusy(true); setError(null); setResult(null);
    try {
      await session.registry.saveServer(input, server?.id);
      toast('Server saved');
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally { setBusy(false); }
  };

  const handleDelete = async () => {
    if (!server) return;
    if (!(await confirm({ title: 'Delete server?', message: `${server.name} and its saved credentials are removed from this browser.`, destructive: true, confirmLabel: 'Delete' }))) return;
    try {
      await session.registry.deleteServer(server.id);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <Sheet title={server ? 'Edit server' : 'Add server'} onClose={onClose}
      footer={
        <>
          {server && <Button variant="danger" onClick={() => void handleDelete()}>Delete</Button>}
          <Button onClick={() => void handleTest()} busy={busy}>Test connection</Button>
          <Button variant="primary" onClick={() => void handleSave()} busy={busy}>Save</Button>
        </>
      }>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); void handleSave(); }}>
        <button type="submit" hidden />
        {error && <Banner kind="danger" onDismiss={() => setError(null)}>{error}</Banner>}
        {result && <Banner kind="ok" onDismiss={() => setResult(null)}>{result}</Banner>}

        <Field label="Name">{(id) => (
          <input id={id} className="input" placeholder="Home server" value={name} onChange={(e) => setName(e.target.value)} />
        )}</Field>

        <Segmented label="Type" value={kind} options={[{value:'ollama',label:'Ollama'},{value:'openai',label:'vLLM / OpenAI'}]} onChange={setKind} />

        <Field label="Address" hint="Use https://. Plain http:// works only for localhost.">{(id) => (
          <input id={id} className="input" type="url" inputMode="url" autoCapitalize="off" spellCheck={false} placeholder={kind==='ollama'?'https://ollama.example.com':'https://vllm.example.com'} value={baseURL} onChange={(e)=>setBaseURL(e.target.value)} />
        )}</Field>

        <Segmented label="Authentication" value={auth} options={[{value:'none',label:'None'},{value:'bearer',label:'API key'},{value:'cloudflareAccess',label:'Cloudflare Access'}]} onChange={setAuth} />
        <div className="field-hint">Credentials are stored encrypted in this browser and sent only to this server.</div>

        {auth === 'bearer' && (
          <Field label="API key / bearer token">{(id) => (
            <input id={id} className="input" type="password" autoComplete="off" placeholder="••••••••" value={secrets.bearerToken ?? ''} onChange={(e)=>setSecrets({...secrets, bearerToken: e.target.value})} />
          )}</Field>
        )}

        {auth === 'cloudflareAccess' && (
          <>
            <Field label="Client ID">{(id) => (
              <input id={id} className="input" type="text" placeholder="CF_CLIENT_ID" value={secrets.cfAccessClientId ?? ''} onChange={(e)=>setSecrets({...secrets, cfAccessClientId: e.target.value})} />
            )}</Field>
            <Field label="Client secret">{(id) => (
              <input id={id} className="input" type="password" autoComplete="off" placeholder="••••••••" value={secrets.cfAccessClientSecret ?? ''} onChange={(e)=>setSecrets({...secrets, cfAccessClientSecret: e.target.value})} />
            )}</Field>
          </>
        )}
      </form>
    </Sheet>
  );
}
