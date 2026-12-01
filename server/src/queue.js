/**
 * Branch queue logic (data structure: FIFO queue per service lane).
 *
 * Presentation map — three operations:
 *
 * 1) ENQUEUE (customer joins at kiosk)
 *    - API: POST /api/check-in → checkIn()
 *    - Redis LIST absa:queue:{serviceId}: RPUSH ticket id at the TAIL (back of the line)
 *    - Atomically: server/src/redis.js → enqueueTicket (LLEN then RPUSH)
 *
 * 2) DEQUEUE (teller “Call next” — strict first-in-first-out)
 *    - API: POST /api/teller/call-next → callNext()
 *    - Redis: LPOP from the HEAD of the same LIST (oldest waiter)
 *    - Atomically: server/src/redis.js → takeNext (only if counter is free)
 *
 * 3) “PRIORITY” / skip-the-line (NOT a binary heap — manual pick)
 *    - API: POST /api/teller/call or /api/waiting/call → callWaitingToCounter()
 *    - LREM removes that ticket id from ANY position in the list, then serve
 *    - priorityAt timestamp = UI badge only; list order is NOT rebuilt by priority score
 *
 * Redis layout:
 * - LIST absa:queue:{serviceId}   ordered ticket ids [front … back]
 * - HASH absa:ticket:{id}         name, phone, status, joinedAt, priorityAt, …
 * - HASH absa:counter:{id}        teller + currentTicketId
 * - SET  absa:serving             who is at a counter now
 *
 * Live dashboard: buildStaffState() LRANGE each list → order on screen = queue order.
 */

import { config, serviceById } from './config.js';
import { redis, hsetAll } from './redis.js';
import { sendSms, messageFor } from './sms.js';
import { cleanName, normalizePhone, maskPhone, formatPhone, httpError } from './phone.js';

const queueKey = (serviceId) => `absa:queue:${serviceId}`;
const ticketKey = (id) => `absa:ticket:${id}`;
const counterKey = (id) => `absa:counter:${id}`;
const phoneKey = (phone) => `absa:phone:${phone}`;

