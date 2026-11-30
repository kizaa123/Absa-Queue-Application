import http from 'http';
import os from 'os';
import path from 'path';
import { existsSync } from 'fs';
import { timingSafeEqual } from 'crypto';
import { fileURLToPath } from 'url';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import { config } from './config.js';
import { initRedis, stopRedis, getRedisLabel, redis } from './redis.js';
import { hub } from './broadcast.js';
import {
  buildStaffState,
  toPublic,
  toStaff,
  ensureCounters,
  checkIn,
  lookupPhone,
  getCustomerTicket,
  openCounter,
  callNext,
  recall,
  complete,
  noShow,
  moveToBack,
  leaveQueue,
  cancelTicket,
  resend,
  sendTestSms,
  resetBranch,
  callWaitingToCounter,
} from './queue.js';

const current = { pub: null, staff: null };
let chain = Promise.resolve();

function pinOk(pin) {
  const given = Buffer.from(String(pin ?? ''));
  const expected = Buffer.from(config.tellerPin);
  if (given.length !== expected.length) return false;
  return timingSafeEqual(given, expected);
}

function refreshState() {
  const run = chain.then(async () => {
    const raw = await buildStaffState();
    current.staff = toStaff(raw);
    current.pub = toPublic(raw);
    hub.emit('update');
  });
  chain = run.catch((error) => {
    console.error('State refresh failed:', error.message);
  });
  return run;
}

function requireStaff(req, res, next) {
  if (!pinOk(req.header('x-teller-pin'))) {
    return res.status(401).json({ error: 'Incorrect teller PIN.' });
  }
  return next();
}

const wrap = (handler) => (req, res, next) => {
  Promise.resolve(handler(req, res, next)).catch(next);
};

function staffSockets(server) {
  const wss = new WebSocketServer({ server, path: '/ws' });
  const sockets = new Set();

  const send = (socket) => {
    const payload = socket.isStaff ? current.staff : current.pub;
    if (!payload || socket.readyState !== WebSocket.OPEN) return;
    socket.send(JSON.stringify({ type: 'state', state: payload }));
  };

  hub.on('update', () => {
    for (const socket of sockets) send(socket);
  });

  wss.on('connection', (socket, req) => {
    const host = req.headers.host || `localhost:${config.port}`;
    const url = new URL(req.url, `http://${host}`);
    socket.isStaff = pinOk(url.searchParams.get('pin'));
    sockets.add(socket);
    send(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => sockets.delete(socket));
  });

  return wss;
}

function lanHosts() {
  const hosts = [];
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const entry of entries || []) {
      if (entry.family === 'IPv4' && !entry.internal) hosts.push(entry.address);
    }
  }
  return hosts;
}

const app = express();
app.use(express.json({ limit: '100kb' }));
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-teller-pin');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  return next();
});

app.get('/api/health', wrap(async (req, res) => {
  const pong = await redis.ping();
  res.json({
    ok: pong === 'PONG',
    branch: config.branch,
    redis: getRedisLabel(),
    smsProvider: config.smsProvider,
    smsLive: config.smsProvider !== 'inbox',
  });
}));

app.get('/api/state', wrap(async (req, res) => {
  const supplied = req.header('x-teller-pin');
  if (supplied !== undefined && supplied !== '' && !pinOk(supplied)) {
    return res.status(401).json({ error: 'Incorrect teller PIN.' });
  }
  if (!current.pub) await refreshState();
  const staff = supplied !== undefined && supplied !== '' && pinOk(supplied);
  return res.json(staff ? current.staff : current.pub);
}));

app.post('/api/check-in', wrap(async (req, res) => {
  const result = await checkIn(req.body || {});
  await refreshState();
  res.status(result.alreadyActive ? 200 : 201).json(result);
}));

app.get('/api/lookup', wrap(async (req, res) => {
  const tickets = await lookupPhone(req.query.phone);
  res.json({ tickets });
}));

