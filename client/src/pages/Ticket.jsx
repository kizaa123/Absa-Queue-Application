import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { Brand } from '../components';
import { useLive } from '../useLive';

const KIOSK_RESET_MS = 6000;

export default function Ticket() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { state } = useLive(null);
  const [payload, setPayload] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    document.title = `Ticket ${id} · Absa`;
  }, [id]);

  useEffect(() => {
    let stop = false;
    async function load() {
      try {
        const data = await api(`/api/tickets/${id}`);
        if (!stop) {
          setPayload(data);
          setError('');
        }
      } catch (err) {
        if (!stop) setError(err.message);
      }
    }
    load();
    const timer = setInterval(load, 3000);
    return () => {
      stop = true;
      clearInterval(timer);
    };
  }, [id, state?.lastCalled?.at, state?.stats?.waiting, state?.stats?.serving]);

  const ticket = payload?.ticket;

  useEffect(() => {
    if (ticket?.status !== 'waiting') return;
    const timer = window.setTimeout(() => {
      navigate('/', { replace: true });
    }, KIOSK_RESET_MS);
    return () => window.clearTimeout(timer);
  }, [ticket?.status, ticket?.id, navigate]);

  if (error && !ticket) {
    return (
      <main className="page narrow">
        <Brand />
        <h1>Ticket not found</h1>
        <p className="lead">{error}</p>
        <Link className="btn btn-primary" to="/">Back to the kiosk</Link>
      </main>
    );
  }

  if (!ticket) {
    return (
      <main className="page narrow ticket-shell">
        <Brand />
        <p className="lead">One moment…</p>
      </main>
    );
  }

  if (ticket.status === 'serving') {
    return (
      <main className="page narrow ticket-shell">
        <Brand />
        <section className="called-panel">
          <p className="called-eyebrow">You have been called</p>
          <h1 className="called-counter">{ticket.counterLabel}</h1>
          <p className="called-ticket">Ticket {ticket.id}</p>
          <p className="lead called-msg">Please go to {ticket.counterLabel} now.</p>
        </section>
      </main>
    );
  }

  if (ticket.status === 'completed') {
    return (
      <main className="page narrow ticket-shell">
        <Brand />
        <section className="join-success">
          <div className="join-success-mark done" aria-hidden>
            <span className="join-success-check">✓</span>
          </div>
          <h1>Thank you</h1>
          <p className="join-success-msg">Your visit is complete. We hope we could help you today.</p>
          <Link className="btn btn-primary" to="/">New customer</Link>
        </section>
      </main>
    );
  }

  if (ticket.status !== 'waiting') {
    return (
      <main className="page narrow ticket-shell">
        <Brand />
        <p className="lead">This ticket is no longer active.</p>
        <Link className="btn btn-primary" to="/">Back to the kiosk</Link>
      </main>
    );
  }

  const smsLive = state?.smsLive;

  return (
    <main className="page narrow ticket-shell">
      <Brand />
      <section className="join-success">
        <div className="join-success-mark" aria-hidden>
          <span className="join-success-ring" />
          <span className="join-success-pulse" />
          <span className="join-success-check">✓</span>
        </div>
        <h1>Queue join successful</h1>
        <p className="join-success-ticket">
          Your number is <strong>{ticket.id}</strong>
        </p>
        <p className="join-success-msg">
          Take a seat and wait in the branch. We will call you when a teller is ready.
        </p>
        <p className="join-success-hint">
          {smsLive
            ? 'A text message has been sent to your mobile.'
            : 'Keep your phone nearby for your turn.'}
        </p>
        <p className="join-success-service">{ticket.serviceName}</p>
      </section>
    </main>
  );
}