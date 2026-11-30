import { useEffect } from 'react';
import { NavLink, Route, Routes, useLocation } from 'react-router-dom';
import Kiosk from './pages/Kiosk';
import Ticket from './pages/Ticket';
import WaitingRoom from './pages/WaitingRoom';
import Teller from './pages/Teller';
import Dashboard from './pages/Dashboard';

function Dock() {
  return (
    <nav className="dock" aria-label="Stations">
      <NavLink to="/" end className={({ isActive }) => (isActive ? 'on' : undefined)}>
        Kiosk
      </NavLink>
      <NavLink to="/waiting" className={({ isActive }) => (isActive ? 'on' : undefined)}>
        Waiting
      </NavLink>
      <NavLink to="/teller" className={({ isActive }) => (isActive ? 'on' : undefined)}>
        Teller
      </NavLink>
      <NavLink to="/dashboard" className={({ isActive }) => (isActive ? 'on' : undefined)}>
        Dashboard
      </NavLink>
    </nav>
  );
}

function isCustomerPath(pathname) {
  return pathname === '/' || pathname === '/kiosk' || pathname.startsWith('/ticket/');
}

export default function App() {
  const location = useLocation();
  const television = location.pathname.startsWith('/waiting');
  const customerOnly = isCustomerPath(location.pathname);

  useEffect(() => {
    document.body.dataset.screen = television ? 'tv' : 'app';
    document.body.dataset.dock = customerOnly ? 'hidden' : 'staff';
  }, [television, customerOnly]);

  return (
    <>
      <Routes>
        <Route path="/" element={<Kiosk />} />
        <Route path="/kiosk" element={<Kiosk />} />
        <Route path="/ticket/:id" element={<Ticket />} />
        <Route path="/waiting" element={<WaitingRoom />} />
        <Route path="/teller" element={<Teller />} />
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="*" element={<Kiosk />} />
      </Routes>
      {!customerOnly && <Dock />}
    </>
  );
}