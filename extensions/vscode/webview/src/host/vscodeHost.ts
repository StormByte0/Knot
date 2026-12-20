import type { HostCommand, HostEvent } from '../protocol/messages';
import type { StoryMapHost } from './hostAdapter';

let cachedApi: ReturnType<typeof acquireVsCodeApi> | null = null;
let loggingHooked = false;

function getVsCodeApi() {
  if (!cachedApi) {
    cachedApi = acquireVsCodeApi();
  }
  return cachedApi;
}

function installLoggingBridge(send: (cmd: HostCommand) => void) {
  if (loggingHooked) return;
  loggingHooked = true;

  const formatArg = (a: unknown) => {
    if (a instanceof Error) return a.stack || a.message;
    if (typeof a === 'object' && a !== null) {
      try { return JSON.stringify(a); } catch { return String(a); }
    }
    return String(a);
  };

  const origError = console.error;
  console.error = (...args: unknown[]) => {
    origError.apply(console, args);
    try {
      send({ command: 'log', level: 'error', message: args.map(formatArg).join(' ') });
    } catch { /* best effort */ }
  };

  const origWarn = console.warn;
  console.warn = (...args: unknown[]) => {
    origWarn.apply(console, args);
    try {
      send({ command: 'log', level: 'warn', message: args.map(formatArg).join(' ') });
    } catch { /* best effort */ }
  };

  window.addEventListener('error', (event) => {
    try {
      send({
        command: 'log',
        level: 'error',
        message: `[Unhandled] ${event.message} at ${event.filename}:${event.lineno}:${event.colno}`,
      });
    } catch { /* best effort */ }
  });

  window.addEventListener('unhandledrejection', (event) => {
    try {
      send({
        command: 'log',
        level: 'error',
        message: `[Unhandled Rejection] ${String(event.reason)}`,
      });
    } catch { /* best effort */ }
  });
}

export function createVsCodeHost(): StoryMapHost {
  const api = getVsCodeApi();
  const send = (cmd: HostCommand) => api.postMessage(cmd);
  installLoggingBridge(send);

  return {
    send,
    subscribe(listener: (event: HostEvent) => void) {
      const handler = (ev: MessageEvent) => {
        const msg = ev.data as HostEvent | undefined;
        if (msg && typeof msg === 'object' && 'command' in msg) {
          listener(msg);
        }
      };
      window.addEventListener('message', handler);
      return () => window.removeEventListener('message', handler);
    },
    getLocal(key: string): string | null {
      try {
        const val = localStorage.getItem(key);
        if (val !== null) return val;
      } catch { /* ignore */ }
      try {
        const state = api.getState() as Record<string, string> | undefined;
        return state?.[key] ?? null;
      } catch {
        return null;
      }
    },
    setLocal(key: string, value: string): void {
      try {
        localStorage.setItem(key, value);
      } catch { /* ignore */ }
      try {
        const prev = (api.getState() as Record<string, string> | undefined) ?? {};
        api.setState({ ...prev, [key]: value });
      } catch { /* ignore */ }
    },
  };
}
