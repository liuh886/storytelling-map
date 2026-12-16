# 崇祯篇正篇网页评审
`node scripts/build-release.cjs --guided` 构建 20 幕正篇候选。第 7、10 幕有新版声画；从剧情时间轴进幕，再选「听本幕讲述」。播放、暂停、查证、续播和手动翻幕在同页进行。其他幕沿用原分镜，不计为新版完成。「合成旁白 · 评审」仍待真人听审和静音理解实测。

- 第 7 幕《谁替崇祯管这片海？》310.623 秒，65 条录音对应字幕。问安禀帖不等于求降信；厦门是前情、料罗湾是交锋地、大员是公司据点。南北回顾是两幅独立地图，不相连，也不复活史料卡。
- 第 10 幕《父亲回去了》315.284 秒，77 条录音对应字幕。暖炕是父亲的请求和口头应允，不暗示实际住进暖屋。续播光标与媒体共享；盛京首声在 226.432 秒，回拖后撤回馆居和后续位置。
- `python scripts/build-guided-offline.py dist <output.html>` 生成可在桌面浏览器本地打开的评审网页。只打包此构建中的资源，不发网络请求；史料链接须联网才打开。离线文件独立保存自己的本地进度，不触碰线上存档。
- 重做第 7 幕：`KOKORO_DIR=/path/to/voice PYTHONPATH=/path/to/voice/lib python scripts/build-guided-s07.py`；第 10 幕见 `s10-guided.provenance.json`。两个音轨使用同一 Kokoro 模型、男声 zm_010，出处见 `../film/VOICE_PROVENANCE.md`，不捆绑模型。校验 `python scripts/check-guided-sound.py dist/chongzhen/assets/guided`。
