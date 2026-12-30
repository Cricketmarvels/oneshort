#!/usr/bin/env bash
# Puts sound on the rendered pictures and writes the finished files into out/.
#   ./build.sh            every file          ./build.sh main | short     just that cut
#
# Dialogue: there is no recorded actor yet. When a real recording exists, save it as audio/dialogue-main.wav
# (and audio/dialogue-short.wav), timed to the film, and run this again: it is mixed into the reel and the clean
# version, and the music dips under it. Until then the reel carries music and sound effects, and a separate
# GUIDE file carries the computer placeholder voice, for timing only.
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p out/guide
ENC=(-c:v copy -c:a aac -b:a 192k -ar 48000 -movflags +faststart -shortest)

voice_guide() {   # the placeholder lines, each at its time in the film -> audio/scratch-voice-<cut>.wav
  local cut=$1 args=() filt="" n=0
  while read -r id at; do
    args+=(-i "audio/scratch-voice/$id.wav"); filt+="[$n]adelay=$(python3 -c "print(int($at*1000))"):all=1[v$n];"; n=$((n+1))
  done < <(python3 -c "import json;[print(i,a) for i,a,b in json.load(open('out/timing-$cut.json'))['lines']]")
  local mix=""; for i in $(seq 0 $((n-1))); do mix+="[v$i]"; done
  ffmpeg -y -loglevel error "${args[@]}" -filter_complex "${filt}${mix}amix=inputs=$n:normalize=0,apad=whole_dur=$(python3 -c "import json;print(json.load(open('out/timing-$cut.json'))['duration'])")[o]" -map "[o]" -ar 48000 -ac 2 "audio/scratch-voice-$cut.wav"
}
# mix <picture> <cut> <out> <music 0|1> <voice file or ''>
mix() {
  local pic=$1 cut=$2 out=$3 music=$4 voice=$5
  if [[ -n "$voice" && "$music" == 1 ]]; then
    ffmpeg -y -loglevel error -i "$pic" -i "audio/music-$cut.wav" -i "audio/sfx-$cut.wav" -i "$voice" -filter_complex \
      "[3]asplit[vk][vm];[1]volume=0.55[m];[m][vk]sidechaincompress=threshold=0.03:ratio=8:attack=20:release=350[md];[2]volume=0.8[s];[vm]volume=1.6[v];[md][s][v]amix=inputs=3:normalize=0,loudnorm=I=-15:TP=-1.5:LRA=11[o]" -map 0:v -map "[o]" "${ENC[@]}" "$out"
  elif [[ -n "$voice" ]]; then
    ffmpeg -y -loglevel error -i "$pic" -i "audio/sfx-$cut.wav" -i "$voice" -filter_complex "[1]volume=0.8[s];[2]volume=1.6[v];[s][v]amix=inputs=2:normalize=0,alimiter=limit=0.89[o]" -map 0:v -map "[o]" "${ENC[@]}" "$out"
  elif [[ "$music" == 1 ]]; then
    ffmpeg -y -loglevel error -i "$pic" -i "audio/music-$cut.wav" -i "audio/sfx-$cut.wav" -filter_complex "[1]volume=0.7[m];[2]volume=0.8[s];[m][s]amix=inputs=2:normalize=0,loudnorm=I=-15:TP=-1.5:LRA=11[o]" -map 0:v -map "[o]" "${ENC[@]}" "$out"
  else
    ffmpeg -y -loglevel error -i "$pic" -i "audio/sfx-$cut.wav" -filter_complex "[1]volume=0.9[o]" -map 0:v -map "[o]" "${ENC[@]}" "$out"
  fi
  echo "written $out"
}
one() {
  local cut=$1 name; name=$([[ $cut == main ]] && echo oneshort-player-chahiye || echo oneshort-player-chahiye-15sec)
  local real=""; [[ -f "audio/dialogue-$cut.wav" ]] && real="audio/dialogue-$cut.wav"
  voice_guide "$cut"
  if [[ $cut == main ]]; then
    mix out/video/main.mp4 main "out/$name-reel.mp4" 1 "$real"
    mix out/video/main.mp4 main "out/$name-clean.mp4" 0 "$real"
    [[ -f out/video/main-notext.mp4 ]] && mix out/video/main-notext.mp4 main "out/$name-textfree.mp4" 1 "$real"
  else
    mix out/video/short.mp4 short "out/$name.mp4" 1 "$real"
  fi
  mix "out/video/$cut.mp4" "$cut" "out/guide/$name-GUIDE-VOICE-not-for-publishing.mp4" 1 "audio/scratch-voice-$cut.wav"
}
for c in ${1:-main short}; do one "$c"; done
