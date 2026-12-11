"""Builds the announcer's calls, static/sounds/calls/0.mp3 to 180.mp3.

The voice comes from Qwen3-TTS (Apache-2.0), in two steps:

1. The VoiceDesign model makes the announcer from a description in words,
   saying a few calls: scripts/announcer-reference.wav. It is kept, so the
   voice stays the same when the calls are built again.
2. The Base model says each call in that voice, cloned from the reference.
   Designing each call on its own would give 181 different men.

The clips are committed, so this only needs to run after a change here, on
a machine with Python 3.12 or later, ffmpeg and about 16 GB of memory (a
GPU is not needed; it takes about 35 minutes on 4 CPU cores):

    pip install torch qwen-tts soundfile
    python3 scripts/make-announcer.py            # keeps the reference
    python3 scripts/make-announcer.py --redesign # makes a new announcer
"""

import subprocess
import sys
import tempfile
from pathlib import Path

import soundfile
import torch
from qwen_tts import Qwen3TTSModel

ROOT = Path(__file__).parent.parent
REFERENCE = ROOT / "scripts" / "announcer-reference.wav"
CALLS = ROOT / "static" / "sounds" / "calls"

VOICE = (
    "Ein alter Mann um die achtzig, männlicher deutscher Darts-Ansager mit tiefer, brüchiger, leicht "
    "zittriger und warmer Altmännerstimme. Noch rüstig und wach, ruft die Punktzahlen klar aus. "
    "Er freut sich still und zufrieden über jeden Wurf, bleibt dabei ruhig, gelassen und herzlich, nicht begeistert."
)
REFERENCE_TEXT = "Sechsundzwanzig! ... Hundert! ... Hundertachtzig!"
# The take: the reference with this seed is the voice picked by ear.
SEED = 11
# Low temperature: a steady voice, the same man in every call.
SAMPLING = {"temperature": 0.5, "subtalker_temperature": 0.5, "top_p": 0.8}

# Only the silence at both ends is cut, so a call comes right after the dart.
TRIM = (
    "silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.02,"
    "areverse,silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.1,areverse"
)

ONES = ["null", "eins", "zwei", "drei", "vier", "fünf", "sechs", "sieben", "acht", "neun"]
TEENS = ["zehn", "elf", "zwölf", "dreizehn", "vierzehn", "fünfzehn", "sechzehn", "siebzehn", "achtzehn", "neunzehn"]
TENS = ["", "", "zwanzig", "dreißig", "vierzig", "fünfzig", "sechzig", "siebzig", "achtzig", "neunzig"]


def german(n: int) -> str:
    """The German word for 0 to 199: 26 is "sechsundzwanzig", 101 "hunderteins"."""
    if n >= 100:
        return "hundert" + (german(n - 100) if n > 100 else "")
    if n < 10:
        return ONES[n]
    if n < 20:
        return TEENS[n - 10]
    tens, ones = divmod(n, 10)
    if ones == 0:
        return TENS[tens]
    return ("ein" if ones == 1 else ONES[ones]) + "und" + TENS[tens]


def load(name: str) -> Qwen3TTSModel:
    return Qwen3TTSModel.from_pretrained(f"Qwen/Qwen3-TTS-12Hz-1.7B-{name}", device_map="cpu", dtype=torch.float32)


def main(redesign: bool) -> None:
    if redesign or not REFERENCE.exists():
        torch.manual_seed(SEED)
        wavs, rate = load("VoiceDesign").generate_voice_design(
            text=REFERENCE_TEXT, language="German", instruct=VOICE, **SAMPLING
        )
        soundfile.write(REFERENCE, wavs[0], rate)

    model = load("Base")
    prompt = model.create_voice_clone_prompt(ref_audio=str(REFERENCE), ref_text=REFERENCE_TEXT)
    CALLS.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        for n in range(181):
            torch.manual_seed(SEED + n)
            wavs, rate = model.generate_voice_clone(
                text=german(n).capitalize() + "!", language="German", voice_clone_prompt=prompt, **SAMPLING
            )
            raw = Path(tmp) / f"{n}.wav"
            soundfile.write(raw, wavs[0], rate)
            subprocess.run(
                ["ffmpeg", "-loglevel", "error", "-y", "-i", raw, "-af", TRIM, "-ar", "44100", "-ac", "1",
                 "-c:a", "libmp3lame", "-b:a", "64k", CALLS / f"{n}.mp3"],
                check=True,
            )
            print(n, german(n), flush=True)


if __name__ == "__main__":
    main("--redesign" in sys.argv[1:])
