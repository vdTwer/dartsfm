/// <reference lib="dom" />
/**
 * The game screen's sounds: short WAV files from `static/sounds` (built by
 * `scripts/make-sounds.sh`) and a German announcer.
 *
 * Each sound is decoded once and then played from memory, so a press sounds
 * at once. A key press stops the key sound still playing and starts it
 * again; bust and finish have a channel of their own, so a key press never
 * cuts them off. Every source plays once, then is disconnected, so nothing
 * piles up in the audio graph however long a game runs.
 *
 * @module
 */

export type Sound = "key" | "bust" | "finish";

const SOUNDS: readonly Sound[] = ["key", "bust", "finish"];

let context: AudioContext | null = null;
const buffers = new Map<Sound, AudioBuffer>();
/** What plays on each channel now, so the next sound there can stop it. */
const playing = new Map<"key" | "effect", AudioBufferSourceNode>();
let speechUnlocked = false;

/**
 * Lets sound and speech start. Browsers keep both silent until the page is
 * touched, and count only some events as a touch: call this from touchend,
 * mousedown or keydown, not from pointerdown, which iOS does not count.
 */
export function unlockSound(): void {
  const audio = audioContext();
  // iOS suspends or interrupts the context, for example after a call.
  if (audio.state !== "running") void audio.resume();
  // iOS speaks only after a first utterance started by a touch.
  if (!speechUnlocked && "speechSynthesis" in globalThis) {
    speechUnlocked = true;
    const silent = new SpeechSynthesisUtterance(" ");
    silent.volume = 0;
    speechSynthesis.speak(silent);
  }
}

/** Loads the sound files, so the first press already sounds. */
export function prepareSound(): void {
  audioContext();
}

/** The one audio context. Creating it starts loading the sound files. */
function audioContext(): AudioContext {
  if (!context) {
    context = new AudioContext();
    for (const name of SOUNDS) void load(context, name);
  }
  return context;
}

async function load(audio: AudioContext, name: Sound): Promise<void> {
  const response = await fetch(`/static/sounds/${name}.wav`);
  buffers.set(name, await audio.decodeAudioData(await response.arrayBuffer()));
}

/** Plays a sound from the start, stopping what plays on its channel. */
export function play(name: Sound): void {
  const audio = audioContext();
  const buffer = buffers.get(name);
  if (!buffer) return; // Still loading: better silent than late.
  const channel = name === "key" ? "key" : "effect";
  playing.get(channel)?.stop();

  const source = audio.createBufferSource();
  source.buffer = buffer;
  source.connect(audio.destination);
  source.onended = () => {
    source.disconnect();
    if (playing.get(channel) === source) playing.delete(channel);
  };
  source.start();
  playing.set(channel, source);
}

/**
 * Says `text` in German, cutting off whatever is still being said. Numbers
 * in the text are read as German numbers ("140" becomes "hundertvierzig").
 */
export function announce(text: string): void {
  if (!("speechSynthesis" in globalThis)) return;
  speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = "de-DE";
  const voice = germanVoice();
  if (voice) utterance.voice = voice;
  utterance.rate = 1.05;
  speechSynthesis.speak(utterance);
}

/** A German voice, from Germany if there is one. The list may still be empty while voices load. */
function germanVoice(): SpeechSynthesisVoice | undefined {
  const voices = speechSynthesis.getVoices();
  return voices.find((v) => v.lang.replace("_", "-") === "de-DE") ??
    voices.find((v) => v.lang.toLowerCase().startsWith("de"));
}

/** Stops all sound and speech: for the sound toggle. */
export function silence(): void {
  for (const source of playing.values()) source.stop();
  if ("speechSynthesis" in globalThis) speechSynthesis.cancel();
}
