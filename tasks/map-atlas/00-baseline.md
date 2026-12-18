# M0 基线记录（2026-12-18）

- 基线 commit：`d4e42f261388246d674c27eb69e12574b5721934`
  （`Integrate V5 living atlas with Chongzhen chapter into unified site`，与 `origin/main` 同步）
- 工作分支：`feat/map-atlas-m0-m1`
- 环境：Windows 11 · Node v24.3.0 · npm 11.4.2 · Python 3.12.12 · 本机 Chrome

## 基线测试输出

| 检查 | 命令 | 结果 |
| --- | --- | --- |
| 活舆图截图 QA | `cd living-atlas && node qa/shoot.mjs` | `Checks: 74 passed, 0 failed` / `Result: PASS (exit 0)` |
| 活舆图交互联测 | `cd living-atlas && node qa/interactions.mjs` | `Interaction checks: 38 passed, 0 failed` |
| 崇祯篇证据编译 | `node chongzhen/evidence/compile.cjs --check` | exit 0（无输出） |
| 崇祯篇单元测试 | `node --test chongzhen/tests/*.test.cjs` | `tests 53 / pass 53 / fail 0` |
| 第一幕资产校验 | `python tools/verify_assets.py` | `RESULT: ALL CHECKS PASSED` |

现有案例基线保持全绿；M1 新增的 `atlas-engine` 测试必须独立通过，且在完成新工作前/后重复核对本基线不回归。