app.get('/api/tickets/:id', wrap(async (req, res) => {
  res.json(await getCustomerTicket(req.params.id));
}));

app.post('/api/tickets/:id/leave', wrap(async (req, res) => {
  const result = await leaveQueue(req.params.id, (req.body || {}).phone);
  await refreshState();
  res.json(result);
}));

app.post('/api/waiting/call', wrap(async (req, res) => {
  const body = req.body || {};
  const result = await callWaitingToCounter(body.ticketId, body.counterId);
  await refreshState();
  res.json(result);
}));

app.post('/api/teller/open', requireStaff, wrap(async (req, res) => {
  const counter = await openCounter(req.body || {});
  await refreshState();
  res.json({ counter });
}));

app.post('/api/teller/call-next', requireStaff, wrap(async (req, res) => {
  const result = await callNext((req.body || {}).counterId);
  await refreshState();
  res.json(result);
}));

app.post('/api/teller/call', requireStaff, wrap(async (req, res) => {
  const body = req.body || {};
  const result = await callWaitingToCounter(body.ticketId, body.counterId);
  await refreshState();
  res.json(result);
}));

app.post('/api/teller/recall', requireStaff, wrap(async (req, res) => {
  const result = await recall((req.body || {}).counterId);
  await refreshState();
  res.json(result);
}));

app.post('/api/teller/complete', requireStaff, wrap(async (req, res) => {
  const result = await complete((req.body || {}).counterId);
  await refreshState();
  res.json(result);
}));

app.post('/api/teller/no-show', requireStaff, wrap(async (req, res) => {
  const result = await noShow((req.body || {}).counterId);
  await refreshState();
  res.json(result);
}));

app.post('/api/teller/move-back', requireStaff, wrap(async (req, res) => {
  const result = await moveToBack((req.body || {}).counterId);
  await refreshState();
  res.json(result);
}));

app.post('/api/teller/cancel', requireStaff, wrap(async (req, res) => {
  const result = await cancelTicket((req.body || {}).ticketId);
  await refreshState();
  res.json(result);
}));

app.post('/api/teller/resend', requireStaff, wrap(async (req, res) => {
  const result = await resend((req.body || {}).ticketId);
  await refreshState();
  res.json(result);
}));

app.post('/api/teller/test-sms', requireStaff, wrap(async (req, res) => {
  const result = await sendTestSms((req.body || {}).phone);
  await refreshState();
  res.json(result);
}));

app.post('/api/teller/reset', requireStaff, wrap(async (req, res) => {
  await resetBranch();
  await refreshState();
  res.json({ ok: true });
}));

const clientDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../client/dist');
if (existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api')) return next();
    return res.sendFile(path.join(clientDist, 'index.html'));
  });
}

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  const status = error.status || (error.type === 'entity.parse.failed' ? 400 : 500);
  if (status >= 500) console.error(error);
  return res.status(status).json({ error: error.message || 'Something went wrong.' });
});

const server = http.createServer(app);
staffSockets(server);

async function main() {
  await initRedis();
  await ensureCounters();
  await refreshState();
  server.listen(config.port, '0.0.0.0', () => {
    console.log('');
    console.log('Absa Virtual Queue');
    console.log(`  Branch   ${config.branch.name} (${config.branch.code})`);
    console.log(`  API      http://localhost:${config.port}`);
    for (const host of lanHosts()) {
      console.log(`  Tablet   http://${host}:${config.port}`);
    }
    console.log(`  Redis    ${getRedisLabel()}`);
    console.log(
      `  SMS      ${
        config.smsProvider === 'inbox'
          ? 'branch outbox (add textbee, Twilio, or Africa\'s Talking in .env to text handsets)'
          : config.smsProvider
      }`,
    );
    console.log(`  PIN      ${config.tellerPin}  (teller and dashboard)`);
    console.log('');
  });
  setInterval(() => {
    refreshState().catch(() => {});
  }, 5000);
}

async function shutdown() {
  server.close();
  await stopRedis();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
