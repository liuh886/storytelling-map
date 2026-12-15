#!/usr/bin/env python3
"""Render locally: Piper model never enters repo; text doesn't leave machine."""
import argparse
import array
import json
import importlib.util
import math
from pathlib import Path
import subprocess
import re
import tempfile
import wave

ROOT = Path(__file__).resolve().parent.parent

def compile_score(data, voice, config):
    master = array.array('h')
    shots, cues = [], []
    sr = voice.config.sample_rate
    def ms():
        return round(len(master) * 1000 / sr)
    def gap(amount):
        if amount < 0:
            raise ValueError('Negative hold')
        master.extend(array.array('h', [0]) * round(amount * sr / 1000))
    for i, row in enumerate(data['lines']):
        if 'atMs' in row:
            delta = row['atMs'] - ms()
            if delta < 0:
                raise ValueError(f"{data['id']}: line {i+1} overrun by {-delta}ms")
            gap(delta)
        gap(row.get('beforeMs', 0))
        audio = array.array('h')
        if row['text']:
            words=row.get('speak',row['text'])
            if hasattr(voice,'pcm'):
                # Bound G2P context and keep punctuation pauses; line breaks remain authored.
                chunks=re.findall(r'[^。？！；]+[。？！；]?|[。？！；]+',words)
                for j, chunk in enumerate(chunks):
                    if j: audio.extend(array.array('h',[0])*round(sr*.15))
                    audio.extend(voice.pcm(chunk, speed=config))
            else:
                for chunk in voice.synthesize(words, syn_config=config):
                    audio.frombytes(chunk.audio_int16_bytes)
            # Trim model-specific lead-in/out only. Never use wall time for cues.
            win = max(1, sr // 100)
            active = [j for j in range(0, len(audio), win)
                      if max(map(abs, audio[j:j+win]), default=0) > 240]
            if not active:
                raise ValueError(f'No narrative audio in line {i+1}')
            audio = audio[max(0, active[0] - sr//25):active[-1] + sr//12]
            if i+1 < len(data['lines']) and 'atMs' in data['lines'][i+1]:
                room_ms = data['lines'][i+1]['atMs'] - ms() - 250
                stretch = len(audio) / (room_ms * sr / 1000)
                if stretch > 1:
                    if stretch > 1.33:
                        raise ValueError(f"{data['id']}: shorten cue {i+1} (tempo {stretch:.2f})")
                    out = subprocess.run(['ffmpeg','-hide_banner','-loglevel','error',
                        '-f','s16le','-ac','1','-ar',str(sr),'-i','pipe:0','-af',f'atempo={stretch+0.01:.4f}',
                        '-f','s16le','pipe:1'], input=audio.tobytes(), capture_output=True, check=True)
                    audio = array.array('h')
                    audio.frombytes(out.stdout)
            if 'atMs' in row and abs(ms()-row['atMs']) > 1:
                raise ValueError('Audio score is no longer on the editorial grid')
        start = ms()
        if 'shot' in row:
            shot = dict(row['shot'], id=f'cut-{i+1:02d}', atMs=start)
            if 'march' in shot:
                march = dict(shot['march'])
                length = march.pop('durationMs')
                march.update(startMs=start, endMs=start + length)
                shot['march'] = march
            shots.append(shot)
        if audio:
            master.extend(audio)
            cues.append(dict(id=f'line-{i+1:02d}', atMs=start, endMs=ms(), text=row['text']))
            gap(row.get('breathMs', 430))
        gap(row.get('holdMs', 0))
    last_hold = data.get('lastHoldMs', 2000)
    target = data.get('durationMs', 0)
    remaining = target - ms()
    if target and remaining < last_hold:
        raise ValueError(f"{data['id']}: copy too long for {target}ms; narration takes {ms()}ms before closing hold")
    if target and remaining > last_hold + 6000:
        raise ValueError(f"{data['id']}: would pad ending with {remaining}ms of silence; expand the script or adjust pace")
    gap(remaining if target else last_hold)
    if not shots or shots[0]['atMs'] != 0:
        raise ValueError('A shot must begin at zero')
    runtime = {'label': data['label'], 'durationMs': ms(),
               'audioSrc': f"assets/film/{data['id']}.mp3", 'shots': shots, 'cues': cues}
    return sr, master, runtime

def export(sr, pcm, destination):
    # Quiet original tone bed and soft texture. No sound effect that implies
    # actual historical field recording; no borrowed reference-film audio.
    bed = 0.0
    seed = 314159
    for i in range(len(pcm)):
        s = i / sr
        seed = (1664525 * seed + 1013904223) & 0xffffffff
        bed = .998 * bed + .002 * (seed / 2147483648 - 1)
        envelope = max(0, min(1, s / 1.8, (len(pcm) / sr - s) / 2.6))
        tone = (55 * math.sin(s*math.tau*55) + 30 * math.sin(s*math.tau*82.4) + 990 * bed)
        pcm[i] = round(pcm[i] * .73 + tone * envelope)
    with tempfile.TemporaryDirectory() as tmp:
        wav = Path(tmp) / 'narration.wav'
        with wave.open(str(wav), 'wb') as stream:
            stream.setparams((1, 2, sr, 0, 'NONE', 'not compressed'))
            stream.writeframes(pcm.tobytes())
        subprocess.run(['ffmpeg','-y','-hide_banner','-loglevel','error',
                        '-i',str(wav),'-codec:a','libmp3lame','-q:a','5',str(destination)], check=True)

def main():
    pa = argparse.ArgumentParser()
    source=pa.add_mutually_exclusive_group(required=True)
    source.add_argument('--model', type=Path)
    source.add_argument('--kokoro-dir',type=Path)
    pa.add_argument('--speed',type=float,default=1.05)
    pa.add_argument('--voice',choices=('zm_010','zf_001'),default='zm_010')
    pa.add_argument('--acts',nargs='+',choices=('s19','s10','s14','s07'),default=['s19','s10','s14'])
    pa.add_argument('--pace', type=float, default=1.06)
    args = pa.parse_args()
    if args.kokoro_dir:
        spec=importlib.util.spec_from_file_location('film_kokoro',Path(__file__).with_name('film-kokoro.py'))
        adapter=importlib.util.module_from_spec(spec)
        spec.loader.exec_module(adapter)
        voice=adapter.Synth(args.kokoro_dir,args.voice)
        config=args.speed
    else:
        from piper_tts import PiperVoice, SynthesisConfig
        voice = PiperVoice.load(args.model)
        config = SynthesisConfig(length_scale=args.pace, noise_scale=0.38, noise_w_scale=0.20)
    output = ROOT / 'chongzhen'
    (output / 'assets/film').mkdir(exist_ok=True, parents=True)
    score_path=output / 'atlas-film-score.js'
    scores={}
    if score_path.exists():
        payload=score_path.read_text().split('globalThis.AtlasFilmScores = ',1)[1]
        scores=json.loads(payload.strip().removesuffix(';'))
    for name in dict.fromkeys(args.acts):
        data = json.loads((ROOT / f'docs/film/{name}.json').read_text())
        if data['id'] != name:
            raise ValueError('Act ID must match its filename')
        sr, master, scores[name] = compile_score(data, voice, config)
        export(sr, master, output / f'assets/film/{name}.mp3')
        print(name, scores[name]['durationMs'],[(s['id'],s['atMs']) for s in scores[name]['shots']],flush=True)
    js = '/* Generated by scripts/build-film-narration.py; edit docs/film/*.json. */\n'
    js += 'globalThis.AtlasFilmScores = ' + json.dumps(scores, ensure_ascii=False, indent=2) + ';\n'
    (output / 'atlas-film-score.js').write_text(js)

if __name__ == '__main__':
    main()
