import React from 'react';
import ReactDOM from 'react-dom/client';
import { Toaster } from 'sonner';
import { App } from './App';
import './styles.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
    <Toaster
      position="top-center"
      offset={52}
      toastOptions={{
        style: {
          background: '#1B1E1C',
          color: '#FFFFFF',
          border: '1px solid #323834',
          borderRadius: '4px',
          fontSize: '13px',
          fontFamily: 'var(--font-sans)',
        },
      }}
    />
  </React.StrictMode>,
);
