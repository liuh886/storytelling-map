"""Tie an existing map phase to the start of an named spoken sentence/caption.

This adjusts only the visual cut. The speech, caption windows and text remain intact.
"""
import argparse
import json
from pathlib import Path

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('chapter')
    p.add_argument('phase')
    p.add_argument('caption')
    a=p.parse_args()
    score=Path(f'chongzhen/assets/guided/{a.chapter}.json')
    proof=Path(f'docs/campaign/{a.chapter}-guided.provenance.json')
    track=json.loads(score.read_text())
    provenance=json.loads(proof.read_text())
    shots=track['shots']
    indices=[i for i,s in enumerate(shots) if s['id']==a.phase and s['stage']==a.phase]
    cues=[c for c in track['cues'] if c['text'].startswith(a.caption)]
    if len(indices)!=1 or len(cues)!=1:
        raise ValueError('Map phase and unique named caption must each resolve once')
    i=indices[0]
    t=cues[0]['atMs']
    old=shots[i]['atMs']
    if i==0 or not shots[i-1]['atMs']<t<old:
        raise ValueError('Cut must move back within the immediately preceding stage')
    shots[i]['atMs']=t
    provenance.setdefault('visualCueAlignments',[]).append({
        'phase':a.phase,'sourceCaption':a.caption,'originalAtMs':old,'alignedAtMs':t})
    score.write_text(json.dumps(track,ensure_ascii=False,indent=2)+'\n')
    proof.write_text(json.dumps(provenance,ensure_ascii=False,indent=2)+'\n')
    print(a.chapter,a.phase,old,'→',t)
if __name__=='__main__':main()
