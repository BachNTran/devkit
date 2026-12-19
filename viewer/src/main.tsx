import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@xyflow/react/dist/base.css';
import './styles.css';
import { App } from './App';
import { snapshotState, type HotState } from './store';

let started = false;
function start(data: unknown) {
  if (started) return;
  started = true;
  const hot = (data && typeof data === 'object' ? data : {}) as HotState;
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App hot={hot} />
    </StrictMode>,
  );
}

// Survive a host-driven reload: hand the host a plain-JSON snapshot on request.
try {
  window.claude?.hot?.snapshot?.(() => JSON.parse(JSON.stringify(snapshotState())));
} catch {
  /* host without hot-reload support */
}

const hot = window.claude?.hot;
if (hot?.ready) hot.ready(start);
else start(hot?.data ?? {});
