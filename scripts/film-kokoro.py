"""Kokoro v1.1-zh offline CPU CLI: one utterance per input line."""
import argparse,json,wave
from pathlib import Path
from array import array
from types import SimpleNamespace
import numpy as np
import onnxruntime as ort
from misaki.zh import ZHG2P

RATE=24000
class Synth:
    def __init__(self,model_dir,voice='zm_010'):
        here=Path(model_dir)
        config=ort.SessionOptions()
        config.intra_op_num_threads=2
        self.model=ort.InferenceSession(str(here/'model.onnx'),sess_options=config,providers=['CPUExecutionProvider'])
        self.voices=np.fromfile(here/(voice+'.bin'),dtype='<f4').reshape(-1,256)
        self.vocab=json.loads((here/'tokenizer.json').read_text())['model']['vocab']
        self.g2p=ZHG2P(version='1.1',unk='❓')
        self.config=SimpleNamespace(sample_rate=RATE)

    def pcm(self,text,speed=.96):
        wav,_,_=self.speak(text,speed)
        return array('h',np.round(np.clip(wav,-1,1)*32767).astype('int16').tobytes())

    def speak(self,text,speed=1):
        ipa=self.g2p(text)[0]
        unsupported=set(ipa).difference(self.vocab)
        if unsupported: raise ValueError(f'Unsupported pronunciation: {unsupported} from {text!r}')
        ids=[self.vocab[c] for c in ipa]
        if not 0<len(ids)<len(self.voices): raise ValueError('Split this utterance into shorter lines')
        wav,duration=self.model.run(None,{'input_ids':np.array([[0,*ids,0]],dtype=np.int64),
            'style':self.voices[len(ids)-1][None,:],'speed':np.array([speed],dtype=np.float32)})
        return wav,ipa,duration

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('text',type=Path); p.add_argument('wav',type=Path)
    p.add_argument('--voice',choices=('zm_010','zf_001'),default='zm_010')
    p.add_argument('--model-dir',type=Path,required=True)
    p.add_argument('--speed',type=float,default=.96)
    p.add_argument('--gap-ms',type=int,default=220)
    args=p.parse_args()
    assert .5<=args.speed<=2 and 0<=args.gap_ms<=5000
    engine=Synth(args.model_dir,args.voice)
    chunks=[]
    for line in args.text.read_text().splitlines():
        if line.strip():
            pcm,ipa,_=engine.speak(line.strip(),args.speed)
            chunks.append(pcm)
            print(f'{len(pcm)/RATE:.3f} {line}',flush=True)
    if not chunks: raise ValueError('No text')
    gap=np.zeros(RATE*args.gap_ms//1000)
    signal=np.concatenate([item for i,w in enumerate(chunks) for item in ([gap,w] if i else [w])])
    with wave.open(str(args.wav),'wb') as out:
        out.setparams((1,2,RATE,0,'NONE','not compressed'))
        out.writeframes(np.round(np.clip(signal,-1,1)*32767).astype('<i2').tobytes())
