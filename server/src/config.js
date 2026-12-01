import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
dotenv.config({ path: path.join(root, '.env') });

export const services = [
  {
    id: 'cash',
    name: 'Cash & deposits',
    prefix: 'C',
    description: 'Withdrawals, deposits, and transfers',
  },
  {
    id: 'accounts',
    name: 'Accounts',
    prefix: 'A',
    description: 'Open an account, details, and statements',
  },
  {
    id: 'cards',
    name: 'Cards',
    prefix: 'K',
    description: 'New cards, PIN resets, and disputes',
  },
  {
    id: 'loans',
    name: 'Loans & credit',
    prefix: 'L',
    description: 'Personal loans, home loans, and limits',
  },
  {
    id: 'forex',
    name: 'Foreign exchange',
    prefix: 'F',
    description: 'Travel money and currency exchange',
  },
  {
    id: 'help',
    name: 'General help',
    prefix: 'H',
    description: 'Questions and other branch services',
  },
];

const twilioReady = Boolean(
  process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM,
);
const atReady = Boolean(process.env.AT_USERNAME && process.env.AT_API_KEY);
const textbeeReady = Boolean((process.env.TEXTBEE_API_KEY || '').trim());

function smsProvider() {
  const chosen = (process.env.SMS_PROVIDER || '').trim().toLowerCase();
  if (
    chosen === 'twilio' ||
    chosen === 'africastalking' ||
    chosen === 'textbee' ||
    chosen === 'inbox'
  ) {
    return chosen;
  }
  if (twilioReady) return 'twilio';
  if (atReady) return 'africastalking';
  if (textbeeReady) return 'textbee';
  return 'inbox';
}

export const config = {
  port: Number(process.env.PORT || 4000),
  redisUrl: (process.env.REDIS_URL || '').trim(),
  branch: {
    name: process.env.BRANCH_NAME || 'Absa Rosebank',
    code: process.env.BRANCH_CODE || '632005',
  },
  /** Name shown at the start of every SMS (e.g. AbsaBank). */
  smsSender: (process.env.SMS_SENDER_NAME || 'AbsaBank').trim(),
  timezone: process.env.BRANCH_TIMEZONE || 'Africa/Johannesburg',
  tellerPin: process.env.TELLER_PIN || '2468',
  counterCount: Math.min(12, Math.max(1, Number(process.env.COUNTER_COUNT || 4))),
  avgServiceMinutes: Math.max(1, Number(process.env.AVG_SERVICE_MINUTES || 4)),
  smsProvider: smsProvider(),
  twilio: {
    sid: process.env.TWILIO_ACCOUNT_SID || '',
    token: process.env.TWILIO_AUTH_TOKEN || '',
    from: process.env.TWILIO_FROM || '',
  },
  africa: {
    username: process.env.AT_USERNAME || '',
    apiKey: process.env.AT_API_KEY || '',
    from: process.env.AT_FROM || '',
  },
  textbee: {
    apiKey: (process.env.TEXTBEE_API_KEY || '').trim(),
    baseUrl: (process.env.TEXTBEE_BASE_URL || 'https://api.textbee.dev/api/v1').replace(/\/$/, ''),
    deviceId: (process.env.TEXTBEE_DEVICE_ID || '').trim(),
  },
  services,
};

export function serviceById(id) {
  return services.find((service) => service.id === id) || null;
}
