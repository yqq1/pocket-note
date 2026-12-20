import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { CapacitorUpdater } from '@capgo/capacitor-updater';
import './styles/tokens.css';
import './styles/app.css';
import './styles/motion.css';
import './styles/lucian.css';
import { App } from './App';
import { isNativeApp } from './lib/platform';

// Confirm native OTA bundle loaded cleanly so Capgo updater does not roll back
if (isNativeApp()) {
  void CapacitorUpdater.notifyAppReady().catch(() => undefined);
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
