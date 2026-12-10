import { createRoot } from 'react-dom/client'
import './index.css'
import './styles/heritage.css'
import App from './App.jsx'
import { lockAppZoom } from './utils/appContext'
import { needsLogin } from './components/shared/SplashPage'

lockAppZoom()

// The app opens on /login. A customer who is already signed in goes to the home page before
// anything is drawn: redirecting from inside React painted the login screen first and then
// home (QA, 10 Dec 2026). Only on this first load, and only for the customer login page.
// The other way round too: a signed-out app user opening on "/" starts on login, not home.
try {
  const { pathname, search, hash } = window.location
  if (pathname === '/login' && localStorage.getItem('customer_token')) {
    window.history.replaceState(window.history.state, '', `/${search}${hash}`)
  } else if (pathname === '/' && needsLogin()) {
    window.history.replaceState(window.history.state, '', `/login${search}${hash}`)
  }
} catch {
  /* storage blocked: React's own redirect on the login page still applies */
}

createRoot(document.getElementById('root')).render(
  <App />
)

// Register Service Worker for Notifications
// Service worker removed
