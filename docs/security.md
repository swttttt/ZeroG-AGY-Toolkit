# 安全与隐私审计（2026-12-06，v0.3.0；v0.3.1 补 macOS；v0.3.2 补多设备汇总、智能体规则）

本文件记录 ZeroG 的安全边界、审计方法和结论。结论都有对应的代码或测试；静态检查在 `tests/security.test.ts`，每次 `pnpm test` 都会跑。

## 1. ZeroG 自己的本地服务

| 项目 | 做法 | 位置 |
|---|---|---|
| 监听地址 | 只监听 `127.0.0.1` | `src/server/http.ts`（测试断言） |
| 认证 | 插件模式下每个 `/api/*` 请求都要 Antigravity 下发的 Sidecar 令牌，常量时间比较 | `http.ts` `tokensMatch` |
| DNS 重绑定 | 独立模式（无令牌）拒绝非本机 `Host` | `isLoopbackHost` |
| 跨站请求 | 非 GET 请求只接受 `application/json`，跨站表单会被 CORS 预检挡住 | `http.ts` |
| 请求体 | 最大 256 KiB | `BODY_LIMIT` |
| 界面 | CSP：`script-src 'self'`、`object-src 'none'`、`form-action 'none'` 等 | `CSP` |
| 静态文件 | 解析后的路径必须在 UI 目录内 | `serveStatic` |
| 日志 | 写入前屏蔽令牌、CSRF 令牌、`sk-` 密钥、邮箱 | `src/server/logger.ts` |

## 2. 增强模式的调试端口

增强模式让 Antigravity 带 `--remote-debugging-port=0` 启动。2026-12-06 在本机（Antigravity 2.38.0）实测：

- 端口只监听 `127.0.0.1`（`Get-NetTCPConnection -State Listen` 只有 `127.0.0.1:<随机端口>`）。
- 端口号随机，写在 `%APPDATA%\Antigravity\DevToolsActivePort`（只有当前用户可读）；macOS 上是 `~/Library/Application Support/Antigravity/DevToolsActivePort`（未在 Mac 上实测）。
- 带网页来源（`Origin: http://evil.example`）的 WebSocket 握手被 Antigravity 拒绝：`HTTP/1.1 403 Forbidden`。所以浏览器里的网页无法控制 Antigravity。
- ZeroG 只连接 `/json/version` 报告为 `Antigravity/<版本>` 的端口（端口文件过期、端口被别的程序占用时不连）；只附着到 `https://127.0.0.1` 的 Antigravity 窗口页面，WebSocket 必须回到同一个回环端口（`src/native/devtools.ts`）。
- ZeroG 的代码运行在独立的隔离环境（isolated world）里，与 Antigravity 页面自己的脚本互不可见。

**无法再收紧的部分**：Chromium 的调试端口没有认证机制。改用 `--remote-debugging-pipe` 需要 ZeroG 作为父进程启动并持有 Antigravity，会破坏用户正常的启动方式（快捷方式、任务栏），所以不采用。因此增强模式开着时，**本机其他程序（包括同一台电脑上其他登录用户的程序）能连上并控制 Antigravity**。处理方式：

- 增强模式默认关闭，开启（重启进入、改快捷方式、在 macOS 上创建启动器）都要用户确认；
- 设置页如实写明这个风险，并说明网页无法连接；
- 快捷方式改动先备份，可一键恢复，卸载 ZeroG 时自动恢复；macOS 的启动器是 `~/Applications` 里一个独立的小 app，不改 Antigravity.app，只在用户点击时创建，卸载时删除（只删带 ZeroG 标记的）；以普通方式启动 Antigravity 即关闭端口。

## 3. 命令注入

审计了所有启动外部程序的地方：

