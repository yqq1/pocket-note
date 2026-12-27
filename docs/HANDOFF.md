# 拾笺 · 会话交接

**2026-12-27 核对**。整理文档前，本地与 GitHub `main` 均为 `dd53e0b`。该提交记录了 `09e6453` 的生产发布。最新状态请按下方步骤重新核对。

## 新会话或换设备

1. 从仓库根目录阅读 [项目约定](../AGENTS.md) 和 [修改记录](../CHANGELOG.md) 顶部最近几条。首次准备开发环境时，按 [根目录配置](../package.json) 选择 Node.js 和 pnpm，参考 [本地开发命令](../README.md)。先构建共享包，再检查前后端。
2. 确认当前分支、未提交改动和实际远端版本。换设备时先确认上次工作推到了哪个分支。未提交的修改、仅在本机的提交、游戏存档和服务器凭证不会随 Git 自动迁移。

   ```powershell
   rtk git status -sb
   rtk git log -5 --oneline
   rtk git rev-parse HEAD
   rtk git ls-remote --exit-code origin refs/heads/main
   ```

   要比较提交差异，先用 `rtk git fetch origin` 更新远端引用，再运行 `rtk git log --left-right --oneline origin/main...HEAD`。左侧为远端独有提交，右侧为本地独有提交。离线时只能确认本地状态。
3. 按任务查阅 [路线图](ROADMAP.md)、[产品决策](DECISIONS.md)、[设计基线](design/DESIGN.md) 和 [动效参数](design/MOTION.md)。以用户本次要求和实际代码为准。保留本机的 `.mcp-trash/` 与 `apps/web-next/`，不要随提交暂存。

## 最近一次发布

按 [修改记录](../CHANGELOG.md)，2026-12-20 发布的网页与 Android 热更新版本为 `0.1.0-20261220112532`，功能提交为 `09e6453`。当时已核验容器健康、HTTPS 3080、静态文件与 OTA 校验值。发布记录包含回滚信息。本次只核对仓库，未重新检查线上服务。

| 范围 | 当前实现与接手入口 |
| --- | --- |
| 导航 | [App.tsx](../apps/web/src/App.tsx) 定义随手记、清单、记账、歇一会四页顺序。手机四图标胶囊跟手，进入游戏后隐藏。桌面使用侧栏。 |
| 随手记和清单 | 已完成四阶段动效。清单重置、单项请求顺序和失败回滚见 [useChecklistChecks](../apps/web/src/hooks/useChecklistChecks.ts)。转清单已移除，全部完成盖章仍排除。 |
| 记账与设置 | [记账页](../apps/web/src/pages/LedgerPage.tsx) 支持金额键盘、独立备注槽、快速撤销和离线只读。分类、主题和导出范围共用 [滑块手势](../apps/web/src/hooks/useLiquidPillScrub.ts)。 |
| 歇一会 | 三款游戏进度仅保存在当前设备。新扫雷局首翻验证无猜路径，已有雷位的旧局原样恢复。重试保留规格并换局。改洗牌或推理规则时，用 [生成脚本](../apps/web/scripts/generate-mine-fallbacks.mjs) 更新备用种子并复验全部首翻位置。 |

## 待验收

- **Android 真机**检查三处滑块拖动和误触、备注槽唤起软键盘、账单复制与离线导出、系统返回键优先级，以及从记账滑向游戏大厅的加号动效。
- **扫雷**检查 16×16 首翻响应、棋盘四角、按住后拖动、旧局恢复和重试换局。核对系统返回先收回游戏，再按四页顺序回退。
- **安装版 Windows PWA 和读屏**检查缩放、焦点归还、本机进度和使用足迹播报。自动化测试与隔离 Edge 模拟的历史结果见修改记录。

## 下次更新

替换过期快照，保留未完成事项和最近发布依据。文档提交、推送与生产发布分别记录。只有用户要求上线时才按项目约定从目标提交重新构建。不要记录凭证、私人笔记或剪贴板内容。
