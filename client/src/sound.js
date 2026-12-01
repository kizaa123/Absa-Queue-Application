let cachedVoice = null;
let activeUtterance = null;
let audioContext = null;
let bellBuffer = null;

const DIGITS = {
  0: 'zero',
  1: 'one',
  2: 'two',
  3: 'three',
  4: 'four',
  5: 'five',
  6: 'six',
  7: 'seven',
  8: 'eight',
  9: 'nine',
};

function isFemale(voice) {
  const label = `${voice.name} ${voice.voiceURI}`.toLowerCase();
  if (/\b(david|mark|george|ravi|james|daniel|guy|male)\b/.test(label)) return false;
  return /zira|hazel|susan|heera|samantha|victoria|karen|moira|fiona|kate|serena|linda|aria|natasha|female|woman/.test(label);
}

function voicesList() {
  return window.speechSynthesis?.getVoices() || [];
}

function refreshVoice() {
  const voices = voicesList();
  const english = voices.filter((voice) => /^en/i.test(voice.lang));
  const pool = english.length ? english : voices;
  cachedVoice = pool.find(isFemale) || null;
  return cachedVoice;
}

function pickVoice() {
  const preferred = cachedVoice || refreshVoice();
  if (preferred) return preferred;
  const voices = voicesList();
  return (
    voices.find((voice) => /^en(-|_)?(GB|US|ZA)/i.test(voice.lang))
    || voices.find((voice) => /^en/i.test(voice.lang))
    || voices[0]
    || null
  );
}

if (window.speechSynthesis) {
  refreshVoice();
  window.speechSynthesis.addEventListener('voiceschanged', refreshVoice);
}

/** Call once from a tap (e.g. teller login) so mobile browsers load voices early. */
export function primeSpeech() {
  refreshVoice();
  voicesList();
  const ctx = context();
  if (ctx?.state === 'suspended') void ctx.resume();
}

function context() {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return null;
  if (!audioContext) audioContext = new AudioCtx();
  return audioContext;
}

function makeBell(ctx) {
  const duration = 1.15;
  const length = Math.floor(ctx.sampleRate * duration);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  const partials = [
    [784, 0.55, 2.2],
    [1175, 0.2, 3.2],
    [1568, 0.1, 4.1],
  ];
  for (let index = 0; index < length; index += 1) {
    const time = index / ctx.sampleRate;
    let sample = 0;
    partials.forEach(([frequency, level, decay]) => {
      sample += Math.sin(2 * Math.PI * frequency * time) * level * Math.exp(-decay * time);
    });
    data[index] = sample * 0.8;
  }
  return buffer;
}

function playBell() {
  const ctx = context();
  if (!ctx) return;
  if (ctx.state === 'suspended') void ctx.resume();
  if (!bellBuffer) bellBuffer = makeBell(ctx);
  const source = ctx.createBufferSource();
  const gain = ctx.createGain();
  source.buffer = bellBuffer;
  gain.gain.value = 0.8;
  source.connect(gain).connect(ctx.destination);
  source.start();
}

function spokenTicket(ticketId) {
  return String(ticketId || '')
    .trim()
    .split('')
    .map((character) => {
      if (/[A-Za-z]/.test(character)) return character.toUpperCase();
      if (/[0-9]/.test(character)) return character;
      return '';
    })
    .filter(Boolean)
    .join(' ');
}

function spokenCounter(counterLabel) {
  return String(counterLabel || '').replace(/\d+/g, (number) => number.split('').map((digit) => DIGITS[digit] || digit).join(' '));
}

export function callPhrase(ticketId, counterLabel) {
  return `Ticket ${spokenTicket(ticketId)}. Please move to ${spokenCounter(counterLabel)}.`;
}

/**
 * First speak() must run in the same tap/click (iOS). Optional onEnd runs after the line finishes.
 */
function speakImmediate(phrase, voice, onEnd) {
  const synthesis = window.speechSynthesis;
  if (!synthesis || !phrase) return false;
  try {
    synthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(phrase);
    if (voice) {
      utterance.voice = voice;
      utterance.lang = voice.lang || 'en-GB';
    } else {
      utterance.lang = 'en-GB';
    }
    utterance.rate = 0.95;
    utterance.pitch = 1;
    utterance.volume = 1;
    utterance.onstart = () => {
      document.documentElement.dataset.speechStarted = 'yes';
    };
    utterance.onerror = (event) => {
      document.documentElement.dataset.speechError = event.error || 'error';
      onEnd?.();
    };
    utterance.onend = () => {
      onEnd?.();
    };
    activeUtterance = utterance;
    synthesis.speak(utterance);
    return true;
  } catch {
    return false;
  }
}

let callVersion = 0;

const REPEAT_GAP_MS = 450;

export function announceNow(ticketId, counterLabel) {
  if (!ticketId || !counterLabel) return false;
  if (!window.speechSynthesis) return false;

  const version = ++callVersion;
  const phrase = callPhrase(ticketId, counterLabel);
  const voice = pickVoice();

  document.documentElement.dataset.lastCall = phrase;
  document.documentElement.dataset.voice = voice?.name || 'default';
  document.documentElement.dataset.speechError = '';
  document.documentElement.dataset.speechStarted = '';

  const ctx = context();
  if (ctx?.state === 'suspended') void ctx.resume();

  const secondPass = () => {
    if (version !== callVersion) return;
    window.setTimeout(() => {
      if (version !== callVersion) return;
      playBell();
      speakImmediate(phrase, voice);
    }, REPEAT_GAP_MS);
  };

  playBell();
  return speakImmediate(phrase, voice, secondPass);
}