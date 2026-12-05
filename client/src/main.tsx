import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { HostApp } from './pages/HostApp';
import { PlayerApp } from './pages/PlayerApp';
import { ScreenApp } from './pages/ScreenApp';
import './styles.css';

const path = window.location.pathname.replace(/\/+$/, '');
const App = path === '/host' ? HostApp : path === '/screen' ? ScreenApp : PlayerApp;
document.body.dataset.page = path === '/host' ? 'host' : path === '/screen' ? 'screen' : 'player';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
