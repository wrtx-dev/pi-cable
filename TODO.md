# 待办事项

> 按优先级排列的待办清单。与 `PROGRESS.md` 的分工：
> `PROGRESS.md` 记录「已经做到什么、怎么验证的」，本文件记录「接下来要做什么」。
> 完成一项就把它移到 `PROGRESS.md` 的验收记录里，并从这里删除。
>
> 最后更新：2026-12-23（M107：登记会话 tab 栏与侧栏定位联动的真实多机视觉/交互验收；M106 侧栏活动面板按 M107 方案改用 tab 栏；M105：Windows 本地运行已实测）

## P0 — 人工验收未覆盖（代码已实现，自动化无法替代）

### 对话与通用界面

| 项 | 说明 | 验证方式 |
|---|---|---|
| 两个会话同时生成（M56 遗留） | 进程层并发、ensure 去重已有冒烟；**模型真实流式**的事件隔离未实测（需真实模型/凭据） | 两个会话各发一条 prompt：两边内容不互串、侧栏两个圆点同时亮、关掉一个另一个继续 |
| 真实会话完整界面（M62） | 假 pi/截图已验证布局；缺一次真实会话完整对话核对（工具卡 / diff / 状态卡数值）与深色两列对比度 | 起真实会话发一条带 `edit` 的 prompt；深色逐项核对 |
| 打包产物与 dmg 安装 | `npm run package` 产物已多次启动验证；**dmg 本身**（卷图标、拖入 Applications、首次右键打开、窗口页与 dev 一致）未逐项人工过 | 双击 `out/make/dmg/arm64/Pi Cable-0.1.0-arm64.dmg` → 拖进 Applications → 启动核对欢迎页/侧栏/设置 |
| 导出保存对话框 | 原生 `dialog.showSaveDialog` 无法自动化；写文件分支已有单测 | 界面点「导出会话」：`.html` 与 `.jsonl` 各导出一次并打开确认 |
| 目录选择对话框 | 原生 `dialog.showOpenDialog` 在 Wayland 下是否可用未确认 | 在 Wayland 与 X11 各点一次「选择项目文件夹」 |
| 窗口管理器图标 | 任务栏 / Alt-Tab 图标与 WM Class | 在 GNOME / KDE / Hyprland 各看一眼 |
| 打开文件夹 | 代码路径已有；未真正拉起过系统文件管理器 | 点一次标题栏「在文件管理器中打开」，确认弹出当前 workspace |
| 扩展 UI 队列提示 | 两个 `extension_ui_request` 排队时副标题应显示「还有 N 个请求排队」 | 测试扩展一次性发起两个 `ctx.ui.select`（第二个不回答），核对副标题 |
| 扩展 UI 超时自动收起 | 带 `timeout` 的请求到点应自动关闭并补发取消 | 观察是否在 `timeout + 250ms` 后消失且不留错误 |
| 扩展 UI 重载补回 | dev HMR/窗口刷新后仍在等待的对话框应恢复 | 打开对话框后触发 renderer 热更新，观察是否复现 |
| 扩展 UI 非法载荷 | 缺 `id` / 未知 `method` / 空选项应被丢弃且不崩 | 用测试扩展发畸形 `extension_ui_request` |
| 渲染异常兜底 | `ErrorBoundary` 无真实抛错证据 | 临时让组件 `throw`，确认显示错误页而非白屏 |
| 渲染层写 `lastWorkspace` 被拒 | 主进程 `config:set` 会剥离，无端到端证据 | DevTools 调 `window.configApi.set({ backend: { lastWorkspace: "/tmp" } })`，应被忽略且 `config.json` 不变 |
| 输入框历史 / 开关视觉 / 工具输出滚动 / 工作指示观感 | 代码与单测存在，视觉与手感需人工 | 按 AGENTS §7.1 / §7.2.1 / §7.6 / §7.9 手测：↑↓ 历史、浅/深色开关、持续输出贴底、工作指示文案与光泽 |
| 自定义会话目录端到端 | `SessionIndex.list()` 已修根目录 `.jsonl` 扫描，缺一轮真实对话验证 | `PI_GUI_SESSION_DIR=/tmp/x` 跑一轮对话，侧栏应出现会话、状态栏显示 `/tmp/x` |
| 多机会话 tab 与侧栏定位真实远程主机（M107） | 双本地运行时 / 打包产物可验证 tab 切换、关闭与侧栏定位；纯函数覆盖多主机 tab 同步与运行中计数，但多台真实远程主机同时 busy 的主机徽标、机器分区徽标、tab 切换后跨主机侧栏展开/滚动未实测 | 同时连两台远程主机各跑一个会话 + 本机一个会话：打开多个 tab，确认主机徽标/运行状态点、点击 tab 时机器分区与 workspace 自动展开并滚动到活动 session、折叠侧栏后展开自动定位、关闭 busy tab 确认与相邻切换、无多余进程 |
| 超大会话（压缩过 / 数十 MB）重开性能（M99） | 合成 30MB raw 基准通过（parse 45ms、载荷 1.9MB）；真实远程 80MB 级压缩会话的耗时 / 内存峰值未实测，raw `get_entries` 无体积上限 | 用大压缩会话重开一次，记录解析 / 渲染耗时与内存峰值；必要时在 §7.9 性能表补体积诊断 |

