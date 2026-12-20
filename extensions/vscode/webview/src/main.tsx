import { createVsCodeHost } from './host/vscodeHost';
import { mountStoryMap } from './mount';

const rootEl = document.getElementById('root');
if (rootEl) {
  mountStoryMap(rootEl, createVsCodeHost());
}
