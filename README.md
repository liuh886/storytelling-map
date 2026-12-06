# 会讲故事的地图 · 崇祯篇

用可交互的东亚沙盘讲述崇祯从登基到北京易手的 20 幕。像放幻灯片一样手动翻幕；也可停在任一幕，拖动地图、点人物或跟随皇太极视角。

**首发范围**：20 幕、45 位支线人物、东亚实景地形、可暂停重播的终幕。四幕有逐条史料卡片；其余幕有各幕来源，不标成已经逐点查证。现代地形和水系仅作地理参照，示意不等于精确疆界或行进路线。

**创作实验室**：讲稿工作台与场景脚本仍可从播放器页尾进入。它们只在浏览器内预演；不上传讲稿或录音，不承诺语音自动切幕，也不自动审核史料。

- [进入沙盘](chongzhen/index.html) · [来源说明](chongzhen/SOURCES.md)
- [项目交接](docs/HANDOVER.md) · [可编程地图说明](docs/PROGRAMMABLE_MAP.md)
- [首轮优化报告](docs/THREE_PASS_REVIEW.md) · [早期原型，仅保留在源码](act-1/index.html)

## 构建与本地验收

```sh
node --test chongzhen/tests/*.test.cjs
node chongzhen/evidence/compile.cjs --check
node scripts/build-release.cjs
python3 -m http.server 8000 --directory dist
```

打开 http://localhost:8000/。发布产物只包含播放器、创作实验室和两者依赖；早期原型、测试、资料整理文档不随站发布。 `release.json` 提供版本及逐文件校验值。浏览器回归需要 Playwright 和 Chromium。
