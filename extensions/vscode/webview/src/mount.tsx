import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import type { StoryMapHost } from './host/hostAdapter';
import AppShell from './components/AppShell';
import './styles/tokens.css';
import './styles/layout.css';
import './styles/canvas.css';
import './styles/inspector.css';
import './styles/overlays.css';

/**
 * Host-agnostic entry point for embedding the Knot Story Map in either the
 * VS Code webview or the standalone Tauri desktop IDE.
 */
export function mountStoryMap(container: HTMLElement, host: StoryMapHost): () => void {
  const root = createRoot(container);
  root.render(
    <StrictMode>
      <AppShell host={host} />
    </StrictMode>,
  );
  return () => root.unmount();
}
