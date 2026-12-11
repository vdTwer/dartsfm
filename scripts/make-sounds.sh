#!/bin/sh
# Builds the game screen's sound effects in static/sounds with ffmpeg.
# The files are committed, so this only needs to run after a change here.
#
# WAV, not MP3: MP3 files start with a few dozen milliseconds of encoder
# padding, which a key press would hear as lag. Every sound is synthesised
# from formulas, so the repository holds no recordings from elsewhere.
set -eu
cd "$(dirname "$0")/../static/sounds"

# make NAME SECONDS EXPRESSION: one mono 44.1 kHz WAV from an aevalsrc formula.
make() {
  ffmpeg -loglevel error -y -f lavfi -i "aevalsrc='$3':s=44100:d=$2" -ac 1 -c:a pcm_s16le "$1.wav"
}

# Key: a short wooden tock. A tone sliding from 700 Hz down to 180 Hz (its
# phase is the integral of that frequency), a bright tick and a puff of noise.
make key 0.12 "\
0.55*sin(2*PI*(180*t+520*(1-exp(-60*t))/60))*exp(-38*t)\
+0.18*sin(2*PI*1650*t)*exp(-110*t)\
+0.12*(2*random(0)-1)*exp(-320*t)"

# Bust: a sad trombone, womp womp womp wooomp. Four notes falling a semitone
# each (G3 F#3 F3 E3), the last one longer, with vibrato and sliding down.
# Each note is a tone with its first overtones and a soft attack and release.
note() { # START LENGTH FREQUENCY: the formula of one note
  echo "between(t,$1,$1+$2)*min(1,(t-$1)*25)*min(1,($1+$2-t)*12)\
*(sin(2*PI*$3*(t-$1))+0.5*sin(4*PI*$3*(t-$1))+0.25*sin(6*PI*$3*(t-$1)))"
}
make bust 1.75 "0.45*($(note 0 0.28 196)+$(note 0.32 0.28 185)+$(note 0.64 0.28 174.6)\
+between(t,0.96,1.75)*min(1,(t-0.96)*25)*min(1,(1.75-t)*5)\
*(sin(2*PI*(164.8*(t-0.96)-6*(t-0.96)^2)+3*sin(2*PI*5.5*(t-0.96)))\
+0.5*sin(4*PI*(164.8*(t-0.96)-6*(t-0.96)^2)+6*sin(2*PI*5.5*(t-0.96)))\
+0.25*sin(6*PI*(164.8*(t-0.96)-6*(t-0.96)^2)+9*sin(2*PI*5.5*(t-0.96)))))"

# Finish: a bright fanfare. C5 E5 G5 rise quickly to a ringing C6, as bells
# (a tone, its octave and a touch of a high partial, each fading away).
bell() { # START FREQUENCY DECAY: the formula of one bell
  echo "gte(t,$1)*min(1,(t-$1)*200)*exp(-$3*(t-$1))\
*(sin(2*PI*$2*(t-$1))+0.35*sin(4*PI*$2*(t-$1))+0.12*sin(2*PI*$2*2.76*(t-$1)))"
}
make finish 1.6 "0.3*($(bell 0 523.25 7)+$(bell 0.11 659.25 7)+$(bell 0.22 783.99 6)\
+$(bell 0.36 1046.5 2.6)+0.6*$(bell 0.36 783.99 2.6)+0.5*$(bell 0.36 659.25 2.6))"
