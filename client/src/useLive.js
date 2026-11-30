import { useEffect, useState } from 'react';
import { api } from './api';

export function useLive(pin) {
  const [state, setState] = useState(null);
  const [connected, setConnected] = useState(false);
  const [authError, setAuthError] = useState('');
  const [problem, setProblem] = useState('');

  useEffect(() => {
    let stop = false;
    let socket;
    let timer;

    function applyState(data) {
      if (stop || !data) return;
      if (pin && !data.staffView) return;
      setState(data);
      setProblem('');
    }

    async function prime() {
      try {
        const data = await api('/api/state', { pin: pin || undefined });
        if (stop) return;
        applyState(data);
        setAuthError('');
      } catch (error) {
        if (stop) return;
        if (error.status === 401) setAuthError(error.message);
        else setProblem(error.message);
      }
    }

    const connect = () => {
      const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
      const query = pin ? `?pin=${encodeURIComponent(pin)}` : '';
      socket = new WebSocket(`${protocol}://${window.location.host}/ws${query}`);
      socket.onopen = () => {
        if (!stop) setConnected(true);
      };
      socket.onmessage = (event) => {
        try {
          const message = JSON.parse(event.data);
          if (message.type === 'state') applyState(message.state);
        } catch {
          /* ignore malformed frames */
        }
      };
      socket.onclose = () => {
        if (stop) return;
        setConnected(false);
        timer = setTimeout(connect, 1200);
      };
      socket.onerror = () => socket.close();
    };

    prime();
    connect();

    return () => {
      stop = true;
      clearTimeout(timer);
      socket?.close();
    };
  }, [pin]);

  return { state, connected, authError, problem };
}