import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { NAME_KEY, PIN_KEY } from '../staffAuth';
import { Brand, Elapsed, Notice, Waiting } from '../components';
import { formatPhone, smsOutcome, tellerPhone } from '../format';
import { announceNow, primeSpeech } from '../sound';
import { useAutoClear } from '../useAutoClear';
import { useLive } from '../useLive';

const COUNTER_KEY = 'absa.counter';

function profileInitials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[parts.length - 1][0] || ''}`.toUpperCase();
}

export default function Teller() {
  const navigate = useNavigate();
  const location = useLocation();
  const [pin, setPin] = useState(sessionStorage.getItem(PIN_KEY) || '');
  const [tellerName, setTellerName] = useState(sessionStorage.getItem(NAME_KEY) || '');
  const [nameDraft, setNameDraft] = useState('');
  const [pinDraft, setPinDraft] = useState('');
  const [counterDraft, setCounterDraft] = useState(sessionStorage.getItem(COUNTER_KEY) || '1');
  const [loginError, setLoginError] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);
  const { state, authError, problem } = useLive(pin || null);
  const [counterId, setCounterId] = useState(sessionStorage.getItem(COUNTER_KEY) || '1');
  const [serviceId, setServiceId] = useState(sessionStorage.getItem('absa.service') || 'cash');
  const [laneFilter, setLaneFilter] = useState('all');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [heldTicket, setHeldTicket] = useState(null);

  useEffect(() => {
    document.title = 'Teller · Absa';
    const onPrime = () => {
      primeSpeech();
    };
    window.addEventListener('pointerdown', onPrime, { once: true, passive: true });
    window.addEventListener('touchstart', onPrime, { once: true, passive: true });
    return () => {
      window.removeEventListener('pointerdown', onPrime);
      window.removeEventListener('touchstart', onPrime);
    };
  }, []);

  useAutoClear(notice, setNotice);
  useAutoClear(error, setError);
  useAutoClear(loginError, setLoginError);

  useEffect(() => {
    const c = state?.counters?.find((item) => item.id === counterId) || state?.counters?.[0];
    if (c?.ticket) setHeldTicket(null);
  }, [state?.counters, counterId]);

  useEffect(() => {
    if (!authError) return;
    sessionStorage.removeItem(PIN_KEY);
    sessionStorage.removeItem(NAME_KEY);
    setPin('');
    setTellerName('');
    setLoginError(authError);
  }, [authError]);

  const counterPreview = state?.counters?.find((item) => item.id === counterId) || state?.counters?.[0];
  const laneNamePreview = state?.services?.find(
    (service) => service.id === (counterPreview?.serviceId || serviceId),
  )?.name;

  const profileLine = useMemo(() => {
    if (!counterPreview) return 'Connecting…';
    if (counterPreview.tellerName === tellerName && counterPreview.serviceId) {
      return `${counterPreview.label} · ${laneNamePreview || 'Open'}`;
    }
    if (counterPreview.tellerName && counterPreview.tellerName !== tellerName) {
      return `${counterPreview.label} · staffed by ${counterPreview.tellerName}`;
    }
    return 'Counter not open yet';
  }, [counterPreview, tellerName, laneNamePreview]);

  useEffect(() => {
    if (!pin || !tellerName || !counterPreview) return;
    if (counterPreview.tellerName === tellerName && counterPreview.serviceId === serviceId) return;

    let cancelled = false;
    (async () => {
      try {
        await api('/api/teller/open', {
          method: 'POST',
          pin,
          body: { counterId: counterPreview.id, tellerName, serviceId },
        });
        if (!cancelled) {
          sessionStorage.setItem(COUNTER_KEY, counterPreview.id);
          sessionStorage.setItem('absa.service', serviceId);
        }
      } catch (err) {
        if (!cancelled) setError(err.message);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [pin, tellerName, counterId, serviceId, counterPreview?.id, counterPreview?.tellerName, counterPreview?.serviceId]);

  const waitingRows = useMemo(() => {
    if (!state?.services) return [];
    if (laneFilter === 'all') {
      const rows = [];
      for (const service of state.services) {
        const laneQueue = state.queues[service.id] || [];
        laneQueue.forEach((ticket, index) => {
          rows.push({ ticket, serviceName: service.name, position: index + 1 });
        });
      }
      rows.sort((a, b) => (a.ticket.joinedAt || 0) - (b.ticket.joinedAt || 0));
      return rows;
    }
    const service = state.services.find((item) => item.id === laneFilter);
    const laneQueue = state.queues[laneFilter] || [];
    return laneQueue.map((ticket, index) => ({
      ticket,
      serviceName: service?.name || ticket.serviceName,
      position: index + 1,
    }));
  }, [state, laneFilter]);

  function pickLane(id) {
    setLaneFilter(id);
    if (id !== 'all') {
      setServiceId(id);
      sessionStorage.setItem('absa.service', id);
    }
  }

  async function signIn(event) {
    event.preventDefault();
    const name = nameDraft.trim();
    const attempt = pinDraft.trim();
    const counter = counterDraft.trim();
    if (!name || !attempt || !counter) return;

    setLoginBusy(true);
    setLoginError('');
    try {
      await api('/api/state', { pin: attempt });
      sessionStorage.setItem(PIN_KEY, attempt);
      sessionStorage.setItem(NAME_KEY, name);
      sessionStorage.setItem(COUNTER_KEY, counter);
      setTellerName(name);
      setCounterId(counter);
      setPin(attempt);
      setPinDraft('');
      const returnTo = location.state?.returnTo;
      if (returnTo && typeof returnTo === 'string' && returnTo !== '/teller') {
        navigate(returnTo, { replace: true, state: null });
      }
    } catch (err) {
      setLoginError(err.status === 401 ? 'Incorrect teller PIN.' : err.message);
    } finally {
      setLoginBusy(false);
    }
  }

  function signOut() {
    sessionStorage.removeItem(PIN_KEY);
    sessionStorage.removeItem(NAME_KEY);
    setPin('');
    setTellerName('');
  }

  const loginCounters = state?.counters || [];

  if (!pin || !tellerName) {
    return (
      <main className="page narrow">
        <Brand />
        <h1>Teller sign-in</h1>
        <p className="lead">Enter your name, teller PIN, and counter. The default demo PIN is 2468.</p>
        <form className="stack" onSubmit={signIn}>
          <label>
            Your name
            <input
              value={nameDraft}
              onChange={(event) => setNameDraft(event.target.value)}
              autoComplete="name"
              autoCapitalize="words"
              autoFocus
              required
            />
          </label>
          <label>
            Teller PIN
            <input
              value={pinDraft}
              onChange={(event) => setPinDraft(event.target.value)}
              inputMode="numeric"
              type="password"
              required
            />
          </label>
          <label>
            Counter
            <select
              value={counterDraft}
              onChange={(event) => setCounterDraft(event.target.value)}
              required
              disabled={loginCounters.length === 0}
            >
              {loginCounters.length === 0 && <option value="">Loading counters…</option>}
              {loginCounters.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}{item.tellerName ? ` · ${item.tellerName}` : ''}
                </option>
              ))}
            </select>
          </label>
          <Notice tone="warn">{loginError || (loginCounters.length === 0 ? problem : '')}</Notice>
          <button className="btn btn-primary btn-xl" type="submit" disabled={loginBusy || loginCounters.length === 0}>
            {loginBusy ? 'Signing in…' : 'Open counter desk'}
          </button>
        </form>
      </main>
    );
  }

  if (!state?.counters) return <Waiting problem={problem} />;

  const counter = state.counters.find((item) => item.id === counterId) || state.counters[0];
  const activeServiceId = laneFilter === 'all' ? serviceId : laneFilter;
  const queue = state.queues[counter.serviceId || activeServiceId] || [];
  const current =
    counter.ticket ||
    state.serving?.find((t) => t.counterId === counter.id) ||
    (heldTicket?.counterId === counter.id ? heldTicket : null);
  const callNextReady = laneFilter !== 'all' && Boolean(counter.serviceId);

  async function run(path, body, fallback) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await api(path, { method: 'POST', pin, body });
      setNotice(result.sms ? smsOutcome(result.sms) : fallback);
      if (path.includes('/complete') || path.includes('/move-back')) {
        setHeldTicket(null);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function callCustomer(ticket) {
    if (current) {
      setError('Complete the customer at your counter first.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const lane = ticket.serviceId;
      if (lane && counter.serviceId !== lane) {
        setServiceId(lane);
        sessionStorage.setItem('absa.service', lane);
        await api('/api/teller/open', {
          method: 'POST',
          pin,
          body: { counterId: counter.id, tellerName, serviceId: lane },
        });
      }
      if (!announceNow(ticket.id, counter.label)) {
        setError('Turn up volume and allow sound in the browser. The call could not be spoken.');
      }
      const result = await api('/api/teller/call', {
        method: 'POST',
        pin,
        body: { counterId: counter.id, ticketId: ticket.id },
      });
      if (result.ticket) setHeldTicket({ ...result.ticket, counterId: counter.id });
      const smsNote = result.sms ? smsOutcome(result.sms) : '';
      setNotice(smsNote || `${ticket.id} called to ${counter.label}.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const canCallFromTable = !current;

  async function callPrevious() {
    if (!current) return;
    const awayId = current.id;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await api('/api/teller/move-back', {
        method: 'POST',
        pin,
        body: { counterId: counter.id },
      });
      setHeldTicket(null);
      try {
        const result = await api('/api/teller/call-next', {
          method: 'POST',
          pin,
          body: { counterId: counter.id },
        });
        if (result.ticket) {
          announceNow(result.ticket.id, counter.label);
          setHeldTicket({ ...result.ticket, counterId: counter.id });
        }
        const smsNote = result.sms ? smsOutcome(result.sms) : '';
        setNotice(smsNote || `${awayId} to the back · ${result.ticket?.id || 'Next'} called.`);
      } catch (nextErr) {
        setNotice(`${awayId} moved to the back of the queue.`);
        if (nextErr.status !== 400) setError(nextErr.message);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="page teller-shell">
      <header className="topbar teller-topbar">
        <Brand />
        <div className="topbar-side teller-topbar-side">
          <aside className="teller-profile teller-profile-inline" aria-label="Your profile">
            <span className="teller-profile-avatar" aria-hidden>
              {profileInitials(tellerName)}
            </span>
            <div className="teller-profile-text">
              <strong>{tellerName}</strong>
              <span>{profileLine}</span>
            </div>
          </aside>
          <button className="btn btn-ghost teller-sign-out" type="button" onClick={signOut}>
            Sign out
          </button>
        </div>
      </header>

      <div className="teller-desk-head">
        <h1>Counter desk</h1>
        <p className="teller-desk-counter">{counter.label}</p>
        <Notice tone="ok">{notice}</Notice>
        <Notice tone="warn">{error}</Notice>
      </div>

      {current && (
        <section className="panel teller-serving-card">
          <header className="teller-serving-head">
            <p className="eyebrow">Now serving</p>
            <h2 className="teller-serving-id">{current.id}</h2>
          </header>
          <dl className="teller-serving-meta">
            <div>
              <dt>Name</dt>
              <dd>{current.name}</dd>
            </div>
            <div>
              <dt>Mobile</dt>
              <dd>{tellerPhone(current)}</dd>
            </div>
            <div>
              <dt>Service</dt>
              <dd>{current.serviceName}</dd>
            </div>
            <div>
              <dt>Time here</dt>
              <dd><Elapsed from={current.calledAt || current.joinedAt} /></dd>
            </div>
          </dl>
          <div className="teller-serving-actions">
            <button className="btn btn-good" type="button" disabled={busy} onClick={() => run('/api/teller/complete', { counterId: counter.id }, `${current.id} marked complete.`)}>
              Mark complete
            </button>
            <button
              className="btn btn-primary"
              type="button"
              disabled={busy}
              onClick={() => {
                if (!announceNow(current.id, counter.label)) {
                  setError('Turn up volume and allow sound in the browser. The call could not be spoken.');
                }
                run('/api/teller/recall', { counterId: counter.id }, 'Called again.');
              }}
            >
              Call again
            </button>
            <button className="btn btn-ghost" type="button" disabled={busy} onClick={callPrevious}>
              Call previous
            </button>
          </div>
        </section>
      )}

      <section className="panel teller-waiting">
        <header className="teller-waiting-head">
          <h2>Customers waiting</h2>
        </header>
        <div className="teller-waiting-toolbar">
          <div className="lane-filters lane-filters-scroll" role="tablist" aria-label="Service lanes">
          <button
            type="button"
            role="tab"
            className={`lane-filter ${laneFilter === 'all' ? 'on' : ''}`}
            aria-selected={laneFilter === 'all'}
            onClick={() => pickLane('all')}
          >
            All
            <span>{state.stats.waiting}</span>
          </button>
          {state.services.map((service) => (
            <button
              key={service.id}
              type="button"
              role="tab"
              className={`lane-filter ${laneFilter === service.id ? 'on' : ''}`}
              aria-selected={laneFilter === service.id}
              onClick={() => pickLane(service.id)}
            >
              {service.name}
              <span>{service.waitingCount}</span>
            </button>
          ))}
          </div>
          {!current && callNextReady && queue.length > 0 && (
            <button
              className="btn btn-primary teller-call-next-inline"
              type="button"
              disabled={busy}
              onClick={async () => {
                const next = queue[0];
                if (!next || !announceNow(next.id, counter.label)) {
                  setError('Turn up volume and allow sound in the browser. The call could not be spoken.');
                }
                setBusy(true);
                setError('');
                setNotice('');
                try {
                  const result = await api('/api/teller/call-next', {
                    method: 'POST',
                    pin,
                    body: { counterId: counter.id },
                  });
                  if (result.ticket) setHeldTicket({ ...result.ticket, counterId: counter.id });
                  setNotice(result.sms ? smsOutcome(result.sms) : 'Customer called.');
                } catch (err) {
                  setError(err.message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              Call next
            </button>
          )}
        </div>
        {waitingRows.length === 0 && <p className="muted">Nobody is waiting for this filter.</p>}
        {waitingRows.length > 0 && (
          <div className="teller-table-wrap">
            <table className="teller-table">
              <thead>
                <tr>
                  <th>No.</th>
                  <th>Ticket</th>
                  <th>Name</th>
                  <th>Mobile</th>
                  {laneFilter === 'all' && <th>Service</th>}
                  <th className="teller-th-action">Action</th>
                </tr>
              </thead>
              <tbody>
                {waitingRows.map(({ ticket, serviceName, position }) => (
                  <tr key={ticket.id} className={position === 1 ? 'teller-row-front' : undefined}>
                    <td data-label="No.">{position}</td>
                    <td className="teller-ticket" data-label="Ticket">{ticket.id}</td>
                    <td data-label="Name">{ticket.name}</td>
                    <td className="teller-phone" data-label="Mobile">{tellerPhone(ticket)}</td>
                    {laneFilter === 'all' && <td data-label="Service">{serviceName}</td>}
                    <td className="teller-row-actions" data-label="Action">
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={busy || !canCallFromTable}
                        onClick={() => callCustomer(ticket)}
                      >
                        Call
                      </button>
                      <button
                        type="button"
                        className="linkish"
                        disabled={busy}
                        onClick={() => run('/api/teller/cancel', { ticketId: ticket.id }, `${ticket.id} removed.`)}
                      >
                        Remove
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}