# 安全与隐私审计（2026-12-06，v0.3.0；v0.3.1 补 macOS；v0.3.2 补多设备汇总、智能体规则；v0.5.0 补 macOS / Linux 切换账号、agy 读取额度、低额度切换、本机令牌与命令行 / MCP、SSH 登录同步、多开实例、托盘图标）

本文件记录 ZeroG 的安全边界、审计方法和结论。结论都有对应的代码或测试；静态检查在 `tests/security.test.ts`，每次 `pnpm test` 都会跑。

## 1. ZeroG 自己的本地服务

| 项目 | 做法 | 位置 |
|---|---|---|
| 监听地址 | 只监听 `127.0.0.1` | `src/server/http.ts`（测试断言） |
| 认证 | 插件模式下每个 `/api/*` 请求都要 Antigravity 下发的 Sidecar 令牌或本机令牌（下一行），常量时间比较 | `http.ts` `tokensMatch` |
| 本机令牌 | 给命令行、MCP 服务和托盘图标用：只有 Antigravity 启动的 sidecar 生成（32 字节随机数，每次启动重新生成），写在 `~/.zerog/endpoint.json`；只接受来自回环地址的 `Authorization: Bearer`。权限与 Sidecar 令牌相同，见第 13 节 | `src/server/endpoint-file.ts`、`http.ts` |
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
| PowerShell（快捷方式、重启、账号切换） | `spawn` + 参数数组，脚本用 `-EncodedCommand` 传入；**所有输入走环境变量 `ZEROG_PS_INPUT` 里的 JSON**，不拼进脚本文字 |
| 分离运行的脚本（重启、切换账号） | 脚本写到 ZeroG 状态目录，经 Explorer 启动；参数值拒绝引号、换行和**结尾反斜杠**（结尾反斜杠会转义右引号，本次审计新增） |
| `cmdkey.exe`（卸载时清理保存的登录） | `execFile` + 参数数组；目标名只取严格匹配 `zerog-agy:acct:<12 位十六进制>` / `zerog-agy:backup` 的条目 |
| `explorer.exe` | 参数数组，只打开 ZeroG 自己写的 `.lnk` |
| macOS 重启（`/bin/sh` 分离运行） | 脚本内容是固定文本（`MAC_RELAUNCH_SCRIPT`），写到 ZeroG 状态目录；App 路径、Bundle ID、名称、参数都作为位置参数传入并始终加引号；App 路径拒绝换行；退出用 `osascript` 的 `on run argv` 接收 Bundle ID，不拼进 AppleScript 文字；不使用 `kill` |
| macOS 启动器（`osacompile`） | `execFile` + 参数数组；App 路径写成转义过引号和反斜杠的 AppleScript 字符串，运行时再经 `quoted form of` 交给 `open -a`；图标文件名含路径分隔符时不使用 |
| `plutil` / `PlistBuddy` | 只读取 Antigravity 的 `Info.plist`（Bundle ID、图标名、可执行文件名） |
| `/usr/bin/security`（macOS 钥匙串，切换账号） | `spawn` + 参数数组；服务名、账号名和值先按格式校验；写入用 `security -i`，命令从标准输入读入，值不出现在进程列表里；不支持交互模式的旧版 macOS 回退为把值放在命令行上（见第 7 节） |
| `secret-tool`（Linux Secret Service，切换账号） | `spawn` + 参数数组；`store` 的值经标准输入传入 |
| macOS / Linux 切换脚本（`/bin/sh` 分离运行） | 脚本内容是固定文本（`POSIX_SWITCH_SCRIPT`），所有值作为位置参数传入并始终加引号；macOS 用 `osascript` 的 `on run argv` 请 Antigravity 退出，Linux 向 Antigravity 的主进程发 SIGTERM；读写登录由 ZeroG 自己的运行时完成（`--zerog-account-swap`），任务文件里只有账号 id 和存放位置，没有登录 |
| `agy`（读取其他账号的额度） | `spawn` + 参数数组（`--version`、`usage --json`），不经 shell；环境和临时目录见第 11 节；超时 30 秒 |
| `ssh`（登录同步） | `spawn` + 参数数组，`--` 结束选项后才是主机；主机名先按白名单校验；远端运行的脚本是固定文本，经标准输入送入（第 14 节） |
| 实例（Antigravity 可执行文件；Windows 上用 PowerShell 列出和关闭进程；macOS 用 `open -n -a`；其他系统用 `ps`） | 参数数组；额外参数只接受 `--flag` / `--flag=value`，有屏蔽清单（第 15 节）；PowerShell 的输入走 `ZEROG_PS_INPUT` |
| 托盘助手（Windows PowerShell、macOS `osascript -l JavaScript`、Linux `yad`） | 脚本内容固定在代码里，不拼进用户数据，显示的文字都从 `tray-state.json` 读；macOS 的 `curl` 经 NSTask 以参数数组启动（不经 shell），macOS 和 Linux 的令牌都经标准输入交给 `curl`（`-K -`），不出现在命令行上（第 16 节） |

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

