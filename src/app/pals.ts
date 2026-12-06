// Pals: reusable personas (name, emoji, system prompt, preferred model).

import { Observable, newId } from './observable';
import { T, type Pal } from './records';
import type { EncryptedStore } from '../core/db';

export interface PalInput {
  name: string;
  emoji: string;
  systemPrompt: string;
  defaultModelKey: string | null;
}

export class PalsStore extends Observable<{ pals: Pal[] }> {
  constructor(private store: EncryptedStore) {
    super({ pals: [] });
  }

  async reload(): Promise<void> {
    const pals = (await this.store.list<Pal>(T.pal)).sort((a, b) => a.createdAt - b.createdAt);
    this.set({ pals });
  }

  find(id: string): Pal | undefined {
    return this.state.pals.find((p) => p.id === id);
  }

  async save(input: PalInput, id?: string): Promise<Pal> {
    const name = input.name.trim().slice(0, 60);
    if (!name) throw new Error('Give your pal a name.');
    if (!input.systemPrompt.trim()) throw new Error('Describe how your pal should behave.');
    const existing = id ? this.find(id) : undefined;
    const pal: Pal = {
      id: existing?.id ?? newId(),
      name,
      emoji: [...input.emoji.trim()].slice(0, 2).join('') || '🤖',
      systemPrompt: input.systemPrompt.trim().slice(0, 8000),
      defaultModelKey: input.defaultModelKey,
      createdAt: existing?.createdAt ?? Date.now(),
    };
    await this.store.put(T.pal, pal, { sort: pal.createdAt });
    await this.reload();
    return pal;
  }

  async delete(id: string): Promise<void> {
    await this.store.delete([id]);
    await this.reload();
  }
}
