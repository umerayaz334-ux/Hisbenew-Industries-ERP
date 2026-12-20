import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import CustomerLabels from './pages/CustomerLabels.jsx'
import { DialogProvider } from './components/DialogProvider.jsx'
import './pages/MobileApp.css'

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .getRegistrations()
      .then((registrations) =>
        Promise.all(registrations.map((registration) => registration.unregister()))
      )
      .catch(() => undefined);

    if ("caches" in window) {
      caches
        .keys()
        .then((keys) => Promise.all(keys.map((key) => caches.delete(key))))
        .catch(() => undefined);
    }
  });
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <DialogProvider>
      {/^\/labels\/?$/.test(window.location.pathname) ? <CustomerLabels /> : <App />}
    </DialogProvider>
  </StrictMode>,
)

