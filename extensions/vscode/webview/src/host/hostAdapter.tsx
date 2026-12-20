import { createContext, useContext } from 'react';
import type { HostCommand, HostEvent } from '../protocol/messages';

export interface StoryMapHost {
  /** Send a command to the host (VS Code extension, Tauri backend, or mock). */
  send(cmd: HostCommand): void;
  /** Subscribe to events pushed from the host. Returns an unsubscribe fn. */
  subscribe(listener: (event: HostEvent) => void): () => void;
  /** Read persisted UI preference JSON string. */
  getLocal(key: string): string | null;
  /** Write persisted UI preference JSON string. */
  setLocal(key: string, value: string): void;
}

export const HostContext = createContext<StoryMapHost | null>(null);

export function useHost(): StoryMapHost {
  const host = useContext(HostContext);
  if (!host) {
    throw new Error('useHost must be used inside HostContext.Provider');
  }
  return host;
}
