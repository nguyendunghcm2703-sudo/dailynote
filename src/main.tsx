import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles.css';

declare const __BUILD_ID__: string;

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode><App /></React.StrictMode>
);

if ('serviceWorker' in navigator) {
  let hasController = Boolean(navigator.serviceWorker.controller);
  let refreshing = false;

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hasController) {
      hasController = true;
      return;
    }
    if (!refreshing) {
      refreshing = true;
      window.location.reload();
    }
  });

  window.addEventListener('load', async () => {
    try {
      const registration = await navigator.serviceWorker.register(`/sw.js?build=${__BUILD_ID__}`);
      const announceUpdate = () => {
        if (registration.waiting && navigator.serviceWorker.controller) {
          window.dispatchEvent(new Event('dailynote:update-ready'));
        }
      };
      announceUpdate();
      registration.addEventListener('updatefound', () => {
        const installing = registration.installing;
        if (!installing) return;
        installing.addEventListener('statechange', () => {
          if (installing.state === 'installed') announceUpdate();
        });
      });
      window.addEventListener('focus', () => void registration.update());
      window.setInterval(() => void registration.update(), 60 * 60 * 1000);
    } catch {
      // Keep the app usable if service-worker registration is unavailable.
    }
  });
}