# Pi Cable

> 缆线 —— 一端是你，一端是 Pi，中间这段是给信号走的路。

**Pi Cable 是 [Pi coding agent](https://github.com/earendil-works/pi) 的桌面客户端。**
把终端里的 Pi 搬进一个窗口：对话流在中间，会话与项目在左边，上下文与花费在底部。

仓库与目录名沿用 `pi-agent-gui`，应用名是 **Pi Cable**。

![对话与工具调用](docs/screenshots/chat.png)

*流式对话、可折叠的思考过程、工具卡片（参数 / 差异 / 输出）。`edit` 卡片直接展开 Pi 给出的 unified diff；
左栏底部状态卡常驻吞吐、缓存命中率与上下文占用。*

---

## 这个项目想解决什么

Pi 本身是给终端写的：能力齐全，但很多「需要看和比」的事在终端里很难做 ——
翻历史会话、看这次改动到底改了哪些行、确认上下文还剩多少、把一条指令插到正在跑的那轮里。

Pi Cable 只做这三件事，其余都交给 Pi：

| 目标 | 具体表现 |
|---|---|
| **看得见** | 流式输出、思考过程、每个工具调用的参数与输出、`edit` 的真实差异、上下文压缩的全过程、请求失败后的自动重试（第几次 / 还有几秒 / 原因） |
| **管得住** | 会话按项目分组、**多个会话/项目同时运行**、随时压缩上下文、生成中插入引导或排队跟进 |
| **追得回** | 历史会话随时切回、token 与费用明细、缓存命中率、System Prompt 现在到底长什么样 |

**它不是**：一个新的 agent 实现、对 Pi 的 fork、Web 版或移动端。

**它怎么和 Pi 打交道**：启动一个 `pi --mode rpc` 子进程，通过 stdin / stdout 上的 JSONL 帧通信
（一条命令或一条事件就是一个 JSON，按换行分隔）。Pi Cable 只发协议命令、收协议事件 ——
**不 import Pi 的 SDK，也不在应用进程里内嵌 agent**（不用 `createAgentSession()` 那套在自己进程里跑一个 Pi，
更不是 fork 一份 Pi 改）。

这么做的好处是行为完全一致：同一份配置、凭据、扩展、技能、会话目录，终端里 `pi` 和窗口里看到的是同一个世界；
Pi 升级时也不必跟着它的内部 API 改一遍。

## 功能

**对话**

- 流式渲染，Markdown + GFM，代码块高亮与一键复制，思考过程可折叠。
- **工具调用透明**：`bash` / `read` / `edit` / `write` 的命令、输出、耗时都在卡片里；`edit` 的改动直接渲染 Pi 算好的 unified diff（行号、增删统计），`write` 展示写入内容。
- **生成中追加**：运行中可发**引导**（本轮工具调用后立刻插入）或**跟进**（本轮结束后投递）。Enter 发送当前选择的语义，**Cmd/Ctrl+Enter 自动发送相反语义**（macOS 显示 Cmd，其它系统显示 Ctrl）；输入框下方提示随模式与系统变化，排队内容分组显示，按 **Alt+Up** 可把全部排队消息按 TUI 规则召回输入框编辑（引导在前、跟进在后，与当前草稿用空行分隔）。
- **输入框补全**：`/` 列出可执行的斜杠命令（扩展 / 提示模板 / 技能）与几个本机动作；`@` 引用 workspace 文件，发送时按 Pi 的 `<file name>` 格式展开内容。
- **扩展 UI**：`ask_user_question` 这类「要信息」的提问在输入框上方展开抽屉（多题可前后翻页、↑↓ 选择、Enter 确认）；`confirm` 告警保持居中模态且误点外部不会消失。
- **用户消息快速导航**：对话区右侧悬浮（≥2 条用户消息时出现）；能按当前对话区高度完整放下时是一列纵向指示块（当前项拉长、逐条可点，悬停显示提问预览），放不下时（如提问很多或把窗口 / 终端 / 抽屉压矮后）自动切换为窄纵向胶囊（上下箭头；当前第几个与总数上下排列、中间细分隔线，点击打开目录）；点击立即跳转到对应提问，滚动时激活项跟随当前提问，长回答中段也停在本轮提问；窄窗下不遮气泡与滚动条。

**内嵌终端**

- 用 **xterm.js + node-pty** 在主区底部内嵌一个真正的交互式终端：输入框下方独立的「终端」按钮开关；顶行 `⌨` 仍直接打开系统终端，面板头可重启、关闭或在系统终端中打开。
- 本机在活动 workspace 启动登录 shell（`$SHELL -l`）；远程工作区复用 `~/.ssh/config` / 自定义主机的 `ssh -t` 参数与 askpass 凭据。
- 主题（浅 / 深 ANSI 配色）与代码字号跟随应用设置；缩放窗口自动 `fit` 列数 / 行数；输出合帧 + 高水位 ack 流控。

![内嵌终端（深色主题）](docs/screenshots/embedded-terminal.png)

*内嵌终端面板：输入框下方页脚右侧「终端」按钮开关（顶行 `⌨` 仍直接打开系统终端）；本地 zsh 登录 shell 运行在当前 workspace，
面板头显示 shell、路径与退出状态，支持重启 / 在系统终端打开 / 关闭；页脚提示随生成模式与系统（macOS Cmd / 其它 Ctrl）切换。
真实远程主机与 Windows / Linux 打包仍待人工验收。*

**上下文与成本**

- 左栏底部**状态卡**一眼看到：连接态（彩色图标）、tok/s、缓存命中率、上下文占用（圆环 + 占比）。
  完整 token / 费用明细点击上下文占用打开浮层。
- 手动**压缩上下文**：确认后执行（可填自定义摘要指令），压缩过程与摘要都出现在消息流里 ——
  切走再切回、重启应用后摘要仍在；**压缩前的历史原文也完整保留**，不会被摘要替换掉。
- 未连接前不画假零值：无缓存活动显示 `—`，空会话显示 `—/窗口大小`。

**会话与项目**

- 启动显示**欢迎页**：继续上次会话 / 近期工作区（本机 + 远程混排，最多 4 个）/ 新建工作区；
  每次启动不自动载入会话，也不会在 `/` 或 home 目录偷偷建会话。
- 历史会话按 **机器 → workspace → 会话** 分组，当前 workspace 默认展开（可点击收起）、支持新建 / 切换 / 重命名。
- **多会话并行**：有任务的会话各占一个 `pi` 子进程，可以同时让几个项目各跑各的；
  侧边栏用圆点标出**真的有任务在跑**的会话，点一下切过去就能看到它跑到哪儿了。
  空闲会话切走后会立刻回收子进程（会话内容已落盘，再打开就恢复），不会攒一堆空进程。
- 「新建工作区」对话框可选本机或已导入的远程主机；本机可打开系统目录选择器或手输路径，
  远程手输远端路径，成功后切过去并开新会话。
- **SSH 远程**：`~/.ssh/config` 别名（搜索导入）与**应用内自定义主机**
  （主机地址 / 端口 / 用户名 / 登录密码 / 私钥证书 / 密钥口令 / ProxyJump / 主机键策略），
  支持新增、编辑、删除与**测试连接**。密码与口令用 Electron `safeStorage` 加密存到
  `userData/ssh-credentials.json`，不写 `config.json` 或 `~/.ssh/config`。
  远程会话可列出并打开历史会话、在远端打开内嵌或系统终端、导出会话。
  远端支持 Linux / macOS 与 Windows OpenSSH 服务器（PowerShell 脚本适配、cmd 中文错误自动转码）。

**Pi 自身的配置（只读 + 运行时开关）**

- 设置页共九类：外观（主题 / 语言 / 字号）、后端（pi 路径 / 会话目录 / 工作目录 / 终端）、
  SSH、模型（默认模型 / 思考等级 / 附加系统指令）、交互、工具、技能、MCP、关于（版本信息 / 项目主页 / 复制诊断信息）。
- 工具页只放 Pi 的**运行时四开关**（引导与跟进投递模式、自动压缩、自动重试）；
  开关通过 RPC 由 Pi 自己写进它的 `settings.json`。
- 技能页与 MCP 页只做**只读清单** + 约定允许的 CLI 动作（`pi install/remove`、`pi mcp login/logout`）。
  应用**不写** Pi 的 `settings.json` / `models.json` / `mcp.json`；Provider / 工具集/技能开关/MCP 增删改的界面
  已按 §0 红线永久移除。
- 中英双语，切换立即生效（含主进程的错误提示）。

**桌面体验**

- 无边框窗口 + 自绘顶区：左栏顶部居中品牌行（32px 图标 + 20px 名称）、主区 44px 顶行（收起侧栏 / 打开文件夹 / 打开终端 /
  System Prompt / 设置 / 主题 / 语言 / 窗口按钮）；输入框右上方显示当前 Git 分支；支持拖拽与双击最大化。
- `{}` 查看**生效的** System Prompt（按段展示、可复制）；附加系统指令仅追加到 `addendum` 段。
- 焦点输入框内支持 `!command` 直接执行（生成中也可用，不打断当前回合，输出流式显示在消息流卡片里），以及 `@` 文件引用与 `/` 命令补全（应用动作统一用英文斜杠命令名，中文界面下也方便键盘操作）。

## 截图

> 截图取自纯虚构的演示环境（路径在 `/tmp` 下、会话与内容均为示例数据），不含任何真实项目信息。

**扩展 UI：`pi --mode rpc` 的 9 种 `ctx.ui` 调用都有对应的界面**

![扩展提问抽屉、文本块与通知](docs/screenshots/extension-ui.png)

*`select` 走贴着输入框的抽屉（可翻页、`↑↓` 选择、`Enter` 确认）；`setWidget` 的文本块分列输入框上下；
`notify` 是右上角提示；`setStatus` 落在左栏底部状态卡；侧边栏圆点标出正在跑的那个会话。*

![扩展的确认框](docs/screenshots/confirm.png)

*`confirm` 是**必须明确表态**的模态：点遮罩不会关闭，回车默认落在「取消」一侧。*

**设置页**

![设置：关于页（版本信息 / 项目主页 / 复制诊断）](docs/screenshots/settings.png)

*九类设置：外观 / 后端 / SSH / 模型 / 交互 / 工具 / 技能 / MCP / 关于。SSH 页管理 ~/.ssh/config 导入主机与自定义主机（含密码 / 私钥证书 / 密钥口令 / ProxyJump / 主机键策略 / 测试连接）；工具页只有 Pi 的运行时四开关
（由 Pi 自己写进 `settings.json`），不写 Pi 配置文件；关于页只读展示应用 / 运行环境 / Pi 版本、项目主页与复制诊断信息。*

## 快速开始

需要 **Node.js ≥ 20**，并且 `pi` 在 `PATH` 上（或在设置页 / `PI_GUI_PI_PATH` 指定路径）。
内嵌终端依赖 `node-pty`（`npm install` 会安装；macOS / Windows 使用 N-API prebuild，Linux 需本机 node-gyp 工具链）。

```bash
pi --version          # 先确认 Pi 可用
npm install
npm start             # 开发模式（Vite dev server + React HMR）
npm run dev           # 同 npm start（别名）
```

其他命令：

```bash
npm run package          # 打包到 out/Pi Cable-<platform>-<arch>/
npm run make             # 在打包基础上产出 zip 与 macOS dmg（out/make）
npm run typecheck        # 类型检查
npm test                 # 单元测试（纯函数）
npm run icons            # 改了 resources/icon.svg 之后重新生成图标
npm run clean            # 清理 out/ 与 .vite/（构建产物与缓存，可随时重建）
```

### 自动打包（GitHub Actions）

推送 `release/*` 分支（如 `release/0.2.0`）会自动运行 `.github/workflows/release-package.yml`，在 GitHub Actions
的 Artifacts 中下载各平台产物：

- **macOS**：`Pi Cable-<版本>-arm64.dmg` 与 zip
- **Windows**：Squirrel 安装器 `PiCableSetup.exe`、zip，以及 **MSIX**（`out/make/msix/**`，附测试签名公钥 `.cer`）
- **Linux**：`.deb`、`.rpm` 与 zip

所有产物同时自动发布到 GitHub Releases 页面（标签 `v<package.json version>`，发布说明取 `docs/release-<version>.md`，不存在时使用自动生成说明）；重复推送同一 `release/*` 分支会更新同一 Release 的产物。

MSIX 默认使用 CI 自签证书；配置仓库 secrets `WINDOWS_CERT_PFX_BASE64` / `WINDOWS_CERT_PASSWORD` 后改用正式证书
（可用 `vars.MSIX_IDENTITY_NAME` 覆盖 Identity Name）。详见 `AGENTS.md` §11.2。

常见问题：

| 现象 | 处理 |
|---|---|
| 启动报 `chrome-sandbox` 未配置（Linux） | 按提示修权限，或临时用 `npm run start:no-sandbox` |
| Linux 下启动即白屏 / 崩溃且日志有 GPU 错误 | `npx electron-forge start -- --ozone-platform=x11` |
| 界面提示「找不到可用的 Pi」 | 安装 Pi，或到「设置 › 后端」填可执行文件路径 |
| 改了主进程代码没生效 | Forge 只重建不重启：在交互界面按 `r`，或重跑 `npm start` |

## 数据与配置放在哪

Pi Cable 不发明自己的存储，除应用设置外全部沿用 Pi 的：

| 内容 | 路径 |
|---|---|
| 应用设置 | `~/.config/Pi Cable/config.json`（原子写入） |
| 附加系统指令 | `~/.config/Pi Cable/system-prompt-append.md` |
| SSH 凭据（自定义主机密码 / 密钥口令） | `~/.config/Pi Cable/ssh-credentials.json`（safeStorage 加密，0600） |
| Pi 自身配置（应用只读，运行时开关经 RPC 由 Pi 写入） | `~/.pi/agent/settings.json` |
| 会话文件 | `~/.pi/agent/sessions/<编码后的 cwd>/<时间戳>_<uuid>.jsonl`（由 Pi 自己管理；可用 `--session-dir` / 设置覆盖） |

环境变量 `PI_GUI_PI_PATH` / `PI_GUI_SESSION_DIR` 可覆盖可执行文件与会话目录。

## 这个项目是怎么做出来的

Pi Cable **本身就是用 Pi 开发的**：从需求、设计到实现、测试，全部由 Pi 的 agent 在终端里完成，
没有使用其他 AI 编程工具。

| 项 | 值 |
|---|---|
| 开发工具 | [Pi coding agent](https://github.com/earendil-works/pi) `@earendil-works/pi-coding-agent` **v1.7.0** |
| Provider | `opencode-go` |
| 模型 | `deepseek-v4.1-flash`（界面显示 *DeepSeek V4.1 Flash*） |
| 思考等级 | `high` |
| 工作方式 | 用 Pi 自己的 `read` / `bash` / `edit` / `write` 改这个仓库；每轮改动都跑 `typecheck`、单元测试与 dev + 打包产物双通道验证 |

有意思的地方在于这是 **dogfooding**：开发 Pi 图形界面的每一轮，都在同一个图形界面缺失的环境里完成 ——
所以列表里很多功能（生成中引导、扩展 UI 抽屉、压缩过程可视化）是先在自己身上感到别扭才去做的。

## 文档

| 文件 | 内容 |
|---|---|
| [AGENTS.md](./AGENTS.md) | 需求与实现规范，**唯一权威来源**（改需求必须先改它） |
| [PROGRESS.md](./PROGRESS.md) | 进度：里程碑、逐条验收记录、已知问题与踩坑记录 |
| [TODO.md](./TODO.md) | 待办：按 P0–P4 优先级排列的下一步 |

## 许可

MIT
