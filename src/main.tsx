import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import MainRouter from './MainRouter.tsx';
import {AppErrorBoundary} from './components/AppErrorBoundary';
import './index.css';

// ── Preseed: calienta Supabase desde el arranque ─────────────────────────
// Disparamos el calentamiento del servidor (cold start de la DB) tan pronto
// como el bundle carga, en paralelo al primer render, para que ningún fetch
// posterior a /api/* espere la latencia inicial de Supabase (~2-6s).
// Fire-and-forget: nunca bloquea ni afecta el render.
fetch('/api/preseed').catch(() => { /* no crítico: solo calienta */ });

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppErrorBoundary>
      <MainRouter />
    </AppErrorBoundary>
  </StrictMode>,
);
