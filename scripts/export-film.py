#!/usr/bin/env python3
"""Render the shipped browser scene at fixed frame numbers and mux the same voice track."""
import argparse
import base64
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import math
import os
from pathlib import Path
import subprocess
import threading
from playwright.sync_api import sync_playwright

class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--root', type=Path, default=Path('dist'))
    parser.add_argument('--act', choices=('s19','s10','s14','s07'), default='s19')
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--chromium', type=str)
    parser.add_argument('--width', type=int, default=1280)
    parser.add_argument('--height', type=int, default=720)
    parser.add_argument('--fps', type=int, default=24)
    parser.add_argument('--start-frame', type=int, default=0)
    parser.add_argument('--limit-frames', type=int)
    parser.add_argument('--renderer', choices=('flat','webgl'), default='flat')
    args = parser.parse_args()
    if min(args.width,args.height,args.fps) <= 0 or args.width%2 or args.height%2 or args.start_frame<0:
        parser.error('Specify even positive dimensions, positive FPS and nonnegative first frame')
    media = args.root / f'chongzhen/assets/film/{args.act}.mp3'
    if not media.is_file():
        parser.error('Run node scripts/build-release.cjs --film-preview first')
    args.output.parent.mkdir(exist_ok=True,parents=True)
    partial_path = args.output.with_name('.'+args.output.stem+'.partial.mp4')
    server = ThreadingHTTPServer(('127.0.0.1',0),partial(QuietHandler,directory=args.root))
    threading.Thread(target=server.serve_forever,daemon=True).start()
    try:
        with sync_playwright() as pw:
            b = pw.chromium.launch(executable_path=args.chromium or None,headless=True,args=[
                '--enable-unsafe-swiftshader','--use-angle=swiftshader','--no-sandbox'])
            p = b.new_page(viewport={'width':args.width,'height':args.height}, device_scale_factor=1)
            failures = []
            p.on('pageerror', lambda e: failures.append(str(e)))
            if args.renderer=='flat':
                p.add_init_script("""const original=HTMLCanvasElement.prototype.getContext;
                  HTMLCanvasElement.prototype.getContext=function(t,...args){
                    return t.includes('webgl')?null:original.call(this,t,...args);
                  };""")
            p.goto(f'http://127.0.0.1:{server.server_port}/chongzhen/?film={args.act}')
            p.wait_for_function("""mode=>window.AtlasFilmPreview && !mapViewport.dataset.interrupted
               && mapViewport.dataset.mapMode===mode && !filmPlay.disabled""",arg='flat' if args.renderer=='flat' else 'three')
            p.add_style_tag(content='.film .stage{height:100svh}#filmControls{display:none!important}')
            p.evaluate("""async id=>{
                await document.fonts.ready;
                const shots=AtlasFilmScores[id].shots;
                await Promise.all(Array.from(new Set(shots.filter(s=>s.kind==='closeup')
                  .map(s=>s.image||'assets/palace-dusk.webp')),async src=>{
                    const img=new Image(); img.src=src; await img.decode();
                }));
            }""",args.act)
            cdp = p.context.new_cdp_session(p)
            duration = p.evaluate('id=>AtlasFilmScores[id].durationMs',args.act)
            last_frame = math.ceil(duration*args.fps/1000)
            if args.limit_frames is not None:
                last_frame = min(last_frame,args.start_frame+args.limit_frames)
            if last_frame<=args.start_frame:
                parser.error('No frames in requested range')
            frame_count = last_frame-args.start_frame
            time = frame_count/args.fps
            encoder = subprocess.Popen(['ffmpeg','-threads','3','-y','-hide_banner','-loglevel','error','-f','image2pipe',
              '-framerate',str(args.fps),'-c:v','mjpeg','-i','-',
              '-ss',format(args.start_frame/args.fps,'.9f'),'-i',str(media),
              '-t',format(time,'.9f'),'-map','0:v','-map','1:a','-c:v','libx264','-threads','3',
              '-preset','veryfast','-crf','19','-pix_fmt','yuv420p','-c:a','aac','-b:a','128k',
              '-af','loudnorm=I=-18:LRA=12:TP=-1.5','-ar','48000','-movflags','+faststart',str(partial_path)],stdin=subprocess.PIPE)
            try:
                before = None
                for n in range(args.start_frame,last_frame):
                    # Only camera moves, unlabelled illustration moves and marching
                    # shots require unique pictures between subtitle changes.
                    key = p.evaluate("""([n,fps,id])=>{
                        const f=AtlasFilmScores[id],ms=Math.min(f.durationMs,n*1000/fps),
                              shot=f.shots.findLast(s=>s.atMs<=ms),
                              cue=f.cues.find(s=>s.atMs<=ms&&s.endMs>ms);
                        const moving=shot.kind==='closeup'||shot.march||(
                            shot.camera&&(shot.camera.from??1)!==(shot.camera.to??1));
                        return [shot.id,cue?.id,moving?n:null];
                    }""",[n,args.fps,args.act])
                    if key!=before:
                        p.evaluate('([n,fps])=>AtlasFilmPreview.drawFrame(n,fps)',[n,args.fps])
                        if failures:
                            raise RuntimeError(f'Browser error at frame {n}: {failures[0]}')
                        encoded = cdp.send('Page.captureScreenshot',{'format':'jpeg','quality':92,
                                          'fromSurface':True,'captureBeyondViewport':False})['data']
                        image = base64.b64decode(encoded)
                        before=key
                    encoder.stdin.write(image)
                    if (n-args.start_frame)%(args.fps*10)==0:
                        print(f'{n-args.start_frame}/{frame_count} frames',flush=True)
                encoder.stdin.close()
                if encoder.wait()!=0:
                    raise RuntimeError('ffmpeg failed')
            except BaseException:
                encoder.kill()
                encoder.wait()
                raise
            b.close()
        os.replace(partial_path,args.output)
    finally:
        server.shutdown()
        partial_path.unlink(missing_ok=True)

if __name__=='__main__':
    main()
