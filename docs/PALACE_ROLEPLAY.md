# 两京一纸书 · 崇祯角色试玩

玩家不是答题，而是要决定听谁说、让谁担责、以什么名义发出一封诏书。方向参考经典中文 RPG 的人物对话和情节回响，不复制任何游戏素材或界面。试玩与 20 幕史实沙盘分开，所有对话和选项后果都是历史情境推演。

从沙盘右上「角色试玩」进入，或在第 19 幕「西安建号，北方变色」点「入戏 · 两京一纸书」。同一张沙盘暂停在原处；关闭推演后恢复，保留镜头和跟随。讲稿预演和外部场景脚本不显示内置推演入口。也可运行 `node scripts/build-release.cjs` 后静态托管 `dist`，进入 `chongzhen/roleplay.html`。游戏无服务端，不写回史实地图或史料库。已听已选的进度与结局卷仅保存在本浏览器；浏览器禁用存储时仍能游玩。

## 插入新章节

- `chongzhen/palace-story.js`：场景与人物对白、问话机会、选项可用条件、后果、两京推演状态及史实对读。
- `chongzhen/palace-runtime.js`：校验、推进、已听与已选状态；无 DOM、网络或任意脚本执行。
- `chongzhen/roleplay.js`：舞台、首屏、设置和结局卷的控制层，不独立判定选项是否可用。
- `chongzhen/roleplay-profile.js`：版本化本地存档和收集；读取时由剧情引擎重放合法操作，只持久化选项 ID 与偏好。不依赖线上账号。
- `chongzhen/roleplay-briefing.js`：两京推演与已听线索，映射本局状态；示意不绘制虚构队伍和行程。
- `chongzhen/roleplay-cinema.js`：按操作触发短声效（默认关闭），不依赖音频文件。
- 史实资料和推演文字分区，不以现代地形、示意或改写后的台词作为史料。

新章节如果需要新形式的交互，应先证明它服务叙事，再扩展脚本字段（不要为一个场景硬编码分支）。本轮范围不含战斗、完整角色生涯或自动生成历史剧情。

## 验收

`node --test chongzhen/tests/*.test.cjs` 覆盖规则校验、全分支遍历、史实沙盘既有规则与发布包。全分支遍历包含不同的问话顺序，不代表同等数量的独立剧本。

浏览器验收（本地托管 `dist`）：`node chongzhen/tests/palace-browser.cjs` 和 `node chongzhen/tests/palace-deluxe-browser.cjs`，覆盖桌面和手机宽度、全结局、同结局不同人物回响、刷新续玩及原幕返回。可用 `BASE_URL`、`CHROMIUM_PATH` 指定环境。

想单独试玩、不安装开发工具：执行 `node scripts/build-roleplay-offline.cjs /path/to/demo.html` 打包为单个可离线打开的 HTML。史实来源链接需要网络。

## 美术与镜头

本轮用同一个房间从灯下过渡至破晓，再用案头的纸与印收尾。背景画、群像和朱印是剧情演绎，不是建筑或人物肖像的史料。每一幕由剧本字段 `art` 决定；结局朱印由该结局的 `seal` 提供。动效由确认的对话与选择触发，不改变分支、问话次数、聚焦顺序或地图结果。不靠惯性滚动、常驻粒子或打字机延迟来制造节奏。

`roleplay.css` 是构图部件，`roleplay-art.css` 放舞台画和印记，`roleplay-motion.css` 放一次性叙事动效。`roleplay-deluxe.css` 与 `roleplay-cinema.css` 增加序幕、两京议案、结局卷及新的声画提示。静态构建与单文件离线试玩使用同一套源；史实沙盘不加载这些图像或样式。
