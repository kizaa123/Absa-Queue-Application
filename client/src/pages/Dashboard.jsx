import { useEffect, useState } from 'react';
import { Brand, Elapsed, Notice, Waiting } from '../components';
import { formatDuration, formatTime } from '../format';
import { useAutoClear } from '../useAutoClear';
import { useLive } from '../useLive';

const PIN_KEY = 'absa.pin';

export default function Dashboard() {
  const [pin, setPin] = useState(sessionStorage.getItem(PIN_KEY) || '');
  const [draft, setDraft] = useState('');
  const [loginError, setLoginError] = useState('');
  const { state, authError, problem } = useLive(pin || null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    document.title = 'Dashboard · Absa';
  }, []);

  useAutoClear(notice, setNotice);
  useAutoClear(error, setError);
  useAutoClear(loginError, setLoginError);

  useEffect(() => {
    if (!authError) return;
    sessionStorage.removeItem(PIN_KEY);
    setPin('');
    setLoginError(authError);
  }, [authError]);

  if (!pin) {
    return (
      <main className="page narrow">
        <Brand />
        <h1>Branch dashboard</h1>
        <p className="lead">Staff only. The default demo PIN is 2468.</p>
        <form
          className="stack"
          onSubmit={(event) => {
            event.preventDefault();
            sessionStorage.setItem(PIN_KEY, draft);
            setLoginError('');
            setPin(draft);
          }}
        >
          <label>
            Teller PIN
            <input value={draft} onChange={(event) => setDraft(event.target.value)} type="password" inputMode="numeric" required />
          </label>
          <Notice tone="warn">{loginError}</Notice>
          <button className="btn btn-primary btn-xl" type="submit">View the live queue</button>
        </form>
      </main>
    );
  }

  if (!state?.stats) return <Waiting problem={problem} />;

  const kioskUrl = `${window.location.origin.replace(/\/$/, '')}/kiosk`;
  const wait = state.stats.avgWaitMs == null ? '—' : formatDuration(state.stats.avgWaitMs);

  async function copyKioskLink() {
    setError('');
    try {
      await navigator.clipboard.writeText(kioskUrl);
      setNotice('Kiosk link copied. Customers see join-the-queue only — no staff tabs.');
    } catch {
      setNotice(kioskUrl);
    }
  }

  return (
    <main className="page dashboard-page">
      <header className="topbar dashboard-top">
        <Brand />
        <div className="topbar-side">
          <button
            className="btn btn-ghost"
            type="button"
            onClick={() => {
              sessionStorage.removeItem(PIN_KEY);
              setPin('');
            }}
          >
            Sign out
          </button>
        </div>
      </header>

      <Notice tone="ok">{notice}</Notice>
      <Notice tone="warn">{error}</Notice>

      <section className="panel dashboard-share">
        <header className="panel-head">
          <h2>Customer kiosk link</h2>
        </header>
        <p className="dashboard-share-lead">
          Share this on a tablet or phone at the branch. Waiting room, teller, and this dashboard stay live on their own links.
        </p>
        <div className="share-link-row">
          <input className="share-link-input" type="text" readOnly value={kioskUrl} aria-label="Kiosk URL" onFocus={(e) => e.target.select()} />
          <button className="btn btn-primary" type="button" onClick={copyKioskLink}>
            Copy link
          </button>
          <a className="btn btn-ghost" href={kioskUrl} target="_blank" rel="noopener noreferrer">
            Open kiosk
          </a>
        </div>
      </section>

      <section className="stats dashboard-stats">
        <article>
          <span>Waiting</span>
          <strong>{state.stats.waiting}</strong>
        </article>
        <article>
          <span>At counters</span>
          <strong>{state.stats.serving}</strong>
        </article>
        <article>
          <span>Served today</span>
          <strong>{state.stats.completed}</strong>
        </article>
        <article>
          <span>Average wait</span>
          <strong className="small">{wait}</strong>
        </article>
      </section>

      <section className="panel dashboard-services">
        <header className="panel-head">
          <h2>Services today</h2>
        </header>
        <div className="lanes dashboard-lanes">
          {state.services.map((service) => {
            const queue = state.queues[service.id] || [];
            const served = service.servedToday ?? 0;
            return (
              <article key={service.id} className="lane dashboard-lane">
                <header className="dashboard-lane-head">
                  <div className="dashboard-lane-title">
                    <strong>{service.name}</strong>
                    <span className="dashboard-lane-wait">{queue.length} waiting</span>
                  </div>
                  <span className="dashboard-lane-served" aria-label={`${served} customers served`}>
                    {served}
                  </span>
                </header>
                {queue.length === 0 ? (
                  <p className="muted dashboard-lane-empty">No one waiting</p>
                ) : (
                  <ol className="fifo compact">
                    {queue.map((ticket, index) => (
                      <li key={ticket.id}>
                        <b>{index === 0 ? 'Next' : index + 1}</b>
                        <strong>{ticket.id}</strong>
                        <span>{ticket.name}</span>
                        <Elapsed from={ticket.joinedAt} />
                      </li>
                    ))}
                  </ol>
                )}
              </article>
            );
          })}
        </div>
      </section>

      <section className="two dashboard-split">
        <div className="panel">
          <header className="panel-head">
            <h2>Counters</h2>
          </header>
          <ul className="counter-list">
            {state.counters.map((counter) => (
              <li key={counter.id}>
                <div>
                  <strong>{counter.label}</strong>
                  <span>
                    {counter.tellerName || 'Unstaffed'}
                    {counter.serviceName ? ` · ${counter.serviceName}` : ''}
                  </span>
                </div>
                <em>{counter.ticket ? counter.ticket.id : 'Free'}</em>
              </li>
            ))}
          </ul>
        </div>
        <div className="panel">
          <header className="panel-head">
            <h2>Activity</h2>
          </header>
          <ul className="activity">
            {state.activity.length === 0 && <li className="muted">No movement yet.</li>}
            {state.activity.map((item) => (
              <li key={item.id}>
                <time>{formatTime(item.at, state.timezone)}</time>
                <span>{item.text}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </main>
  );
}