import { useState } from 'react';
import { Sheet, Button, EmptyState, Banner, List } from '../kit';
import { Icon } from '../icons';
import { useSession, useObservable } from '../hooks';
import { href } from '../router';
import { formatBytes } from '../../core/models/memoryFit';
import { LOCAL_PROVIDER_ID } from '../../app/registry';

export function ModelPickerSheet({ selectedKey, onSelect, onClose }: { selectedKey: string | null; onSelect: (key: string) => void; onClose: () => void }) {
  const session = useSession();
  const reg = useObservable(session.registry);
  const lib = useObservable(session.library);

  const [refreshing, setRefreshing] = useState(false);

  const grouped = new Map<string, typeof reg.models>();
  // Local first
  const localModels = reg.models.filter(m => m.providerId === LOCAL_PROVIDER_ID);
  if (localModels.length > 0) grouped.set(LOCAL_PROVIDER_ID, localModels);
  // Then servers in order
  for (const server of reg.servers) {
    const models = reg.models.filter(m => m.providerId === server.id);
    if (models.length > 0) grouped.set(server.id, models);
  }

  return (
    <Sheet title="Choose a model" onClose={onClose} footer={
      <div className="faint small">On-device models run in this browser. Server models run on your server.</div>
    }>
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 8 }}>
        <Button small busy={refreshing || reg.refreshing} onClick={async () => {
          setRefreshing(true);
          try {
            await session.registry.refresh();
          } finally {
            setRefreshing(false);
          }
        }}>
          <Icon name="refresh" size={16} /> Refresh
        </Button>
      </div>

      {grouped.size === 0 && (
        <EmptyState icon="cpu" title="No models available">
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <a href={href({ name: 'models', tab: 'recommended' })} onClick={onClose}>Download a model</a>
            <a href={href({ name: 'servers' })} onClick={onClose}>Add a server</a>
          </div>
        </EmptyState>
      )}

      {Array.from(grouped.entries()).map(([providerId, models]) => (
        <div key={providerId} className="section" style={{ marginBottom: 12 }}>
          <div className="section-title">{session.registry.serverName(providerId)}</div>
          <List>
          {models.map(m => (
            <button
              key={m.key}
              type="button"
              className="list-row"
              onClick={() => {
                onSelect(m.key);
                onClose();
              }}
              style={{ width: '100%', textAlign: 'left' }}>
              <div className="main">
                <div className="title">{m.displayName}</div>
                <div className="sub">
                  {[
                    m.parameterSize ? `${m.parameterSize} parameters` : null,
                    m.quantization ?? null,
                    m.sizeBytes ? formatBytes(m.sizeBytes) : null,
                    m.supportsVision ? 'Vision' : null,
                    m.kind === 'local' && lib.loadedId === m.modelId ? 'Loaded' : null,
                  ].filter(Boolean).join(' · ')}
                </div>
              </div>
              {m.key === selectedKey && <Icon name="check" size={18} className="chev" />}
            </button>
          ))}
          </List>
        </div>
      ))}

      {Object.entries(reg.errors).map(([providerId, message]) => (
        <Banner key={providerId} kind="danger">{session.registry.serverName(providerId)}: {message}</Banner>
      ))}
    </Sheet>
  );
}
