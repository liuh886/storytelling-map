# 声音与节拍引擎 · AUDIO

适用：第一幕《赫图阿拉到萨尔浒》及后续幕次
状态：实施基线
文件：`src/audio/engine.js`、`src/audio/score.js`、`src/audio/cues.js`
演示：`npm run dev` → `/dev/audio.html`
工具：`npm run build` 不受影响（音频模块尚未被 `app.html` 引入）

---

## 1. 一句话

**音乐是主时钟。** 60 BPM 下 1 拍 = 1 秒，于是章节权重 6/7/6/8/44/7 正好等于秒数，
也正好等于 78 拍的总谱。镜头、墨线、版图、钤印、字幕全部订阅拍点，而不是各自的 `setTimeout`。

---

## 2. 拍谱（beat map）

| # | 章 | 权重 | 拍窗 | 时长 | 拍点 |
|---|---|---|---|---|---|
| 0 | 第一场 · 起兵 | 6 | 0 – 6 | 8000 ms | 6 |
| 1 | 第二场 · 统一女真 | 7 | 6 – 13 | 9000 ms | 6 |
| 2 | 第三场 · 建国结盟 | 6 | 13 – 19 | 8000 ms | 5 |
| 3 | 第四场 · 宣战 | 8 | 19 – 27 | 10000 ms | 6 |
| 4 | 第五场 · 萨尔浒 | 44 | 27 – 71 | 32000 ms | 12 |
| 5 | 尾声 · 八年连锁 | 7 | 71 – 78 | 11000 ms | 6 |
| — | **合计** | **78** | **0 – 78** | **78000 ms** | **41** |

萨尔浒六步固定在 **35.5 / 41.5 / 47.5 / 53.5 / 59.5 / 65.5** 拍，全部落在 27–71 的章窗内。
`cues.js` 在模块加载时断言这一点，越界会直接抛错。

拍点密度（`CHAPTER_CUE_COUNTS`）= `[6, 6, 5, 6, 12, 6]`。

---

## 3. 引擎 API · `createAudioEngine`

```js
import { createAudioEngine } from './audio/engine.js';

const engine = createAudioEngine({ bpm: 60, startOnGesture: true });
```

| 成员 | 说明 |
|---|---|
| `mode` | `'webaudio'` 或 `'fallback'`（只读） |
| `fallbackReason` | 降级原因（只读） |
| `bpm` / `beatMs` / `secondsPerBeat` | 60 / 1000 / 1 |
| `ctx` | `AudioContext` 或 `null`；惰性创建 |
| `buses` | `{ music, ambience, sfx }` GainNode；创建后可用 |
| `resume()` | async；必须在用户手势里调用。返回最终 `mode` |
| `play()` / `pause()` / `stop()` | 走带。`stop()` 回到第 0 拍 |
| `seek(beat)` | 跳转；`now()` 立即反映 |
| `now()` | 当前拍，浮点；由 `AudioContext.currentTime` 推导 |
| `timeAtBeat(beat)` | 拍 → 秒。webaudio 为 `ctx.currentTime` 域，可用于节点调度 |
| `beatToPerfMs(beat)` | 拍 → `performance.now()` 毫秒域（测量/日志） |
| `isPlaying()` | 布尔 |
| `onBeat(cb)` | 订阅整拍；返回取消函数 |
| `onTransport(cb)` | `play / pause / stop / seek / mode` 事件；返回取消函数 |
| `setMuted(bool)` / `setVolume(bus, v)` | `bus ∈ {music, ambience, sfx, master}` |
| `analyser(bus)` / `readLevel(bus)` | 电平表：`{ rms, peak }` |
| `dispose()` | 清理定时器、节点、AudioContext |

**图**：`bus → master gain (0.85) → DynamicsCompressor (limiter, −16 dB / 4:1) → destination`。
总线默认：music `0.55`、ambience `0.28`、sfx `0.70`。

**调度**：`onBeat` 每 20 ms 扫一次，用音频时钟算出目标拍时间，只对进入 120 ms 前瞻窗口的拍
设一次性定时器；若定时器在音乐拍点之前醒来，会按剩余音频时间再次短等。回调在拍点触发，参数为
`{ beat, time, ideal, audioTime, late, lateBeats, now, mode, bpm }`：
`late` = 回调相对音乐拍点的毫秒偏差（由音频时钟直接计算），`ideal` = `time - late`。
演示页的 `beatLog` 直接记录 `t / ideal / late`，30 拍统计取 `t - ideal` 即可。

