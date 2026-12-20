import type { HostCommand, HostEvent } from '../protocol/messages';
import type { StoryMapHost } from './hostAdapter';

export interface MockHostController {
  host: StoryMapHost;
  sent: HostCommand[];
  emit(event: HostEvent): void;
  clear(): void;
}

export function createMockHost(): MockHostController {
  const sent: HostCommand[] = [];
  const listeners = new Set<(event: HostEvent) => void>();
  const storage = new Map<string, string>();

  const host: StoryMapHost = {
    send(cmd) {
      sent.push(cmd);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getLocal(key) {
      return storage.get(key) ?? null;
    },
    setLocal(key, value) {
      storage.set(key, value);
    },
  };

  return {
    host,
    sent,
    emit(event) {
      for (const l of listeners) l(event);
    },
    clear() {
      sent.length = 0;
    },
  };
}
