import { randomUUID } from 'crypto';
import { config } from './config.js';
import { redis, hsetAll } from './redis.js';
import { formatPhone } from './phone.js';

const from = () => config.smsSender;

/**
 * textbee sends from a phone SIM — replies still reach that handset.
 * This line tells customers not to reply; ignore the inbox or use a dedicated SIM.
 */
const NO_REPLY = ' Do not reply to this message.';

function withFooter(text) {
  return `${text}${NO_REPLY}`;
}

function joinBody(ticket, peopleAhead, etaText) {
  const ahead =
    peopleAhead === 0
      ? 'You are at the front of the queue.'
      : `${peopleAhead} ${peopleAhead === 1 ? 'person is' : 'people are'} ahead of you.`;
  return withFooter(
    `${from()}: Hi ${ticket.name}, your ticket is ${ticket.id} for ${ticket.serviceName}. ${ahead} ${etaText} We will text you when a teller calls your number.`,
  );
}

function calledBody(ticket) {
  return withFooter(
    `${from()}: Ticket ${ticket.id}, please come to ${ticket.counterLabel} now. ${ticket.tellerName} is ready to help you with ${ticket.serviceName}.`,
  );
}

function recallBody(ticket) {
  return withFooter(
    `${from()}: Calling ticket ${ticket.id} again. Please go to ${ticket.counterLabel} now.`,
  );
}

export function messageFor(kind, ticket, extras = {}) {
  if (kind === 'join') return joinBody(ticket, extras.peopleAhead ?? 0, extras.etaText || '');
  if (kind === 'called') return calledBody(ticket);
  if (kind === 'recall') return recallBody(ticket);
  return withFooter(`${from()}: This is a test from the virtual queue kiosk. Queue texts are working.`);
}

async function deliver(to, body) {
  if (config.smsProvider === 'twilio') {
    const auth = Buffer.from(`${config.twilio.sid}:${config.twilio.token}`).toString('base64');
    const response = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${config.twilio.sid}/Messages.json`,
      {
        method: 'POST',
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({ To: to, From: config.twilio.from, Body: body }),
        signal: AbortSignal.timeout(10000),
      },
    );
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.message || 'Twilio rejected the SMS.');
    }
    return { provider: 'twilio', providerId: data.sid || '', deliveredTo: 'handset' };
  }

  if (config.smsProvider === 'africastalking') {
    const params = new URLSearchParams({
      username: config.africa.username,
      to,
      message: body,
    });
    if (config.africa.from) params.set('from', config.africa.from);
    const response = await fetch('https://api.africastalking.com/version1/messaging', {
      method: 'POST',
      headers: {
        apiKey: config.africa.apiKey,
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: params,
      signal: AbortSignal.timeout(10000),
    });
    const data = await response.json().catch(() => ({}));
    const recipient = data?.SMSMessageData?.Recipients?.[0];
    if (!response.ok || (recipient && recipient.status !== 'Success')) {
      throw new Error(recipient?.status || data?.SMSMessageData?.Message || 'Africa\'s Talking rejected the SMS.');
    }
    return {
      provider: 'africastalking',
      providerId: recipient?.messageId || '',
      deliveredTo: 'handset',
    };
  }

  if (config.smsProvider === 'textbee') {
    if (!config.textbee.apiKey) {
      throw new Error('TEXTBEE_API_KEY is missing in .env');
    }
    const payload = {
      recipients: [to],
      message: body,
    };
    if (config.textbee.deviceId) payload.deviceId = config.textbee.deviceId;
    const response = await fetch(`${config.textbee.baseUrl}/gateway/send-sms`, {
      method: 'POST',
      headers: {
        'x-api-key': config.textbee.apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15000),
    });
    const data = await response.json().catch(() => ({}));
    const accepted =
      response.ok && data?.data?.success !== false && (data?.data?.smsBatchId || data?.data?.successCount > 0);
    if (!accepted) {
      const msg =
        (typeof data?.data?.message === 'string' && data.data.message) ||
        (typeof data?.message === 'string' && data.message) ||
        (typeof data?.error === 'string' && data.error) ||
        `textbee rejected the SMS (${response.status}).`;
      throw new Error(msg);
    }
    const batchId = data?.data?.smsBatchId || '';
    return { provider: 'textbee', providerId: batchId, deliveredTo: 'handset' };
  }

  return { provider: 'inbox', providerId: '', deliveredTo: 'outbox' };
}

export async function sendSms({ to, body, ticketId = '', kind = 'test' }) {
  const at = new Date().toISOString();
  let status = 'sent';
  let error = '';
  let delivery = { provider: config.smsProvider, providerId: '', deliveredTo: 'outbox' };

  try {
    delivery = await deliver(to, body);
  } catch (err) {
    status = 'failed';
    error = err.message || 'SMS failed';
    delivery = { provider: config.smsProvider, providerId: '', deliveredTo: 'none' };
  }

  const record = {
    id: randomUUID(),
    to,
    toDisplay: formatPhone(to),
    body,
    ticketId,
    kind,
    at,
    status,
    provider: delivery.provider,
    providerId: delivery.providerId,
    deliveredTo: delivery.deliveredTo,
    error,
  };

  await redis.lpush('absa:sms', JSON.stringify(record));
  await redis.ltrim('absa:sms', 0, 99);

  if (ticketId) {
    const rawHistory = await redis.hget(`absa:ticket:${ticketId}`, 'smsHistory');
    let history = [];
    try {
      history = JSON.parse(rawHistory || '[]');
    } catch {
      history = [];
    }
    history.unshift({
      id: record.id,
      kind,
      body,
      status,
      provider: record.provider,
      deliveredTo: record.deliveredTo,
      providerId: record.providerId,
      at,
      error,
    });
    await hsetAll(`absa:ticket:${ticketId}`, {
      smsHistory: JSON.stringify(history.slice(0, 8)),
      lastSmsStatus: status,
      lastSmsBody: body,
      lastSmsAt: at,
    });
  }

  const target = status === 'sent' ? record.deliveredTo : 'failed';
  console.log(`SMS [${kind}] ${formatPhone(to)} via ${record.provider} -> ${target}: ${body}`);
  return record;
}
