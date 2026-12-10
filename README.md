# 拾笺（PocketNote）

个人自托管的双端「随手记 + 检查清单」应用：替代微信文件传输助手记录灵感、链接与截图，并管理“寒假回家必带”等可复用检查清单。

- **服务端**：Node.js 24（原生 `node:sqlite`）+ Hono + Sharp 图片压缩，单容器 Docker Compose 部署
- **Windows 端**：Edge「将此站点安装为应用」，免打包、自动随服务器更新
- **Android 端**：Capacitor 本地前端 APK，秒开、支持离线只读缓存、应用内可随时修改服务器 `IP:端口`

---

## 1. Linux 服务器一键部署（Docker Compose）

1. 将本仓库上传或克隆到你的 Linux 服务器；
2. 复制环境变量模板并填写你的专属密码和随机密钥：

```bash
cp .env.example .env
nano .env
```

> 提示：前期使用 `http://<公网IP>:<端口>` 访问时，请为 `APP_PASSWORD` 设置一个**仅用于拾笺的独立密码**，不要复用其他重要账号密码。

3. 启动容器（宿主机 `./data` 目录保存所有 SQLite 数据和压缩后的图片）：

```bash
docker compose up -d --build
```

4. 在云服务商控制台安全组放行对应端口（默认 `3080`）。

### 数据备份与迁移
所有数据都在宿主机 `./data` 目录中（`app.db` + `uploads/`），直接打包备份该目录即可。

---

## 2. Windows 电脑端使用（Edge 独立应用）

1. 用 Microsoft Edge 打开 `http://<你的服务器IP>:3080`；
2. 点击地址栏右侧或菜单中的 **「应用 → 将此站点安装为应用」**；
3. 勾选“固定到任务栏”，之后就能像原生软件一样独立窗口打开，支持截图后直接 `Ctrl+V` 贴图、`Ctrl+Enter` 极速记录。

---

## 3. Android 手机端打包（云端免装 Android Studio）

1. 将仓库推送到你的 GitHub 仓库（私有仓库即可）；
2. 在 GitHub 仓库的 **Actions → Build Android APK** 中触发构建；
3. 构建完成后下载产出物 `pocket-note-android-apk` 中的 `.apk` 安装到手机；
4. 首次打开输入 `http://<你的服务器IP>:3080` 测试连通并解锁（30 天内免重复登录）。

---

## 4. 本地开发命令

```bash
pnpm install
pnpm --filter @pocket-note/shared build
pnpm typecheck
pnpm test
```