| 调用 | 方式 |
|---|---|
| `git`（项目页、工作区） | `execFile` + 参数数组；`-c core.fsmonitor=false -c diff.external= --no-pager`；`GIT_TERMINAL_PROMPT=0`；超时 |
| PowerShell（快捷方式、重启、账号切换） | `spawn` + 参数数组，脚本用 `-EncodedCommand` 传入；**所有输入走环境变量 `ORBITX_PS_INPUT` 里的 JSON**，不拼进脚本文字 |
| 分离运行的脚本（重启、切换账号） | 脚本写到 ZeroG 状态目录，经 Explorer 启动；参数值拒绝引号、换行和**结尾反斜杠**（结尾反斜杠会转义右引号，本次审计新增） |
| `cmdkey.exe`（卸载时清理保存的登录） | `execFile` + 参数数组；目标名只取严格匹配 `zerog-agy:acct:<12 位十六进制>` / `zerog-agy:backup` 的条目 |
| `explorer.exe` | 参数数组，只打开 ZeroG 自己写的 `.lnk` |
| macOS 重启（`/bin/sh` 分离运行） | 脚本内容是固定文本（`MAC_RELAUNCH_SCRIPT`），写到 ZeroG 状态目录；App 路径、Bundle ID、名称、参数都作为位置参数传入并始终加引号；App 路径拒绝换行；退出用 `osascript` 的 `on run argv` 接收 Bundle ID，不拼进 AppleScript 文字；不使用 `kill` |
| macOS 启动器（`osacompile`） | `execFile` + 参数数组；App 路径写成转义过引号和反斜杠的 AppleScript 字符串，运行时再经 `quoted form of` 交给 `open -a`；图标文件名含路径分隔符时不使用 |
| `plutil` / `PlistBuddy` | 只读取 Antigravity 的 `Info.plist`（Bundle ID、图标名、可执行文件名） |

`tests/security.test.ts` 静态检查：源码里没有 `execSync`、`child_process.exec`、`shell: true`；每个 `spawn` / `execFile` 的参数都是数组。

## 4. 路径遍历

| 输入 | 约束 |
|---|---|
| 工作区 / 项目路径（`?path=`） | 只接受 Antigravity 会话里报告过的文件夹（白名单比对），从不探测任意路径 |
| 会话 id | 全部用 `isSessionId`（UUID 格式）校验后才用于文件名或接口调用 |
| 账号 id | 12 位十六进制 |
| 导出文件名（窗口内「导出」写到下载目录） | 去掉路径分隔符和 Windows 禁用字符、开头的点和空格；`CON`/`NUL`/`COM1` 等设备名前加 `_`；限长 180（本次审计新增，`cleanName` 有测试） |
| 静态文件 | 规范化后必须在 UI 根目录内 |

## 5. 凭据与数据

- 一键切换保存的登录只在 **Windows 凭据管理器**（`zerog-agy:acct:<短哈希>`、`zerog-agy:backup`），不写成文件；ZeroG 服务和日志里只有短哈希和结果码。
- 账号记录只存邮箱的短哈希和打码邮箱。
- 设置、索引等数据文件原子写入（临时文件 + 重命名），权限 0600；同一文件的写入排队，Windows 上文件被占用时短暂重试。
- 诊断包不含对话、提示词、邮箱、凭据，主目录替换为 `~`（有测试）。
- 卸载：移除插件（留备份）、恢复快捷方式（Windows）或删除 ZeroG 的启动器（macOS）、删除 ZeroG 保存的登录；不碰 Antigravity 的会话、配置、自己的登录和其他插件。
- macOS 一键切换账号尚未提供：没有确认 Antigravity 在钥匙串里的存放方式之前，不读写钥匙串。
- 多设备汇总（默认关闭）：只写用户选定文件夹下 `ZeroG-usage/<随机设备号>.json` 这一个文件（原子写入），内容见 README；设备号是随机生成的，和电脑无关。读其他设备的文件时逐个校验（格式、版本、≤ 64 MB、文件名和设备号一致、数字范围），不合格只跳过并在设置里标出，不影响本机数据；同一会话在本机已有时不重复计入。删除只删本机自己那一个文件，从不碰其他设备的文件。共享文件夹必须是已存在、可写的绝对路径。
- 联网：汇率（见下）和应用内更新（见第 8 节），没有别的。汇率：用户点「立即获取」或打开每天自动更新（默认关闭）时，服务端请求 `https://api.frankfurter.dev/v1/latest?base=USD&symbols=<币种代码>`，10 秒超时；回复按结构校验（基准币必须是 USD、日期格式、汇率为正且 ≤ 10⁶），不合格就整次作废、原汇率不动（有测试）。请求里没有用量、账号或设备信息。

- 智能体规则（默认关闭）：只写 ZeroG 插件自己目录下的 `rules/zerog-progress-updates.md`、`rules/zerog-efficient-io.md`（原子写入）。插件目录只在 Antigravity 启动的那个 sidecar 里、且 `~/.gemini/config/plugins/<目录>/plugin.json` 的 name 是 `orbitx` 时才认；开发版和独立运行的服务从不写。文件头带 `zerog: <规则>` 标记，只改写或删除带标记的文件；同名的其他文件保持原样并在设置里提示。规则文字固定在代码里，不含任何用户数据，并写明不替代、不跳过 Antigravity 的任何审批。

## 6. 第三方依赖

