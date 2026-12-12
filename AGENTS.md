# 拾笺项目约定

## 修改记录

每次修改前先读 `CHANGELOG.md` 最近的记录。每次修改功能、修复问题或调整部署后，在文件顶部按日期补充改动、验证结果和未完成事项，与相关修改一起提交。只记录已确认的结果，保留历史条目。

## 连接服务器

Windows 终端命令统一加 `rtk` 前缀。先读取本机服务器说明，按其中的 SSH Connection 一节连接，主机、账号、端口和密钥路径以该文件为准。

```powershell
rtk powershell -NoProfile -Command "Get-Content -LiteralPath 'C:\laji\Antigravity\Server\AGENTS.md' -Encoding UTF8"
rtk ssh -p <端口> -i '<私钥路径>' -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=10 <账号>@<主机> "whoami"
```

私钥只用于 SSH 身份验证，禁止读取或上传密钥内容。主机指纹校验失败时停止连接。不得输出或提交密码、令牌和 `.env` 内容。

## 线上拾笺

先在 `/opt/pocket-note` 执行 `docker compose ps pocket-note`，再用 `curl -fsS http://127.0.0.1:3080/api/health` 核验。修改配置、重启或删除数据须获得当次明确授权。

线上使用预构建产物。前端发布前核对服务器 Dockerfile，备份旧镜像和 `public`，用 `apps/web/dist` 的内容（含 `ota`）更新 `public`，仅重建 `pocket-note`。保留线上配置和 `data`，发布后核对容器健康状态及线上资源版本。