### 内嵌终端（M89，已合入 develop）

| 项 | 说明 | 验证方式 |
|---|---|---|
| 真实远程主机内嵌终端 | 仅单测验证 `ssh -t` 参数与假 PTY；真实主机的远端 shell、askpass 密码 / 私钥口令 / ProxyJump 未验证 | 在远程会话点输入框下方页脚「终端」按钮：应显示远端 workspace 提示符，可交互执行命令；密码/口令主机走 askpass 不卡住；关闭后 ssh 退出且无残留 |
| Linux 打包运行 | Windows x64 的打包产物、ConPTY 内嵌终端、本地 Pi RPC prompt、系统终端与退出清理已在本机实测（PROGRESS M105）；Linux 的 node-pty 编译与打包未实跑 | Linux 上 `npm run package` 后打开内嵌终端，验证可执行命令、调整窗口尺寸、退出应用无孤儿进程 |
| dmg / 安装后体验 | 打包目录的 `.app` 已验证；dmg 与首次安装的 node-pty 原生模块加载未单独验证 | 重建 dmg → 安装 → 打开终端执行 `pwd` / `ls`，切换深浅主题与最小窗口 880×600 |
| 内嵌终端人工手感 / 无障碍 | 固定 240px 高度、无多标签/搜索；选中复制、粘贴、`Ctrl+C`、输入法、reduced-motion 关闭光标闪烁需人工过 | 在 zsh 中测试复制粘贴、快捷键、中文输入；系统开启减弱动态效果后光标不闪烁；浅/深色 ANSI 色可读 |

### SSH / 远程

