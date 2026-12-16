# 崇祯篇正篇网页评审
`node scripts/build-release.cjs --guided` 构建 20 幕正篇候选。第 7、10、14、19 幕有新版声画；从剧情时间轴进幕，再选「听本幕讲述」。播放、暂停、查证、续播和手动翻幕在同页进行。其他幕不计为新版完成。时间轴的序号包含独立的 12b，因此可按标题和年份找「辽西两城」「京师与两处远方」。

|篇章|声音长度|固定参照与不可提前的节点|
|---|---|---|
|S07 谁替崇祯管这片海？|5:10.623；65 字幕|问安禀帖不是求降信；厦门是前情、料罗湾是交锋地点、大员是公司据点。南北回顾是两幅独立地图。|
|S10 父亲回去了|5:15.284；77 字幕|暖炕是父亲的请求和口头应允，不宣称实际住进暖屋。226.432 秒盛京首声才放相应地图与证据。|
|S14 两座城的先后|5:20.418；68 字幕|139.009 秒松山失守，141.207 秒洪承畴被俘才开放人卡；228.083 秒锦州随祖大寿出降变更。农历日期先读，地图不抢答。宁远、山海关没有随两城一起易手。|
|S19 北京换了主人|5:17.356；80 字幕|157.936 秒说到「大顺」才让北京换签，西安始终标大顺，南京始终标明。盛京只是清的在场方位，不在北京图签里。南京获讯与北京易手不是同时间发生的事，不断言全城同一时刻知情。|

近景是明确标记的生成式演绎，没有证据权限，也不修改路线或存档。第十四幕的麻袋与第十九幕的灰瓦分别由实录口播定窗。暂停时可选择「查看此时地图」，继续时声画回原处。独立判断题详见 `comprehension-round2.md`；未做真实观众听审、实体手机跑分或音画质感的真人验收。

## 构建及资料
- `python scripts/build-guided-offline.py dist <output.html>` 生成可在桌面 Chrome/Edge 本地打开的评审网页，不发网络请求；史料链接须联网才打开。离线进度不触碰线上站点存档。
- 复现语音：在工作树根目录用本项目许可的 Kokoro 模型输入，设置 `PYTHONPATH=/path/to/voice/lib`。S07 / S10 参见 `s10-guided.provenance.json` 与 `scripts/build-guided-s07.py`。S14 用 `KOKORO_DIR=/path/to/voice python scripts/build-guided-s14.py`。S19 用 `python scripts/build-guided-s19.py /path/to/voice`。再分别运行 `python scripts/guided-illustration.py s14`、`python scripts/guided-illustration.py s19`。两段配音录本、史料与权限分别见 `s14-cues.md` 和 `s19-sources.md`；近景来源见 `ILLUSTRATIONS.md`。配音均为合成评审音，模型不打包。
- 构建后跑 `node --test chongzhen/tests/*.test.cjs`、`python scripts/check-guided-sound.py dist/chongzhen/assets/guided`。史实窗口、字幕布局、回拖与文件离线应单独在浏览器里验。
- 第十八幕的 `s18-spoken.draft.tsv` 是下一轮文字稿，尚未合成或接入网站。它停在两种南迁建议都没执行，不提前显示北京易手。
