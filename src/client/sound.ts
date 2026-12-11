/// <reference lib="dom" />
/**
 * The game screen's sounds: short WAV files from `static/sounds` (built by
 * `scripts/make-sounds.sh`) and the announcer's calls of 0 to 180 from
 * `static/sounds/calls` (built by `scripts/make-announcer.py`).
 *
 * Each sound is decoded once and then played from memory, so a press sounds
 * at once. A key press stops the key sound still playing and starts it
 * again. Bust and finish share a channel of their own, and the calls have
 * another, so a key press never cuts them off. Every source plays once, then
 * is disconnected, so nothing piles up in the audio graph however long a
 * game runs.
 *
 * @module
 */

export type Sound = "key" | "bust" | "finish";

const SOUNDS: readonly Sound[] = ["key", "bust", "finish"];

let context: AudioContext | null = null;
const buffers = new Map<Sound, AudioBuffer>();
/** The calls heard so far, by points; each is loaded the first time it is needed. */
const calls = new Map<number, Promise<AudioBuffer>>();
type Channel = "key" | "effect" | "call";
/** What plays on each channel now, so the next sound there can stop it. */
const playing = new Map<Channel, AudioBufferSourceNode>();
/** Goes up on {@linkcode silence}, so a call still loading then stays quiet. */
let silenced = 0;

/**
 * Lets sound start. Browsers keep it silent until the page is touched, and
 * count only some events as a touch: call this from touchend, mousedown or
 * keydown, not from pointerdown, which iOS does not count.
 */
export function unlockSound(): void {
  const audio = audioContext();
  // iOS suspends or interrupts the context, for example after a phone call.
  if (audio.state !== "running") void audio.resume();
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
  buffers.set(name, await decode(audio, `/static/sounds/${name}.wav`));
}

async function decode(audio: AudioContext, url: string): Promise<AudioBuffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return await audio.decodeAudioData(await response.arrayBuffer());
}

/** Plays a sound from the start, stopping what plays on its channel. */
export function play(name: Sound): void {
  const buffer = buffers.get(name);
  if (!buffer) return; // Still loading: better silent than late.
  start(buffer, name === "key" ? "key" : "effect");
}

/** The announcer calls out a visit's points, 0 to 180. */
export async function callOut(points: number): Promise<void> {
  if (!Number.isInteger(points) || points < 0 || points > 180) return;
  const audio = audioContext();
  const asked = silenced;
  let call = calls.get(points);
  if (!call) {
    call = decode(audio, `/static/sounds/calls/${points}.mp3`);
    call.catch(() => calls.delete(points)); // Try again next time.
    calls.set(points, call);
  }
  const buffer = await call;
  if (asked === silenced) start(buffer, "call");
}

function start(buffer: AudioBuffer, channel: Channel): void {
  const audio = audioContext();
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

/** Stops all sound: for the sound toggle. */
export function silence(): void {
  silenced++;
  for (const source of playing.values()) source.stop();
}
