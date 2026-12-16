// Sonidos sintetizados con WebAudio: no hay archivos de audio que descargar.
// El navegador solo deja sonar después de un gesto del usuario, por eso el
// AudioContext se crea la primera vez que hace falta (tras mover una ficha).

const MUTE_KEY = 'michi.mute';
let ctx = null;

export const isMuted = () => localStorage.getItem(MUTE_KEY) === '1';
export const setMuted = (muted) => localStorage.setItem(MUTE_KEY, muted ? '1' : '0');

function audio() {
  if (isMuted()) return null;
  ctx ??= new AudioContext();
  return ctx;
}

/** Maullido corto: un tono que sube y baja. Suena al fusionar o capturar. */
export function meow() {
  const a = audio();
  if (!a) return;
  const t = a.currentTime;
  const osc = a.createOscillator();
  const gain = a.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(650, t);
  osc.frequency.linearRampToValueAtTime(1000, t + 0.08);
  osc.frequency.linearRampToValueAtTime(520, t + 0.25);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(0.18, t + 0.03);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
  osc.connect(gain).connect(a.destination);
  osc.start(t);
  osc.stop(t + 0.3);
}

/** Bufido: ruido filtrado. Suena en duelos y adopciones. */
export function hiss() {
  const a = audio();
  if (!a) return;
  const t = a.currentTime;
  const length = Math.floor(a.sampleRate * 0.3);
  const buffer = a.createBuffer(1, length, a.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length);
  const source = a.createBufferSource();
  source.buffer = buffer;
  const filter = a.createBiquadFilter();
  filter.type = 'highpass';
  filter.frequency.value = 2500;
  const gain = a.createGain();
  gain.gain.value = 0.12;
  source.connect(filter).connect(gain).connect(a.destination);
  source.start(t);
}
