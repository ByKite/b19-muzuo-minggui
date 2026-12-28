import React from 'react';
import ReactDOM from 'react-dom/client';
import { Toaster } from 'sonner';
import { App } from './App';
import './styles.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
    <Toaster
      position="bottom-right"
      offset={16}
      toastOptions={{
        style: {
          background: '#1F2A22',
          color: '#FFFDF7',
          border: '1px solid #354539',
          borderRadius: '10px',
          fontSize: '13px',
          fontFamily: 'var(--sans)',
        },
      }}
    />
  </React.StrictMode>,
);
