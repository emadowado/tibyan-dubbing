import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { i18nReady } from './i18n'
import App from './App'
import { PwaUpdater } from './app/PwaUpdater'
import { ToastProvider } from './components/Toast'
import { ThemeProvider } from './theme/ThemeProvider'
import { PlayerProvider } from './player/PlayerProvider'
import './index.css'

void i18nReady.then(() => ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ThemeProvider>
      <ToastProvider>
        <PlayerProvider>
          <BrowserRouter>
            <App />
            <PwaUpdater />
          </BrowserRouter>
        </PlayerProvider>
      </ToastProvider>
    </ThemeProvider>
  </React.StrictMode>,
))
