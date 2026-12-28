import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { BASE } from './lib/base';
import { registerSW } from 'virtual:pwa-register';
import './index.css';
import { App } from './App';

// Service worker : garde la coque de l'appli pour qu'elle s'ouvre sans réseau, et se met à jour toute seule.
registerSW({ immediate: true });

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter basename={BASE}>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
