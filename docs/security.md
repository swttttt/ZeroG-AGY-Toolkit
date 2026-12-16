[English](security.en.md)

# 安全与隐私审计（2026-12-06，v0.3.0；v0.3.1 补 macOS；v0.3.2 补多设备汇总、智能体规则；v0.5.0 补 macOS / Linux 切换账号、agy 读取额度、低额度切换、本机令牌与命令行 / MCP、SSH 登录同步、多开实例、托盘图标；v0.6.0 补 AI 助手与外部子代理、独立全局代理、SSH 远程读取与设置同步、WSL2、左侧栏入口、窗口里的文件操作与预览、更新后的检查、联网一览，按 v0.6.2 的代码核对；v0.6.7 把 AI 服务的密钥和代理密码移出 `settings.json`，并收紧本机服务；v0.6.8 在 Windows 上不再经快捷方式启动辅助脚本；v0.6.9 让本机代理中继只接受代理客户端的请求，发布签名改为经批准后进行）

本文件记录 ZeroG 的安全边界、审计方法和结论。结论都有对应的代码或测试；静态检查在 `tests/security.test.ts`，每次 `pnpm test` 都会跑。

## 1. ZeroG 自己的本地服务

| 项目 | 做法 | 位置 |
|---|---|---|
| 监听地址 | 只监听 `127.0.0.1` | `src/server/http.ts`（测试断言） |
| 认证 | 插件模式下每个 `/api/*` 请求都要 Antigravity 下发的 Sidecar 令牌（只认 `X-Sidecar-Token` 请求头；v0.6.7 起不再接受网址里的 `?token=`，网址会留在日志和历史记录里）或本机令牌（下一行），常量时间比较 | `http.ts` `tokensMatch` |
| 本机令牌 | 给命令行、MCP 服务和托盘图标用：只有 Antigravity 启动的 sidecar 生成（32 字节随机数，每次启动重新生成），写在 `~/.zerog/endpoint.json`；只接受来自回环地址的 `Authorization: Bearer`。权限与 Sidecar 令牌相同，见第 13 节 | `src/server/endpoint-file.ts`、`http.ts` |
| DNS 重绑定 | 独立模式（无令牌）拒绝非本机 `Host` | `isLoopbackHost` |
| 跨站请求 | 独立模式（无令牌）：浏览器标明来自其他网站的请求（`Sec-Fetch-Site: cross-site`；或 `same-site` 却不带 `Origin`，别的本机服务页面上的图片、脚本、链接就是这样；或 `Origin` 不是 `127.0.0.1`、`localhost`、`[::1]` 上本服务自己的端口或 `ZEROG_UI_PORT` 给出的 `pnpm dev` 端口（默认 47811）的 `http://`，`null`、其他本机端口和 `https://` 也算）一律拒绝，回 403 `cross_site`，GET 也不例外（普通 GET 不经预检，有些会读文件或访问语言服务器）。面板本身、`pnpm dev`（47811 上的页面转发到 47810）和不带 `Origin` 的程序（命令行、MCP）不受影响。v0.6.9 起 GET 不启动程序、不触发后台任务：实时查询 CLI 的模型（`codex app-server`）改为 `POST /api/ai/cli-models`，会话索引由 `POST /api/explorer/index`（面板最多每 15 秒请求一次）或服务自己每 10 分钟的刷新来更新。任何模式下非 GET 请求都只接受 `application/json`，跨站表单会被 CORS 预检挡住 | `http.ts` `isCrossSiteRequest` |
| 请求体 | 最大 256 KiB | `BODY_LIMIT` |
| 界面 | CSP：`script-src 'self'`、`object-src 'none'`、`form-action 'none'` 等 | `CSP` |
| 静态文件 | 解析后的路径必须在 UI 目录内；每个文件带 `ETag`（内容哈希），`If-None-Match` 对上时回 `304`，仍是 `no-cache` | `serveStatic` |
| 输入错误 | 接口拒收的值（zod 校验、`BadRequestError`）回 400 和固定的 `code`（`invalid_input` 或接口自己的），不是 500；只有意外错误才完整写进日志 | `http.ts` |
| 日志 | 写入前屏蔽令牌（`token=`）、CSRF 令牌、`sk-` 和 `AIza` 开头的密钥、Google OAuth 访问令牌（`ya29.`）、刷新令牌（`1//`）和客户端密钥（`GOCSPX-`）、JSON（包括字符串里的 JSON）和表单里 `access_token` / `refresh_token` / `id_token` / `client_secret` 的值、`Authorization` / `x-api-key` / `x-goog-api-key` 的值、不带标签的 `Bearer <令牌>`、任何 `scheme://用户:密码@主机` 地址里的用户名和密码（密码含 `@ / ? # : ;` 也一样）、邮箱；代理地址只以打码形式写入（第 18 节） | `src/server/logger.ts` |

## 2. 增强模式的调试端口

增强模式让 Antigravity 带 `--remote-debugging-port=0` 启动。2026-12-06 在本机（Antigravity 2.38.0）实测：

- 端口只监听 `127.0.0.1`（`Get-NetTCPConnection -State Listen` 只有 `127.0.0.1:<随机端口>`）。
- 端口号随机，写在 `%APPDATA%\Antigravity\DevToolsActivePort`（只有当前用户可读）；macOS 上是 `~/Library/Application Support/Antigravity/DevToolsActivePort`（未在 Mac 上实测）。
- 带网页来源（`Origin: http://evil.example`）的 WebSocket 握手被 Antigravity 拒绝：`HTTP/1.1 403 Forbidden`。所以浏览器里的网页无法控制 Antigravity。
- ZeroG 只连接 `/json/version` 报告为 `Antigravity/<版本>` 的调试端口，WebSocket 必须指向同一个回环端口。主窗口支持旧版的 `https://127.0.0.1` 和 2.40 的 `http://127.0.0.1`。HTTP 页面必须使用当前本机语言服务器的端口，无法确认端口时会跳过。重新加载时，翻译和增强脚本只在与原窗口同源的顶层页面运行（`src/native/devtools.ts`、`src/native/bridge.ts`）。
- ZeroG 的代码运行在独立的隔离环境（isolated world）里，与 Antigravity 页面自己的脚本互不可见。

**无法再收紧的部分**：Chromium 的调试端口没有认证机制。改用 `--remote-debugging-pipe` 需要 ZeroG 作为父进程启动并持有 Antigravity，会破坏用户正常的启动方式（快捷方式、任务栏），所以不采用。因此增强模式开着时，**本机其他程序（包括同一台电脑上其他登录用户的程序）能连上并控制 Antigravity**。处理方式：

- 增强模式默认关闭，只有一个例外：Windows 上 Antigravity 界面翻译开着（默认开）、界面语言又有内置翻译表（简体 / 繁体中文，v0.6.0 起另有日、韩、西、法、德、葡（巴西）、俄、越、土、泰 10 种）时，Antigravity 启动的 ZeroG 服务会自己给当前用户的 Antigravity 快捷方式加上这个参数（先备份；用户恢复过一次就不再加），Antigravity 下次从快捷方式启动就进入增强模式。v0.6.0 起界面语言默认跟随系统，所以这些语言的 Windows 上新装 ZeroG 就会这样（`src/native/auto.ts`）。其余开启方式（重启进入、改快捷方式、在 macOS / Linux 上创建启动器）都要用户操作；macOS 的「冷启动时自动重启进入增强模式」默认关闭，打开后有任务运行时不重启，两次之间至少 10 分钟、每小时最多 2 次；
- 设置页如实写明这个风险，并说明网页无法连接；
- 快捷方式改动先备份，可一键恢复，卸载 ZeroG 时自动恢复；ZeroG 在清单里记下给每个快捷方式加了哪些参数（`--remote-debugging-port=0` 和第 18 节的代理参数），恢复时只去掉这些，用户自己加的参数保留；0.6.2 及更早写的清单里没有这一项，按「原参数里没有的 ZeroG 类参数」推算。卸载程序运行前先写入自己这一版的恢复脚本。macOS 的启动器是 `~/Applications` 里一个独立的小 app，不改 Antigravity.app，只在用户点击时创建，卸载时删除（只删带 ZeroG 标记的）。Linux 的启动器是 `~/.local/share/applications/antigravity-zerog.desktop`（遵守 `XDG_DATA_HOME`），只在用户点击时创建，只改写或删除带 ZeroG 标记的文件，卸载时删除（只删带 ZeroG 标记的）。以普通方式启动 Antigravity 即关闭端口。

## 3. 命令注入

审计了所有启动外部程序的地方：