function num(value) {
  if (value === undefined || value === null || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function hydrate(raw) {
  if (!raw || !raw.id) return null;
  let smsHistory = [];
  try {
    smsHistory = JSON.parse(raw.smsHistory || '[]');
  } catch {
    smsHistory = [];
  }
  return {
    id: raw.id,
    name: raw.name,
    phone: raw.phone,
    serviceId: raw.serviceId,
    serviceName: raw.serviceName,
    status: raw.status,
    joinedAt: num(raw.joinedAt),
    calledAt: num(raw.calledAt),
    completedAt: num(raw.completedAt),
    counterId: raw.counterId || null,
    counterLabel: raw.counterLabel || null,
    tellerName: raw.tellerName || null,
    peopleAheadAtJoin: num(raw.peopleAheadAtJoin) ?? 0,
    priorityAt: num(raw.priorityAt),
    lastSmsStatus: raw.lastSmsStatus || null,
    lastSmsBody: raw.lastSmsBody || null,
    lastSmsAt: raw.lastSmsAt || null,
    smsHistory,
  };
}

export function customerView(ticket) {
  if (!ticket) return null;
  return { ...ticket, phone: maskPhone(ticket.phone) };
}

export function displayName(name) {
  return String(name || '').replace(/\s+/g, ' ').trim();
}

export function publicName(name) {
  return displayName(name);
}

function staffTicket(ticket) {
  if (!ticket) return null;
  const {
    phone,
    smsHistory,
    lastSmsBody,
    lastSmsStatus,
    lastSmsAt,
    ...rest
  } = ticket;
  return {
    ...rest,
    name: displayName(ticket.name),
    phone,
    displayPhone: formatPhone(phone) || phone || '',
    priority: Boolean(ticket.priorityAt),
  };
}

function maskTicket(ticket) {
  if (!ticket) return null;
  const { phone, smsHistory, lastSmsBody, lastSmsStatus, lastSmsAt, ...rest } = ticket;
  return {
    ...rest,
    name: displayName(ticket.name),
    priority: Boolean(ticket.priorityAt),
  };
}

export function toStaff(state) {
  const queues = {};
  for (const [serviceId, tickets] of Object.entries(state.queues)) {
    queues[serviceId] = tickets.map(staffTicket);
  }
  return {
    ...state,
    staffView: true,
    queues,
    serving: state.serving.map(staffTicket),
    counters: state.counters.map((counter) => ({
      ...counter,
      ticket: staffTicket(counter.ticket),
    })),
  };
}

async function getTicket(id) {
  if (!id) return null;
  return hydrate(await redis.hgetall(ticketKey(id)));
}

async function getCounter(id) {
  const raw = await redis.hgetall(counterKey(id));
  if (!raw || !raw.id) return null;
  return {
    id: raw.id,
    label: raw.label,
    tellerName: raw.tellerName || null,
    serviceId: raw.serviceId || null,
    currentTicketId: raw.currentTicketId || null,
  };
}

export async function ensureCounters() {
  for (let index = 1; index <= config.counterCount; index += 1) {
    const key = counterKey(String(index));
    const exists = await redis.exists(key);
    if (!exists) {
      await hsetAll(key, {
        id: String(index),
        label: `Counter ${index}`,
        tellerName: '',
        serviceId: '',
        currentTicketId: '',
      });
    }
  }
}

function todayKey() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: config.timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

async function ensureStats() {
  const day = todayKey();
  const stored = await redis.hget('absa:stats', 'day');
  if (stored !== day) {
    const patch = {
      day,
      joined: '0',
      completed: '0',
      left: '0',
      noshow: '0',
      cancelled: '0',
    };
    for (const service of config.services) {
      patch[`served:${service.id}`] = '0';
    }
    await hsetAll('absa:stats', patch);
  }
  return day;
}

async function averageOf(key) {
  const rows = await redis.lrange(key, 0, 199);
  const nums = rows.map(Number).filter((value) => Number.isFinite(value) && value >= 0);
  if (!nums.length) return null;
  return Math.round(nums.reduce((sum, value) => sum + value, 0) / nums.length);
}

async function pushActivity(text) {
  const item = { id: `${Date.now()}-${Math.random().toString(16).slice(2)}`, at: Date.now(), text };
  await redis.lpush('absa:activity', JSON.stringify(item));
  await redis.ltrim('absa:activity', 0, 39);
}

function etaText(peopleAhead, avgServiceMs) {
  if (peopleAhead <= 0) return 'A teller can call you as soon as the counter is free.';
  const minutes = Math.max(1, Math.round((peopleAhead * avgServiceMs) / 60000));
  return `Estimated wait is about ${minutes} minute${minutes === 1 ? '' : 's'}.`;
}

async function listCounters(fullTickets) {
  const counters = [];
  for (let index = 1; index <= config.counterCount; index += 1) {
    const counter = await getCounter(String(index));
    if (!counter) continue;
    const ticket = counter.currentTicketId ? fullTickets.get(counter.currentTicketId) || (await getTicket(counter.currentTicketId)) : null;
    counters.push({ ...counter, serviceName: serviceById(counter.serviceId || '')?.name || null, ticket });
  }
  return counters;
}

/** Snapshot for WebSocket: LRANGE each lane list, hydrate tickets in list order. */
export async function buildStaffState() {
  await ensureCounters();
  const day = await ensureStats();
  const queues = {};
  const known = new Map();
  let waiting = 0;

  for (const service of config.services) {
    // Read queue left-to-right = front to back (same order teller “Call next” uses).
    const ids = await redis.lrange(queueKey(service.id), 0, -1);
    const tickets = [];
    for (const id of ids) {
      const ticket = await getTicket(id);
      if (!ticket || ticket.status !== 'waiting') continue;
      tickets.push(ticket);
      known.set(ticket.id, ticket);
    }
    queues[service.id] = tickets;
    waiting += tickets.length;
  }

  const servingIds = await redis.smembers('absa:serving');
  const serving = [];
  for (const id of servingIds) {
    const ticket = known.get(id) || (await getTicket(id));
    if (ticket && ticket.status === 'serving') {
      known.set(ticket.id, ticket);
      serving.push(ticket);
    }
  }
  serving.sort((a, b) => (a.calledAt || 0) - (b.calledAt || 0));

  const counters = await listCounters(known);
  const statsRaw = await redis.hgetall('absa:stats');
  const avgWaitMs = await averageOf('absa:samples:wait');
  const sampledService = await averageOf('absa:samples:service');
  const avgServiceMs = sampledService ?? config.avgServiceMinutes * 60 * 1000;
  const lastRaw = await redis.hgetall('absa:lastCalled');
  const activity = parseRows(await redis.lrange('absa:activity', 0, 29));
  const sms = parseRows(await redis.lrange('absa:sms', 0, 29));

  return {
    branch: config.branch,
    timezone: config.timezone,
    now: Date.now(),
    smsProvider: config.smsProvider,
    smsLive: config.smsProvider !== 'inbox',
    redis: 'connected',
    avgServiceMs,
    avgServiceSource: sampledService ? 'recent' : 'default',
    services: config.services.map((service) => ({
      ...service,
      waitingCount: queues[service.id].length,
      servedToday: Number(statsRaw[`served:${service.id}`] || 0),
    })),
    queues,
    serving,
    counters,
    lastCalled: lastRaw?.ticketId
      ? {
          ticketId: lastRaw.ticketId,
          counterLabel: lastRaw.counterLabel,
          serviceName: lastRaw.serviceName,
          at: num(lastRaw.at),
        }
      : null,
    activity,
    sms,
    stats: {
      day,
      joined: Number(statsRaw.joined || 0),
      completed: Number(statsRaw.completed || 0),
      left: Number(statsRaw.left || 0),
      noshow: Number(statsRaw.noshow || 0),
      cancelled: Number(statsRaw.cancelled || 0),
      waiting,
      serving: serving.length,
      avgWaitMs,
      avgServiceMs,
    },
  };
}

export function toPublic(state) {
  const maskQueue = {};
  for (const [serviceId, tickets] of Object.entries(state.queues)) {
    maskQueue[serviceId] = tickets.map(maskTicket);
  }
  return {
    branch: state.branch,
    timezone: state.timezone,
    now: state.now,
    smsLive: state.smsLive,
    avgServiceMs: state.avgServiceMs,
    avgServiceSource: state.avgServiceSource,
    services: state.services,
    queues: maskQueue,
    serving: state.serving.map(maskTicket),
    counters: state.counters.map((counter) => ({
      ...counter,
      ticket: maskTicket(counter.ticket),
    })),
    lastCalled: state.lastCalled,
    activity: state.activity,
    stats: state.stats,
  };
}

async function activeTicketFor(phone) {
  const ids = await redis.lrange(phoneKey(phone), 0, 20);
  for (const id of ids) {
    const ticket = await getTicket(id);
    if (ticket && (ticket.status === 'waiting' || ticket.status === 'serving')) return ticket;
  }
  return null;
}

// ---------------------------------------------------------------------------
// ENQUEUE — customer joins the queue (kiosk check-in)
// What happens: new ticket id → saved in HASH → id appended to tail of lane LIST.
// Example list after three joins: [C001, C002, C003]  (C001 at front = called first)
// ---------------------------------------------------------------------------
export async function checkIn({ name, phone, serviceId }) {
  const service = serviceById(serviceId);
  if (!service) throw httpError(400, 'Choose the service you are here for.');
  const clean = cleanName(name);
  const mobile = normalizePhone(phone);
  const existing = await activeTicketFor(mobile);
  if (existing) {
    return { ticket: customerView(existing), sms: null, alreadyActive: true };
  }

  await ensureStats();
  const sequence = await redis.incr(`absa:seq:${service.id}`);
  const id = `${service.prefix}${String(sequence).padStart(3, '0')}`;
  const now = Date.now();
  await hsetAll(ticketKey(id), {
    id,
    name: clean,
    phone: mobile,
    serviceId: service.id,
    serviceName: service.name,
    status: 'waiting',
    joinedAt: String(now),
    calledAt: '',
    completedAt: '',
    counterId: '',
    counterLabel: '',
    tellerName: '',
    peopleAheadAtJoin: '0',
    smsHistory: '[]',
  });

  // enqueueTicket: counts how many already waiting, then RPUSH this id (O(1) at tail).
  const ahead = Number(await redis.enqueueTicket(queueKey(service.id), id));
  await redis.hset(ticketKey(id), 'peopleAheadAtJoin', String(ahead));
  await redis.lpush(phoneKey(mobile), id);
  await redis.ltrim(phoneKey(mobile), 0, 19);
  await redis.hincrby('absa:stats', 'joined', 1);

  const sampled = await averageOf('absa:samples:service');
  const avgServiceMs = sampled ?? config.avgServiceMinutes * 60 * 1000;
  const ticket = await getTicket(id);
  const sms = await sendSms({
    to: mobile,
    ticketId: id,
    kind: 'join',
    body: messageFor('join', ticket, { peopleAhead: ahead, etaText: etaText(ahead, avgServiceMs) }),
  });
  await pushActivity(`Ticket ${id} joined ${service.name}`);
  return { ticket: customerView(await getTicket(id)), sms, alreadyActive: false };
}

export async function lookupPhone(phone) {
  const mobile = normalizePhone(phone);
  const ids = await redis.lrange(phoneKey(mobile), 0, 20);
  const tickets = [];
  for (const id of ids) {
    const ticket = await getTicket(id);
    if (ticket && (ticket.status === 'waiting' || ticket.status === 'serving')) {
      tickets.push(customerView(ticket));
    }
  }
  return tickets;
}

export async function getCustomerTicket(id) {
  const ticket = await getTicket(id);
  if (!ticket) throw httpError(404, 'That ticket does not exist.');
  let peopleAhead = null;
  if (ticket.status === 'waiting') {
    const ids = await redis.lrange(queueKey(ticket.serviceId), 0, -1);
    const index = ids.indexOf(ticket.id);
    peopleAhead = index === -1 ? null : index;
  }
  const sampled = await averageOf('absa:samples:service');
  return {
    ticket: customerView(ticket),
    peopleAhead,
    avgServiceMs: sampled ?? config.avgServiceMinutes * 60 * 1000,
  };
}

async function requireOpenCounter(counterId) {
  const counter = await getCounter(String(counterId || ''));
  if (!counter) throw httpError(404, 'That counter does not exist.');
  if (!counter.tellerName || !counter.serviceId) {
    throw httpError(400, 'Open the counter with your name and a service first.');
  }
  return counter;
}

export async function openCounter({ counterId, tellerName, serviceId }) {
  const counter = await getCounter(String(counterId || ''));
  if (!counter) throw httpError(404, 'That counter does not exist.');
  const service = serviceById(serviceId);
  if (!service) throw httpError(400, 'Choose the service this counter will serve.');
  const name = cleanName(tellerName);
  if (counter.currentTicketId && counter.serviceId && counter.serviceId !== service.id) {
    const current = await getTicket(counter.currentTicketId);
    if (current?.status === 'serving') {
      throw httpError(400, 'Complete the current customer before changing service.');
    }
  }
  await hsetAll(counterKey(counter.id), { tellerName: name, serviceId: service.id });
  await pushActivity(`${name} opened ${counter.label} for ${service.name}`);
  return getCounter(counter.id);
}

// ---------------------------------------------------------------------------
// DEQUEUE (FIFO) — teller “Call next”
// What happens: LPOP removes the id at the LIST head; that customer becomes “serving”.
// If counter already has someone → takeNext returns BUSY (no second dequeue).
// ---------------------------------------------------------------------------
export async function callNext(counterId) {
  const counter = await requireOpenCounter(counterId);
  const result = await redis.takeNext(counterKey(counter.id), queueKey(counter.serviceId));
  if (result === 'BUSY') throw httpError(409, 'Finish the current customer before calling the next one.');
  if (result === 'EMPTY' || !result) throw httpError(400, 'Nobody is waiting in this queue.');

  const now = Date.now();
  await hsetAll(ticketKey(result), {
    status: 'serving',
    calledAt: String(now),
    counterId: counter.id,
    counterLabel: counter.label,
    tellerName: counter.tellerName,
  });
  const ticket = await getTicket(result);
  const sms = await sendSms({
    to: ticket.phone,
    ticketId: ticket.id,
    kind: 'called',
    body: messageFor('called', ticket),
  });
  await hsetAll('absa:lastCalled', {
    ticketId: ticket.id,
    counterLabel: counter.label,
    serviceName: ticket.serviceName,
    at: String(now),
  });
  await pushActivity(`${ticket.id} called to ${counter.label}`);
  return { ticket: await getTicket(result), sms };
}

export async function recall(counterId) {
  const counter = await requireOpenCounter(counterId);
  if (!counter.currentTicketId) throw httpError(400, 'There is no customer at this counter.');
  const ticket = await getTicket(counter.currentTicketId);
  if (!ticket || ticket.status !== 'serving') throw httpError(400, 'There is no customer to call again.');
  const now = Date.now();
  await hsetAll('absa:lastCalled', {
    ticketId: ticket.id,
    counterLabel: counter.label,
    serviceName: ticket.serviceName,
    at: String(now),
  });
  const sms = await sendSms({
    to: ticket.phone,
    ticketId: ticket.id,
    kind: 'recall',
    body: messageFor('recall', ticket),
  });
  await pushActivity(`${ticket.id} recalled to ${counter.label}`);
  return { ticket: await getTicket(ticket.id), sms };
}

function parseRows(rows) {
  return rows.flatMap((row) => {
    try {
      return [JSON.parse(row)];
    } catch {
      return [];
    }
  });
}

// ---------------------------------------------------------------------------
// REMOVE from queue — complete / cancel / leave (ticket leaves the LIST permanently)
// ---------------------------------------------------------------------------
async function release(ticket, status) {
  if (!['waiting', 'serving'].includes(ticket.status)) return ticket;
  await redis.lrem(queueKey(ticket.serviceId), 0, ticket.id);
  await redis.srem('absa:serving', ticket.id);
  if (ticket.counterId) {
    const current = await redis.hget(counterKey(ticket.counterId), 'currentTicketId');
    if (current === ticket.id) await redis.hset(counterKey(ticket.counterId), 'currentTicketId', '');
  }
  const now = Date.now();
  await hsetAll(ticketKey(ticket.id), { status, completedAt: String(now) });

  if (status === 'completed' && ticket.calledAt && ticket.joinedAt) {
    const wait = Math.max(0, ticket.calledAt - ticket.joinedAt);
    const serviceMs = Math.max(0, now - ticket.calledAt);
    await redis.lpush('absa:samples:wait', String(wait));
    await redis.lpush('absa:samples:service', String(serviceMs));
    await redis.ltrim('absa:samples:wait', 0, 199);
    await redis.ltrim('absa:samples:service', 0, 199);
  }

  const statField = { completed: 'completed', left: 'left', noshow: 'noshow', cancelled: 'cancelled' }[status];
  if (statField) await redis.hincrby('absa:stats', statField, 1);
  if (status === 'completed') {
    await redis.hincrby('absa:stats', `served:${ticket.serviceId}`, 1);
  }
  return getTicket(ticket.id);
}

async function requireTicket(id) {
  const ticket = await getTicket(id);
  if (!ticket) throw httpError(404, 'That ticket does not exist.');
  return ticket;
}

export async function complete(counterId) {
  const counter = await requireOpenCounter(counterId);
  if (!counter.currentTicketId) throw httpError(400, 'There is no customer to complete.');
  const ticket = await requireTicket(counter.currentTicketId);
  const updated = await release(ticket, 'completed');
  await pushActivity(`${ticket.id} completed at ${counter.label}`);
  return { ticket: updated };
}

export async function noShow(counterId) {
  const counter = await requireOpenCounter(counterId);
  if (!counter.currentTicketId) throw httpError(400, 'There is no customer at this counter.');
  const ticket = await requireTicket(counter.currentTicketId);
  const updated = await release(ticket, 'noshow');
  await pushActivity(`${ticket.id} marked no-show at ${counter.label}`);
  return { ticket: updated };
}

// ---------------------------------------------------------------------------
// OUT-OF-ORDER / “PRIORITY” CALL — pick any waiting ticket (not LPOP from front)
// What happens: LREM deletes this id wherever it sits in the list (e.g. jump C003 before C001).
// priorityAt is stored so the UI can show a priority stripe — we do NOT use a priority heap.
// ---------------------------------------------------------------------------
export async function callWaitingToCounter(ticketId, counterId) {
  const ticket = await requireTicket(ticketId);
  if (ticket.status !== 'waiting') {
    throw httpError(400, 'That customer is not in the waiting queue.');
  }
  const counter = await getCounter(String(counterId || ''));
  if (!counter) throw httpError(404, 'That counter does not exist.');
  if (!counter.tellerName || !counter.serviceId) {
    throw httpError(400, 'That counter is not open. A teller must open it first.');
  }
  if (counter.currentTicketId) {
    throw httpError(409, 'That counter is busy. Choose a free counter.');
  }
  if (counter.serviceId !== ticket.serviceId) {
    throw httpError(400, 'That counter is not serving this queue.');
  }

  // Remove from queue without taking the front element (FIFO is intentionally bypassed).
  await redis.lrem(queueKey(ticket.serviceId), 0, ticket.id);
  await hsetAll(counterKey(counter.id), { currentTicketId: ticket.id });
  await redis.sadd('absa:serving', ticket.id);

  const now = Date.now();
  await hsetAll(ticketKey(ticket.id), {
    status: 'serving',
    calledAt: String(now),
    counterId: counter.id,
    counterLabel: counter.label,
    tellerName: counter.tellerName,
    priorityAt: String(now), // marker: “called out of order” for staff/waiting-room UI
  });
  const sms = await sendSms({
    to: ticket.phone,
    ticketId: ticket.id,
    kind: 'called',
    body: messageFor('called', await getTicket(ticket.id)),
  });
  await hsetAll('absa:lastCalled', {
    ticketId: ticket.id,
    counterLabel: counter.label,
    serviceName: ticket.serviceName,
    at: String(now),
  });
  await pushActivity(`${ticket.id} called to ${counter.label} from the waiting screen`);
  return { ticket: await getTicket(ticket.id), sms };
}

// ---------------------------------------------------------------------------
// RE-ENQUEUE at tail — “move to back” (dequeue from counter, enqueue again at end)
// What happens: LREM + RPUSH puts the same id at the back of the LIST (last to be called).
// ---------------------------------------------------------------------------
export async function moveToBack(counterId) {
  const counter = await requireOpenCounter(counterId);
  if (!counter.currentTicketId) throw httpError(400, 'There is no customer at this counter.');
  const ticket = await requireTicket(counter.currentTicketId);
  await redis.srem('absa:serving', ticket.id);
  await redis.hset(counterKey(counter.id), 'currentTicketId', '');
  await redis.lrem(queueKey(ticket.serviceId), 0, ticket.id);
  await redis.rpush(queueKey(ticket.serviceId), ticket.id);
  await hsetAll(ticketKey(ticket.id), {
    status: 'waiting',
    counterId: '',
    counterLabel: '',
    tellerName: '',
    calledAt: '',
  });
  await pushActivity(`${ticket.id} moved to the back of the ${ticket.serviceName} queue`);
  return { ticket: await getTicket(ticket.id) };
}

export async function leaveQueue(id, phone) {
  const ticket = await requireTicket(id);
  const mobile = normalizePhone(phone);
  if (mobile !== ticket.phone) throw httpError(403, 'That mobile number does not match this ticket.');
  if (!['waiting', 'serving'].includes(ticket.status)) return { ticket: customerView(ticket) };
  const updated = await release(ticket, 'left');
  await pushActivity(`${ticket.id} left the ${ticket.serviceName} queue`);
  return { ticket: customerView(updated) };
}

export async function cancelTicket(id) {
  const ticket = await requireTicket(id);
  if (!['waiting', 'serving'].includes(ticket.status)) return { ticket };
  const updated = await release(ticket, 'cancelled');
  await pushActivity(`${ticket.id} cancelled`);
  return { ticket: updated };
}

export async function resend(ticketId) {
  const ticket = await requireTicket(ticketId);
  const kind = ticket.status === 'serving' ? 'called' : 'join';
  let peopleAhead = ticket.peopleAheadAtJoin;
  if (ticket.status === 'waiting') {
    const ids = await redis.lrange(queueKey(ticket.serviceId), 0, -1);
    const index = ids.indexOf(ticket.id);
    if (index >= 0) peopleAhead = index;
  }
  const sampled = await averageOf('absa:samples:service');
  const avgServiceMs = sampled ?? config.avgServiceMinutes * 60 * 1000;
  const sms = await sendSms({
    to: ticket.phone,
    ticketId: ticket.id,
    kind,
    body: messageFor(kind, ticket, { peopleAhead, etaText: etaText(peopleAhead, avgServiceMs) }),
  });
  return { ticket: await getTicket(ticket.id), sms };
}

export async function sendTestSms(phone) {
  const mobile = normalizePhone(phone);
  const sms = await sendSms({
    to: mobile,
    kind: 'test',
    body: messageFor('test'),
  });
  return { sms };
}

export async function positionFor(ticket) {
  if (!ticket || ticket.status !== 'waiting') return null;
  const ids = await redis.lrange(queueKey(ticket.serviceId), 0, -1);
  const index = ids.indexOf(ticket.id);
  return index === -1 ? null : index;
}

export async function resetBranch() {
  let cursor = '0';
  do {
    const [next, keys] = await redis.scan(cursor, 'MATCH', 'absa:*', 'COUNT', 200);
    cursor = next;
    if (keys.length) await redis.del(...keys);
  } while (cursor !== '0');
  await ensureCounters();
  await ensureStats();
}
