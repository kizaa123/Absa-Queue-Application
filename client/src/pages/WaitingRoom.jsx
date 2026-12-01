import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { announceNow, primeSpeech } from '../sound';
import { useAutoClear } from '../useAutoClear';
import { useLive } from '../useLive';

function freeCounters(state, ticket) {
  if (!state?.counters || !ticket) return [];
  return state.counters.filter(
    (counter) => counter.serviceId === ticket.serviceId && counter.tellerName && !counter.ticket,
  );
}

export default function WaitingRoom() {
  const { state, problem } = useLive(null);
  const [callingId, setCallingId] = useState('');
  const [voiceNote, setVoiceNote] = useState('');
  const [pickTicket, setPickTicket] = useState(null);

  useEffect(() => {
    document.title = 'Customers waiting · Absa';
    const onPrime = () => primeSpeech();
    window.addEventListener('pointerdown', onPrime, { once: true, passive: true });
    window.addEventListener('touchstart', onPrime, { once: true, passive: true });
    return () => {
      window.removeEventListener('pointerdown', onPrime);
      window.removeEventListener('touchstart', onPrime);
    };
  }, []);

  useAutoClear(voiceNote, setVoiceNote);

  const lanes = state
    ? state.services
      .map((service) => ({ service, queue: state.queues[service.id] || [] }))
      .filter((lane) => lane.queue.length > 0)
    : [];

  const pickOptions = useMemo(
    () => (pickTicket ? freeCounters(state, pickTicket) : []),
    [state, pickTicket],
  );

  function openPick(ticket) {
    setVoiceNote('');
    setPickTicket(ticket);
  }

  function closePick() {
    if (!callingId) setPickTicket(null);
  }

  async function callToCounter(counter) {
    if (!pickTicket) return;
    setVoiceNote('');
    setCallingId(pickTicket.id);
    const ticket = pickTicket;
    const label = counter.label;
    try {
      if (!announceNow(ticket.id, label)) {
        setVoiceNote('Turn up volume and allow sound in the browser. The call could not be spoken.');
      }
      await api('/api/waiting/call', {
        method: 'POST',
        body: { ticketId: ticket.id, counterId: counter.id },
      });
      setPickTicket(null);
    } catch (error) {
      setVoiceNote(error.message);
    } finally {
      setCallingId('');
    }
  }

  return (
    <main className="room room-waiting">
      <header className="room-top">
        <strong>Absa</strong>
        <span>{state?.branch?.name || 'Branch queue'}</span>
      </header>

      {!state && <p className="room-wait">{problem || 'Connecting…'}</p>}

      {state && (
        <section className="customers-waiting">
          <h1>Customers waiting</h1>
          {lanes.length === 0 && <p className="hint">No customers are waiting right now.</p>}
          <div className="wait-lanes">
            {lanes.map(({ service, queue }) => (
              <article key={service.id} className="wait-lane">
                <h2>{service.name}</h2>
                <ol className="wait-rows">
                  {queue.map((ticket, index) => {
                    const atFront = index === 0;
                    return (
                      <li
                        key={ticket.id}
                        className={`wait-row ${atFront ? 'wait-row-front' : ''} ${ticket.priority ? 'wait-row-priority' : ''}`}
                      >
                        <span className="wait-pos">{index + 1}</span>
                        <span className="wait-id">{ticket.id}</span>
                        <span className="wait-name">{ticket.name}</span>
                        <button
                          type="button"
                          className="wait-call"
                          disabled={callingId === ticket.id}
                          onClick={() => openPick(ticket)}
                        >
                          Call
                        </button>
                      </li>
                    );
                  })}
                </ol>
              </article>
            ))}
          </div>
          {voiceNote && <p className="hint">{voiceNote}</p>}
        </section>
      )}

      {pickTicket && (
        <div className="wait-pick-backdrop" role="presentation" onClick={closePick}>
          <div
            className="wait-pick"
            role="dialog"
            aria-labelledby="wait-pick-title"
            onClick={(event) => event.stopPropagation()}
          >
            <header className="wait-pick-head">
              <h2 id="wait-pick-title">Select counter</h2>
              <p className="wait-pick-ticket">{pickTicket.id} · {pickTicket.name}</p>
            </header>
            {pickOptions.length === 0 ? (
              <p className="hint wait-pick-empty">No counters are free for this lane.</p>
            ) : (
              <ul className="wait-pick-list">
                {pickOptions.map((counter) => (
                  <li key={counter.id}>
                    <button
                      type="button"
                      className="wait-pick-counter"
                      disabled={callingId === pickTicket.id}
                      onClick={() => callToCounter(counter)}
                    >
                      <strong>{counter.label}</strong>
                      <span>{counter.tellerName}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <button type="button" className="wait-pick-cancel" onClick={closePick} disabled={Boolean(callingId)}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </main>
  );
}