- `pnpm audit`（2026-12-06）：**No known vulnerabilities found**。
- 发行包里的运行时代码：服务端只打包 `zod`；界面打包 `react`、`react-dom`、`lucide-react`。其余都是开发依赖，不进发行包。
- 发行包附 SHA-256，插件目录附逐文件 SHA-256 清单，安装时逐个核对。

## 7. 已知的剩余风险

- 调试端口没有认证（见第 2 节）。
- 发行包没有代码签名（Authenticode / Apple 公证）；完整性靠 SHA-256 清单，发布流程配置了签名密钥时再加 Ed25519 签名（第 8 节）。macOS 的启动器由 `osacompile` 在本机生成，同样没有签名（本机生成的 app 不带隔离属性，Gatekeeper 不会拦）。
- macOS 部分（重启、启动器、安装脚本的运行时回退）按系统标准工具实现并有单元测试，但还没有在 Mac 真机上验证。
- 应用内更新信任的是 GitHub 仓库和它的发布流程：仓库或维护者账号被攻破时，没有签名密钥的版本只靠 SHA-256 无法识别（清单和包来自同一处）。所以构建里带了公钥的版本**必须**通过签名校验才安装，签名私钥只放在 GitHub Actions 的加密 Secret 里。

## 8. 应用内更新（v0.4.0 起）

| 项目 | 做法 | 位置 |
|---|---|---|
| 来源 | 只读 `https://api.github.com/repos/<构建时写入的仓库>/releases`；仓库名在构建时写死，设置里改不了；不用镜像 | `src/update/github.ts` |
| 下载地址 | 只接受 HTTPS 且主机为 `github.com`、`api.github.com`、`objects.githubusercontent.com`、`release-assets.githubusercontent.com`；跳转后再查一次；回环地址只给端到端测试用（`ZEROG_UPDATE_TEST_FEED`，只认 `127.0.0.1` / `localhost`） | `DOWNLOAD_HOSTS`、`download.ts` |
| 频率 | 启动约 90 秒后，再按间隔（默认 6 小时）；ETag 缓存；失败指数退避（5 分钟起、最长 6 小时）；遵守 GitHub 限流的重置时间 | `manager.ts` |
| 请求内容 | 只有 GitHub 公开接口需要的请求头（`User-Agent: ZeroG-AGY-Toolkit-Updater`、`Accept`、`If-None-Match`）；不带账号、设备、用量 | `github.ts` |
| 版本 | SemVer 2.0 比较；只装更新的版本（防降级）；稳定版渠道不收预发布版；包内清单的版本必须等于发布版本 | `semver.ts`、`select.ts`、`package.ts` |
| 完整性 | `SHA256SUMS.txt` 校验压缩包；构建里有公钥时，`SHA256SUMS.txt.sig`（Ed25519）必须验证通过，缺失或不符都拒绝；包内每个文件再对照 `orbitx-manifest.json` 的 SHA-256 | `verify.ts`、`package.ts` |
| 解压 | 自己的严格 ZIP 读取器：拒绝绝对路径、`..`、反斜杠、盘符、符号链接、重复文件名、加密条目、超大或压缩比异常的条目（压缩炸弹），总量有上限 | `zip.ts`（有测试） |
| 写入 | 新版本写到独立目录 `sidecars/hub/app/<版本>/`，不覆盖正在运行的版本；版本指针 `active.json` 原子写入；更新前完整备份插件目录和数据目录到 `~/.orbitx/backups` | `apply.ts`、`slots.ts` |
| 失败恢复 | 写入后逐文件复核；新版本加载失败当场退回；启动后崩溃给两次机会再退回；自检（面板和接口）失败自动回滚并恢复数据备份；回滚过的版本不再自动安装 | `main.mjs` 引导、`manager.ts` |
| 执行 | 不执行包里的任何脚本；只请 Antigravity 重启 ZeroG 自己的 sidecar（`ManageSidecar` / `SIDECAR_ACTION_RESTART`，带宿主下发的 CSRF 令牌）；从不结束 Antigravity 或智能体 | `src/platform/adapter.ts` |
| 临时文件 | 下载放在 `~/.orbitx/updates/<版本>/`，校验失败、安装完成或取消时删除 | `manager.ts` |
| 日志 | 更新日志同样经过脱敏；更新历史只在本机 | `logger.ts`、`history.ts` |

发布侧（`.github/workflows/release.yml`）：只有 `v*` 标签触发；标签必须等于 `package.json` 版本、提交必须在 `main` 上、`package.json` 里的仓库必须是正在发布的仓库；三个系统上跑完全部测试后才打包；同名发布已存在时拒绝覆盖；发布后重新下载并核对 SHA-256。普通提交不会产生发布，也就不会通知任何用户。