- 一键切换保存的登录放在系统的凭据存储里：Windows 凭据管理器（`zerog-agy:acct:<短哈希>`、`zerog-agy:backup`）、macOS 登录钥匙串、Linux Secret Service（服务都是 `zerog-agy`）；只有 Linux 上没有密钥环时才是文件（`~/.zerog/vault`，见第 10 节）。ZeroG 服务和日志里只有短哈希和结果码。
- 账号记录只存邮箱的短哈希和打码邮箱。
- 设置、索引等数据文件原子写入（临时文件 + 重命名），权限 0600；同一文件的写入排队，Windows 上文件被占用时短暂重试。
- 诊断包不含对话、提示词、邮箱、凭据，主目录替换为 `~`（有测试）。
- 账号的代理地址（每个账号可选）明文存在账号记录 `accounts.json` 里，切换到该账号时出现在 Antigravity 的启动参数（`--proxy-server=`）和环境变量里，agy 读取该账号时也用它。代码校验协议（`http`、`https`、`socks5`、`socks5h`）和字符，地址里有用户名或密码直接拒绝（否则会明文写进 `accounts.json` 并出现在启动参数里），和实例的代理一样（见第 15 节）。
- 卸载：移除插件（留备份）、恢复快捷方式（Windows）或删除 ZeroG 的启动器（macOS）、删除 ZeroG 在各系统上保存的登录、请托盘助手退出并删除它的文件、删除 `~/.zerog/bin` 里的命令行启动器；不碰 Antigravity 的会话、配置、自己的登录（以及 `agy` 的登录）和其他插件。实例和 SSH 同步日志保留（见 [UNINSTALL.md](UNINSTALL.md)）。
- macOS 和 Linux 的一键切换是实验性的：按 Antigravity 存放登录的方式（钥匙串 / 密钥环里服务 `gemini`、账号 `antigravity` 的条目，没有密钥环时 `~/.gemini/jetski-standalone-oauth-token`）实现，只用钥匙串、密钥环和 Antigravity 的替身测试过，还没有在真实的 Antigravity 上验证。
- 多设备汇总（默认关闭）：只写用户选定文件夹下 `ZeroG-usage/<随机设备号>.json` 这一个文件（原子写入），内容见 README；设备号是随机生成的，和电脑无关。读其他设备的文件时逐个校验（格式、版本、≤ 64 MB、文件名和设备号一致、数字范围），不合格只跳过并在设置里标出，不影响本机数据；同一会话在本机已有时不重复计入。删除只删本机自己那一个文件，从不碰其他设备的文件。共享文件夹必须是已存在、可写的绝对路径。
- 联网：ZeroG 自己只有汇率（见下）和应用内更新（见第 8 节）。另有两种由别的程序发起，都只在用户打开或点击时发生：Antigravity 的 CLI `agy` 读取其他账号的额度（第 11 节），用户自己的 `ssh` 连到用户选定的主机（第 14 节）。命令行、MCP 服务和托盘图标只连本机 `127.0.0.1`。汇率：用户点「立即获取」或打开每天自动更新（默认关闭）时，服务端请求 `https://api.frankfurter.dev/v1/latest?base=USD&symbols=<币种代码>`，10 秒超时；回复按结构校验（基准币必须是 USD、日期格式、汇率为正且 ≤ 10⁶），不合格就整次作废、原汇率不动（有测试）。请求里没有用量、账号或设备信息。

- 智能体规则（默认关闭）：只写 ZeroG 插件自己目录下的 `rules/zerog-progress-updates.md`、`rules/zerog-efficient-io.md`（原子写入）。插件目录只在 Antigravity 启动的那个 sidecar 里、且 `~/.gemini/config/plugins/<目录>/plugin.json` 的 name 是 `zerog` 时才认；开发版和独立运行的服务从不写。文件头带 `zerog: <规则>` 标记，只改写或删除带标记的文件；同名的其他文件保持原样并在设置里提示。规则文字固定在代码里，不含任何用户数据，并写明不替代、不跳过 Antigravity 的任何审批。

