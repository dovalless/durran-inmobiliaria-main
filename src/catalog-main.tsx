import React from 'react';
import ReactDOM from 'react-dom/client';
import CatalogApp from './CatalogApp';
import { AppErrorBoundary } from './components/AppErrorBoundary';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AppErrorBoundary>
      <CatalogApp />
    </AppErrorBoundary>
  </React.StrictMode>,
);