**降级**：`AudioContext` 不存在、构造失败、`resume()` 失败或仍为 suspended 时，引擎永久切到
`performance.now()` 时钟；`now / play / pause / stop / seek / onBeat` 行为一致，`buses` 为 `null`，
无声音。`onTransport` 会发出 `{ type: 'mode', mode: 'fallback' }`，HUD 可据此显示提示。

---

## 4. 乐谱 API · `createScore`

```js
import { createScore } from './audio/score.js';

const score = createScore(engine, { intensity: 0.35 });
await engine.resume();  // 手势
engine.play();
score.start();
```

| 成员 | 说明 |
|---|---|
| `start()` / `stop()` | 起停自动配乐；`engine.pause()` 会自动淡出，`play` 自动恢复 |
| `setIntensity(0..1, overBeats)` | 章节戏剧度；控制拨弦密度、音区、战鼓是否进入 |
| `setBattle(bool)` | 强制战鼓与倍速脉动；`intensity ≥ 0.7` 也会自动进入 |
| `duck(beats)` | 字幕时刻压低音乐总线约 10 dB，再恢复 |
| `setAmbience({ wind, river }, overBeats)` | 风/水环境床比例（0–1） |
| `playPluck(degree, when, velocity)` | 手动触发古琴拨弦；`degree` 为五声音阶索引 |
| `playBreath(freq, when)` | 箫声 |
| `playDrum(velocity, when)` | 战鼓 |
| `playBell(when)` | 尾声钟 |
| `getIntensity()` / `battle` / `running` / `active` | 只读状态 |
| `dispose()` | 停止并断开全部节点 |

**音高**：D 宫调式五声 `D E F# A B`，跨 D3–D5（`PENTATONIC`）。

**实现**

- 持续 drone：D2 + A2 两枚微失谐正弦，经 0.045 Hz LFO 扫低通（约 260 ± 110 Hz），峰值约 `0.068`。
- 古琴：Karplus-Strong（噪声脉冲 → 延迟线 + 单极点低通反馈），每音缓存一个 2–3.2 s 缓冲；
  拨弦间隔约 1.2–4.0 拍（强度越高越密，战斗中最密），音高/力度/±30 ms 时间均抖动。
- 箫：循环噪声经移动带通 + 弱正弦，4.6 Hz 慢颤音；每 10–22 拍出现一次。
- 战鼓：108→41 Hz 正弦下滑 + 380 Hz 带通噪声；战斗中 0.5 拍一击（等效 120 BPM），
  正拍重、反拍轻。
- 钟：196 Hz 载波 + 2.76 比例 FM，4.8 s 调制衰减，总衰减 6 s。
- 环境：风为 480 Hz 带通噪声（0.06 Hz 漂移），水为 1150 Hz 窄带（Q 3.2）。
  两者都接到 ambience 总线，默认仅 `0.05 / 0.04` 内电平。

**总线内峰值（相对值，非 dBFS 测量）**：拨弦 `0.17`、鼓 `0.34`、钟 `0.16`、箫 `0.05`。
经 music 总线 0.55 与 master 0.85 后，常态音乐峰值约 0.06–0.16，属于「纪录片底噪」量级；
战鼓短促、由 limiter 兜底。没有外部音频文件。

> 说明：这些参数按乐理与电平预算设计，但**未经过人耳试听**（本任务为离线构建）。
> 若实际听感偏薄/偏干，优先调 `SCORE_MIX` 中的 `pluck`、`drone`、`wind`，不要动总线默认值。

---

## 5. 拍点表 API · `cues.js`

```js
import {
  CUES, CUES_BY_CHAPTER, CUES_BY_TYPE, CHAPTER_CUE_COUNTS,
  CHAPTER_START_BEATS, CHAPTER_BEAT_WINDOWS, TOTAL_BEATS,
  cuesInWindow, cuesCrossed, chapterAtBeat,
} from './audio/cues.js';
```

每个 cue：

```js
{
  id: 'ch4-battle-step-2',   // 稳定、可作 key
  chapter: 4,                // 0–5
  atBeat: 47.5,              // 拍位置（可含 0.5）
  type: 'battle-step',       // 见下
  payload: { step: 2, of: 6, label: '北路再破', html: '…' }
}
```

