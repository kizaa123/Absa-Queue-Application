import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { BackArrow, Brand, Notice, PhoneInput, Waiting } from '../components';
import { isCompleteSaMobile } from '../phoneInput';
import { ServiceIcon } from '../serviceIcons';
import { useLive } from '../useLive';

export default function Kiosk() {
  const navigate = useNavigate();
  const { state, problem } = useLive(null);
  const [step, setStep] = useState('home');
  const [serviceId, setServiceId] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [lookupPhone, setLookupPhone] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [staffOpen, setStaffOpen] = useState(false);

  useEffect(() => {
    document.title = 'Join the queue · Absa';
  }, []);

  useEffect(() => {
    if (!staffOpen) return;
    function close(event) {
      if (event.target.closest?.('.kiosk-staff-wrap')) return;
      setStaffOpen(false);
    }
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, [staffOpen]);

  if (!state && step === 'home') return <Waiting problem={problem} />;

  const service = state?.services?.find((item) => item.id === serviceId);

  async function join(event) {
    event.preventDefault();
    if (!isCompleteSaMobile(phone)) {
      setError('Enter a full 10-digit mobile number, for example 024 123 4567.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const result = await api('/api/check-in', {
        method: 'POST',
        body: { name, phone, serviceId },
      });
      navigate(`/ticket/${result.ticket.id}`, {
        state: { justJoined: !result.alreadyActive, alreadyActive: result.alreadyActive, sms: result.sms },
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function findTicket(event) {
    event.preventDefault();
    if (!isCompleteSaMobile(lookupPhone)) {
      setError('Enter a full 10-digit mobile number, for example 024 123 4567.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const result = await api(`/api/lookup?phone=${encodeURIComponent(lookupPhone)}`);
      if (!result.tickets?.length) {
        setError('No active ticket for that mobile number.');
        return;
      }
      navigate(`/ticket/${result.tickets[0].id}`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="page narrow">
      <header className="topbar kiosk-top">
        <Brand />
        <div className="kiosk-staff-wrap">
          <button
            type="button"
            className="btn btn-ghost kiosk-staff-btn"
            aria-expanded={staffOpen}
            aria-haspopup="menu"
            onClick={(event) => {
              event.stopPropagation();
              setStaffOpen((open) => !open);
            }}
          >
            Staff
          </button>
          {staffOpen && (
            <nav className="kiosk-staff-menu" aria-label="Staff stations">
              <Link to="/teller" onClick={() => setStaffOpen(false)}>
                Teller
              </Link>
              <Link to="/waiting" onClick={() => setStaffOpen(false)}>
                Waiting room
              </Link>
              <Link to="/dashboard" onClick={() => setStaffOpen(false)}>
                Dashboard
              </Link>
            </nav>
          )}
        </div>
      </header>

      {step === 'home' && (
        <section className="hero hero-kiosk">
          <h1>Absa Virtual Queue Kiosk</h1>
          <p className="lead">Take a ticket and sit down.</p>
          <div className="kiosk-home-actions">
            <button className="btn btn-primary btn-xl" type="button" onClick={() => { setError(''); setStep('service'); }}>
              Join the queue
            </button>
            <p className="kiosk-home-or">or</p>
            <button
              className="btn btn-ghost btn-xl kiosk-home-secondary"
              type="button"
              onClick={() => { setError(''); setStep('find'); }}
            >
              I already have a ticket
            </button>
          </div>
        </section>
      )}

      {step === 'service' && (
        <section>
          <BackArrow onClick={() => setStep('home')} />
          <h1>What do you need help with?</h1>
          <div className="service-grid">
            {(state?.services || []).map((item) => (
              <button
                key={item.id}
                type="button"
                className="service-card"
                onClick={() => {
                  setServiceId(item.id);
                  setError('');
                  setStep('details');
                }}
              >
                <ServiceIcon serviceId={item.id} />
                <div className="service-card-body">
                  <strong className="service-card-title">{item.name}</strong>
                  <p className="service-card-desc">{item.description}</p>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {step === 'details' && service && (
        <section>
          <BackArrow onClick={() => setStep('service')} />
          <header className="kiosk-step-head">
            <h1 className="kiosk-page-title">Absa Virtual Queue Kiosk</h1>
            <p className="kiosk-service-label">
              <ServiceIcon serviceId={service.id} className="service-icon service-icon-sm" />
              {service.name}
            </p>
          </header>
          <form className="stack kiosk-form kiosk-form-spaced" onSubmit={join}>
            <label>
              Full name
              <input value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" autoCapitalize="words" required />
            </label>
            <label>
              Mobile number
              <PhoneInput value={phone} onChange={setPhone} required />
            </label>
            <Notice tone="warn">{error}</Notice>
            <button className="btn btn-primary btn-xl" type="submit" disabled={busy}>
              {busy ? 'Sending your ticket…' : 'Get my ticket'}
            </button>
            <button
              className="btn btn-ghost"
              type="button"
              onClick={() => {
                setName('Thabo Nkosi');
                setPhone('024 555 0101');
              }}
            >
              Use a sample customer
            </button>
          </form>
        </section>
      )}

      {step === 'find' && (
        <section>
          <BackArrow onClick={() => setStep('home')} />
          <h1>Find your ticket</h1>
          <p className="lead kiosk-find-lead">Enter the mobile number you used at check-in.</p>
          <form className="stack kiosk-form-spaced" onSubmit={findTicket}>
            <label>
              Mobile number
              <PhoneInput value={lookupPhone} onChange={setLookupPhone} required />
            </label>
            <Notice tone="warn">{error}</Notice>
            <button className="btn btn-primary btn-xl" type="submit" disabled={busy}>
              {busy ? 'Looking…' : 'Show my ticket'}
            </button>
          </form>
        </section>
      )}
    </main>
  );
}
