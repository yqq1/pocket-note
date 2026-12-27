# 拾笺项目约定

## 跨会话接手

继续项目时先读 [交接页](docs/HANDOFF.md)，结合用户本次要求、最近的修改记录和实际 Git 状态核实进度。按需查看 [路线图](docs/ROADMAP.md)、[历史决策](docs/DECISIONS.md)、[产品设计](docs/design/DESIGN.md) 和 [动效规范](docs/design/MOTION.md)。计划中的任务不代表已授权执行或发布。

阶段交接时更新交接页的当前状态和下一步，覆盖过期摘要。范围、决策或设计基线变化时同步对应文档。历史验证与发布证据保留在修改记录中。

换设备时按交接页核对当前分支、工作区和远端提交。分别说明本地提交、远端同步和最近一次生产发布，不能只凭本地跟踪分支判断远端状态。交接文档使用仓库相对链接，确认引用的文件已纳入 Git。不要暂存 `.mcp-trash/` 或 `apps/web-next/`。

## 修改记录

每次修改前先读 `CHANGELOG.md` 最近的记录。每次修改功能、修复问题或调整部署后，在文件顶部按日期补充改动、验证结果和未完成事项，与相关修改一起提交。只记录已确认的结果，保留历史条目。

## 「歇一会」回归

只在 `apps/web/` 修改生产代码，不动 `apps/web-next/` 草稿。改游戏时运行 `rtk node --test apps/web/tests/break-games.test.mjs`，核对桌面侧栏、手机四档分页、游戏内手势、减少动态效果和本机进度恢复。

改动扫雷求解、布雷或备用布局时，另跑 `rtk node --test apps/web/tests/mine-solver.test.mjs apps/web/tests/mine-generator.test.mjs`。若洗牌或推理规则变化，先运行 `rtk node apps/web/scripts/generate-mine-fallbacks.mjs` 重新生成备用种子，再核对差异和测试结果。

## 连接服务器

Windows 终端命令统一加 `rtk` 前缀。先读取本机服务器说明，按其中的 SSH Connection 一节连接，主机、账号、端口和密钥路径以该文件为准。下方路径是原开发机的本机路径。换设备后若找不到该文件，先确认新设备上的说明位置和 SSH 授权，勿将私钥或凭证放入仓库。

```powershell
rtk powershell -NoProfile -Command "Get-Content -LiteralPath 'C:\laji\Antigravity\Server\AGENTS.md' -Encoding UTF8"
rtk ssh -p <端口> -i '<私钥路径>' -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=10 <账号>@<主机> "whoami"
```

私钥只用于 SSH 身份验证，禁止读取或上传密钥内容。主机指纹校验失败时停止连接。不得输出或提交密码、令牌和 `.env` 内容。

## 线上拾笺

先在 `/opt/pocket-note` 执行 `docker compose ps pocket-note`，再核对拾笺容器自身的 `/api/health` 和公网 HTTPS 3080。HTTP 301 只表示重定向，不能用于判定服务健康。修改配置、重启或删除数据须获得当次明确授权。

线上使用预构建产物。前端发布前核对服务器 Dockerfile，备份旧镜像和 `public`，用 `apps/web/dist` 的内容（含 `ota`）更新 `public`，仅重建 `pocket-note`。保留线上配置和 `data`，发布后核对容器健康、HTTPS 200、线上静态资源与 OTA 校验值，不把真机未验收写成已通过。上线与合并分别确认；合并文档不触发服务器重建。
