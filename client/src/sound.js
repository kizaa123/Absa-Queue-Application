let cachedVoice = null;
let activeUtterance = null;
let audioContext = null;
let bellBuffer = null;
let speakTimer = 0;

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

function refreshVoice() {
  const voices = window.speechSynthesis?.getVoices() || [];
  const english = voices.filter((voice) => /^en/i.test(voice.lang));
  cachedVoice = (english.length ? english : voices).find(isFemale) || null;
  return cachedVoice;
}

if (window.speechSynthesis) {
  refreshVoice();
  window.speechSynthesis.addEventListener('voiceschanged', refreshVoice);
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
  if (ctx.state === 'suspended') ctx.resume();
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

function wait(ms) {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

function speak(phrase, voice) {
  const synthesis = window.speechSynthesis;
  if (!synthesis || !voice) return Promise.resolve();
  return new Promise((resolve) => {
    const utterance = new SpeechSynthesisUtterance(phrase);
    utterance.voice = voice;
    utterance.lang = voice.lang || 'en-US';
    utterance.rate = 1;
    utterance.pitch = 1;
    utterance.volume = 1;
    utterance.onstart = () => {
      const count = Number(document.documentElement.dataset.speechCount || 0) + 1;
      document.documentElement.dataset.speechCount = String(count);
      document.documentElement.dataset.speechStarted = 'yes';
    };
    utterance.onend = () => resolve();
    utterance.onerror = (event) => {
      document.documentElement.dataset.speechError = event.error || 'error';
      resolve();
    };
    activeUtterance = utterance;
    if (synthesis.speaking || synthesis.pending) synthesis.cancel();
    window.setTimeout(() => synthesis.speak(activeUtterance), 40);
  });
}

let callVersion = 0;

export function announceNow(ticketId, counterLabel) {
  const voice = cachedVoice || refreshVoice();
  if (!voice || !ticketId || !counterLabel) return false;
  const phrase = callPhrase(ticketId, counterLabel);
  const version = ++callVersion;
  document.documentElement.dataset.lastCall = phrase;
  document.documentElement.dataset.voice = voice.name;
  document.documentElement.dataset.speechError = '';
  document.documentElement.dataset.speechStarted = '';
  document.documentElement.dataset.speechCount = '0';
  window.clearTimeout(speakTimer);

  const run = async () => {
    for (let time = 0; time < 2; time += 1) {
      if (version !== callVersion) return;
      playBell();
      await wait(650);
      if (version !== callVersion) return;
      await speak(phrase, voice);
      await wait(350);
    }
  };
  run();
  return true;
}
