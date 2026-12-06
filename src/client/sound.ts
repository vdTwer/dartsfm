/// <reference lib="dom" />
/**
 * The thump a keypad button makes, synthesised with Web Audio so the app
 * ships no sound files.
 *
 * @module
 */

let context: AudioContext | null = null;
let noise: AudioBuffer | null = null;

/**
 * Lets the audio start. Browsers keep it silent until the page is touched,
 * and iOS only counts some events, so call this on every press.
 */
export function unlockSound(): AudioContext {
  context ??= new AudioContext();
  if (context.state !== "running") void context.resume();
  return context;
}

/** A short, deep thump: a falling sine with a soft click on top. */
export function thump(): void {
  const audio = unlockSound();
  const start = audio.currentTime;

  // The body: a sine falling from 150 Hz to 45 Hz, with its octave for warmth.
  for (const [type, from, to, level] of [["sine", 150, 45, 0.9], ["triangle", 300, 90, 0.18]] as const) {
    const tone = audio.createOscillator();
    tone.type = type;
    tone.frequency.setValueAtTime(from, start);
    tone.frequency.exponentialRampToValueAtTime(to, start + 0.14);
    tone.connect(envelope(audio, start, level, 0.22)).connect(audio.destination);
    tone.start(start);
    tone.stop(start + 0.25);
  }

  // The click: 15 ms of low-passed noise, like a felt hammer hitting.
  noise ??= whiteNoise(audio, 0.015);
  const click = audio.createBufferSource();
  click.buffer = noise;
  const filter = audio.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = 1800;
  click.connect(filter).connect(envelope(audio, start, 0.35, 0.03)).connect(audio.destination);
  click.start(start);
}

/** A gain that rises in 4 ms to `level`, then fades out over `length` seconds. */
function envelope(audio: AudioContext, start: number, level: number, length: number): GainNode {
  const gain = audio.createGain();
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(level, start + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
  return gain;
}

function whiteNoise(audio: AudioContext, seconds: number): AudioBuffer {
  const buffer = audio.createBuffer(1, Math.ceil(audio.sampleRate * seconds), audio.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  return buffer;
}