| 项 | 说明 | 验证方式 |
|---|---|---|
| 真实远程会话端到端 | 假 ssh/pi 已覆盖 UI；真机完整走一轮（开历史会话 → prompt → 工具卡 / diff / 状态卡） | `thinkpad` 等真机操作 + 截图 |
| Windows 远端真实模型对话（M103） | 已用真机 Windows 10 OpenSSH 验证连接测试 / probe / `sshSessions` / `ensure` 启动 Pi RPC / 文件列表 / workspace / `@` 批量 / 导出复制 / 交互 PowerShell；真实模型流式 prompt 与工具卡未实跑 | 在 Windows 远程会话发一条 prompt，确认流式输出、工具卡、会话写回与侧栏预览 |
| dmg 版 SSH 连通性 | macOS 本地网络权限 / 重签后的 TCC 授权 | 安装新 dmg → 首次连接允许「本地网络」→ 导入主机能列会话；失败时重启应用重授权 |
| 远程终端真实窗口（M66） | 自动化只到 `open -a`/假 kitty 的 argv 与脚本；真实 GUI 终端未点开（Windows 上走 `wt`，M105 未实点远程窗口） | 远程会话点 `⌨`：macOS Terminal/已配置 `.app`、Windows Terminal（`wt`）打开新窗口并停在远端 workspace；Linux 已知终端同理 |
| Windows 本机自定义 SSH 密码 / 口令（M105） | askpass 辅助脚本是 POSIX `ssh-askpass.sh`；Windows 上 `chmod` 不映射权限位，Win32-OpenSSH/Git ssh 是否执行 `.sh` 与支持 `SSH_ASKPASS_REQUIRE=force` 未实测（证书 / ssh-agent 路径不受影响） | 「设置 › SSH › 添加自定义主机」分别用密码与带口令私钥在 Windows 本机各连一次并点「测试连接」；若不可用，改为 Windows 兼容的 askpass 或明确提示限制 |
| 自定义 SSH 主机真实连接（M68/M69） | 假 ssh 验证了选项 / askpass 环境 / 密码与口令加密落盘 / ProxyJump / 主机键策略 / 测试连接；真实密码认证、加密私钥口令与跳板机未对真机验证 | 「设置 › SSH › 添加自定义主机」分别用密码、私钥（含口令）与跳板机各连一次并点「测试连接」：应显示会话、可开会话与终端；重启后凭据仍可解密连接；删除后不可用 |
| `accept-new` 写 `known_hosts` | 自定义主机首次连接由 ssh 自己写 `known_hosts`（不改 `~/.ssh/config`） | 首次连接新主机成功；之后修改 known_hosts 键应报主机键不匹配 |
| 远端列表/轮询/重命名/导出/reload | M63 自动化与假 ssh 已过，但真实主机上的 30s 轮询、重命名刷新、`.jsonl` 导出、`/reload` 需人工过一遍 | 按 PROGRESS M63 验收表逐项操作 |
| 远程 Git 分支显示（M82） | 远程分支经只读 ssh 探测（`git symbolic-ref` / `rev-parse`），仅单测解析输出，未在真实远程仓库上验证胶囊刷新 | 在带 git 仓库的远程 workspace 打开会话，确认输入框右上方显示远端分支名、切分支后聚焦刷新 |
| 启动连接提示 / 机器分区视觉 | 假 ssh 验证逻辑，视觉需人工 | 启动见「正在连接…→ 已连接 N 个会话」；机器分区与文件夹/会话一眼可区分（浅/深色） |

### Skills / MCP / 外部联网

| 项 | 说明 | 验证方式 |
|---|---|---|
| `pi install` / `pi remove` 真实联网 | 调用的是允许的 Pi CLI（§0.2 第 5 条），会真正拉包并改 Pi 的 `packages`；仅在假数据/错误路径验证过 | 在专用机器/测试 npm 包上安装卸载一次并核对 `settings.json` 由 Pi 写入 |
| OAuth 完整登录 | `pi mcp login` 需真实 OAuth server + 浏览器回调；目前验证了错误/取消路径 | 真实 server 走完一次登录并 `probe` 成功 |
| 登录/登出并发与外部副作用 | cancel/超时/禁用已有代码；真实浏览器流程需确认无孤儿进程 | 登录中取消、超时各一次，检查 `ps` 无残留子进程 |

## P1 — 待实现功能与代码缺陷

- 远程 Git 分支即时刷新：agent 在远程 workspace 通过不含 `git`/`gh` 的命令（脚本 / 别名 / 间接命令）切分支时，
  `tool_execution_end` 不会立即探测（避免每条 bash 一次 ssh），要等回合结束生效或窗口聚焦；
  可评估脚本识别扩展或远程短间隔合并探测（`AGENTS.md` §7.1 已知限制、M90）。

## P2 — 性能 / 技术债

（当前无；M70 已完成，见 `PROGRESS.md`）