## 6. 第三方依赖

- `pnpm audit`（2026-12-06）：**No known vulnerabilities found**。
- 发行包里的运行时代码：服务端只打包 `zod`；界面打包 `react`、`react-dom`、`lucide-react`。其余都是开发依赖，不进发行包。
- 发行包附 SHA-256，插件目录附逐文件 SHA-256 清单，安装时逐个核对。

## 7. 已知的剩余风险

- 调试端口没有认证（见第 2 节）。
- 发行包和安装包（`.exe`、`.dmg`、`.deb`、zip 里的 `Install ZeroG.cmd` / `Install ZeroG.command`）都没有平台代码签名（Authenticode / Apple 公证）：第一次打开时 Windows SmartScreen 或 macOS Gatekeeper 会警告，需要用户手动确认（见 [INSTALL.md](INSTALL.md#packages)）。ZeroG 自己的完整性靠 SHA-256 清单和必有的 Ed25519 签名（第 8、9 节）。macOS 的启动器由 `osacompile` 在本机生成，同样没有签名（本机生成的 app 不带隔离属性，Gatekeeper 不会拦）。
- macOS 部分（重启、启动器、安装脚本的运行时回退）按系统标准工具实现并有单元测试，但还没有在 Mac 真机上验证。
- 应用内更新信任的是 GitHub 仓库、它的发布流程和签名私钥。每个构建都带公钥，没有有效签名的发布一律不装：只拿到仓库或发布页写权限、拿不到私钥的人，无法让已安装的副本装上自己的包（只靠 SHA-256 做不到这一点，清单和包来自同一处）。私钥在 GitHub Actions 的加密 Secret 里，所以能推送 `v*` 标签又能改工作流的账号仍能让发布流程替它签名：维护者账号要开两步验证，`main` 和 `v*` 标签要设保护规则。私钥泄露时没有吊销名单，只能按第 9 节轮换。
- Homebrew cask 是 `version :latest` + `sha256 :no_check`（下载的是固定文件名，无法预先写死校验值）：用 Homebrew 首次安装时只有安装器对包内清单的逐文件 SHA-256 校验，下载和清单来自同一处。要更严格，就按 INSTALL.md 自己核对签名后再装。之后的更新走应用内更新，必须有签名。
- 本机令牌（第 13 节）：以同一用户身份运行、能读 `~/.zerog/endpoint.json` 的程序，可以调用 ZeroG 的每个接口，包括切换账号（会关闭并重启 Antigravity）、SSH 同步和实例启停。这些接口要求的 `confirm: true` 只是请求里的一个字段，挡不住拿到令牌的程序。只有 MCP 服务是只读的。和调试端口（第 2 节）一样，这防不住本机以同一用户身份运行的恶意程序。
- 登录在磁盘上的副本：Linux 没有密钥环时，ZeroG 保存的登录是 `~/.zerog/vault` 里只有本人可读的文件（和 Antigravity 自己的备用文件同等保护）；agy 读取额度时，系统临时目录下的 `zerog-agy-*` 里有一份该账号的登录，读完即删，但 ZeroG 服务恰好在这时被强行结束的话会留下。
- 不支持 `security -i` 的旧版 macOS 上，写入钥匙串时登录会短暂出现在 `security` 的命令行上，同一台电脑上的其他进程这时能看到。
- macOS 和 Linux 的切换账号、自动切换只用替身测试过（见第 5 节）。

## 8. 应用内更新（v0.4.0 起）

| 项目 | 做法 | 位置 |
|---|---|---|
| 来源 | 只读 `https://api.github.com/repos/<构建时写入的仓库>/releases`；仓库名在构建时写死，设置里改不了；不用镜像 | `src/update/github.ts` |
| 下载地址 | 只接受 HTTPS 且主机为 `github.com`、`api.github.com`、`objects.githubusercontent.com`、`release-assets.githubusercontent.com`；跳转后再查一次；回环地址只给端到端测试用（`ZEROG_UPDATE_TEST_FEED`，只认 `127.0.0.1` / `localhost`） | `DOWNLOAD_HOSTS`、`download.ts` |
| 频率 | 启动约 90 秒后，再按间隔（默认 6 小时）；ETag 缓存；失败指数退避（5 分钟起、最长 6 小时）；遵守 GitHub 限流的重置时间 | `manager.ts` |
| 请求内容 | 只有 GitHub 公开接口需要的请求头（`User-Agent: ZeroG-AGY-Toolkit-Updater`、`Accept`、`If-None-Match`）；不带账号、设备、用量 | `github.ts` |
| 版本 | SemVer 2.0 比较；只装更新的版本（防降级）；稳定版渠道不收预发布版；包内清单的版本必须等于发布版本 | `semver.ts`、`select.ts`、`package.ts` |
| 完整性 | `SHA256SUMS.txt` 校验压缩包；`SHA256SUMS.txt.sig`（Ed25519）必须用构建里的公钥验证通过，缺失或不符都拒绝（`keys/update-signing.pub` 进入仓库后，每个构建都带公钥，见第 9 节）；包内每个文件再对照 `zerog-manifest.json` 的 SHA-256 | `verify.ts`、`package.ts` |
| 解压 | 自己的严格 ZIP 读取器：拒绝绝对路径、`..`、反斜杠、盘符、符号链接、重复文件名、加密条目、超大或压缩比异常的条目（压缩炸弹），总量有上限 | `zip.ts`（有测试） |
| 写入 | 新版本写到独立目录 `sidecars/hub/app/<版本>/`，不覆盖正在运行的版本；版本指针 `active.json` 原子写入；更新前完整备份插件目录和数据目录到 `~/.zerog/backups` | `apply.ts`、`slots.ts` |
| 失败恢复 | 写入后逐文件复核；新版本加载失败当场退回；启动后崩溃给两次机会再退回；自检（面板和接口）失败自动回滚并恢复数据备份；回滚过的版本不再自动安装 | `main.mjs` 引导、`manager.ts` |
| 执行 | 不执行包里的任何脚本；只请 Antigravity 重启 ZeroG 自己的 sidecar（`ManageSidecar` / `SIDECAR_ACTION_RESTART`，带宿主下发的 CSRF 令牌）；从不结束 Antigravity 或智能体 | `src/platform/adapter.ts` |
| 临时文件 | 下载放在 `~/.zerog/updates/<版本>/`，校验失败、安装完成或取消时删除 | `manager.ts` |
| 日志 | 更新日志同样经过脱敏；更新历史只在本机 | `logger.ts`、`history.ts` |

发布侧（`.github/workflows/release.yml`）：只有 `v*` 标签触发。先检查（任何一项不满足立即失败）：标签等于 `package.json` 版本、提交在 `main` 上、`package.json` 里的仓库就是正在发布的仓库、同名发布不存在（已发布的版本从不覆盖）、签名私钥存在且与公钥配对。然后三个系统上跑完全部测试；通用 zip 只在 Ubuntu 上构建一次（构建时间写在包里，各系统分别构建会得到不同的字节），Windows、macOS、Linux 三个任务在各自系统上把**同一个** zip 包装成 `.exe`、`.dmg`、`.deb`，并从安装包装进一次性配置试一遍；最后 `SHA256SUMS.txt` 列出全部文件并签名，发布后重新下载，用 `sha256sum -c` 核对每个文件，再用 OpenSSL（不是我们自己的代码）按公钥验证签名。普通提交不会产生发布，也就不会通知任何用户。

## 9. 发布签名（Ed25519）

| 项目 | 做法 | 位置 |
|---|---|---|
| 签什么 | `SHA256SUMS.txt` 列出发布里的每个文件（带版本号的 zip、固定文件名的 zip、`.exe`、`.dmg`、`.deb`、`release.json`），`SHA256SUMS.txt.sig` 是它的 Ed25519 签名（Base64）：一个签名覆盖全部文件 | `scripts/release.mjs` |
| 默认签名 | 配置了公钥（`keys/update-signing.pub`）时，没有私钥 `ZEROG_SIGNING_KEY` 就不写校验清单、发布流程失败；私钥必须与公钥配对（用私钥签一条随机测试消息、用公钥验证）；`dist` 里的构建必须带同一个公钥；写完后用更新器自己的代码重新核对清单和签名 | `release.mjs` |
| 演练 | `ZEROG_ALLOW_UNSIGNED=1` 只给本地和 CI 演练：大字警告，`release.json` 写 `"signed": false`，这种文件不得发布（发布工作流不设这个变量）。拉取请求的 CI 不需要任何 Secret；端到端测试每次生成一次性密钥对，真实验证签名，并验证没有签名的发布不能安装、另一把密钥签的发布被拒绝 | `ci.yml`、`e2e-update.mjs` |
| 公钥 | `keys/update-signing.pub`，构建时写进 ZeroG（`ZEROG_UPDATE_PUBKEY` 只给测试构建换用别的公钥）；`release.json` 记录签名公钥的指纹 `signingKey`（SPKI 的 SHA-256） | `scripts/lib.mjs` |
| 私钥保管 | 只有两份：仓库的加密 Secret `ZEROG_SIGNING_KEY`（PEM），和维护者离线保存的一份（不放在联网电脑或任何仓库里）。工作流里只有 `preflight`（检查配对）和 `publish`（签名）两个任务拿得到；脚本从不打印私钥，出错信息不含密钥内容；`pnpm lint` 拒绝提交任何私钥 | `release.yml`、`scripts/lint.mjs` |
| 发布后核对 | 重新下载整个发布，`sha256sum -c`，再用 OpenSSL 按公钥验证签名 | `release.yml` |

**密钥轮换。** 已安装的副本只认自己构建时带的公钥，所以新公钥只能装在一个**用旧私钥签名**的发布里送过去：

1. 离线生成新密钥对：`openssl genpkey -algorithm ed25519 -out new-signing.pem`，`openssl pkey -in new-signing.pem -pubout -out keys/update-signing.pub`；旧公钥改名为 `keys/update-signing.previous.pub`，一起合并到 `main`。
2. 发布下一个版本，Secret 仍是旧私钥：只要 `keys/update-signing.previous.pub` 存在，`release.mjs` 就用旧私钥签名、按旧公钥核对，构建里带新公钥；`release.json` 同时记录 `signingKey`（旧）和 `nextSigningKey`（新）。已安装的副本用旧公钥验证通过，更新之后只认新公钥。
3. 这个版本发布成功后，把 Secret `ZEROG_SIGNING_KEY` 换成新私钥、删除 `keys/update-signing.previous.pub`，从下一个版本起用新密钥签名；旧私钥（包括离线副本）销毁。
4. 更新器只看最新的版本：错过轮换版本、之后才联网的副本会遇到新密钥签的发布，签名不符、拒绝安装（界面显示签名错误）。所以轮换版本要保持一段时间为最新版本；之后仍未更新的副本需要用安装包或 zip 手动装一次（安装器只校验包内 SHA-256 清单，装上的版本带新公钥）。

私钥泄露时也只能这样做：尽快发布轮换版本，然后立即换掉 Secret。在副本装上轮换版本之前，持有旧私钥的人仍能给它们签名，没有别的吊销手段。

## 10. 保存的登录与一键切换（Windows、macOS、Linux）

| 项目 | 做法 | 位置 |
|---|---|---|
| Antigravity 自己的登录 | Windows：凭据管理器 `gemini:antigravity`；macOS：登录钥匙串，服务 `gemini`、账号 `antigravity`；Linux：Secret Service 里的同名条目，没有密钥环时 `~/.gemini/jetski-standalone-oauth-token`。ZeroG 只在切换账号时改写它 | `account-vault.ts`、`vault-posix.ts` |
| ZeroG 保存的副本 | Windows：`zerog-agy:acct:<12 位十六进制>`、`zerog-agy:backup`；macOS / Linux：服务 `zerog-agy`，账号 `acct:<12 位十六进制>`、`backup`；Linux 没有密钥环时是 `~/.zerog/vault` 里的文件（目录 0700、文件 0600，原子写入）。`~/.zerog/vault` 另有一个只记账号 id 的索引，列出账号时不读任何登录 | `vault-posix.ts` |
| 调用 | macOS 用 `/usr/bin/security`（与 Antigravity 用的是同一个工具，切换时不会多弹授权），Linux 用 `secret-tool`；值都经标准输入传入（旧版 macOS 的例外见第 7 节） | `Keychain`、`SecretService` |
| 切换顺序 | 关闭 Antigravity（Windows 见第 3 节；macOS 请它退出；Linux 向主进程发 SIGTERM）→ 等它和语言服务器退出，等不到就中止、不动登录 → 把当前登录存为备份和该账号的副本 → 写入所选账号的登录 → 读回核对是不是那个账号 → 重新启动 Antigravity。备份之后任何一步失败，都把原来的登录写回 | `POSIX_SWITCH_SCRIPT`、`swapSignIn` |
| `agy` 的登录 | `~/.gemini/antigravity-cli` 存在时，切换同时改写其中的 `antigravity-oauth-token`（0600）；文件夹不存在就不创建 | `vault-posix.ts`、`account-vault.ts` |
| 切换日志 | 只有任务 id、账号短哈希、步骤（`saved`、`swapped`、`rolled-back` 等）和简短的错误码，没有登录内容 | `swapSignIn` |
| 代理 | 所选账号设了代理时，Antigravity 带 `--proxy-server=<代理>` 并设好 `HTTPS_PROXY` / `HTTP_PROXY` / `ALL_PROXY` 重新启动（代理地址的保存见第 5 节） | `POSIX_SWITCH_SCRIPT`、`account-vault.ts` |

macOS 和 Linux 为实验性（见第 5 节）。卸载时删除 ZeroG 保存的副本，Antigravity 自己的条目不动。

## 11. 通过 agy 读取其他账号的额度（默认关闭）

Antigravity 一次只登录一个账号。其他账号的额度可以交给 Antigravity 的官方 CLI `agy` 读取（`agy usage --json`，需要 agy 1.5.22 或更新）。

| 项目 | 做法 | 位置 |
|---|---|---|
| 开关 | 账号 → 后台读取与自动切换，默认关闭；间隔 15 分钟到 6 小时；每个账号另有「读取额度」按钮；一次只读一个账号 | `src/server/agy-quota.ts` |
| 找 agy | `ZEROG_AGY_BIN`、agy 安装器的目录、`PATH`；先运行 `agy --version` 检查版本 | `findAgy` |
| 隔离 | 每次新建一个临时目录（系统临时目录下 `zerog-agy-*`）作为 agy 的主目录，里面只放该账号保存的登录（0600）；`HOME`、`USERPROFILE`、`TMP` / `TEMP` / `TMPDIR`、`GEMINI_HOME` 都指向它；`AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1`（只用这个文件里的登录）、`AGY_CLI_NONINTERACTIVE_HEADLESS=1`、`AGY_CLI_DISABLE_AUTO_UPDATE=true`；去掉 `ELECTRON_*`、`ANTIGRAVITY_*`、`ZEROG_*`、`VSCODE_*`（其中有 Sidecar 令牌）以及 `GEMINI_API_KEY`、`GOOGLE_API_KEY`、`GOOGLE_APPLICATION_CREDENTIALS`、`AGY_ADC_AUTH`、`GOOGLE_GEMINI_BASE_URL`、`CLOUD_CODE_URL`；结束后（成功或失败）删除整个目录 | `agyEnv` |
| 身份核对 | 只有 agy 的日志表明它用的是文件里的登录、且登录的邮箱就是该账号时，读数才算数；否则记为 `identity-mismatch`，不写入 | `agy-quota.ts` |
| 续期的令牌 | agy 续期后的登录写回 ZeroG 保存的副本，只在文件里仍是同一账号时写 | `importRenewed` |
| 网络 | 由 agy 发起：以 Antigravity 自己的客户端身份连 Google 读取额度；该账号设了代理时经代理。ZeroG 不持有任何 OAuth 客户端密钥，自己不连 Google | `agyEnv` |
| 显示 | 读数标明「通过 agy」和读取时间；失败显示原因 | |

## 12. 低额度时的建议与自动切换

| 项目 | 做法 | 位置 |
|---|---|---|
| 触发 | 当前登录账号某个额度组的剩余低于阈值（5 / 10 / 20 / 30 %，默认 10 %） | `src/server/auto-switch.ts` |
| 候选 | 保存了登录、登录没有失效、同一额度组剩余至少比阈值高 20 个百分点的账号；重置时间已过的额度窗口算作满额 | `MARGIN` |
| 建议（默认） | 系统通知（经 Antigravity 的窗口显示）和面板里带一键切换的横幅；每次低额度只提示一次；不做任何切换 | |
| 自动 | 只在没有任务运行时切换；最多每 30 分钟一次；只用 24 小时内的读数；切换过程同第 10 节（Antigravity 会关闭再启动） | `AUTO_GAP_MS`、`AUTO_MAX_AGE_MS` |
| 不处理 | 什么都不做 | |

自动切换会改写 Antigravity 的登录，所以只在用户把模式改成「自动」后发生；macOS 和 Linux 上与切换一样是实验性的。

## 13. 本机令牌、命令行 `zerog` 和 MCP 服务 `zerog-mcp`

| 项目 | 做法 | 位置 |
|---|---|---|
| `~/.zerog/endpoint.json` | 端口、令牌（32 字节随机数，十六进制，每次启动重新生成）、进程号、版本、运行时路径；POSIX 上 0600（Windows 沿用用户目录的权限），原子写入，服务退出时删除。只有 Antigravity 启动的 sidecar 写；开发版、冒烟测试和独立运行的服务不写 | `src/server/endpoint-file.ts`、`main.ts` |
| 认证 | `Authorization: Bearer <令牌>`，只接受来自回环地址的连接，常量时间比较 | `http.ts` |
| 权限范围 | 令牌和 Sidecar 令牌一样能调用全部 `/api/*`，包括切换账号、SSH 同步和实例启停。**以同一用户身份运行、能读这个文件的程序都能这样做**（第 7 节） | |
| `zerog` | `status`、`quota`、`accounts`、`usage`、`tasks` 只读；`zerog switch <账号>` 不加 `--yes` 只显示会发生什么，加了才切换；有任务运行时不切换，除非再加 `--force` | `src/cli/zerog.ts` |
| `zerog-mcp` | 只有五个工具（`zerog_status`、`zerog_quota`、`zerog_accounts`、`zerog_usage`、`zerog_tasks`），都标为只读，只发 GET 请求；没有切换或任何写操作 | `src/cli/mcp.ts` |
| 启动器 | `~/.zerog/bin` 里的 `zerog`、`zerog-mcp`（Windows 是 `.cmd`，另有 `.mjs`），服务每次启动时改写，指向正在运行的版本，用 ZeroG 自己的运行时启动 | `src/server/cli-shims.ts` |
| MCP 配置 | ZeroG 从不修改 Antigravity 或任何程序的 MCP 配置；设置 → 智能体 → 命令行与 MCP 只显示路径和一段配置供用户复制 | `cli-shims.ts` |
| 网络 | 只连本机 `127.0.0.1` | `src/cli/client.ts` |

## 14. 同步登录到 SSH 主机

给用 Remote-SSH 开发的远程机器写入一个已保存的登录。远程的 Antigravity 服务没有系统密钥环，登录在 `~/.gemini/jetski-standalone-oauth-token`。

| 项目 | 做法 | 位置 |
|---|---|---|
| 主机 | 列表来自 `~/.ssh/config` 及其 `Include` 的文件（最多 16 层、128 个文件），也可以输入 `[user@]host[:port]`；主机名只接受字母、数字和 `._-`（IPv6 地址写在方括号里），不能以 `-` 或 `.` 开头，先校验再交给 ssh | `src/server/ssh-sync.ts` |
| 连接 | 用户自己的 `ssh`：`-T -o BatchMode=yes -o ConnectTimeout=10 -o ForwardAgent=no -o ForwardX11=no -o ClearAllForwardings=yes -o PermitLocalCommand=no [-p 端口] -- <主机> sh -s`。BatchMode 下 ssh 不问密码，只能用密钥或 ssh-agent；主机密钥未知或改变时 ssh 拒绝连接（除非用户自己的 ssh 配置另有规定），ZeroG 提示先在终端里连一次核对。ssh 的环境去掉 `ANTIGRAVITY_*`、`ZEROG_*`、`ELECTRON_*`（其中有 Sidecar 令牌），`SendEnv` 也带不出去；超时 60 秒；同一主机同时只做一件事 | `sshArgs`、`sshEnv` |
| 传输 | 固定的 POSIX `sh` 脚本经标准输入送过去，后面是 base64 编码的登录；登录不出现在任何命令行上（本机和远端都不）；最后一行到达之前远端什么都不执行；ZeroG 只读回一行 `ZEROG-SSH {json}`，返回的错误信息先去掉像令牌的内容 | `REMOTE_SCRIPT`、`remoteInput` |
| 远端写入 | `umask 077`；`~/.gemini` 设为 0700、文件 0600，先写临时文件再改名；原文件与新登录不同时先保留为 `.zerog-bak`；`agy` 的登录（`~/.gemini/antigravity-cli/antigravity-oauth-token`）只在用户勾选时写 | `REMOTE_SCRIPT` |
| 恢复 / 停止 | 「恢复备份」把 `.zerog-bak` 写回；「停止远程服务」用 `pgrep -u <本人 uid>` 找本人的 Antigravity 服务和语言服务器，发 SIGTERM | `REMOTE_SCRIPT` |
| 确认 | 写入、恢复、停止都要求请求里带 `confirm: true`，界面每次先请用户确认 | `src/server/ssh-routes.ts` |
| 日志 | `~/.zerog/ssh-sync.json`：时间、操作、主机、账号短哈希、结果和错误码，从不包含登录 | `SshSyncLogEntry` |
| 网络 | 由 `ssh` 发起，只连用户选定的主机 | |

## 15. 多开实例

| 项目 | 做法 | 位置 |
|---|---|---|
| 记录 | `~/.zerog/instances.json`：名称、数据目录、启动时打开的文件夹、代理、额外参数，不含任何登录；最多 20 个 | `src/server/instances.ts` |
| 数据目录 | 默认 `~/.zerog/instances/<id>`，作为 `--user-data-dir` 传给 Antigravity；不能是或包含 Antigravity 自己的配置目录，不能和其他实例的目录重叠，不能在 `.trash-*` 里 | `instances.ts` |
| 额外参数 | 只接受 `--flag` / `--flag=value`，最多 8 个，不能含换行和双引号；拒绝 `--user-data-dir`、`--type`、`--inspect*`、`--remote-debugging-address`、`--remote-allow-origins`、`--disable-web-security`（会把调试端口开到回环以外、允许任意网页来源调试、打开 Node 调试器或关闭同源策略） | `BLOCKED_FLAGS` |
| 代理 | `HTTPS_PROXY`、`HTTP_PROXY`、`ALL_PROXY`、`NO_PROXY`；地址里有用户名或密码直接拒绝（否则会明文写进 `instances.json`），不能带路径、查询或片段 | `cleanProxyUrl` |
| 启动 / 停止 | 参数数组、分离启动；停止只针对用该实例数据目录运行的 Antigravity 进程：Windows 请主窗口关闭，macOS / Linux 发 SIGTERM（未保存的修改照常提示）；Antigravity 本身（不带 `--user-data-dir` 的默认实例）从不在这里启动或停止 | `instances.ts` |
| 删除 | 删除记录；用户要求时把数据目录改名为 `~/.zerog/instances/.trash-<时间>-<id>`，只移动 `~/.zerog/instances` 里面的目录，别处的从不移动；没有任何东西被直接删除 | `remove` |
| 账号 | 自 Antigravity 2.6 起，Google 登录在系统凭据存储里，所有实例共用同一个账号：实例分开的是项目和设置，不是账号 | |

## 16. 托盘 / 菜单栏图标（默认关闭）

| 项目 | 做法 | 位置 |
|---|---|---|
| 开关 | 设置 → 外观 → 通知 →「托盘 / 菜单栏图标」，默认关闭；只有 Antigravity 启动的 sidecar 会启动它，开发版和独立运行的服务从不启动 | `src/tray/manager.ts`、`main.ts` |
| 助手进程 | Windows：PowerShell 脚本（NotifyIcon）；macOS：`osascript -l JavaScript` 的菜单栏程序；Linux：`yad`（从菜单切换还需要 `curl`）。脚本内容固定在代码里，写到 `~/.zerog/tray/`；作为独立进程运行（Windows 经 Explorer 启动，其他系统在自己的会话里），不带 Antigravity 和 ZeroG 的环境变量；Antigravity 关闭后继续运行，显示最后的数据 | `src/tray/{manager,win,mac,linux}.ts` |
| 显示的数据 | `~/.zerog/tray-state.json`（0600）：账号标签（用户备注或打码邮箱）、账号短哈希、套餐、额度比例和重置时间、今天的用量和估算费用、Antigravity 的路径和启动参数、界面文字（18 种语言）；没有令牌或登录。文字先去掉控制字符和双向覆盖字符 | `src/tray/state.ts` |
| 其他文件 | `~/.zerog/tray/`：`helper.json`（助手写的进程号和心跳）、`stop`（ZeroG 请它退出）、`quit.json`（用户选了「退出托盘」）、助手脚本（脚本被删除时助手也退出）；Linux 另有 `linux.txt`（ZeroG 排好的菜单文字） | `manager.ts` |
| 网络 | 自己不联网。「切换到」用 `endpoint.json` 里的令牌向 `127.0.0.1` 上的 ZeroG 发请求，只在 ZeroG 运行时可用，否则切换项置灰；令牌不写日志 | `win.ts`、`mac.ts`、`linux.ts` |
| 打开 Antigravity | 启动 Antigravity 自己的可执行文件（macOS 是它的 app），只有用到增强模式时才带 `--remote-debugging-port=0`；参数只接受 `--flag` 形式 | `state.ts` |
| 退出 | 关闭这个设置时 ZeroG 请助手退出；「退出托盘」关掉它，直到再次打开设置或 ZeroG 下次启动 | `manager.ts` |
| 卸载 | 请助手退出，删除 `~/.zerog/tray`、`~/.zerog/tray-state.json` 和 `~/.zerog/bin` 里的启动器；`~/.zerog/backups` 保留 | `src/installer/lib.ts` `removeCompanions` |