| 调用 | 方式 |
|---|---|
| `git`（项目页、工作区） | `execFile` + 参数数组；`-c core.fsmonitor=false -c diff.external= --no-pager`；`GIT_TERMINAL_PROMPT=0`；超时 |
| PowerShell（快捷方式、重启、账号切换） | `spawn` + 参数数组，脚本用 `-EncodedCommand` 传入；**所有输入走环境变量 `ZEROG_PS_INPUT` 里的 JSON**，不拼进脚本文字 |
| 分离运行的脚本（重启、切换账号、托盘） | 脚本写到 ZeroG 状态目录，由一个短暂的 PowerShell 用 `Start-Process` 隐藏启动，不带 Antigravity 和 ZeroG 的环境变量；不再写快捷方式（0.6.7 及以前经 Explorer 打开 `.lnk`，被安全软件当成恶意程序拦下；留下的会被删掉）；参数值拒绝引号、换行和**结尾反斜杠**（结尾反斜杠会转义右引号，本次审计新增） |
| `cmdkey.exe`（卸载时清理保存的登录） | `execFile` + 参数数组；目标名只取严格匹配 `zerog-agy:acct:<12 位十六进制>` / `zerog-agy:backup` 的条目 |
| macOS 重启（`/bin/sh` 分离运行） | 脚本内容是固定文本（`MAC_RELAUNCH_SCRIPT`），写到 ZeroG 状态目录；App 路径、Bundle ID、名称、参数都作为位置参数传入并始终加引号；App 路径拒绝换行；退出用 `osascript` 的 `on run argv` 接收 Bundle ID，不拼进 AppleScript 文字；不使用 `kill` |
| macOS 启动器（`osacompile`） | `execFile` + 参数数组；App 路径写成转义过引号和反斜杠的 AppleScript 字符串，运行时再经 `quoted form of` 交给 `open -a`；图标文件名含路径分隔符时不使用 |
| `plutil` / `PlistBuddy` | 只读取 Antigravity 的 `Info.plist`（Bundle ID、图标名、可执行文件名） |
| `/usr/bin/security`（macOS 钥匙串，切换账号） | `spawn` + 参数数组，20 秒后连同它启动的进程一起结束；服务名、账号名和值先按格式校验；写入用 `security -i`，命令从标准输入读入，值不出现在进程列表里；不支持交互模式的旧版 macOS 回退为把值放在命令行上（见第 7 节） |
| `secret-tool`（Linux Secret Service，切换账号） | `spawn` + 参数数组，20 秒后连同它启动的进程一起结束；`store` 的值经标准输入传入 |
| macOS / Linux 切换脚本（`/bin/sh` 分离运行） | 脚本内容是固定文本（`POSIX_SWITCH_SCRIPT`），所有值作为位置参数传入并始终加引号；macOS 用 `osascript` 的 `on run argv` 请 Antigravity 退出，Linux 向 Antigravity 的主进程发 SIGTERM；读写登录由 ZeroG 自己的运行时完成（`--zerog-account-swap`），任务文件里只有账号 id 和存放位置，没有登录 |
| 桌面后台服务、备用 `agy`（其他账号额度） | 直接启动桌面版随附的 `language_server`，以独立主目录运行，读取限时 25 秒。备用 `agy usage --json` 限时 30 秒。两者均不经过 shell，详见第 11 节 |
| `ssh`（登录同步） | `spawn` + 参数数组，`--` 结束选项后才是主机；主机名先按白名单校验；远端运行的脚本是固定文本，经标准输入送入（第 14 节） |
| 实例（Antigravity 可执行文件；Windows 上用 PowerShell 列出和关闭进程；macOS 用 `open -n -a`；其他系统用 `ps`） | 参数数组；额外参数只接受白名单里的（第 15 节）；PowerShell 的输入走 `ZEROG_PS_INPUT` |
| 托盘助手（Windows PowerShell、macOS `osascript -l JavaScript`、Linux `yad`） | 脚本内容固定在代码里，不拼进用户数据，显示的文字都从 `tray-state.json` 读；macOS 的 `curl` 经 NSTask 以参数数组启动（不经 shell），macOS 和 Linux 的令牌都经标准输入交给 `curl`（`-K -`），不出现在命令行上（第 16 节） |
| Linux 重启（`/bin/sh` 分离运行） | 脚本内容是固定文本（`LINUX_RELAUNCH_SCRIPT`），写到 ZeroG 状态目录；可执行文件路径和参数作为位置参数传入并始终加引号；向命令行里含该路径的进程发 SIGTERM，60 秒内没退出就放弃，不重启 |
| `codex` / `claude`（外部子代理） | `spawn` + 参数数组，不经 shell（Windows 上读不懂的 `.cmd` 包装脚本例外，见第 17 节）；参数固定，任务经标准输入传入，不出现在命令行和进程列表里；环境去掉 `ELECTRON_*`、`ANTIGRAVITY_*`、`ZEROG_*`、`VSCODE_*`；超时 10 分钟（第 17 节） |
| `ssh`（远程读取、设置推送 / 拉取） | 与登录同步相同：参数数组、主机先校验、远端脚本是固定文本，经标准输入送入（第 19 节） |
| `wsl.exe`（WSL2） | `spawn` + 参数数组：`--list --verbose`、`-d <发行版> -- sh -s`；发行版名只接受字母、数字和 `._-`（最长 64）；远端脚本与 SSH 登录同步是同一段固定文本，经标准输入送入；超时 20 秒（第 19 节） |
| 文件快捷操作（Windows `explorer.exe`、macOS `open`、Linux `xdg-open`） | 参数数组，不经 shell；路径必须是已存在的绝对路径（Windows 上以盘符或 `\\server\` 开头），不含双引号、NUL、换行，最长 4096 字符；Windows 的「在文件夹中显示」是一个参数 `/select,"<路径>"`（按原样传给 Explorer，路径里不会有双引号）（第 21 节） |
| 剪贴板（macOS `pbcopy`、Windows `powershell.exe Set-Clipboard`、Linux `wl-copy` / `xclip` / `xsel`） | 参数数组，PowerShell 命令是固定文本；文字经标准输入传入，最多 200 万字符，超时 5 秒 |
| `git checkout`（窗口里切换分支） | 同 `git` 行的方式；分支名先按 git 的命名规则校验（不能以 `-` 开头、不含空白和控制字符、`..`、`@{` 等），并且必须是已存在的本地分支（`show-ref --verify`）；和在终端里切换一样，会运行仓库自己的 `post-checkout` 钩子 |
| 用 Antigravity 打开拖进窗口的文件夹 | Antigravity 的可执行文件 + 文件夹一个参数（macOS 是 `/usr/bin/open -a <app> -- <文件夹>`），分离启动，不经 shell；环境去掉同上四类变量；文件夹必须是已存在的绝对路径 |
| 只读的系统查询（macOS `scutil --proxy`、`defaults read -g AppleLanguages`；Windows `reg.exe query`） | `execFile` + 参数数组，参数是固定文本；超时 1.5 秒 / 3 秒；只读取系统代理和系统语言 |

`tests/security.test.ts` 静态检查：源码里没有 `execSync`、`child_process.exec`、`shell: true`；每个 `spawn` / `execFile` 的参数都是数组。

## 4. 路径遍历

| 输入 | 约束 |
|---|---|
| 工作区 / 项目路径（`?path=`） | 只接受 Antigravity 会话里报告过的文件夹（白名单比对），从不探测任意路径 |
| 会话 id | 全部用 `isSessionId`（UUID 格式）校验后才用于文件名或接口调用 |
| 账号 id | 12 位十六进制 |
| 导出文件名（窗口内「导出」写到下载目录） | 去掉路径分隔符和 Windows 禁用字符、开头的点和空格；`CON`/`NUL`/`COM1` 等设备名前加 `_`；限长 180（本次审计新增，`cleanName` 有测试） |
| 静态文件 | 规范化后必须在 UI 根目录内 |
| 窗口里的文件操作（在文件夹中显示、用默认程序打开、预览） | 接受任意已存在的绝对路径（来自用户在 Antigravity 窗口里点的文件链接或菜单），**不限于工作区**；路径格式的约束见第 3 节；预览只认 6 种扩展名（第 21 节） |
| 粘贴为文件（v0.6.0） | 只写到该对话第一个工作区下的 `.zerog/pasted/`，并在 `.zerog/` 放一个忽略全部内容的 `.gitignore`；文件名经 `cleanName` 清洗。v0.6.9 起工作区、`.zerog`、`.zerog/pasted` 都先用 `realpath` 解析，必须是工作区里真实的文件夹：克隆来的仓库带的、指向别处的符号链接或目录联接会被拒绝，什么都不写。每个文件（包括 `.gitignore`）都独占创建（先 `lstat`，再 `open(…, 'wx')`），已有的文件或链接（哪怕指向不存在的地方）从不被写穿；重名时加序号。「撤销」只删这次服务运行期间自己写的文件，删的是实际写入的位置 |
| 外部子代理的工作目录 | 任意已存在的路径；不存在时这次运行报错，没填时用主目录；不限于工作区（第 17 节） |
| SSH 主机 / WSL 发行版 | 主机同第 14 节的白名单校验；发行版名见第 3 节 |
| SSH 远程读取的缓存 | `<数据目录>/ssh-remote/<主机名 SHA-256 的前 12 位>.json`，主机名本身不进文件名 |

## 5. 凭据与数据

- 一键切换保存的登录放在系统的凭据存储里：Windows 凭据管理器（`zerog-agy:acct:<短哈希>`、`zerog-agy:backup`）、macOS 登录钥匙串、Linux Secret Service（服务都是 `zerog-agy`）；只有 Linux 上没有密钥环时才是文件（`~/.zerog/vault`，见第 10 节）。ZeroG 服务和日志里只有短哈希和结果码。
- 账号记录只存邮箱的短哈希和打码邮箱。
- 设置、索引等数据文件原子写入（临时文件 + 重命名），权限 0600；同一文件的写入排队，Windows 上文件被占用时短暂重试。
- 诊断包不含对话、提示词、邮箱、凭据，主目录替换为 `~`（有测试）。
- 账号的代理地址（每个账号可选）明文存在账号记录 `accounts.json` 里，切换到该账号时出现在 Antigravity 的启动参数（`--proxy-server=`）和环境变量里，桌面服务和 agy 读取该账号时也用它。代码校验协议（`http`、`https`、`socks5`、`socks5h`）和字符，地址里有用户名或密码直接拒绝（否则会明文写进 `accounts.json` 并出现在启动参数里），和实例的代理一样（见第 15 节）。
- 卸载：移除插件（留备份）、恢复快捷方式（Windows）或删除 ZeroG 的启动器（macOS、Linux）、删除 ZeroG 在各系统上保存的登录、请托盘助手退出并删除它的文件、删除 `~/.zerog/bin` 里的命令行启动器；不碰 Antigravity 的会话、配置、自己的登录（以及 `agy` 的登录）和其他插件。实例和 SSH 同步日志保留（见 [UNINSTALL.md](UNINSTALL.md)）。卸载器**不**处理的 v0.6 产物：0.6.2 及更早已经恢复过的快捷方式上留下的代理参数（第 18 节）、写进 SSH 主机或 WSL 发行版的登录和 `~/.zerog/synced-settings.json`（第 19 节）、工作区里的 `.zerog/pasted/`（第 21 节）。加密设置里密钥用的那把钥匙（见下）即使加上 `--remove-data` 也留在系统凭据库里。
- 设置文件 `<数据目录>/settings.json`（0600）从 v0.6.7 起不再明文存放 AI 服务的 API 密钥和代理密码（第 17、18 节）：它们以 AES-256-GCM 加密后放在文件的 `sealed` 里，原来的位置留空（代理地址保留用户名）。32 字节的钥匙放在系统凭据库里，每个数据目录一把，和浏览器保管已存密码的钥匙一样：Windows 凭据管理器（普通凭据 `zerog-agy:settings-key:<数据目录的哈希>`，只在本机）、macOS 登录钥匙串或 Linux Secret Service（服务 `zerog-agy`，账号 `settings-key-<哈希>`）。钥匙在凭据库那边生成（Windows 上在 PowerShell 里），从不出现在命令行或环境变量里，只在有密钥要读或要存时才去取。旧版本明文保存的密钥在第一次启动时移过去；更新时备份的旧 `settings.json`（`~/.zerog/backups/data-*`）里仍是明文，直到这些备份被删除。
  - 没有凭据库（Linux 上没有 Secret Service）时，密钥照旧明文留在 `settings.json`。凭据库存在但不响应（钥匙环锁着）时，保存新密钥会失败，而不是退回明文；启动时打不开的加密密钥原样留在文件里，凭据库能响应后再取回。钥匙已经没了（凭据被删、数据目录拷到了别的电脑），加密的密钥就再也打不开，需要重新输入（会写日志）。
  - 以同一用户身份运行的程序都能向凭据库要这把钥匙（Windows 凭据管理器不按程序区分），就像它们能读 `settings.json` 一样；凭据库让密钥不落在文件、数据目录的拷贝和备份里，但挡不住这样的程序（第 7 节）。
- 这两项和共享文件夹、设备名、SSH 读取主机列表等属于「本机设置」（`LOCAL_SETTINGS`）：导出设置、导入前的自动备份（`<数据目录>/settings-backups`，最多 10 份）、经共享文件夹或 SSH 同步的设置都不含它们，诊断包也不含。
- 命令行用量（默认开）：只读本机 `~/.gemini/antigravity-cli`、`~/.gemini/agy`、`~/.gemini/antigravity/cli`、`~/.gemini/antigravity/logs`（以及 `ZEROG_CLI_USAGE_DIRS` 列出的目录）里的 `.json` / `.jsonl` / `.log`，跳过文件名含 `oauth`、`token`、`secret`、`credential` 的文件；合计最多 200 个文件、4 层、单个 16 MiB；只取用量数字、模型名、会话 id 和时间，不取提示词或回复，不联网。
- macOS 和 Linux 的一键切换是实验性的：按 Antigravity 存放登录的方式（钥匙串 / 密钥环里服务 `gemini`、账号 `antigravity` 的条目，没有密钥环时 `~/.gemini/jetski-standalone-oauth-token`）实现，只用钥匙串、密钥环和 Antigravity 的替身测试过，还没有在真实的 Antigravity 上验证。
- 多设备汇总（默认关闭）：只写用户选定文件夹下 `ZeroG-usage/<随机设备号>.json` 这一个文件（原子写入），内容见 README；v0.6.0 起用户点「推送设置」时另写 `ZeroG-usage/settings-sync.json`（第 19 节）；设备号是随机生成的，和电脑无关。读其他设备的文件时逐个校验（格式、版本、≤ 64 MB、文件名和设备号一致、数字范围），不合格只跳过并在设置里标出，不影响本机数据；同一会话在本机已有时不重复计入。删除只删本机自己那一个文件，从不碰其他设备的文件。共享文件夹必须是已存在、可写的绝对路径。
- 联网：v0.6.2 的完整清单见第 23 节。v0.5.0 时 ZeroG 自己只有汇率（见下）和应用内更新（见第 8 节）；另有两种由别的程序发起，都只在用户打开或点击时发生：Antigravity 的 CLI `agy` 读取其他账号的额度（第 11 节），用户自己的 `ssh` 连到用户选定的主机（第 14 节）。命令行、MCP 服务和托盘图标只连本机 `127.0.0.1`。汇率：用户点「立即获取」或打开每天自动更新（默认关闭）时，服务端请求 `https://api.frankfurter.dev/v1/latest?base=USD&symbols=<币种代码>`，10 秒超时；回复按结构校验（基准币必须是 USD、日期格式、汇率为正且 ≤ 10⁶），不合格就整次作废、原汇率不动（有测试）。请求里没有用量、账号或设备信息。

- 智能体规则（默认关闭）：只写 ZeroG 插件自己目录下的 `rules/zerog-progress-updates.md`、`rules/zerog-efficient-io.md`（原子写入）。插件目录只在 Antigravity 启动的那个 sidecar 里、且 `~/.gemini/config/plugins/<目录>/plugin.json` 的 name 是 `zerog` 时才认；开发版和独立运行的服务从不写。文件头带 `zerog: <规则>` 标记，只改写或删除带标记的文件；同名的其他文件保持原样并在设置里提示。规则文字固定在代码里，不含任何用户数据，并写明不替代、不跳过 Antigravity 的任何审批。

## 6. 第三方依赖

- `pnpm audit`（2026-12-06）：**No known vulnerabilities found**。
- 发行包里的运行时代码：服务端只打包 `zod`；界面打包 `react`、`react-dom`、`lucide-react`。其余都是开发依赖，不进发行包。
- 发行包附 SHA-256，插件目录附逐文件 SHA-256 清单，安装时逐个核对。
- 更新（v0.6.9 起）：Dependabot 每周提出 npm 更新，次版本和补丁按运行时依赖和开发依赖分两组，主版本逐个提出，都要等过冷却期（补丁 3 天、次版本 7 天、主版本 14 天）；GitHub Actions 的更新等 7 天。所有 action 仍按提交 SHA 固定。

## 7. 已知的剩余风险

- 调试端口没有认证（见第 2 节）。
- 发行包和安装包（`.exe`、`.dmg`、`.deb`、zip 里的 `Install ZeroG.cmd` / `Install ZeroG.command`）都没有平台代码签名（Authenticode / Apple 公证）：第一次打开时 Windows SmartScreen 或 macOS Gatekeeper 会警告，需要用户手动确认（见 [INSTALL.md](INSTALL.md#packages)）。ZeroG 自己的完整性靠 SHA-256 清单和必有的 Ed25519 签名（第 8、9 节）。macOS 的启动器由 `osacompile` 在本机生成，同样没有签名（本机生成的 app 不带隔离属性，Gatekeeper 不会拦）。
- macOS 部分（重启、启动器、安装脚本的运行时回退）按系统标准工具实现并有单元测试，但还没有在 Mac 真机上验证。
- 应用内更新信任的是 GitHub 仓库、它的发布流程和签名私钥。每个构建都带公钥，没有有效签名的发布一律不装：只拿到仓库或发布页写权限、拿不到私钥的人，无法让已安装的副本装上自己的包（只靠 SHA-256 做不到这一点，清单和包来自同一处）。私钥在 GitHub Actions 的加密 Secret 里，所以能推送 `v*` 标签又能改工作流的账号仍能让发布流程替它签名：维护者账号要开两步验证，`main` 和 `v*` 标签要设保护规则。私钥泄露时没有吊销名单，只能按第 9 节轮换。
- Homebrew cask 固定一个稳定版本（v0.6.9 起）：`version` 和 `ZeroG-AGY-Toolkit-v<版本>-universal.zip` 的 SHA-256 都写死，取自该发布的 `SHA256SUMS.txt`，由 `scripts/cask.mjs` 在用 `keys/` 里的公钥验过 Ed25519 签名之后才写入。字节不符 Homebrew 就拒绝安装。cask 可能落后一个版本，之后 ZeroG 会自己更新，更新必须有签名。
- 本机令牌（第 13 节）：以同一用户身份运行、能读 `~/.zerog/endpoint.json` 的程序，可以调用 ZeroG 的每个接口，包括切换账号（会关闭并重启 Antigravity）、SSH 同步和实例启停；v0.6 起还包括运行外部子代理（任意任务文字和工作目录，第 17 节）、向 WSL 写登录、推送和拉取设置（第 19 节）。这些接口要求的 `confirm: true` 只是请求里的一个字段（拉取的应用还要带回预览给出的摘要 `expect`，同样只是请求里的一个字段），挡不住拿到令牌的程序。AI 服务的 API 密钥和代理密码不经任何接口返回（所有带设置的回复都打码），保存的密钥也只发往保存时的协议和地址；但拿到令牌的程序仍能借已启用的服务发请求，也能带 `confirm: true` 运行外部子代理。只有 MCP 服务 `zerog-mcp` 是只读的；左侧栏入口 `zerog_panel` 不是（第 20 节）。和调试端口（第 2 节）一样，这防不住本机以同一用户身份运行的恶意程序。
- 左侧栏入口的 `zerog_api` 工具能调用 ZeroG 的全部接口，它只给页面用、不给智能体用，靠的是 Antigravity 遵守 MCP Apps 的 `visibility: ["app"]` 标记（第 20 节）。宿主不遵守时，智能体也能调用它。
- 带密码的代理经本机中继转发（第 18 节）：中继在 `127.0.0.1` 上不要求认证，本机任何程序（包括其他登录用户的程序）都能借它用这个代理，代理那头看到的是这个用户的账号。中继也没法要求认证：Chromium 的 `--proxy-server` 不带凭据（代理要求认证时 Antigravity 会弹出自己的代理登录框），而放进启动参数的密钥，本机其他程序能从进程列表里读到。中继的端口第一次启动时从 20000–32767 里选定（不在各系统分配给出站连接的端口范围内），记在 ZeroG 的数据文件夹里，以后每次都用它。Antigravity 关着时，本机别的程序可以占用这个端口：之后 Antigravity 启动时经代理的请求就交给了它（HTTPS 的内容仍受 TLS 保护），直到重启 Antigravity；中继改用新端口，把 ZeroG 改过的快捷方式和启动器改到新端口，并在代理设置里提示重启 Antigravity。
- 自定义 CSS 原样注入 Antigravity 窗口（只转义 `</style`）。它不属于本机设置，所以会随导入的设置文件、共享文件夹里的 `settings-sync.json`、SSH 主机上的 `synced-settings.json` 进来（应用前自动备份当前设置）。能写这些位置的人可以借 CSS 改变窗口外观，或用 `url()` 让窗口连到外部地址。只从自己信任的文件夹和主机拉取设置。
- 登录在磁盘上的副本：Linux 没有密钥环时，ZeroG 保存的登录是 `~/.zerog/vault` 里只有本人可读的文件（和 Antigravity 自己的备用文件同等保护）；通过桌面服务或 agy 读取额度时，系统临时目录下的 `zerog-agy-*` 里有一份该账号的登录，读完即删，但 ZeroG 服务恰好在这时被强行结束的话会留下。
- 多开实例的数据目录和工作区（第 15 节）在 Windows 上仍接受网络共享路径。
- 不支持 `security -i` 的旧版 macOS 上，写入钥匙串时登录会短暂出现在 `security` 的命令行上，同一台电脑上的其他进程这时能看到。
- macOS 和 Linux 的切换账号、自动切换只用替身测试过（见第 5 节）。

## 8. 应用内更新（v0.4.0 起）

| 项目 | 做法 | 位置 |
|---|---|---|
| 来源 | 只读 `https://api.github.com/repos/<构建时写入的仓库>/releases`；仓库名在构建时写死，设置里改不了；不用镜像 | `src/update/github.ts` |
| 下载地址 | 只接受 HTTPS 且主机为 `github.com`、`api.github.com`、`objects.githubusercontent.com`、`release-assets.githubusercontent.com`；跳转后再查一次；回环地址只给端到端测试用（`ZEROG_UPDATE_TEST_FEED`，只认 `127.0.0.1` / `localhost`） | `DOWNLOAD_HOSTS`、`download.ts` |
| 频率 | 启动约 90 秒后，再按间隔（默认 1 小时，可选更长）；ETag 缓存；失败指数退避（5 分钟起、最长 6 小时）；遵守 GitHub 限流的重置时间 | `manager.ts` |
| 下载 | 默认先通知、用户点「立即更新」才下载（「下载前先通知」默认开）；关掉这一项后才在后台下载 | `manager.ts` |
| 更新说明的翻译（v0.6.1） | 界面语言不是英语、更新卡片或面板要显示某个版本时，从该发布下载一次 `release.json`（≤ 1 MiB，同样的主机白名单，每个版本每次运行最多一次），只取其中各语言的说明文字；按结构校验、版本号必须相同，v0.6.9 起它的 SHA-256 还必须与该发布的 `SHA256SUMS.txt` 一致（构建带公钥时这份清单必须有签名），不合格就不用。旧版本未经这项检查保存的说明会被丢弃。发布正文和重要标记仍来自 GitHub 接口，没有签名 | `loadHighlights` |
| 请求内容 | 只有 GitHub 公开接口需要的请求头（`User-Agent: ZeroG-AGY-Toolkit-Updater`、`Accept`、`If-None-Match`）；不带账号、设备、用量 | `github.ts` |
| 版本 | SemVer 2.0 比较；只装更新的版本（防降级）；稳定版渠道不收预发布版；包内清单的版本必须等于发布版本 | `semver.ts`、`select.ts`、`package.ts` |
| 完整性 | `SHA256SUMS.txt` 校验压缩包；`SHA256SUMS.txt.sig`（Ed25519）必须用构建里的公钥验证通过，缺失或不符都拒绝（`keys/update-signing.pub` 进入仓库后，每个构建都带公钥，见第 9 节）；v0.6.9 起先核对清单和签名，再下载安装包（签名伪造或清单里没有这个包，就不下载），安装包只读一次，哈希和清单校验用的是同一份字节；包内每个文件再对照 `zerog-manifest.json` 的 SHA-256 | `verify.ts`、`package.ts` |
| 解压 | 自己的严格 ZIP 读取器：拒绝绝对路径、`..`、反斜杠、盘符、符号链接、Windows 设备名（`CON`、`NUL`、`COM1` 等，带扩展名也算）、重复文件名（只差大小写或 Unicode 组合方式也算重复）、加密条目、超大或压缩比异常的条目（压缩炸弹），总量有上限 | `zip.ts`（有测试） |
| 写入 | 新版本写到独立目录 `sidecars/hub/app/<版本>/`，不覆盖正在运行的版本；版本指针 `active.json` 原子写入；更新前完整备份插件目录和数据目录到 `~/.zerog/backups`。v0.6.9 起上一个版本连同回滚要用的副本（它的版本目录、版本目录以外文件的副本、它的数据备份）一直留在磁盘上，直到下一次更新验证通过；更早的会删掉，所以最多保留一个旧版本（新版本试运行期间是两个） | `apply.ts`、`slots.ts` |
| 失败恢复 | 写入后逐文件复核；替换版本文件夹以外的文件时（引导程序最先换），先写日志 `sidecars/hub/app/.journal.json`，更新中途停下的话，下次启动会用备份把旧文件放回（v0.6.9 起）；新版本加载失败当场退回；启动后崩溃给两次机会再退回；自检（面板和接口）失败自动回滚并恢复数据备份；回滚过的版本不再自动安装 | `main.mjs` 引导、`manager.ts` |
| 执行 | 不执行包里的任何脚本；只请 Antigravity 重启 ZeroG 自己的 sidecar（`ManageSidecar` / `SIDECAR_ACTION_RESTART`，带宿主下发的 CSRF 令牌）；从不结束 Antigravity 或智能体 | `src/platform/adapter.ts` |
| 临时文件 | 下载放在 `~/.zerog/updates/<版本>/`，校验失败、安装完成或取消时删除 | `manager.ts` |
| 日志 | 更新日志同样经过脱敏；更新历史只在本机 | `logger.ts`、`history.ts` |

发布侧（`.github/workflows/release.yml`）：只有 `v*` 标签触发。先检查（任何一项不满足立即失败）：标签等于 `package.json` 版本、提交在 `main` 上、`package.json` 里的仓库就是正在发布的仓库、同名发布不存在（已发布的版本从不覆盖）、公钥文件存在。然后三个系统上跑完全部测试；通用 zip 只在 Ubuntu 上构建一次，Windows、macOS、Linux 三个任务在各自系统上把**同一个** zip 包装成 `.exe`、`.dmg`、`.deb`，并从安装包装进一次性配置试一遍；接着 `attest` 任务（v0.6.9 起；不检出代码、不装依赖，只有它有 `id-token: write` 和 `attestations: write`）经 Sigstore 公共实例为两个 zip、`.exe`、`.dmg`、`.deb` 生成 SLSA 构建来源证明，存进 GitHub 的证明库，并逐个用 `gh attestation verify` 核对（任何人都可以这样核对：`gh attestation verify <文件> --repo swttttt/ZeroG-AGY-Toolkit`）；最后的 `publish` 任务要等维护者批准（`release` 环境）才开始，`SHA256SUMS.txt` 列出全部文件并签名，发布后重新下载，用 `sha256sum -c` 核对每个文件，再用 OpenSSL（不是我们自己的代码）按公钥验证签名。普通提交不会产生发布，也就不会通知任何用户。v0.6.9 起通用 zip 可以复现：构建时间取打标签的那次提交的时间（或 `SOURCE_DATE_EPOCH`），zip 里的时间按 UTC 写入，文件顺序固定，所以同一次提交在任何系统上都得到逐字节相同的 zip（`.exe`、`.dmg`、`.deb` 不在此列）。

## 9. 发布签名（Ed25519）

| 项目 | 做法 | 位置 |
|---|---|---|
| 签什么 | `SHA256SUMS.txt` 列出发布里的每个文件（带版本号的 zip、固定文件名的 zip、`.exe`、`.dmg`、`.deb`、`release.json`），`SHA256SUMS.txt.sig` 是它的 Ed25519 签名（Base64）：一个签名覆盖全部文件 | `scripts/release.mjs` |
| 默认签名 | 配置了公钥（`keys/update-signing.pub`）时，没有私钥 `ZEROG_SIGNING_KEY` 就不写校验清单、发布流程失败；私钥必须与公钥配对（用私钥签一条随机测试消息、用公钥验证）；`dist` 里的构建必须带同一个公钥；写完后用更新器自己的代码重新核对清单和签名 | `release.mjs` |
| 演练 | `ZEROG_ALLOW_UNSIGNED=1` 只给本地和 CI 演练：大字警告，`release.json` 写 `"signed": false`，这种文件不得发布（发布工作流不设这个变量）。拉取请求的 CI 不需要任何 Secret；端到端测试每次生成一次性密钥对，真实验证签名，并验证没有签名的发布不能安装、另一把密钥签的发布被拒绝 | `ci.yml`、`e2e-update.mjs` |
| 公钥 | `keys/update-signing.pub`，构建时写进 ZeroG（`ZEROG_UPDATE_PUBKEY` 只给测试构建换用别的公钥）；`release.json` 记录签名公钥的指纹 `signingKey`（SPKI 的 SHA-256） | `scripts/lib.mjs` |
| 私钥保管 | 只有两份：`release` 环境里的加密 Secret `ZEROG_SIGNING_KEY`（PEM），和维护者离线保存的一份（不放在联网电脑或任何仓库里）。这个环境要维护者批准才放行，所以工作流里只有 `publish`（签名）一个任务拿得到私钥，而且要等有人批准了这次发布；仓库级别不再存放这个 Secret；脚本从不打印私钥，出错信息不含密钥内容；`pnpm lint` 拒绝提交任何私钥 | `release.yml`、`scripts/lint.mjs` |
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

## 11. 读取其他账号的额度（定时读取默认关闭）

从 v0.6.14 起，单个、全部和定时读取优先使用桌面版随附的 `language_server`。找不到服务、调用失败、超时或返回内容不可用时，可以使用已安装的官方 CLI（`agy usage --json`，1.5.22 或更新）。账号身份不符、登录失效或需要验证时停止本次读取，保留原读数。

| 项目 | 做法 | 位置 |
|---|---|---|
| 开关 | 账号 → 后台读取与自动切换，默认关闭；间隔 15 分钟到 6 小时；每个账号另有「读取额度」按钮；一次只读一个账号 | `src/server/agy-quota.ts` |
| 查找程序 | 仅在桌面版的资源目录查找服务。备用路径按 `ZEROG_AGY_BIN`、安装器目录、`PATH` 查找，并在需要时检查 `agy --version` | `desktop-quota.ts`、`findAgy` |
| 隔离 | 每次新建一个临时目录（系统临时目录下 `zerog-agy-*`）作为读取程序的主目录，里面只放该账号保存的登录（0600）；`HOME`、`USERPROFILE`、`TMP` / `TEMP` / `TMPDIR`、`GEMINI_HOME` 都指向它；`AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1`（只用这个文件里的登录）、`AGY_CLI_NONINTERACTIVE_HEADLESS=1`、`AGY_CLI_DISABLE_AUTO_UPDATE=true`；去掉 `ELECTRON_*`、`ANTIGRAVITY_*`、`ZEROG_*`、`VSCODE_*`（其中有 Sidecar 令牌）以及 `GEMINI_API_KEY`、`GOOGLE_API_KEY`、`GOOGLE_APPLICATION_CREDENTIALS`、`AGY_ADC_AUTH`、`GOOGLE_GEMINI_BASE_URL`、`CLOUD_CODE_URL`；结束后（成功、失败或超时）先删登录文件，再删整个目录，失败会重试，15 秒后再试一次。v0.6.9 起 agy 30 秒内没结束，就连同它启动的进程一起结束（它自己的进程组，Windows 上是进程树），这次读取立即算失败，不再等它 | `agyEnv` |
| 身份核对 | 独立服务只在报告使用文件登录后才会被查询。ZeroG 用本次生成的随机令牌访问本机回环地址，在 `RetrieveUserQuotaSummary` 前后各调用一次 `GetUserStatus`，两次邮箱摘要都必须对应目标账号。备用 CLI 通过日志核对文件存储和登录邮箱。无法确认就丢弃读数 | `desktop-quota.ts`、`agy-quota.ts` |
| 续期的令牌 | 官方程序续期后的登录写回 ZeroG 保存的副本，只在文件里仍是同一账号时写 | `importRenewed` |
| 网络 | 由官方桌面服务或 agy 发起：以 Antigravity 自己的客户端身份连 Google 读取额度；该账号设了代理时经代理。ZeroG 不持有任何 OAuth 客户端密钥，自己不连 Google | `agyEnv` |
| 显示 | 标明读取时间和来源（桌面版或 agy），失败显示原因 | |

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
| 权限范围 | 令牌和 Sidecar 令牌一样能调用全部 `/api/*`，包括切换账号、SSH 同步和实例启停，v0.6 起还有外部子代理、WSL 和借已启用的 AI 服务发请求（密钥本身读不到，第 7 节）。**以同一用户身份运行、能读这个文件的程序都能这样做**；左侧栏入口 `zerog_panel` 也用这个令牌（第 20 节） | |
| `zerog` | `status`、`quota`、`accounts`、`usage`、`tasks` 只读；`zerog switch <账号>` 不加 `--yes` 只显示会发生什么，加了才切换；有任务运行时不切换，除非再加 `--force` | `src/cli/zerog.ts` |
| `zerog-mcp` | 只有五个工具（`zerog_status`、`zerog_quota`、`zerog_accounts`、`zerog_usage`、`zerog_tasks`），都标为只读，只发 GET 请求；没有切换或任何写操作 | `src/cli/mcp.ts` |
| 启动器 | `~/.zerog/bin` 里的 `zerog`、`zerog-mcp`（Windows 是 `.cmd`，另有 `.mjs`），服务每次启动时改写，指向正在运行的版本，用 ZeroG 自己的运行时启动 | `src/server/cli-shims.ts` |
| MCP 配置 | ZeroG 从不修改 Antigravity 或任何程序的 MCP 配置；设置 → 智能体 → 命令行与 MCP 只显示路径和一段配置供用户复制。v0.6.0 起 ZeroG 插件目录里自带一份 `mcp_config.json`，只声明左侧栏入口这一个服务（第 20 节），随插件安装和卸载 | `cli-shims.ts`、`plugin/mcp_config.json` |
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
| 额外参数 | v0.6.9 起改为白名单：约 40 个参数，每个只接受规定的取值（显示和 GPU、无障碍、语言、扩展、Antigravity 自己的选项、代理），最多 8 个；`--extensions-dir` 必须是本机绝对路径的文件夹，`--proxy-server` 不能带凭据。其他参数，例如 `--renderer-cmd-prefix`、`--gpu-launcher`、`--no-sandbox`、`--ignore-certificate-errors`、`--load-extension`、`--inspect*`、`--remote-debugging-*`、`--enable-features`，都回 400 `arg_not_allowed`。旧版本已保存的被拒参数留在 `instances.json` 里并会标出来，但启动时从不传入（`skippedArgs`）；重新保存该实例就会去掉 | `src/server/instances.ts` |
| 代理 | `HTTPS_PROXY`、`HTTP_PROXY`、`ALL_PROXY`、`NO_PROXY`；地址里有用户名或密码直接拒绝（否则会明文写进 `instances.json`），不能带路径、查询或片段 | `cleanProxyUrl` |
| 启动 / 停止 | 参数数组、分离启动；停止只针对用该实例数据目录运行的 Antigravity 进程：Windows 请主窗口关闭，macOS / Linux 发 SIGTERM（未保存的修改照常提示）；Antigravity 本身（不带 `--user-data-dir` 的默认实例）从不在这里启动或停止 | `instances.ts` |
| 删除 | 删除记录；用户要求时把数据目录改名为 `~/.zerog/instances/.trash-<时间>-<id>`，只移动 `~/.zerog/instances` 里面的目录，别处的从不移动；没有任何东西被直接删除 | `remove` |
| 账号 | 自 Antigravity 2.6 起，Google 登录在系统凭据存储里，所有实例共用同一个账号：实例分开的是项目和设置，不是账号 | |

## 16. 托盘 / 菜单栏图标（默认关闭）

| 项目 | 做法 | 位置 |
|---|---|---|
| 开关 | 设置 → 外观 → 通知 →「托盘 / 菜单栏图标」，默认关闭；只有 Antigravity 启动的 sidecar 会启动它，开发版和独立运行的服务从不启动 | `src/tray/manager.ts`、`main.ts` |
| 助手进程 | Windows：PowerShell 脚本（NotifyIcon）；macOS：`osascript -l JavaScript` 的菜单栏程序；Linux：`yad`（从菜单切换还需要 `curl`）。脚本内容固定在代码里，写到 `~/.zerog/tray/`；作为独立进程运行（Windows 由 `Start-Process` 隐藏启动，其他系统在自己的会话里），不带 Antigravity 和 ZeroG 的环境变量；Antigravity 关闭后继续运行，显示最后的数据 | `src/tray/{manager,win,mac,linux}.ts` |
| 显示的数据 | `~/.zerog/tray-state.json`（0600）：账号标签（用户备注或打码邮箱）、账号短哈希、套餐、额度比例和重置时间、今天的用量和估算费用、Antigravity 的路径和启动参数、界面文字（18 种语言）；没有令牌或登录。文字先去掉控制字符和双向覆盖字符 | `src/tray/state.ts` |
| 其他文件 | `~/.zerog/tray/`：`helper.json`（助手写的进程号和心跳）、`stop`（ZeroG 请它退出）、`quit.json`（用户选了「退出托盘」）、助手脚本（脚本被删除时助手也退出）；Linux 另有 `linux.txt`（ZeroG 排好的菜单文字） | `manager.ts` |
| 网络 | 自己不联网。「切换到」用 `endpoint.json` 里的令牌向 `127.0.0.1` 上的 ZeroG 发请求，只在 ZeroG 运行时可用，否则切换项置灰；令牌不写日志 | `win.ts`、`mac.ts`、`linux.ts` |
| 打开 Antigravity | 启动 Antigravity 自己的可执行文件（macOS 是它的 app），只有用到增强模式时才带 `--remote-debugging-port=0`；参数只接受 `--flag` 形式 | `state.ts` |
| 退出 | 关闭这个设置时 ZeroG 请助手退出；「退出托盘」关掉它，直到再次打开设置或 ZeroG 下次启动 | `manager.ts` |
| 卸载 | 请助手退出，删除 `~/.zerog/tray`、`~/.zerog/tray-state.json` 和 `~/.zerog/bin` 里的启动器；`~/.zerog/backups` 保留 | `src/installer/lib.ts` `removeCompanions` |

## 17. AI 助手、自定义模型服务与外部子代理（v0.6.0，默认关闭）

AI 助手把 Antigravity 窗口里的文字发给用户自己配置的模型服务。默认没有任何服务、四个功能全关，不配置就不会发出任何请求。

| 项目 | 做法 | 位置 |
|---|---|---|
| 服务 | 用户添加，最多 20 个；协议 OpenAI Chat Completions、OpenAI Responses、Anthropic Messages、Gemini `generateContent`；地址留空时用 `api.openai.com`、`api.anthropic.com`、`generativelanguage.googleapis.com`，填写时必须以 `http://` 或 `https://` 开头（`http://` 是给本机或局域网的模型服务用的，密钥会明文传输） | `src/server/ai-client.ts`、`store/settings.ts` |
| 密钥 | 只放在请求头：`Authorization: Bearer`（两种 OpenAI 协议）、`x-api-key`（Anthropic）、`x-goog-api-key`（Gemini），从不放进网址；用系统凭据库里的钥匙加密后存在 `settings.json`（没有凭据库时才是明文，第 5 节），属于本机设置，不进导出、备份、同步和诊断包（第 5 节）；设置页和所有带设置的回复（`GET`/`POST /api/settings`、导入、重置、恢复、共享文件夹和 SSH 拉取）只拿到打码的密钥（前 4 位 + `•••` + 后 4 位，8 位及以下全部打码）；保存服务时收到空值或打码值（`POST /api/settings` 里只认打码值）表示沿用保存的密钥，但只有协议和地址都没变才沿用，否则要求重新输入（400 `key_required`）；`POST /api/settings` 收到的打码值对不上保存的密钥时被拒绝（400 `secret_masked`），打码值从不会当作密钥保存；日志屏蔽见第 1 节 | `maskApiKey`、`secrets.ts`、`ai-routes.ts` |
| 发送的内容 | 思考过程翻译：窗口里每个展开的思考块，等文字定下来才发，也就是这一轮已结束或文字 1 秒没变（≥ 20 字符，最多 12,000 字符；翻译后文字又变长会再发；最多同时 3 个请求；译文按语言和文字的哈希留在窗口里，最多 200 条，同样的文字不会再发；失败的文字 1 分钟后才重试，逐次加倍到 1 小时，任何一次请求失败都会让思考翻译整体暂停 30 秒，逐次加倍到 10 分钟）；标题翻译：侧栏里看起来是另一种文字的会话标题（≤ 300 字符，最多 4 个同时）；Tab 补全：停止输入 550 毫秒后，草稿的最后 1,200 字符和会话标题（草稿 ≥ 8 字符时）；提示词增强：用户点按钮时的整个草稿（≤ 8,000 字符）。前三项打开后**自动**发送，最后一项只在点击时 | `src/native/enhance-runtime.ts`、`AiHelperService` |
| 请求与回复 | 每次一个 POST，超时 8–30 秒；回复只当文字放进窗口（`textContent`），不当 HTML；翻译结果只缓存在内存里（最多 400 条）；错误信息最多带回 200 字符 | `callProvider` |
| 开关在哪里检查 | 窗口和服务端都检查：`/api/ai/translate`（按 `kind` 看思考过程或标题翻译的开关）、`/api/ai/complete`、`/api/ai/enhance-prompt` 在对应开关关闭时返回 409 `feature_off`，不发请求 | `ai-routes.ts` |
| 测试连接 | 设置页对已保存的服务发一句 `Reply with OK only.`，12 秒超时。接口也接受未保存的配置（协议必须是四种之一，地址必须以 `http://` 或 `https://` 开头）：密钥为空或打码时，只有 id 对上已保存的服务、且协议和地址与保存的一致才用保存的密钥；协议或地址变了返回 400 `key_required`，不发请求；id 对不上已保存的服务时不带密钥发送 | `POST /api/ai/test` |
| 外部子代理：触发 | 只在用户在设置 → AI 里点「委派执行」时；Codex 和 Claude Code 先弹出确认对话框（写明运行的程序、程序路径、工作目录和任务），确认后才运行；接口对 Codex 和 Claude Code 要求 `confirm: true`（400 `confirm_required`）。窗口不能启动外部子代理（窗口的这个请求在 v0.6.9 删掉了） | `ui/src/pages/settings-ai.tsx`、`ai-routes.ts` |
| 外部子代理：找程序 | `ZEROG_CODEX_BIN` / `ZEROG_CLAUDE_BIN`，然后 `PATH`，然后常见安装目录（Windows `%APPDATA%\npm`、`%LOCALAPPDATA%\Programs\<名称>`；其他系统 `~/.local/bin`、`~/.npm-global/bin`、`/opt/homebrew/bin`、`/usr/local/bin`）；Windows 上同一目录里先找 `.cmd`、再找 `.exe` | `findBinary` |
| 外部子代理：运行 | `codex exec --skip-git-repo-check -` 或 `claude -p --output-format text`：参数固定，任务经标准输入传入，不出现在命令行上（第 3 节）；工作目录是用户填写的路径（不存在时这次运行报错，不改用别处），没填时是主目录；输出最多 512 KiB，超时 10 分钟，可取消。取消或超时会连同它启动的所有进程一起结束（v0.6.7 起）：Windows 上用 `taskkill /T /F /PID <pid>`（完整路径，参数数组），其他系统上程序在自己的进程组里运行，整组先收到 SIGTERM，5 秒后 SIGKILL。ZeroG 不加、也不去掉这两个程序的任何权限参数：它们能读写哪些文件、能否联网，由它们自己的默认值和用户的配置决定 | `external-agent.ts` |
| 外部子代理：Windows | Node.js 不经 shell 不能启动 `.cmd`（`EINVAL`），所以 ZeroG 读 npm / pnpm / Yarn 生成的 `.cmd` 包装脚本，直接启动它指向的 `node <脚本>`（`node.exe` 先找 `.cmd` 旁边的，再找 `PATH`）或 `.exe`，不经 shell。读不懂的 `.cmd`（或找不到 `node.exe`）才经 `cmd.exe /d /s /v:off /c` 启动：路径加引号，后面只有固定参数，路径含 `%` 或 `"` 时拒绝运行 | `planCliSpawn` |
| 外部子代理：经自定义服务 | 任务发给所选的服务（最多 4,096 个输出 token，60 秒） | |
| 外部子代理：记录 | 最近 50 次只在内存里（任务文字前 400 字符、输出），服务重启即清空；日志只写目标、编号和结果（经服务运行时还有服务名） | `ExternalSubagentManager` |

## 18. 独立全局代理（v0.6.0，默认关闭）

让 Antigravity 经用户指定的代理联网，不需要系统级的 TUN。ZeroG 做的是给 Antigravity 加启动参数；ZeroG 服务自己的请求不走这个代理。

| 项目 | 做法 | 位置 |
|---|---|---|
| 地址 | `http://`、`https://`、`socks5://`、`socks5h://`，必须有主机，不含空白、引号、NUL、换行，≤ 500 字符；属于本机设置（第 5 节） | `store/settings.ts` |
| 无密码的代理 | 以 `--proxy-server=<地址>` 交给 Antigravity：从 ZeroG 重启进入增强模式、Windows 快捷方式、macOS / Linux 启动器，以及界面显示的手动启动命令 | `buildLaunchFlags` |
| 有用户名密码的代理 | 凭据不进启动参数：ZeroG 服务在 `127.0.0.1` 的固定端口（第一次启动时从 20000–32767 里选定，记在数据文件夹的 `proxy-relay.json` 里）上开一个转发代理（HTTP 和 CONNECT），Antigravity 的 `--proxy-server` 指向它，由它带着凭据连上游（HTTP 代理用 `Proxy-Authorization: Basic`，SOCKS5 用 RFC 1929 用户名密码；`https://` 上游用 TLS 并校验证书）；客户端发来的 `Proxy-Authorization` 会被去掉。中继启动失败时不加代理参数，Antigravity 直接联网 | `src/server/proxy-relay.ts` |
| 中继的限制 | 不要求认证（`--proxy-server` 带不了凭据，见第 7 节）；只接受代理客户端发的请求：请求行里是完整网址（`GET http://…`）或 `CONNECT`，只有路径、靠 `Host` 头指定目标的请求（网页直接访问 `http://127.0.0.1:<端口>/` 时发的就是这种，DNS 重绑定后还能读到回复）一律返回 400，网页借不到用户的上游代理；端口被别的程序占用时改用新端口，ZeroG 改过的快捷方式和启动器随之改写，代理设置里提示重启 Antigravity | `ProxyRelay` |
| 打码 | 日志、`GET /api/proxy`、`GET /api/settings` 等所有带设置的回复和界面里写成 `user:•••@host:port`；密码本身只在 `settings.json` 里，用凭据库里的钥匙加密（没有凭据库时是明文，第 5 节）。发回的打码地址必须与保存的一致才沿用保存的密码，否则拒绝（400 `secret_masked`） | `maskProxyUrl`、`secrets.ts` |
| 强制 HTTP/1.1 | 加 `--disable-http2`；ZeroG 自己启动 Antigravity 时（重启、macOS / Linux 启动器）另设 `GODEBUG=http2client=0`。Windows 快捷方式带不了环境变量，只有前者 | `FORCE_HTTP1_FLAG`、`launchEnv` |
| 作用范围 | ZeroG 只加上面的启动参数和 `GODEBUG`，不设 `HTTPS_PROXY` 等环境变量；Antigravity 的语言服务器等子进程是否经这个代理，由 Antigravity 决定。ZeroG 服务自己的请求（更新、汇率、AI 服务）不经这个代理，直接连接（sidecar 的环境里 `NODE_USE_ENV_PROXY=0`） | `proxy.ts`、`plugin/sidecars/hub/sidecar.json` |
| 自动检测 | 用户点击时：读 `HTTPS_PROXY` / `HTTP_PROXY` / `ALL_PROXY`（去掉其中的凭据），macOS 上读系统代理（`scutil --proxy`），并探测 `127.0.0.1` 上 14 个常见代理端口（每个 250 毫秒）；只连本机 | `detectLocalProxies` |
| 测试连接 | 用户点击时：先用 TCP 连代理（3 秒），再经代理连 `https://www.googleapis.com/generate_204`（校验证书，`User-Agent: ZeroG-ProxyCheck`，共 8 秒）；目标固定，接口不接受别的目标；可以测试尚未保存的地址 | `testProxy` |
| Windows 快捷方式 | 清单记下 ZeroG 给每个快捷方式加了哪些参数。「更新直启快捷方式」按钮和自动维护会给已在增强模式的快捷方式补上代理参数；ZeroG 启动时、代理设置改变时和中继换端口时，ZeroG 改过的快捷方式（以及 macOS、Linux 的启动器）改成当前的参数，没有增强模式的不会被加上。恢复和卸载只去掉 ZeroG 加的参数，用户自己的保留；0.6.2 及更早已经恢复过的快捷方式上留下的代理参数要手动删 | `ShortcutManager`、`LaunchFlagsUpkeep` |

## 19. SSH 远程读取、多设备设置同步与 WSL2（v0.6.0）

在第 14 节的 SSH 登录同步之外，v0.6.0 加了从 SSH 主机读取会话和用量、在设备之间同步设置，以及给本机 WSL2 发行版写登录。

| 项目 | 做法 | 位置 |
|---|---|---|
| 读取哪些主机 | 只读用户加进「SSH 用量主机」列表的主机（最多 20 个，按第 14 节的规则校验；属于本机设置）；只在用户点「拉取」或「全部拉取」时连接，不定时 | `src/server/ssh-remote.ts`、`ssh-routes.ts` |
| 连接 | 与第 14 节相同的 `ssh` 参数和环境；固定的 `sh` + `python3` 脚本经标准输入送入；超时 35 秒，输出最多 1 MiB | `REMOTE_INSPECT_SCRIPT` |
| 远端做什么 | 只读：从远端 `~/.gemini/antigravity/daemon/` 里最新的 4 个文件取语言服务器的端口和 CSRF 令牌，向远端 `127.0.0.1` 上的语言服务器请求会话列表和每次调用的用量（HTTPS 时不校验证书：那是语言服务器的本机证书，连接不离开远端主机）；CSRF 令牌只在远端使用，不传回。语言服务器没在运行时，只列出 `brain/` 下的会话目录和 `annotations/` 里的标题，没有用量。远端不写任何东西；没有 `python3` 时只回报这一点 | `REMOTE_INSPECT_SCRIPT` |
| 传回的内容 | 一行 `ZEROG-REMOTE {json}`：最多 80 个会话（id、标题前 200 字符、工作区文件夹名、状态、步数、修改时间）和每次调用的模型、token 数、上下文用量；没有对话内容、提示词或登录 | |
| 本机缓存 | `<数据目录>/ssh-remote/<主机名哈希>.json`（第 4 节），原子写入。每个主机行都有删除按钮，只在缓存里的主机也有；确认后把主机移出列表并删除这个文件（`POST /api/ssh/remote/remove`）。远端不受影响 | `ssh-routes.ts` |
| 设置同步：共享文件夹 | 用户点「推送设置」时，把导出的设置写成 `ZeroG-usage/settings-sync.json`。点「拉取设置」时先读这个文件，在与导入设置文件相同的对话框里列出会改的设置和跳过的项，确认后才应用。应用前自动备份当前设置，可撤销。预览会返回文件的 SHA-256 摘要，应用时必须带回（`expect`）：文件在预览后变了就拒绝（409 `settings_changed`），界面重新显示新的列表 | `usage-share.ts`、`routes.ts`、`settingsPullReply` |
| 设置同步：SSH | 推送：先弹出确认框，说明会替换远端的 `~/.zerog/synced-settings.json`、本机设置不写入。确认后，导出的设置以 base64 放在固定脚本的变量里经标准输入送入，远端写 `~/.zerog/synced-settings.json`（目录 0700、文件 0600，先写临时文件再改名）。拉取：读回这个文件，和共享文件夹一样先列出变化，确认后带摘要应用，应用前自动备份。接口要求推送带 `confirm: true`，拉取的应用带 `apply: true` 和预览给出的 `expect` | `REMOTE_SETTINGS_SCRIPT`、`settingsPullReply` |
| 导入时的校验 | 不论来自文件、共享文件夹还是 SSH，都按设置的结构逐项校验，不合格的项跳过；本机设置（含 AI 密钥、代理）一律不导出也不导入。能导入的项里有自定义 CSS（第 7 节） | `planImport` |
| WSL2：发现 | 仅 Windows：设置 → 共享页开着时，每 60 秒运行一次 `wsl.exe --list --verbose` | `src/platform/wsl.ts` |
| WSL2：写登录 / 恢复 / 停止 | 用户点按钮并在确认框里确认后，运行 `wsl.exe -d <发行版> -- sh -s`。脚本与 SSH 登录同步（第 14 节）是同一段固定文本，登录以 base64 经标准输入送入，不出现在任何命令行上；写入规则相同（`umask 077`、0600、`.zerog-bak`）；超时 20 秒；默认写当前登录的账号。接口要求 `confirm: true`；三个按钮都先弹出确认框。「停止服务」按钮（原名「重启服务」）只停止 WSL 里本人的 Antigravity 服务（SIGTERM），不会再启动它；下一个连接的窗口会启动新的服务。这与第 14 节的「停止远程服务」相同，接口路径仍是 `/api/wsl/restart-server` | `wsl-routes.ts` |
| WSL2：环境 | `wsl.exe` 继承 ZeroG 服务的环境；哪些变量进入 Linux 由 Windows 的 `WSLENV` 决定 | `runWslRaw` |
| 在 WSL 里运行时 | ZeroG 本身运行在 WSL 里时，只读 `/etc/resolv.conf`（找 Windows 主机的地址）和 `DISPLAY` / `WAYLAND_DISPLAY` | `inspectWsl` |
| 网络 | SSH 由 `ssh` 发起，只连用户选定的主机；共享文件夹和 WSL 不联网（共享文件夹若由网盘同步，那是网盘程序的事） | |

## 20. 左侧栏入口 `zerog_panel`（MCP App，v0.6.0）

插件自带一个 MCP 服务，在 Antigravity 的左侧栏放一个 ZeroG 入口，打开后显示与面板相同的界面。

| 项目 | 做法 | 位置 |
|---|---|---|
| 启动 | 插件的 `mcp_config.json` 让 Antigravity 用命令 `node` 运行 `sidecars/hub/mcp-app.mjs`（用的是 Antigravity 启动 MCP 服务时找到的那个 `node`，通常在 `PATH` 上）；它按 `active.json`（只读）找到正在使用的版本的 `bin/zerog-mcp-app.mjs` | `plugin/mcp_config.json`、`src/loader/mcp-app.ts` |
| 工具 | `open_zerog`：模型可见，标为只读，只返回「已打开」和页面路由，带 Antigravity 的全局入口声明。`zerog_api`：标为只给页面用（`_meta.ui.visibility: ["app"]`）；模型看不到它，前提是 Antigravity 遵守这个标记 | `src/cli/mcp-app.ts` |
| 页面 | 资源 `ui://zerog/panel.html`（`text/html;profile=mcp-app`），由 Antigravity 在它自己的沙箱里显示；内容是 ZeroG 的界面（脚本和样式内联），不加载远程资源 | `buildAppHtml` |
| 接口桥 | 页面经 `zerog_api` 请求 ZeroG：路径必须以 `/api/` 开头（或是 `locales/<语言>.json`），拒绝 `..`、反斜杠、NUL、换行和超过 2048 字符的路径；方法只有 GET / POST / PUT / PATCH / DELETE；请求体 ≤ 512 KiB；超时 20 秒。每次从 `~/.zerog/endpoint.json` 读令牌，以 `Authorization: Bearer` 发到 `127.0.0.1`；页面只拿到状态码、类型和回复内容，令牌从不进入页面 | `normalizeBridgePath`、`forwardApi` |
| 权限 | 与本机令牌相同：能调用全部 `/api/*`，包括写操作；`GET /api/settings` 返回的 API 密钥和代理密码是打码的（第 7 节）。这一点和只读的 `zerog-mcp`（第 13 节）不同 | |
| 消息 | 页面与 Antigravity 之间用 `postMessage`：只接收所在宿主框架（`window.parent`）发来的消息；宿主回复 `ui/initialize` 后固定它的来源，之后其他来源的消息一律忽略。发出时目标来源是宿主的 http(s) 来源（由 `location.ancestorOrigins`、`document.referrer` 或宿主的回复得知），只有宿主来源不透明（沙箱的 `null` 或自定义协议）时才用 `*`，收件方仍只有宿主框架 | 桥脚本（`bridgeScript`） |
| ZeroG 没运行时 | 返回 503，页面提示；这个 MCP 进程自己不开端口、不联网 | |

## 21. 窗口里的文件操作、离线预览和其他窗口功能（v0.6.0，需要增强模式）

这些功能在 Antigravity 窗口里运行（第 2 节），请求经只绑定在 ZeroG 隔离环境里的通道交给 ZeroG 服务处理，Antigravity 页面自己的脚本调用不到。v0.6.9 起桥接只答复组件自己会发的请求（`src/native/enhance/wire.ts` 里的 `WINDOW_REQUESTS`），其他请求在到达服务之前就以「unknown request」拒绝；粘贴和拖放只处理用户自己的操作（`isTrusted`），页面脚本造出来的交给 Antigravity。

| 项目 | 做法 | 位置 |
|---|---|---|
| 在文件夹中显示 | Windows `explorer.exe /select,"<路径>"`、macOS `open -R`，Linux 用 `xdg-open` 打开所在文件夹；只显示，不运行文件。网络共享和设备路径会被拒绝（见「网络和设备路径」） | `src/server/reveal.ts` |
| 用默认程序打开 | Windows `explorer.exe <路径>`、macOS `open`、Linux `xdg-open`，与在文件管理器里双击相同，但打开就会运行的文件除外：v0.6.9 起程序、脚本、安装包和快捷方式改为在文件夹中显示，窗口会提示。检查文件自己的名字，以及经链接指向的目标：Windows 上是程序、脚本、安装包、快捷方式类型和 `PATHEXT` 里的类型（忽略结尾的点和空格）；macOS 上是 `.app` 等包、`.command` / `.tool`、`.pkg`、位置文件和 Unix 可执行文件；Linux 上是 `.desktop`、AppImage、软件包、脚本和任何带可执行位的文件 | `openOrReveal` |
| 路径 | 上面两项都只接受已存在的绝对路径（第 3、4 节），不限于工作区 | `revealablePath` |
| 复制 | 先用窗口自己的剪贴板接口，不行才交给系统工具（第 3 节） | `copyToClipboard` |
| 离线预览 | `.csv`、`.tsv`、`.xlsx`、`.docx`、`.html`、`.htm`，文件 ≤ 16 MiB；在 ZeroG 服务里解析，不联网、不调用其他程序。表格最多 10 个工作表、每表 500 行 × 60 列，`.docx` 最多 400 个段落或表格，每个表格最多 500 行 × 60 列，都以纯文字（`textContent`）显示。`.xlsx` / `.docx` 用 ZeroG 自己的 ZIP 读取器，按实际解压出的字节计量，不信任条目自称的大小：每个条目最多 16 MiB，整个文件最多 64 MiB，超出就报错。v0.6.9 起只解压预览要读的条目（`.docx` 是 `word/document.xml`；`.xlsx` 是共享字符串、工作簿、它的关系文件和最多 10 个工作表；图片和嵌入文件从不解压），在 zlib 的线程池里解压，同时进行的读取先预留各自在 64 MiB 里的份额。HTML 最多 2 MiB，放进 `sandbox=""` 的 iframe（`srcdoc`）：不运行脚本、不提交表单、不开新窗口、拿不到 Antigravity 的页面。`srcdoc` 开头（doctype 之后）加了 ZeroG 的 CSP：`default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; font-src data:; media-src data: blob:; base-uri 'none'; form-action 'none'`，并关闭 DNS 预取，所以远程和本地资源都不加载 | `src/core/file-preview.ts`、`enhance-runtime.ts` |
| 预览接口 | 也可以经 `GET /api/preview?path=` 调用（需要令牌），同样只认这 6 种扩展名 | `routes.ts` |
| 网络和设备路径 | 预览只打开本机磁盘上的绝对路径：网络共享（`\\host\share\x.csv`、`//host/share/x.csv`、`\\?\UNC\…`）和 Windows 设备路径（`\\.\…`、`\\?\…`）在读取之前就被拒绝，因为在 Windows 上只要打开一次，系统就会连接那台主机并递上用户的登录凭据（NTLM 哈希）。v0.6.9 起「在文件夹中显示」和「用默认程序打开」也拒绝这类路径，Windows 上只接受不带备用数据流的盘符路径（盘符之后不能再有 `:`） | `src/platform/local-path.ts`、`previewLocalFile`、`reveal.ts` |
| 粘贴为文件（默认关闭） | 写入位置见第 4 节；文字最多 500 万字符，文件约 5 MB（base64 最多 700 万字符） | `native-services.ts`, `src/server/native/files.ts` |
| 切换 git 分支 | 只在该对话的工作区里，只列本地分支；调用方式见第 3 节 | `switchGitBranch` |
| 打开拖进来的文件夹 | 只在用户把文件夹拖进窗口时；启动方式见第 3 节 | `openProject` |

## 22. Antigravity 更新后的检查与扩展收录目录（v0.6.0）

Antigravity 的每次更新都可能改变 ZeroG 读取的数据。ZeroG 发现新的 Antigravity 版本时自己做一次只读检查。

| 项目 | 做法 | 位置 |
|---|---|---|
| 时机 | 服务启动 20 秒后，之后每 10 分钟看一次 Antigravity 的版本；每个没检查过的版本检查一次，失败的 1 小时后再试；也可以在设置里手动运行 | `src/server/host-check.ts`、`POST /api/compat/check` |
| 检查什么 | 只读：语言服务器的只读接口和登录状态能否解析；`brain` 目录是否存在，最近 10 个对话里第一个有记录文件的，其记录的前 256 KiB 能否解析；`~/.gemini/config/plugins` 是否存在；能否认出当前登录的是哪个账号（在本机比对，不发送任何东西）；Windows 上登录旁边的范围文件是否存在 | `runHostCheck` |
| 结果 | 写入数据目录里的兼容记录，每条细节 ≤ 240 字符，显示在设置里和诊断信息中；不联网、不上报 | `CompatLog` |
| 对切换账号的影响 | Antigravity 版本既不在已验证列表里、本机检查也没通过时，手动切换账号要用户再确认一次（每个版本记一次）；自动切换（第 12 节）在这种版本上不切换 | `account-switch.ts` |
| 维护者的记录工具 | `pnpm compat:scan --save` 只在维护者自己的电脑上运行，把 Antigravity 的回复存为测试样本：只保留 ZeroG 读取的字段，邮箱、头像、标题、摘要、工作区名、查询文字等替换为 `redacted` | `src/host/record.ts` |
| 扩展收录目录 | `GET /api/extensions/registry`（需要令牌）依次读 `<数据目录>/extensions-registry.json` 和插件自带的 `plugins/registry.json`，按结构校验，第一个合格的生效；都不合格时只返回约定、列表为空。只读本机文件，不联网，不下载也不运行任何扩展 | `routes.ts`、`src/shared/extensions.ts` |
| 与其他扩展共存 | 增强运行时跳过 `[data-zg-ext-root]` 和另外几个已知插件根节点里的变化，翻译运行时不翻译它们（见 [EXTENSIONS.md](EXTENSIONS.md)） | `src/native/enhance.ts` |

## 23. 联网一览（v0.6.2）

ZeroG 没有遥测或统计上报。下表是 v0.6.2 会产生的全部网络连接（包括由 ZeroG 启动的其他程序发起的）。

| 连接 | 什么时候（默认） | 连到哪里 |
|---|---|---|
| 检查更新 | 启动约 90 秒后，之后每小时（默认开，可关） | `api.github.com` |
| 下载更新 | 用户点「立即更新」；关掉「下载前先通知」后在后台下载（默认不） | `github.com`，跳转到 `objects.githubusercontent.com` / `release-assets.githubusercontent.com` |
| 更新说明的翻译 | 非英语界面显示某个新版本的说明时，自动，每个版本每次运行一次（只在检查更新开着时） | 同上 |
| 汇率 | 用户点「立即获取」，或打开每天自动更新（默认关） | `api.frankfurter.dev` |
| AI 服务 | 配置了服务后：思考翻译、标题翻译、Tab 补全打开后自动发送；提示词增强、测试连接、经服务运行子代理在点击时（默认没有服务、全关） | 用户填写的地址；留空时 `api.openai.com`、`api.anthropic.com`、`generativelanguage.googleapis.com` |
| 外部子代理 `codex` / `claude` | 用户点「委派执行」并确认时 | 由这些程序自己决定 |
| 读取其他账号额度 | 用户点击，或打开后台读取（默认关） | 由桌面服务或 agy 连 Google（第 11 节） |
| `ssh` | 用户点击：登录同步、远程读取、设置推送和拉取 | 用户选定的主机 |
| 代理测试 | 用户点「测试」 | 用户填写的代理，经它到 `www.googleapis.com:443` |
| 代理中继 | 全局代理开着且带用户名密码时（默认关） | 用户的上游代理，转发 Antigravity 交给中继的请求 |
| 代理检测 | 用户点「检测」 | 只连本机 `127.0.0.1` 的 14 个端口 |
| 本机回环 | 一直 | `127.0.0.1`：Antigravity 的语言服务器、调试端口（增强模式）、ZeroG 自己的服务（命令行、MCP、托盘、左侧栏入口） |
| Antigravity 窗口加载的远程资源 | 自定义 CSS 里有 `url()` / `@import` 时（第 7 节）；预览的 HTML 不加载（第 21 节） | CSS 里写的地址，由 Antigravity 窗口发起 |

不联网的：共享文件夹（只读写本地文件夹）、WSL2、Antigravity 更新后的检查、扩展收录目录、诊断包、命令行用量、离线预览的解析。ZeroG 服务自己的请求不经全局代理（第 18 节）。