## P3 — 多语言与无障碍

| 项 | 说明 |
|---|---|
| 英文母语者终审 | M71 已做键覆盖 / 占位符 / CJK / 拼写自动扫描与明显措辞修正；仍需母语者过一遍长句（设置页 / SSH 对话框 / 错误文案） |
| 更多语言 | 字典是 `Record<MessageKey, string>`，新增语言需补一份完整映射（目前完整中英） |

## P4 — 上游依赖 / 外部跟踪

| 项 | 说明 |
|---|---|
| Electron Forge `hotRestart` | Forge 8 dev 主进程重建不自动重启（上游限制，见 PROGRESS 平台限制）；上游修复后可简化开发流程 |
| Pi `tool_call` 修改后最终参数 | 若 Pi 未来提供最终参数事件，工具卡应改以它为准（现在可能与实际执行不一致） |
| Pi RPC 能力缺口 | `/tree` 分支切换缺命令；`/login`、`/share`、`/bug` 无 RPC；`/import` 禁止写 Pi 会话目录（§0）；等待 Pi 提供协议能力或保持不做 |
| 打包签名环境 | 无 Apple 开发者证书；dmg 仅 ad-hoc 重签，未公证；需有证书环境才能验证 Gatekeeper/通知/自动更新 |
| Windows 进程树清理 | 无 Job Object 时，父包装进程先退出后的孙进程无法由 `taskkill /T` 定位（M79 已知限制）；后续如引入原生 Job Object（`KILL_ON_JOB_CLOSE`）或上游能力再补 |

## P5 — 分发与打包

| 项 | 说明 |
|---|---|
| macOS 签名 / 公证 | 当前未签名未公证，首次需右键打开；若要分发需开发者证书 + notarize |
| 自动更新 | 依赖发布渠道 |
| 其他平台安装包 | GitHub Actions `release/*` 分支自动打包并发布到 GitHub Releases 已配置并验证（0.2.0：macOS dmg/zip、Windows Squirrel Setup/MSIX/zip、Linux deb/rpm/zip）；Windows Store 提交/签名与 Linux AppImage/桌面集成仍未完成 |
| 发行渠道 | GitHub Release 自动发布已完成；应用商店上架 / 正式代码签名未做 |

## P6 — 功能扩展（AGENTS.md §12，非本轮 MVP）

| 项 | 说明 |
|---|---|
| 文件树 / 项目目录选择器 / 多 workspace | chat-first 不做 IDE 式文件树；当前仅多会话并行，多 workspace 并行不做 |
| 会话树分支导航 | `/tree` 只读 + 从消息分叉已实现；协议没有移动 leaf/切分支命令 |
| 图片输入、语音输入 | 协议有 `images` 字段但界面不做；`read` 工具图片预览已有 |
| 扩展清单 / 事件日志 UI | 目前只有扩展 UI 请求与通知；只读增强未做（任何写 Pi 配置的管理功能永久不做） |
| 命令面板参数级补全 | 目前只补全命令名，不补全 `/model` 后的模型名、`/skill:` 后参数等 |
| 快捷键自定义、多窗口 | 未做（多窗口为明确非目标） |
| 远程 SSH 进阶 | ProxyJump/跳板机、独立密钥口令、主机键策略选项、单主机测试连接已在 M69 交付（真实主机验收见 P0） |

## 已决定不做（避免反复讨论）

- 多窗口 / 多 workspace 并行（同时只持有一个 workspace）
- 会话文件内容的手工编辑（一律走 Pi 的 RPC 命令）
- 自建 diff 算法（一律消费 Pi 计算的 patch）
- System Prompt 整体替换（实测会删掉 `tools`/`rules` 段）
- 界面直接写 Pi 配置文件：Provider 管理、工具集、技能开关、MCP 增删改、`/import`（§0 红线；Provider 页永久不恢复）
- 自建 agent / fork Pi / 在应用进程内嵌 Pi SDK（§4）
