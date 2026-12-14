import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.tsx';
import './index.css';
import { ThemeProvider } from './theme/ThemeProvider';
import { ToastProvider } from './components/ui/ToastProvider';
import { AuthProvider } from './contexts/AuthContext';
import { SettingsSync } from './components/ui/SettingsSync';
import { InstallPrompt, registerServiceWorker } from './pwa';

registerServiceWorker();

document.addEventListener(
  'submit',
  (event) => {
    const form = event.target;
    if (form instanceof HTMLFormElement) {
      form.classList.add('form-submitted');
    }
  },
  true,
);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ThemeProvider>
      <ToastProvider>
        <BrowserRouter>
          <AuthProvider>
            <App />
            <SettingsSync />
            <InstallPrompt />
          </AuthProvider>
        </BrowserRouter>
      </ToastProvider>
    </ThemeProvider>
  </React.StrictMode>,
);