| type | 触发时机 | payload |
|---|---|---|
| `chapter-start` | 章首拍（0/6/13/19/27/71） | `index, kicker, title, years, shot, focus, weight, durationMs` |
| `subtitle` | 章内每段 `narr` 错开 | `paragraph, of, html`（**原文，不改写**） |
| `territory-stage` | 章内约 +2 拍 | `stage`（= `CHAPTERS[i].terr`） |
| `route-draw` | 4 处 | `kind: campaign / conquest / invasion / four-prong` |
| `army-appear` | 5 处 | `side: jin / coalition / allied / ming` |
| `battle-step` | 第六章 6 处 | `step, of, label, html`（**原文**） |
| `ending-bell` | 第 77 拍 | `afterBeats` |

- `CUES`：全部 41 条，按 `atBeat` 排序、冻结。
- `CUES_BY_CHAPTER`：长度 6 的数组，与 `CHAPTERS` 对齐。
- `CUES_BY_TYPE`：按 type 分组，给拍谱泳道用。
- `cuesCrossed(from, to)`：走带跨过的 cue（前进方向；seek 应重置而非补播）。
- 叙事文本只在 `payload` 里原样携带，`cues.js` 不生成任何新文案。

---

## 6. 集成（≤10 行）

```js
import { createAudioEngine } from './audio/engine.js';
import { createScore } from './audio/score.js';
import { CUES } from './audio/cues.js';

const engine = createAudioEngine({ bpm: 60 });
const score = createScore(engine, { intensity: 0.35 });
onFirstGesture(async () => { await engine.resume(); engine.play(); score.start(); });
engine.onBeat(({ beat }) => stage.setClock(beat));            // 所有视觉读这一拍
engine.onBeat(({ beat }) => dispatchCues(CUES, last, beat)); // 视觉 cue 分发
// dispatchCues 内部：chapter-start → 钤印+镜头；subtitle → 字幕+score.duck(1.5)；
// battle-step → score.playDrum(1.1)；ending-bell → score.playBell()。
```

字幕出现的同一拍调用 `score.duck(1.5)`；战鼓步骤调用 `score.playDrum(1.1)`；
章首可 `score.playDrum(0.8)` + `score.playBell()` 只作强调，不必每章都加。

---

## 7. 换成真实录音轨（保留拍网格）

引擎始终是时钟；只把「声音源」从程序化乐谱换掉，`onBeat` / `now()` / 视觉 cue 不变。

```js
const el = new Audio('./assets/act1.mp3');   // 本地资源，无 CDN
el.preload = 'auto';
await engine.resume();                        // 手势里
const src = engine.ctx.createMediaElementSource(el);
src.connect(engine.buses.music);             // 走 music 总线，静音/音量/limiter 都保留
engine.onTransport(({ type, beat }) => {
  if (type === 'play') el.play().catch(() => {});
  if (type === 'pause') el.pause();
  if (type === 'stop') { el.pause(); el.currentTime = 0; }
  if (type === 'seek') el.currentTime = beat * engine.secondsPerBeat;
});
// 不要每拍写 currentTime；只在 seek 或漂移 > 60ms 时校正一次：
setInterval(() => {
  const target = engine.now() * engine.secondsPerBeat;
  if (engine.isPlaying() && Math.abs(el.currentTime - target) > 0.06) el.currentTime = target;
}, 1000);
```

注意：

1. 录音轨的 BPM 必须与 `bpm` 一致；若不同，用 `bpm = 60 / 实际每拍秒数` 建引擎，再按新网格重排 `cues.js`。
2. `<audio>` 的首帧有解码延迟，开场留 1–2 拍静音或用程序化 drone 垫底。
3. 换轨后 `score.js` 只保留 ambience/sfx 层（或整体 `stop()`），避免两套音乐叠加。
4. 静音、总线音量、limiter 仍然有效，因为它们都在 `engine.buses` 之后。

---

## 8. 演示页验收

`dev/audio.html`：

- 首次点击「起」之前不创建 `AudioContext`；`resume()` 失败时红色降级提示。
- 拍数、78 拍谱、章节带、7 类 cue 泳道、实时 playhead、cue 闪光、三条总线电平。
- 「跳至萨尔浒 · 27」直接观察第 5 章拍窗；强度滑杆 70 以上进入战鼓。
- `window.__audioDemo` 暴露 `engine, score, cues, beatLog`，供自动化读取。

自动化：`npm run dev`，用 Playwright 在 1600×1000 与 390×844 截图；
30 拍回调偏差（`beatLog[i].t - beatLog[i].ideal`）均值须 < 15 ms；
另用 `AudioContext = undefined` 的 init script 验证降级时钟仍按 1000 ms 网格走动。
