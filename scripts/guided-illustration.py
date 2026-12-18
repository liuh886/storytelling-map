"""Attach two editorial cutaways to the actual spoken cue windows.

This changes shots only. Captions, map phases and historic event times are kept.
The marked insert carries no map/evidence state. Its last frame is the authored
out point, not a wall-clock transition.
"""
from bisect import bisect_right
from pathlib import Path
import json
import sys

CUTS = {
    's14': ('holdout', '有件事比谁输谁赢更急', '援兵没来，粮食又撑不住', '粮袋见底', 'empty-grain'),
    's19': ('change', '这里很容易顺口说错', '可如果把书上的前后两个朝代', '这一天的北京', 'gray-eaves'),
}


def add_cutaway(act, score):
    phase, open_text, close_text, title, asset = CUTS[act]
    cues = score['cues']

    def time_for(prefix):
        (at,) = [c['atMs'] for c in cues if c['text'].startswith(prefix)]
        return at

    start, stop = map(time_for, (open_text, close_text))
    shots = score['shots']
    assert not any(s['kind'] == 'closeup' for s in shots), 'Illustration already applied'
    starts = [s['atMs'] for s in shots]
    a, b = [bisect_right(starts, i)-1 for i in (start, stop)]
    assert 2800 <= stop-start <= 15000 and a >= 0 and b >= a
    assert all(s['kind'] == 'map' and s['stage'] == phase for s in shots[a:b+1])
    # Preserve the map that would have been visible after the insert. No change
    # to a phase transition is legal, including when an insert starts on a cut.
    assert not a or starts[a] != start or shots[a-1]['stage'] == phase
    following = shots[b+1]['atMs'] if b < len(shots)-1 else score['durationMs']
    ret = dict(shots[b])
    if stop != starts[b]:
        if c := ret.get('camera'):
            u = (stop-starts[b])/(following-starts[b])
            ret['camera'] = {'from': c['from']+(c['to']-c['from'])*(u*u*(3-2*u)), 'to': c['to']}
        ret.update(atMs=stop, id=asset+'.return')
    insert = dict(id=asset, kind='closeup', sceneId=act, stage=phase, atMs=start,
                  title=title, image='assets/film/'+act+'-'+asset+'.webp')
    kept = [s for s in shots if not start <= s['atMs'] < stop]
    if stop != starts[b]:
        kept.append(ret)
    score['shots'] = sorted(kept+[insert], key=lambda s:s['atMs'])
    print(f'{act}: illustration {start/1000:g}–{stop/1000:g}s')
    return score


if __name__ == '__main__':
    which = sys.argv[1]
    scorefile = Path('chongzhen/assets/guided') / (which+'.json')
    score = add_cutaway(which, json.loads(scorefile.read_text()))
    scorefile.write_text(json.dumps(score, ensure_ascii=False, indent=2)+'\n')
