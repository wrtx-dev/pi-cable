# Pi Cable — 项目需求与实现规范

> 本文件是项目的唯一权威需求来源。任何 agent（含未来会话）在修改本项目前必须先通读本文件，并在偏离本文件时先更新它。
>
> **产品名：Pi Cable**（缆线 —— 一端是你，一端是 Pi，中间这段是给信号走的路）。
> 仓库与目录名沿用 `pi-agent-gui`，应用名、窗口标题、`productName` 一律用 `Pi Cable`。
>
> **红线（先读）**：**§0 不侵入 Pi** —— 不修改 Pi 的代码、配置文件与配置目录；
> 只允许命令行参数、RPC 命令，以及 §0.2 列明的两项授权例外。与其它章节冲突时以 §0 为准。
>
> 三处流程性要求容易被忽略，开工前请务必确认：
> **§14 进度追踪**（先读 `PROGRESS.md`，动手前把条目标为「进行中」）、
> **§15 提交规范**（提交信息一律中文，含验证方式）、
> **§16 自测要求**（dev 与生产构建两条通道都要验证，结果写回 `PROGRESS.md`）。
>
> ### 纪律：需求变更必须与代码同提交回写本文件（强制）
>
> 任何**新增 / 删除 / 变更**需求的改动 —— 包括看起来只是「调一下」的布局调整、
> 控件挪位置、状态卡增减指标、交互键位变化 —— 都必须在**同一个提交**里
> 更新本文件对应章节（通常是 §7 UI/UX、§8 状态管理、§5 目录结构）。
>
> - 判据：**如果改完之后本文件有一句描述与实现不符，就是没做完。**
> - 顺序：先确认需求写在本文件里，再改代码；不允许「代码先行、文档后补」地长期漂移。
> - 例外只有一类：纯粹的重构与缺陷修复，不改变任何可观察行为（此时在提交正文里说明「无需求变更」）。
> - 代码与本文件冲突时**以本文件为准**：要么改回代码，要么先更新本文件再按新规范实现。

## 0. 红线：不侵入 Pi coding agent（强制）

> **本节优先级最高。与其它任何章节冲突时，以本节为准；代码与本节冲突时，要么改回代码，
> 要么先改本节（见 §0.5）。**

Pi Cable 只是 `pi` 的**前端**。`pi` 本身（代码、配置文件、配置目录）是**只读的外部依赖**，
应用不得修改它。需要改变 Pi 的行为时，只能使用 Pi 自己提供的接口：**命令行参数**与 **RPC 命令**。

### 0.1 禁止（红线）

1. **不改 Pi 的代码**：不 fork、不 patch，不修改 `node_modules` 里的 Pi 包，不向 Pi 的安装目录
   （`~/.pi/agent/install/**`、全局 npm 包目录、`~/.pi/agent/bin/**`）写任何文件。
2. **不写 / 不删 / 不改 Pi 的配置文件**：`<agentDir>/settings.json`、`models.json`、`mcp.json`、
   `trust.json`、`auth.json`、`models-store.json` 及同类文件**一律只读**。
   （写方是 Pi 的两种情形见 §0.2 第 5、6 条：`pi install/remove`、`pi mcp login/logout` 与
   四个 RPC setter —— 应用不碰文件，但 Pi 会因此写它自己的配置。）
3. **不在 Pi 的配置目录里创建或修改任何文件**：`agentDir` 默认为 `~/.pi/agent`
   （Pi 自己可用 `PI_CODING_AGENT_DIR` 换目录）——包括「顺手」写下的备份、临时文件、符号链接。
4. **不借其它工具直接改 Pi 配置**：不调用 `pi config …` 这类「代用户改设置」的子命令。
   > 与 §0.2 的两项**授权例外**区分（2026-12-02 裁定）：
   > `pi install` / `pi remove` / `pi mcp login|logout`、以及会让 Pi 自己写 `settings.json` 的
   > RPC setter **是允许的** —— 写方是 Pi，动作由用户显式触发或是 Pi 的公开运行时能力。

### 0.2 允许（不属于侵入）

1. **任何 `pi` 命令行参数**：`--mode rpc`、`-e <ext>`、`--append-system-prompt <file>`、
   `--session-dir <dir>`、`--tools …` 等。**通过命令行参数附加/注入的内容不算改动 Pi**。
   - 唯一例外：参数指定的**写入目标**本身落在 Pi 的配置目录里。代码层面
     `checkWritableTarget(Real)()` 只给 `--session-dir` 豁免 Pi 自己的 `<agentDir>/sessions`
     （不配置时 Pi 本来就写那里）；**workspace 与导出目标不享受该豁免**（§0.1 第 3 条）。
   - 相对 `--session-dir` 在**应用启动时**按当时的 workspace 绝对化（`session-dir.ts`），
     之后所有子进程都拿到同一个绝对路径 —— 否则守卫、列表与 Pi 三者的解析基准会不一致。
     因此**会话目录的改动需要重启应用**（不是重启 Pi），界面会明确提示。
   - 守卫比对的是「本应用的 agent 目录」与「Pi 真实目录（`PI_CODING_AGENT_DIR`）」
     两个根，并用 realpath 处理符号链接（含 macOS `/tmp -> /private/tmp`）。
   - 只读定位依次取 `PI_GUI_AGENT_DIR`（仅影响本应用）→ `PI_CODING_AGENT_DIR`（Pi 真实目录）
     → `~/.pi/agent`；未设 `PI_GUI_AGENT_DIR` 时界面读的就是 Pi 真正在用的那份配置。
2. **RPC 命令**：`prompt` / `steer` / `follow_up` / `abort` / `get_*` / `set_model` /
   `set_thinking_level` / `compact` / `bash` / `fork` / `clone` / `switch_session` /
   `set_session_name` 等。Pi 因此写**会话文件**属于它的正常运行行为，不算应用改配置。
3. **只读访问 Pi**：扫描会话列表、读 `pi --version`、读 Pi 的配置文件**用于展示**
   （例如「当前生效的工具名」「Pi 侧的默认模型」）、读 Pi 的日志。
4. **应用自己的持久化**：一律写在 Electron `userData`（`config.json`、
   `system-prompt-append.md` 等），不落到 Pi 的目录里。
5. **`pi` 的包与凭据子命令**（2026-12-02 裁定允许）：`pi install` / `pi remove` /
   `pi mcp login` / `pi mcp logout`。它们由用户显式点击触发，写入方是 **Pi 自己**
   （`packages` / 凭据存储），应用不碰这些文件。
6. **会由 Pi 自己持久化的 RPC setter**（2026-12-02 裁定允许）：`set_steering_mode` /
   `set_follow_up_mode` / `set_auto_compaction` / `set_auto_retry`。落盘方是 Pi，
   属于它的公开运行时能力；应用不写 `settings.json`。
   - 但应用**仍不得**直接写这些同名键（那会与 Pi 互相覆盖，且违反 §0.1）。

### 0.3 灰区裁定（2026-12-02，已定）

| 行为 | 裁定 | 落地要求 |
|---|---|---|
| RPC setter 让 Pi 自己写 `settings.json`（`steeringMode` / `followUpMode` / `compaction.enabled` / `retry.enabled`） | **允许**（§0.2 第 6 条） | 应用不写同名键；文案统一为「由 Pi 写进它自己的 settings.json」 |
| `pi install` / `pi remove` / `pi mcp login` / `pi mcp logout` | **允许**（§0.2 第 5 条） | 只在用户显式点击时执行；不自动、不批量、不随页面加载触发 |
| `/import` 把用户选中的 `.jsonl` **复制进** Pi 的会话目录 | **禁止** | 已移除（2026-12-02，见 `PROGRESS.md` M58）；不实现导入，需要时用 `pi --session <path>` 或 Pi 自己的 `/import` |

### 0.4 已知违规

截至 2026-12-02，**没有未处理的违规**：写 `settings.json` / `models.json` / `mcp.json`
的功能与 `/import` 均已移除（见 `PROGRESS.md` M58）。
`src/main/redline.test.ts` 是**源码级启发式守卫**：扫描 `src/main`（并检查 `shared` / `preload`
不碰 fs / child_process），拦截写调用、`pi` 子命令白名单、`node:child_process` 白名单、
fs 具名 import 别名等。它挡的是疏忽与顺手加写入口，**不是**完备的沙箱 ——
别名拼接、动态构造等刻意规避仍可能漏过，需要在代码评审里把关。

新增功能若需要越线，按 §0.5 的流程处理：先在 `TODO.md` 记一条，再改本节。
> 历史记录（已移除）：`settings.json` 镜像、`models.json` Provider、Skills 开关、
> MCP 增删改、`/import`。证据与当时的风险分析见 `docs/pi-embedded-changes.md`。

### 0.5 冲突处理流程

1. 发现实现落在 §0.1 → **先停下**，在 `TODO.md` P0 记一条（含违规位置与建议方案）。
2. 需要新增能力时，优先找「不改 Pi」的实现路径：CLI 参数 → RPC 命令 → 应用自己的存储。
3. 三条路都不通时，**先把理由写进本文件**（含为何必须越线、有无退路），再动代码。
4. 不允许「代码先越线、文档后补」，也不允许把越线包装成「只是读一下再写回」。

## 1. 项目概述

用 **Electron + React** 为 **Pi coding agent**（`@earendil-works/pi-coding-agent`，CLI 名为 `pi`）构建一个桌面 GUI。

- 产品名 **Pi Cable**：缆线。一端接人、一端接 Pi，中间这段负责把意图稳定地送过去；
  图标以「端口网格 + 左下角插头 + 走成 π 形的粗缆线」为意象（见 §17）。
- 定位：`pi` 的图形化前端，形态对标 **Claude Desktop / Codex 桌面端**的聊天体验，交互细节参考 **opencode 桌面端**的工具调用透明性与改动审查。
- 不是：一个新的 agent 实现、Web 版、移动端、或对 `pi` 内核的 fork。`pi` 保持不变，GUI 只做前端。

## 2. 目标与非目标

### 2.1 目标（MVP，本轮必须交付）

1. **流式对话 + 渲染**：实时流式输出、Markdown 渲染、代码高亮、思考（thinking）过程可折叠展示。
2. **工具调用透明**：实时展示 `bash` / `read` / `edit` / `write` 等工具调用的参数与输出，可折叠。
3. **文件差异审查**：对 `edit` / `write` 类改动给出 diff 视图。
4. **会话管理**：列出 / 新建 / 切换 / 恢复历史会话，支持重命名。

### 2.2 附带能力（实现成本低，一并交付）

- 左栏底部状态卡显示连接态、吞吐（tok/s）、缓存命中率与上下文占用；生成 / 压缩状态由输入框上方的工作指示展示（§7.9）。
- **模型与思考等级选择在输入框内**（不占状态卡），模型名旁固定带提供商徽标。
- 模型切换（`set_model` + `get_available_models`）。
- 主题：**极简风格，深浅色可切换**（默认跟随系统，可手动覆盖，持久化到配置文件）。
- **无边框窗口 + 自绘顶区**：左栏品牌行（图标 + 名称）与主区 44px 顶行（收起侧栏 / 文件夹 / 终端 / System Prompt / 设置 / 窗口控制）；支持拖拽区、双击最大化；Windows/Linux 无菜单栏，macOS 保留最小应用菜单。
- **整页覆盖式设置页**：外观 / 后端 / SSH / 模型 / 交互 / 工具 / 技能 / MCP / 关于九类，
  持久化到主进程配置文件；主题与语言入口在主区顶行（§7.5）与设置页「外观」；
  「关于」只读展示应用 / 运行环境 / Pi 版本、项目主页与复制诊断信息（§7.6）。
  - 其中「工具」页只是 Pi 的**运行时开关**（RPC，无需重启）；「技能 / MCP」页只做**只读清单 +
    允许的 CLI 动作**（`pi install/remove`、`pi mcp login/logout`）。按 §0 红线，
    应用**不写** Pi 的 `settings.json` / `models.json` / `mcp.json`。
- **多会话并行**：每个会话一个 pi 子进程，可同时运行多个 workspace / 会话，
  侧边栏用圆点标出运行中的会话，点一下切过去（§7.12）。
- **会话列表按 Workspace 分组**：机器分区 → 工作目录 → 会话；组按最近活动时间倒序，当前 workspace 默认展开（也可点击收起）。
- **内嵌终端（§7.15）**：主区底部用 `@xterm/xterm` + `node-pty`
  内嵌一个交互式终端面板，输入框下方独立「终端」按钮开关；本机在当前 workspace 启动登录 shell，
  远程复用 `ssh -t`（§7.15）；顶行 `⌨` 仍是打开系统终端，面板头部也保留系统终端入口。
- **快捷操作**：在当前 workspace 打开终端 / 文件管理器、查看生效的 System Prompt。
- **附加系统指令（仅追加）**：用户可在设置页写一段附加指令，通过 `--append-system-prompt` 注入 `addendum` 段，不动 Pi 原生 prompt。
- **运行状态信息**：workspace 绝对路径、token 吞吐（tok/s）、上下文窗口占用、累计 token 与费用统计。

### 2.3 非目标（本轮不做，见 §12）

- 文件树 / 文件浏览器（chat-first 布局，不引入 IDE 式工作台）。
- 会话树可视化与**分支导航**（`/tree` 只读视图见 §7.13；RPC 没有移动 leaf 的能力）。
- 多窗口：仍不开第二个窗口；同一窗口内的多会话并行由顶部会话 tab 栏 + 侧边栏树承载（§7.16），不引入浏览器式独立窗口。
- 图片输入、语音、扩展商店（本轮不做；「安装扩展」若只调用允许的 `pi install` 不违反 §0，但属产品范围）。
- **在界面里直接写 Pi 配置的功能**（Provider 页 / 工具集 / 技能开关 / MCP 增删改，已按 §0 移除，不再实现）。
- **发行级分发**（代码签名 / 公证 / 自动更新 / 商店上架）——本轮以 `npm start` 可运行、
  `npm run package` 出可执行产物、`npm run make` 出 zip **与 macOS dmg** 自测包为准（§11.1），
  不做签名、公证与分发渠道。

## 3. 技术栈

| 层 | 选型 | 说明 |
|---|---|---|
| 桌面壳 | Electron | 主进程 Node.js |
| 构建 | Electron Forge + Vite | `@electron-forge/plugin-vite` 分别编译 main / preload / renderer；dev 下 renderer 走 HMR、preload 重建后自动重载渲染层，**main 改动需手动重启**（见 §11） |
| 语言 | TypeScript（全栈） | 严格模式 |
| UI | React 18 | 函数组件 + hooks |
| Markdown | react-markdown + remark-gfm | 消息渲染 |
| 代码高亮 | rehype-highlight（highlight.js） | 代码块 |
| Diff | 不使用第三方 diff 库 | 直接消费 Pi `edit` 工具给出的 unified `patch`（§7.4） |
| 内嵌终端 | `@xterm/xterm` + `@xterm/addon-fit` + `node-pty` | 前端 xterm.js 渲染，主进程 PTY；`node-pty` 原生模块在 Vite 主进程构建中 external，打包随 app 复制（§7.15、§11） |
| 样式 | Tailwind CSS + shadcn/ui | shadcn/ui 组件（button/input/textarea/dialog/dropdown-menu/collapsible/switch/slider/select 等）+ CSS 变量做深浅色主题 |
| 状态 | React hooks（无 Redux） | `usePiAgent` 管会话与流式，`useSettings` 管应用配置 |
| 配置 | 主进程 JSON 文件 | `userData/config.json`，原子写入 + 字段校验（§9.2） |
| 图标 | SVG 源 + Electron 栅格化 | `resources/icon.svg` → `npm run icons`；不用 ImageMagick（其 SVG 渲染器不支持渐变） |
| 安装包 | Forge makers | `@electron-forge/maker-zip`（三平台自测）+ `@electron-forge/maker-dmg`（macOS 安装包，未签名，见 §11.1） |
| 测试 | Vitest 2（纯函数） | `npm test`；覆盖 JSONL 分帧、diff 解析、缓存命中率、会话分组、聊天归并、workspace 决议、`@` 展开、触发词与补全排序 |
| 多语言 | 自建字典（无 i18n 库） | `src/shared/i18n.ts` 单一字典，主进程与渲染进程共用（§18） |

## 4. 架构

**与 Pi 的唯一通信方式是 RPC 子进程**（`pi --mode rpc` + JSONL 帧）。
本应用**不使用** Pi 的 SDK 在自身进程内嵌 agent（`createAgentSession()` / `RpcClient` 那套都不走），
也不 fork Pi —— 这样 Pi 的配置、凭据、扩展、技能、会话目录与 CLI 完全互通，
且 Pi 的内部 API 变动不会传导到 GUI（原因见 §4.1）。

```
┌──────────────────────────────────────────────────────┐
│  Electron Main (Node.js)                             │
│   ├─ PiService（依赖 PiTransport 接口，不直接碰进程）  │
│   │    └─ PiTransport 实现：                          │
│   │         ├─ LocalProcessTransport  spawn `pi --mode rpc`
│   │         ├─ SshTransport          ssh <host> pi --mode rpc
│   │         ├─ JSONL 帧读写（仅按 LF 切分）           │
│   │         ├─ 请求/响应 id 关联                      │
│   │         ├─ 事件分发 → IPC push                    │
│   │         └─ 生命周期：stdin EOF + SIGTERM → SIGKILL│
│   ├─ SessionIndex     读取会话目录，解析 header       │
│   ├─ ConfigStore      config.json 读写 + 字段校验     │
│   ├─ WindowControls   无边框窗口：最小化/最大化/关闭   │
│   └─ ipcMain.handler  expose 白名单命令               │
│        │  (contextBridge, 命名空间白名单见 §10)        │
│  Preload ────────────────────────────────────────────│
│        │  类型安全桥接（不暴露裸 ipc）                 │
│  Renderer (React)                                    │
│   ├─ BrandBar（左栏顶部：图标 + 产品名 + 拖拽区）         │
│   ├─ Sidebar（机器分区 / 工作区 / 会话 / 新建 / 切换）    │
│   ├─ StatusCard（连接态 / 吞吐 / 缓存 / ctx / 扩展状态）  │
│   ├─ MainHeader（收起侧栏 / 文件夹 / 终端 / {} / 设置）     │
│   ├─ Chat（消息流 / 流式渲染 / 工具卡片 / 思考块）      │
│   ├─ SettingsView（整页覆盖：九类设置，含 SSH/技能/MCP/关于）│
│   ├─ DiffPanel（edit 差异 / write 写入内容）           │
│   └─ Composer（输入框 / 发送 / 停止 / 发送中 steer）   │
└──────────────────────────────────────────────────────┘
```

### 4.1 关键决策：为什么不用官方 `RpcClient`

先明确边界：**RPC 子进程是唯一的集成方式**。既不 import Pi 的 SDK 在自己的进程里跑 agent
（`createAgentSession()` 那套会把 Pi 变成应用的库，配置/扩展/会话目录的解析规则也随之分叉），
也不 fork Pi。下面这条只解释「同样是 RPC，为什么不用官方封装」。

`@earendil-works/pi-coding-agent` 的 `RpcClient` 内部 `spawn("node", [cliPath, "--mode","rpc"])`，需要自行解析 `cliPath`，且会绕过官方 `pi` 启动器的 PATH 设置（该启动器会把 pi 自带的 node 目录加入 `PATH`，供 bash 工具与 `pi update` 使用）。

本项目在 Main 进程自实现 **`PiTransport` 接口 + `LocalProcessTransport` 实现**：直接 `spawn("pi", ["--mode","rpc", ...])` 复用官方启动器，仅实现协议要求的 JSONL 帧读写与请求关联。协议严格遵守 `docs/rpc.md`、`docs/json.md`、`docs/rpc-commands.md`。

### 4.2 传输抽象与 SSH 远程

`PiService` 只依赖 `PiTransport` 接口，不直接触碰 `child_process`，为 SSH 远程控制提供传输抽象（M63 起 `SshTransport` 已实现）。

```ts
interface PiTransport {
  start(target: Target): Promise<void>;
  stop(): Promise<void>;
  send(command: PiCommand): void;                          // 写 stdin，一条命令
  onRecord(cb: (record: PiRecord) => void): () => void;    // stdout 记录（响应 + 事件）
  onExit(cb: (err?: Error) => void): () => void;
  getStderr(): string;
}
```

- `Target` 为判别联合：`{ kind: "local"; cwd?: string }` | `{ kind: "ssh"; host: string; cwd?: string }`。
- **M63 起实现 `SshTransport`**（本地与远程共用同一套 JSONL 协议）：
  - 主机来源两类（§7.6 SSH 设置页管理）：
    ① **系统 `~/.ssh/config` 里的 `Host` 别名**（只读解析，`remote.hosts` 显式导入）；
    ② **应用内自定义主机**（`remote.customHosts`：名称、主机地址、端口、用户、私钥/证书路径、
       跳板机 `proxyJump`、主机键策略 `hostKeyPolicy`），用于 ssh config 之外的主机。
  - ssh config 别名：`ssh <alias> pi --mode rpc`，端口 / 用户 / 私钥 / ProxyJump 全部交给系统 ssh。
  - **自定义主机**：`ssh-targets.ts` 统一把资料拼成 ssh 选项：`-p <port>` / `-l <user>` /
    `-i <展开 ~/ 的证书路径> -o IdentitiesOnly=yes` / `-J <proxyJump>` /
    `-o StrictHostKeyChecking=<accept-new|strict>`（默认 `accept-new`，首次连接由 ssh 自己写
    known_hosts；不修改 `~/.ssh/config`）；无密码 / 口令时保留 `BatchMode=yes`。
  - **密码 / 密钥口令凭据（仅应用自有存储）**：二者都不进 `config.json`、不进 argv、不回传渲染层；
    用 Electron `safeStorage` 加密存 `userData/ssh-credentials.json`（0600，写入串行 + 原子 rename）。
    认证走 `SSH_ASKPASS` + `SSH_ASKPASS_REQUIRE=force` + `userData/ssh-askpass.sh`（0700；
    口令提示返回 `$PI_CABLE_SSH_PASSPHRASE`，其余返回 `$PI_CABLE_SSH_PASSWORD`），
    密码 / 口令仅在子进程环境变量里；有任一时不设 `BatchMode=yes`。
    - 自定义主机的「测试连接」由主进程用临时资料（不写入配置）+ `runSshTarget` 执行，
      编辑且留空时沿用已保存凭据；返回远端 OS / 可读失败原因。
    - macOS `.command` 临时脚本不直接写密码：另存 0600 短命 `password` / `passphrase` 文件，
      脚本 `cat` 进环境后立刻删除并 `rm -f "$0"`；60s 定时器与 `before-quit` 再兜底清理临时目录。
    - 密码 / 口令不能含换行或 NUL（askpass 逐行返回）；系统安全存储不可用时拒绝保存并提示改用证书。
  - 所有 ssh 调用（探测 / 列会话 / 远程文件 / 工作区 / PiTransport / 远程终端 / 导出 `cat`）
    都经 `ssh-targets.ts` 的 `buildSshInvocation`，不各自拼 `ssh <host>`。
  - **帧协议零改动**：stdin/stdout 直接透传，`PiService` 与 §6.2 的分帧逻辑不区分本地/远程。
  - **连接保活**：所有 ssh 调用带 `-o ServerAliveInterval=15 -o ServerAliveCountMax=3
    -o TCPKeepAlive=yes`（`SSH_KEEPALIVE_ARGS`）。RPC 会话经常长时间静默（模型思考、
    用户离开），空闲连接被 NAT / 防火墙清掉会表现成「发消息没反应、几秒后进程退出」。
  - 前提校验：`ssh … pi --version` 探测，失败给出可读原因（密钥未配置 / 远端无 `pi` / 主机不可达）。
- **核心约束：JSONL 帧协议（§6.2）与通道无关，SSH 传输零改动复用**——因此 `PiService` 与帧解析逻辑不得包含本地进程假设。
- **Windows OpenSSH 服务器支持**：`probeRemote` 在 POSIX 探测失败（非 ssh 255）或 `os` 取不到（cmd 输出 unknown）时回退 PowerShell 探测，得到 `os: "Windows"` / 架构 / `pi.cmd` 路径；`remote-platform.ts` 把 PowerShell 脚本以 `-EncodedCommand`（UTF-16LE Base64，关闭 Progress、UTF-8 输出）执行，路径参数走 Base64 不进 shell。会话列表、workspace 校验与创建、文件列表与 `@` 批量读取、导出复制、Git 分支、交互终端（`powershell -NoLogo -NoExit`）与 Pi RPC（cmd `cd /d` + `pi.cmd` 双引号参数）都有 Windows 分支；PowerShell 脚本同样遵守 §0 红线（不写 Pi 配置目录）。`ssh-exec` 按 UTF-8 解码、遇替换符回退 GBK，避免 cmd 中文报错乱码；侧栏 workspace 分组与 `~` 缩写兼容 `/` 与 `\`。
- 主机选择、自定义主机增删改与密码管理在 **设置 › SSH**（§7.6）；应用**不写** `~/.ssh/config`，渲染层也永远拿不到密码明文（§10）。

## 5. 目录结构

```
pi-agent-gui/
├─ .gitattributes       # 统一 LF 行尾（Windows 检出也不变成 CRLF，§13）
├─ .github/
│  └─ workflows/
│     └─ release-package.yml # release/* 分支自动打包（macOS / Windows / Linux + MSIX，§11.2）
├─ AGENTS.md            # 需求与规范（本文件）
├─ PROGRESS.md          # 进度追踪：里程碑、验收记录、已知问题（§14）
├─ TODO.md              # 待办事项：按优先级排列的下一步
├─ package.json
├─ tsconfig.json
├─ forge.config.ts        # Electron Forge 配置（打包、maker、Vite 插件）
├─ vite.main.config.ts    # 主进程构建配置（由 Forge 的 Vite 插件调用）
├─ vite.preload.config.ts # preload 构建配置
├─ vite.renderer.config.ts# 渲染层构建配置
├─ resources/
│  ├─ icon.svg           # 图标设计源文件（唯一可编辑入口）
│  ├─ icons/             # 生成的位图：icon-{16..512}.png、icon.png、icon.ico
│  └─ msix/Assets/       # MSIX / Store 清单图标（由 icons:msix 从 icon 源生成）
├─ .vite/                 # Forge 的 Vite 插件产物（已 gitignore）
├─ docs/
│  ├─ screenshots/       # README 用的界面截图（chat / extension-ui / confirm / settings）
│  └─ pi-embedded-changes.md # 对 Pi 配置/工具/运行时的嵌入型更改清单（审核用）
├─ scripts/
│  ├─ check-sandbox.mjs   # dev 前置检查：提示 chrome-sandbox 权限问题（仅 Linux 生效）
│  ├─ ensure-pty-helper.mjs # 保证 node-pty 的 spawn-helper 有可执行位（POSIX）
│  └─ generate-icons.cjs  # 图标栅格化（npm run icons）
├─ src/
│  ├─ forge-env.d.ts    # Forge 注入的编译期常量（MAIN_WINDOW_VITE_*）
│  ├─ shared/           # main/renderer 共享类型与常量
│  │  ├─ types.ts       # PiApi / WindowApi / AppSettings、事件、消息、会话
│  │  ├─ i18n.ts        # 中英字典 + translate()（主进程与渲染进程共用，§18）
│  │  └─ ipc-channels.ts
│  ├─ main/
│  │  ├─ index.ts            # app 生命周期、无边框窗口、IPC 注册
│  │  ├─ config-store.ts     # config.json 读写、合并默认值、原子写入
│  │  ├─ i18n.ts             # 主进程侧 tm()：跟随配置语言输出错误文案
│  │  ├─ window-controls.ts  # 窗口按钮 IPC + 最大化状态推送
│  │  ├─ system-actions.ts   # 打开终端 / 文件管理器（平台适配 + 白名单）
│  ├─ embedded-terminal.ts # 内嵌终端 PTY 管理器（node-pty；本地 shell / ssh；§7.15）
│  │  ├─ system-prompt.ts    # 重放 system entry → SystemPromptView；附加指令文件读写
│  │  ├─ pi-transport.ts     # PiTransport 接口 + LocalProcessTransport
│  │  ├─ windows-spawn.ts    # Windows 可执行文件解析（pi.cmd）与批处理经 cmd.exe 启动（§6.1）
│  │  ├─ pi-service.ts       # 面向 renderer 的高层操作封装（只依赖接口）
│  │  ├─ pi-runtime-settings.ts # 运行时四开关的视图归一化（只读 get_state）
│  │  ├─ pi-agent-config.ts  # 只读：定位/解析 Pi 的配置文件（§0 红线，不写）
│  │  ├─ runtime-manager.ts   # 多运行时：会话键 / 复用 / 回收（§7.12）
│  │  ├─ jsonl.ts             # O(n) JSONL 分帧（§6.2）
│  │  ├─ event-coalescer.ts   # 流式合帧（33ms，§6.2）
│  │  ├─ stream-throttle.ts   # 工具快照在解析前节流（§6.2）
│  │  ├─ display-payload.ts   # 展示载荷裁剪 + 图片 LRU（§7.9）
│  │  ├─ session-history.ts   # 按 leafId 重建活动分支完整历史（含压缩前原文，§6.3、§7.9）
│  │  ├─ image-store.ts       # 被裁剪图片的按需取回
│  │  ├─ file-mentions.ts     # `@file` 展开与 workspace 文件列表（§7.1）
│  │  ├─ session-name.ts      # 会话名清洗与限长
│  │  ├─ terminal.ts          # 终端探测与「指定工作目录」参数映射（§7.8）
│  │  ├─ ssh-config.ts       # `~/.ssh/config` 主机发现（只读）
│  │  ├─ ssh-exec.ts         # 统一 ssh 命令执行（runSsh / runSshTarget + 超时）
│  │  ├─ ssh-probe.ts        # ssh 远端可用性 / OS 探测
│  │  ├─ ssh-connections.ts  # 自定义 SSH 主机字段校验 / 归一化（§4.2）
│  │  ├─ ssh-credentials.ts  # 自定义主机密码 / 密钥口令 safeStorage 加密存储 + askpass 脚本
│  │  ├─ ssh-targets.ts      # 统一 ssh 目标解析（选项 / askpass / 保活）
│  │  ├─ remote-platform.ts  # Windows OpenSSH / PowerShell 远程脚本与路径辅助（§4.2）
│  │  ├─ menu.ts              # macOS 最小应用菜单（§7.5）
│  │  ├─ pi-cli.ts           # `pi` 子命令封装（白名单 + 超时 + 不用 shell）
│  │  ├─ pi-mcp.ts           # MCP 只读清单 / 探测 / 登录登出（§20.2）
│  │  ├─ pi-skills.ts        # 技能只读发现 + 安装/卸载（§20.1）
│  │  ├─ session-dir.ts      # 会话目录绝对化（`--session-dir` 的守卫基准）
│  │  ├─ export-path.ts / export-session.ts # 导出的默认名与写文件分流
│  │  ├─ workspace.ts        # 启动 workspace 决议与校验（§7.10）
│  │  ├─ git-branch.ts       # 当前 workspace 的 Git 分支只读探测（本地 .git/HEAD / 远程只读 ssh）
│  │  ├─ redline.test.ts     # 红线守卫：源码扫描（§0）
│  │  ├─ probe.ts            # `pi --version` 预检
│  │  ├─ testing/
│  │  │  ├─ fake-transport.ts # 测试用假传输层：按脚本回放 RPC 记录（不 spawn）
│  │  │  └─ recording-transport.ts # 观察真实子进程的原始帧（冒烟用）
│  │  └─ session-index.ts    # 会话目录流式扫描
│  ├─ preload/
│  │  └─ index.ts       # contextBridge 暴露 window.piApi / window.windowApi
│  └─ renderer/
│     ├─ index.html
│     ├─ src/
│     │  ├─ main.tsx
│     │  ├─ App.tsx          # 视图切换：欢迎页（无运行时）/ chat / settings
│     │  ├─ hooks/
│     │  │  ├─ usePiAgent.ts      # 单个运行时的会话与流式
│     │  │  ├─ useRuntimes.ts     # 多运行时列表与切换（§7.12）
│     │  │  ├─ useSessionTabs.ts  # 打开会话 tab 的状态与运行时同步（§7.16）
│     │  │  ├─ useExtensionUi.ts  # 扩展 UI 子协议（§7.11）
│     │  │  └─ useSettings.tsx     # 应用配置
│     │  ├─ components/
│     │  │  ├─ ui/           # shadcn/ui 生成的组件
│     │  │  ├─ SessionTabs.tsx   # 消息区上方会话 tab 栏（§7.16）
│     │  │  ├─ BrandBar.tsx      # 左栏顶部：图标 + 产品名 + 拖拽区（§7.5）
│     │  │  ├─ MainHeader.tsx     # 主区 44px 顶行：收起侧栏 + 工具图标 + 窗口控制（§7.5）
│     │  │  ├─ GitBranchBadge.tsx # 输入框右上方当前 Git 分支胶囊（§7.1、§7.5）
│     │  │  ├─ StatusCard.tsx     # 左栏底部状态卡（§7.9）
│     │  │  ├─ SettingsNav.tsx    # 设置页左栏分类导航（§7.6）
│     │  │  ├─ MachineSection.tsx # 机器分区（本机 / 远程主机，可折叠，§7.7）
│     │  │  ├─ SettingsView.tsx
│     │  │  ├─ settings/     # 设置页各分类表单
│     │  │  │  ├─ AppearanceSettings.tsx
│     │  │  │  ├─ BackendSettings.tsx
│     │  │  │  ├─ ModelSettings.tsx
│     │  │  │  ├─ SettingRow.tsx     # 设置项行容器（标签 / 说明 / 环境变量覆盖提示）
│     │  │  │  ├─ InteractionSettings.tsx
│     │  │  │  ├─ SshSettings.tsx     # SSH 管理：ssh config 主机 + 自定义主机（§4.2、§7.6）
│     │  │  │  ├─ ToolsSettings.tsx   # 仅运行时四开关（§19）
│     │  │  │  ├─ SkillsSettings.tsx  # 只读清单 + pi install/remove
│     │  │  │  ├─ McpSettings.tsx     # 只读清单 + 探测 / 登录登出
│     │  │  │  └─ AboutSettings.tsx   # 版本信息 / 项目主页 / 复制诊断（§7.6）
│     │  │  ├─ Sidebar.tsx     # 外壳：新建 + 分组列表（重命名走会话 ⋯ 菜单）
│     │  │  ├─ SessionItem.tsx    # 组内会话条目
│     │  │  ├─ WorkspaceGroup.tsx # 单个 workspace 折叠组（§7.7）
│     │  │  ├─ SystemPromptDialog.tsx # System Prompt 查看器（§7.8）
│     │  │  ├─ UsagePopover.tsx   # token / 费用明细浮层（§7.9）
│     │  │  ├─ ChatView.tsx
│     │  │  ├─ UserMessageNav.tsx  # 用户消息快速导航（右侧上一条/目录/下一条；§7.1）
│     │  │  ├─ MessageItem.tsx
│     │  │  ├─ BashCard.tsx      # `!command` 直接执行的结果卡片（§7.13）
│     │  │  ├─ RetryCard.tsx     # 自动重试状态卡片（§7.9.1）
│     │  │  ├─ ToolImage.tsx     # read 图片缩略图与大图模态（§7.3）
│     │  │  ├─ ToolCallCard.tsx
│     │  │  ├─ ErrorBoundary.tsx # 渲染异常兜底（§13）
│     │  │  ├─ DiffView.tsx
│     │  │  ├─ EmbeddedTerminal.tsx # 内嵌终端面板（xterm.js；§7.15）
│     │  │  ├─ ThinkingBlock.tsx
│     │  │  ├─ Markdown.tsx
│     │  │  ├─ ConfirmDialog.tsx # 通用确认框（关闭运行时等）
│     │  │  ├─ Composer.tsx
│     │  │  ├─ ComposerSelectors.tsx # 输入框内的模型 / 思考等级选择器（§7.1、§7.9）
│     │  │  ├─ ComposerPalette.tsx   # `/` 命令与 `@` 文件补全面板（§7.1）
│     │  │  ├─ CompactionCard.tsx    # 压缩进行中 / 摘要卡片（§7.9）
│     │  │  ├─ CompactDialog.tsx     # 压缩确认框（§7.9）
│     │  │  ├─ SessionInfoDialog.tsx # 会话信息（§7.13，对齐 TUI /session）
│     │  │  ├─ NewWorkspaceDialog.tsx # 新建工作区（目标主机 + 选目录/手输 → 切过去 → 新会话，§7.10）
│     │  │  ├─ SshConnectionDialog.tsx # 自定义 SSH 主机编辑（密码 / 用户 / 端口 / 证书，§4.2）
│     │  │  ├─ WelcomeView.tsx        # 启动欢迎页：继续上次 / 最近工作区（本机+远程）/ 新建工作区（§7.10.1）
│     │  │  ├─ ForkDialog.tsx        # 分叉选择（§7.13，对齐 TUI /fork）
│     │  │  ├─ TreeDialog.tsx        # 会话树只读视图（§7.13，对齐 TUI /tree）
│     │  │  ├─ RenameSessionDialog.tsx # 重命名会话（侧边栏与斜杠面板共用）
│     │  │  ├─ ExtensionUiDrawer.tsx # 扩展提问抽屉（select/input/editor，§7.11）
│     │  │  ├─ ExtensionUiDialog.tsx # 扩展告警模态（confirm，§7.11）
│     │  │  ├─ ExtensionUiToasts.tsx # 扩展通知与 setWidget 文本块（§7.11）
│     │  ├─ lib/            # chat-state / session-groups / sidebar-activity / session-tabs / pi-snapshot-cache / welcome / settings-sections / system-prompt / throughput / diff / theme / settings-schema / workspace-prefs / utils
│     │  └─ styles/         # 全局样式 + Tailwind 入口 + shadcn 主题变量
└─ README.md
```

## 6. 后端集成规范（Pi RPC）

### 6.1 进程启动

```
pi --mode rpc
```

- **启动先修 PATH**（`path-env.ts` 的 `ensureToolPath()`，在任何探测之前）：
  从 Finder / 启动台打开的 macOS 应用**不继承 shell 的 PATH**（只有
  `/usr/bin:/bin:/usr/sbin:/sbin`），而 `pi` 常装在 `~/.pi/agent/bin`、Homebrew、
  `~/.local/bin` 或 nvm 目录里 —— 于是「`npm start` 能跑、dmg 报找不到 pi」。
  修法是把登录 shell（`$SHELL -ilc 'printf %s "$PATH"'`，3s 超时）的 PATH 与一组常见
  工具目录合并前置进 `process.env.PATH`；只影响本进程与子进程，**不写任何配置文件**。
  - Windows 不探测 POSIX 登录 shell（`$SHELL` 不可用），直接合并候选目录（含
    `%USERPROFILE%\.pi\agent\bin`、`%APPDATA%\npm`、`%LOCALAPPDATA%\pi-node\current`），
    候选目录之间必须用平台分隔符 `;`。
- **Windows 可执行文件启动**（`windows-spawn.ts`）：Windows 版 `pi` 的官方启动器是
  `pi.cmd`（裸名 `pi` 可能是不可执行的 POSIX 脚本）。Node 22 禁止直接 `spawn` `.cmd` / `.bat`
  （同步 `EINVAL`），因此本地探测（`probe.ts`）、RPC 传输（`pi-transport.ts`）与 CLI（`pi-cli.ts`）
  统一经 `spawnExecutable`：先按 PATH + PATHEXT 解析真实可执行文件（无扩展名的路径补 `.cmd` / `.exe`），
  批处理再经 `cmd.exe /d /e:on /v:off /s /c` 启动，参数按批处理二次解析规则转义
  （双引号包裹 + 双引号翻倍 + `%` 阻断展开；拒绝含换行的参数）。所有子进程默认 `windowsHide: true`。
- **同样要补 `SSH_AUTH_SOCK`**：Finder 启动的应用不继承 ssh-agent 的 socket，
  私钥带口令、只加载在 agent 里时必然连不上。`ensureSshAgent()` 依次尝试
  `launchctl getenv SSH_AUTH_SOCK` 与 `/private/tmp/com.apple.launchd.*/Listeners`，
  并用 `ssh-add -l`（退出码 0/1 视为真 agent）验证后才写入环境。
- **macOS 本地网络权限**：通过 ssh 连局域网主机属于 Local Network 访问，
  打包时 `extendInfo.NSLocalNetworkUsageDescription` 必须存在（`forge.config.ts`），
  否则系统不弹授权框、连接被静默拒绝 —— 「dev 能连、dmg 连不上」的另一种成因。
  未签名构建在部分系统版本上仍需用户到「设置 › 隐私与安全性 › 本地网络」手动打开。
- **刻意不带 `--no-session`**：该选项表示「内存会话、不持久化」（`docs/cli.md`），用了它 GUI 里新建的会话在子进程退出后就不存在，也无法在侧边栏列出/恢复，与 §2.1 的会话管理目标冲突。不带它时 Pi 每次启动都是新会话并自动落盘到 `<sessionDir>/<encoded-cwd>/`。
- 工作目录优先取配置 `backend.cwd`；为空时用应用启动时的 cwd；两者都无则用进程 cwd。
  - 启动前必须校验该目录存在：`spawn` 在 cwd 不存在时同样报 ENOENT，不预检会被误判成「找不到 pi」，把用户引向错误方向。
- 会话通过 `new_session` / `switch_session` 管理。
- 可配置：`pi` 可执行路径（配置 `backend.piPath`，空则走 PATH）、会话目录（配置 `backend.sessionDir`，空则 `~/.pi/agent/sessions`）。
  - 会话目录**必须传给子进程**（`--session-dir <dir>`）：否则界面里配的目录只影响本应用的列表扫描，
    而 Pi 仍把会话写到自己的默认目录，列表与实际落盘位置对不上。
- **附加系统指令**：当 `userData/system-prompt-append.md` 存在且内容非空时，追加 `--append-system-prompt <绝对路径>`。
  - 必须先 `stat` + 读长度确认文件存在且非空：该参数的语义是「文本或已存在的文件」，若文件不存在而直接传路径，可能被当成字面文本追加到 prompt。
  - 该内容会落到独立的 `addendum` 段，不影响 `preamble` / `tools` / `rules`（§7.8 有实测依据）。
  - **禁止**使用 `--system-prompt`：实测它会删掉 `tools` 与 `rules` 段，模型将不知道有哪些工具（§7.8）。
- **注意**：`switch_session` 加载其他 workspace 的会话时，Pi 会把工作目录切到该会话的 `cwd`；UI 必须随之更新侧栏分组高亮与空态展示的 workspace，不要假设 cwd 不变。

### 6.2 帧协议（必须严格遵守）

- **stdin**：每条命令一个 JSON 对象，以 `\n` 结尾。
- **stdout**：每条记录一个 JSON 对象，以 `\n` 结尾。
- **只按 `LF`（0x0A）切分记录**，可剥离前导 `\r`。**禁止使用 Node `readline`**（它会额外按 `U+2028` / `U+2029` 切分，而它们可合法出现在 JSON 字符串内）。用字节/UTF-8 流解码 + 手动 LF 切分。
- **持续读取 stdout**；停止读取会因管道缓冲区写满而卡死 pi。
- **分帧必须是 O(n)**：一条记录可能几十 MB（含 base64 图片的输出），会以 64KB 块到达。
  解码器要把未完成的片段存进数组、**只在遇到 LF 时 join 一次**；
  禁止每块都 `buffer += chunk` —— 那会让每次 `indexOf("\n")` 展平 rope，
  整体退化成 O(n²)（实测 50MB 一行要 4.5 秒，修复后 0.13 秒）。
- **stderr 仅作诊断**，不解析为协议数据，单独收集。
- 请求用自增 `id` 关联响应；事件（除 `bash_execution_update`）不带 `id`。
- **流式增量按帧合帧后再广播**（`event-coalescer.ts`）：逐 token 的 `text_delta` / `thinking_delta`
  在 33ms 窗口内合并成一条 `message_update` 再走 IPC，遇到其它事件或窗口到点立即冲刷，
  因此顺序不变、延迟 ≤33ms。实测一段 2 万字的回答：IPC 事件 2006 → 7 条，文本完整。
- **工具增量快照在解析前节流**：`tool_execution_update` 携带的是累计快照，一条长命令可能推上百次；
  逐条 `JSON.parse` 会让 10MB 输出累计解析约 500MB JSON（实测 ~850ms），而中间态只是进度展示。
  `stream-throttle.ts` 在 `JSON.parse` **之前**按 100ms 窗口丢弃多余快照，最终内容由
  `tool_execution_end` 保证；只匹配「行首就是该类型」的行，键序变了最多失去优化，不会丢事件。

### 6.3 使用的命令

| 命令 | 用途 | 触发 UI |
|---|---|---|
| `prompt` | 发送用户消息；流式时需 `streamingBehavior` | Composer 发送 |
| `steer` / `follow_up` | 流式中追加指令 | Composer「发送中追加」 |
| `abort` | 停止当前运行 | Composer「停止」 |
| `get_state` | 模型/思考等级/流式态/会话名 | 初始化 + 状态卡 + 会话信息弹窗（§7.13） |
| `get_messages` | 模型当前上下文消息（压缩后为摘要 + 保留段；仅兜底） | `get_entries` 缺 `entries` / Pi 不支持时回填 |
| `new_session` | 新建会话 | Sidebar 新建 |
| `switch_session` | 切换会话（传 .jsonl 路径） | Sidebar 点击 |
| `set_session_name` | 重命名 | Sidebar 重命名 |
| `get_available_models` / `set_model` | 模型列表与切换 | 输入框选择器（§7.1）+ 循环快捷键（§7.13） |
| `get_available_thinking_levels` / `set_thinking_level` | 思考等级 | 输入框选择器 + 循环快捷键（§7.13） |
| `get_session_stats` | 上下文占用、累计 token、费用 | StatusCard（§7.9）+ 会话信息弹窗（§7.13） |
| `get_entries` | 读取会话原始 entry（含压缩前历史与分支）：重建界面完整历史 + 还原 system prompt | 会话重开 / 切换回填（§7.9）+ System Prompt 弹窗（§7.8） |
| `get_commands` | 列出可执行的斜杠命令（扩展 / 模板 / 技能） | `/` 补全面板（§7.1） |
| `get_last_assistant_text` | 读取最后一条助手消息的纯文本 | `/` 面板「复制最后回复」（§7.13） |
| `export_html` | 导出会话为单文件 HTML | `/` 面板「导出会话」（§7.13） |
| `get_fork_messages` / `fork` | 列出可分叉的用户消息 / 从某条分叉 | `/` 面板「从历史消息分叉」（§7.13） |
| `clone` | 复制当前分支为新会话 | `/` 面板「复制为新会话」（§7.13） |
| `get_tree` | 读取会话树（只读） | `/` 面板「会话树」（§7.13） |
| `compact`（可带 `customInstructions`） | 手动压缩上下文 / 自定义压缩指令 | `/` 面板「压缩上下文」（§7.9、§7.13） |
| `abort_retry` | 取消正在进行的**助手回合**重试（不含压缩 / 摘要重试） | 重试卡片「取消重试」（§7.9.1、§7.13） |
| `bash` / `abort_bash` | 直接执行 shell 命令 / 中止它（输出进会话上下文） | 输入框 `!command` + 结果卡片（§7.13） |
| `cycle_model` / `cycle_thinking_level` | 循环切换模型 / 思考等级 | 快捷键（§7.13） |

- `prompt` 的**响应**在扩展命令（`/mycommand`）下要等处理函数结束才发出，
  而处理函数常年在等用户回答扩展对话框 —— 因此该命令的超时单独放宽到 30 分钟，
  其它命令仍是 120 秒（`REQUEST_TIMEOUT_MS` / `PROMPT_TIMEOUT_MS`）。

### 6.4 事件 → UI 映射

| 事件 | UI 行为 |
|---|---|
| `message_start`(user/assistant) | 插入消息骨架 |
| `message_update` + `text_delta` | 追加文本（流式） |
| `message_update` + `thinking_delta` | 追加思考块（默认折叠） |
| `message_update` + `toolcall_*` | 收集工具调用参数，`toolcall_end` 时定稿 |
| `message_end` | 用权威 message 替换重建内容 |
| `tool_execution_start` | 新建工具卡片（`toolCallId` 关联） |
| `tool_execution_update` | 更新卡片 partial 输出 |
| `tool_execution_end` | 定稿卡片：结果 / `isError` / `durationMs` |
| `agent_start` / `agent_end` / `agent_settled` | 更新流式状态；`agent_settled` 判定本轮完成 |
| `compaction_start` / `compaction_end` | 消息流压缩卡片 + 状态卡末行提示（如「压缩中」） |
| `session_info_changed` | 更新会话名 |

**重建规则**：`message_update` 是增量（delta），需按 `contentIndex` 分块累积；`text_end`/`thinking_end`/`toolcall_end` 携带权威 content；`message_end.message` 是权威完整消息，收到后整体替换。

**扩展 UI 不属于事件流**：`extension_ui_request` 是独立子协议（需要客户端回包），处理方式见 §7.11。

## 7. UI/UX 规范

### 7.1 布局（Chat 优先）

```
┌────────────────┬──────────────────────────────────────────┐
│ ● ● ●          │  ▤                       🗀  ⌨  {}  ⚙    │ 主区顶行 44px
│ ▣ Pi Cable     ├──────────────────────────────────────────┤   ← 唯一的分割线
│ ＋ 新建工作区  ⛁ │                                          │
│ ▾ 本机     13  │                                          │
│   ▾ 📁 shop  1+│              消息流（白，46rem 居中）        │
│      ● 满减规则 │                                          │
│   ▸ 📁 percho  │                 ⎇ develop                 │
│ ▸ build-box SSH│        ┌ Composer ──────────────┐          │
│                │        └────────────────────────┘          │
│ ▸ gpu-02   4   │        Enter 发送 · Shift+Enter 换行       │
│ ┌─────────────┐ │                                          │
│ │ ■ 未连接 —  — │ │  ← 状态卡（单行四格，§7.9）               │
│ │ ↑—  ▤—  ◔— │ │                                          │
│ └─────────────┘ │                                          │
└────────────────┴──────────────────────────────────────────┘
```

- **两列到底**：左栏（240px，`--canvas` 灰）与主区（`--background` 白）都从窗口顶贯穿到底。
  两列的分界**只靠底色**，侧栏没有 `border-r`。
- **左栏自上而下四段**：系统红绿灯留白（macOS 顶部 44px）→ 品牌行（图标 32px + `Pi Cable` 20px，
  整组在侧栏剩余宽度内横向居中）→
  `＋新建工作区`（右侧带服务器图标；对话框内可选本机 / 已导入远程主机）→ 机器分区 / 工作区 / 会话列表 →
  底部状态卡。
- **主区顶行 44px**：**左侧只放侧栏收起按钮**，中间留空，右侧依次是 `🗀 打开文件夹` / `⌨ 打开终端`（系统终端，§7.8） /
  `{} System Prompt` / `⚙ 设置` / `☾ 主题`（菜单：浅色 / 深色 / 跟随系统）/ `🌐 语言`（菜单：
  跟随系统 / 简体中文 / English）；主题与语言排在设置**之后**（最右，窗口按钮之前）。Windows / Linux 的 `─ □ ✕` 排在其后（macOS 用左栏顶部的红绿灯）。
  无 tab 栏时该行下方有一条 1px 分割线（完整 `--border`），**只覆盖主区、不进入侧栏**；
  会话 tab 栏可见（§7.16）时该线移到 tab 栏底部（顶行隐藏自身底线、tab 栏底部画线），
  顶行与 tab 栏合为同一 top chrome，整块下方仍只有这一条结构线。
  顶行**不显示会话名、workspace 名与 Git 分支**（workspace 只体现在侧栏分组标题）。
- **会话 tab 栏（§7.16，`SessionTabs.tsx`）**：位于顶行下方、对话内容最上方，仅在 chat 视图且打开 tab ≥ 2 时显示，高 36px；横向滚动 pill tab；可见时与顶行共用底部分割线（不产生第二条线）；激活与侧栏定位联动；单会话时不显示、不占高度。
- **当前 Git 分支胶囊（输入框右上方，`GitBranchBadge.tsx`）**：与工作指示同一行、右边缘与 Composer 卡片
  右边缘对齐（`data-git-branch`；`GitBranch` 图标 + 等宽分支名，游离 HEAD 用 `GitCommitHorizontal`
  图标 + 7 位短 commit、带 `data-git-detached`；空会话里随输入框一起居中移动）。无仓库 / 探测失败 /
  欢迎页不渲染；分支名超长截断，tooltip 为「当前 Git 分支：{name}」/「游离 HEAD（detached）：{name}」
  （`composer.gitBranch` / `composer.detachedHead`）。
  - 本地由主进程直接读 `.git/HEAD`（向上查找仓库根，支持 `.git` 目录 / worktree 的 `gitdir:` 指针 /
    bare 仓库；游离 HEAD 取 7 位短 commit），**不 spawn `git`、不写任何仓库文件**；
  - 远程 workspace 经已有 `runSsh` 只读执行 `git symbolic-ref` / `rev-parse`（4s 超时、5s TTL），
    失败静默；渲染层刷新时传 `force` **同时绕过 TTL 与旧 in-flight**，主进程按 key 维护探测序号
    （`main/git-branch-request.ts`），旧探测晚到不得覆盖新缓存；
  - 刷新时机：活动运行时 / workspace 变化、窗口重新获得焦点（用户外部切分支）、
    **agent 的 `bash` 工具完成**（`tool_execution_end` → `usePiAgent.gitBranchRevision`，回合中途
    `git switch/checkout` 立即刷新，不等 streaming 结束；本地每次 bash 都刷新，远程只对命令文本
    含 `git` / `gh` 的 bash 立即刷新，脚本 / 别名间接切分支留到回合结束或聚焦兜底）、
    生成结束（streaming `true→false`，作为兜底；开始生成不再额外探测）、
    `!command` 完成（本地总是；远程仅 `git` / `gh` 命令）；
    渲染层 effect 内按请求序号只接受最新响应，异步结果再按 `runtimeId + workspace` 绑定，
    切会话那一帧不会显示上一个仓库的分支；
  - 已知限制：远程 workspace 中 agent 通过不含 `git` / `gh` 字样的脚本或别名切分支时，
    `bash` 结束后不会立即探测（避免每条 bash 启一次 ssh），回合结束 / 聚焦时更新；
  - 非 git 仓库 / 探测失败 → 不渲染；隐藏或截断时不占位、不撑破 880px 最小宽度。
- **用户消息快速导航（`UserMessageNav.tsx`，参考 ChatGPT / DeepSeek harness）**：对话区右侧悬浮，
  用于快速跳转到历史用户输入位置。形态按**当前对话区高度**动态决定（`lib/user-message-nav.ts`
  `userNavVariant(count, viewportHeight)` / `userNavTickCapacity`；容量公式：指示块 24px、
  间距 2px、轨道上下内边距 8px、上下边缘留白共 16px，`floor((height − 24 + 2) / 26)`；
  600px 高对话区约 22 条，880×600 默认约 14 条；高度尚未测量时先按指示块，测量后立即切换），
  至少 2 条才渲染（`data-user-message-nav` + `data-user-message-nav-variant="ticks" | "capsule"`）：
  - **放得下（数量 ≤ 当前高度容量）→ 纵向指示块**：不带卡片 / 边框 / 阴影 / 胶囊底色；一列
    24×24 命中区的透明按钮（可点击、可聚焦），每个按钮内是 4px 宽的圆角竖块（当前项高 16px、
    `foreground/70`，其余高 6px、`muted-foreground/35`，hover 加深）；当前项 `aria-current="true"`；
    每项 Tooltip / `aria-label` 含「第 N 条 + 预览」（空文本用「（无文本消息）」兜底）；点击该项
    立即跳转；整列居中右侧（高度 `26n + 6`，每条最多占满可用高度减去上下留白），不占容器、不遮气泡。
  - **放不下 → 纵向窄胶囊**：保持纵向三段（上一条 / 计数 / 下一条），宽度再收窄：
    高度约 87px（`px-0.5 py-1` + 上一条 24 + 计数块 25 + 下一条 24 + gap 4 + 边框 2）；
    宽度 `min-w-8`（约 32px，比早先 `min-w-11` 的 44px 再窄一档），左右内边距 2px；
    计数块**数字上下排列**：上面是当前第几个、中间 1px 细分隔线（`w-3 bg-border`，`aria-hidden`）、
    下面是总数（`text-2xs leading-none tabular-nums`）；3 位数总数（如 `105`）仍收在 32px 内，
    4 位以上按内容自然增宽（正文预留按 `1000` 起 34px 保守计算，实际胶囊宽度由等宽数字决定，
    约 32–33px）；`ChevronUp` 上一条 / 计数按钮（`w-full`、
    无图标，点击打开 DropdownMenu 目录）/ `ChevronDown` 下一条；上一条 / 下一条 24×24 命中区，
    计数按钮约 26×25；边界按钮用 `aria-disabled` 保持焦点可停留、点击不跳转，且不使用 `pointer-events-none`
    （保证禁用态 Tooltip 仍可悬停显示）；计数按钮带包含
    当前/总数的完整 `aria-label`（如「跳转到用户消息（当前 105/105）」）与 Tooltip；
    目录项显示序号 + 折叠空白后的 120 字符预览（最多 2 行，标题给完整预览；空文本显示
    「（无文本消息）」），当前项 `aria-current="true"` + `Check`；目录仅在打开时渲染条目。
    点击任一项立即跳转（停止自动贴底跟随）。胶囊与指示块各为独立分支（`CapsuleNav` 子组件持有
    `menuOpen`），形态切换时菜单状态随卸载重置，切回胶囊不会自动弹出。
  - **共同布局与边界**：固定在对话区右侧居中（不随内容滚动），外层撑满对话区高度；右侧偏移 =
    经典滚动条宽度 + 8px，不遮挡滚动条；内容区右侧预留随形态切换：`pr-12`（指示块 / 0–1 条，
    第 2 条出现不横向跳动）与胶囊的动态预留 `userNavCapsuleReservePx(total)`（按总数位数计算
    胶囊宽 `max(32, 6 + 7×位数)` + 右侧偏移 8 + 间距 12：总数 ≤999 为最小 52px；1000–9999
    为 54px；100000 为 68px，继续按位数加宽；880×600 实测气泡与导航无重叠）；
    指示块 / 胶囊内轨都有 `max-h-full + overflow-y-auto`（滚动条隐藏），极端矮对话区也能滚动访问按钮。
  - **激活跟踪**（`lib/user-message-nav.ts` `activeUserOrdinalAtScroll`）：滚动时用虚拟列表
    `measurementsCache` 按「最后一条 `start <= scrollTop` 的 user 行」确定当前提问（不逐帧查询 DOM /
    不强制同步布局），这样在两条提问之间的超长助手回答中段、视口内没有 user 行时仍停在本轮提问；
    贴底时固定最新一条；切会话、新用户消息（仅在贴底跟随时）自动校正。
  - **跳转与落点**：`virtualizer.scrollToIndex(sectionIndex, { align: "start", behavior: "auto" })`
    （立即跳转；避免窗口未聚焦时平滑滚动被节流）；320ms 落点结算：真正到底（distance ≤ 4）才恢复
    贴底跟随并激活最新一条，否则保持不跟随并按实际滚动位置推导激活项（中间行被 clamp 到底部也正确）；
    跳转保护期不被中间 scroll 事件改写，`wheel` / `touchstart` / `pointerdown` / `keydown` 用户交互
    立即取消保护；`回到底部` 点击同步激活最新一条。
  - **性能**：用户消息预览按 entry 对象 WeakMap 缓存，生成时逐 code point 扫描到 120 即停；
    目标列表引用在流式助手更新时保持稳定；`UserMessageNav` / `CapsuleNav` 轻量，目录条目仅在打开时挂载。
- Sidebar 可折叠（默认展开 240px）；折叠后左栏整体消失（含状态卡）、主区铺满整窗，
  收起按钮原地变成展开按钮。**折叠状态持久化到 `localStorage`**（`pi-gui-sidebar-collapsed`）：
  dev 下每次 HMR 都会重置组件状态，不存的话用户会觉得「按钮时好时坏」。
- Chat 居中，最大阅读宽度 ~46rem，长内容可滚动。
- **空会话（新建后没有消息）时输入框在会话区垂直居中**（§7.1.1）。
- 消息流自底向上滚动；用户滚动到上方时不强制跳底（「回到底部」按钮）。
  「回到底部」按钮 `z-30` 压在展开后吸顶的过程折叠标题（`z-20`）之上，矮对话区也不被遮挡。
  **工具执行期间的输出增长同样保持贴底**：`tool_execution_update` 只改卡片内部文本、
  不改 `entries` 引用，只监听 entries 会停在旧位置；因此用 `ResizeObserver` 观察内容
  高度，跟随状态下内容一长就滚到底（与 TUI 行为一致）。
- **直接执行命令**：输入框内容以 `!` 开头时进入 bash 模式（对齐 TUI）：不发给模型，
  而是走 RPC `bash` 直接执行，输出**进入会话上下文**。运行中在消息流末尾显示临时
  「直接执行」卡片（命令、运行中实时输出、可中止）；**正常结束后立即转为与 Pi 历史
  同构的 `bashExecution` 消息条目**（同一 `BashCard` 外观、无关闭按钮），按时间顺序
  留在消息流里，后续新消息排在它后面 —— 不再作为页尾临时卡片一直钉在输入框上方，
  也避免新消息到来时在空态 / 非空两棵渲染树间切换造成闪烁。只有 IPC 失败才保留
  可关闭的错误卡片。
  `!` 后面为空时不发送（文本回填输入框）；超过 8000 字符**拒绝执行**（截断会变成
  另一条命令）。**生成中仍可执行 `!command`**：提交分流时 bash 输入绕过 steer / follow-up
  走普通发送通道（否则会被当普通文本发给模型），Pi 的 `bash` 与当前回合并行执行，
  结果由 Pi 在 `agent_end` 后按顺序补入上下文。生成中空输入框的占位符会说明
  `!command` 可直接执行；输入以 `!` 开头时右下提示切换为「直接执行、不打断本轮」。
  `!` 必须在第 0 列（前导空白按普通文本，Composer 不得先 trim 再判 bash）。
- **生成中执行扩展斜杠命令（M110）**：Pi 的 `/` 扩展命令（`get_commands` 中 `source: "extension"`）
  在 `prompt()` 内先于流式检查执行，**不能**通过 `steer` / `follow_up` 排队（Pi 会报
  `Extension command "/xxx" cannot be queued. Use prompt() or execute the command when not streaming.`，
  见 Pi `docs/rpc-commands.md`）。因此生成中提交时按输入框原文第 0 列 `/name`（`name` 取第一个空格前、
  区分大小写）匹配当前扩展命令列表，命中则绕过 steer / follow-up 走 `onSend` → `prompt`
  （不传 `streamingBehavior`），让 Pi 立即执行；前导空白 / 未知斜杠 / prompt 模板 / 技能仍按普通消息
  走 steer / follow-up。若命令列表过期漏判、`steer` / `follow_up` 仍返回上述错误，则 usePiAgent 自动
  回退到 `prompt` 重试一次。输入以扩展 `/命令` 开头且生成中时，右下提示改为「扩展命令会在本轮运行中
  立即执行，不影响当前生成」。发送给 Pi 的文本保留输入原文（发送入口只以 `trim()` 判空，
  不 trim 后再发），保证前导空白 / 尾随换行与第 0 列识别规则在路由与 Pi 侧一致；引导 / 跟进
  与回退 prompt 均在 `App` 发送入口记录到输入历史（M110 评审修复）。
  `!command` 状态**按运行时保存**：在后台运行时里执行 `!command` 后切到别的会话，
  运行中卡片 / 完成结果不会串到新会话；切回去仍能看到，中止按钮只作用于所属运行时。
  运行时把「`!command` 正在执行」算作有任务，切走不会被回收杀掉。前台完成的结果
  直接追加为当前会话的 `bashExecution` 消息；后台完成保留卡片兜底，切回加载历史时
  若历史快照（`get_entries` 重建）已带回同一条结果（`bashExecutionMatchesResult`）则去重清除卡片。
  同一个运行时同时只允许一条 `!command` 在跑，已有命令运行时再次提交仍拒绝并提示先中止或等待。
- **输入框历史命令**：`↑` / `↓` 浏览本次运行内发送过的内容（含引导 / 跟进与 `!command` 直接执行，
  共用同一份历史）。**历史保存发送原文**（只以 `trim()` 判空，不裁剪前后空白 / 换行；去重按原文完全相等），
  保证 `↑` 重放与当时发给 Pi 的文本一致。语义与 shell 一致：`↑` 到最早一条停住、`↓` 越过最新一条回到
  进入浏览前的草稿；连续重复的内容不重复记录，上限 100 条。只有补全面板关闭、
  且（`↑` 时）草稿为空或光标在首位时才接管方向键，不抢多行草稿内部的移动。
  历史**只存内存**：跨重启的历史属于会话内容，由 Pi 的会话文件承载（§9.2 不允许
  把业务数据塞 localStorage）。
- 键盘：`Enter` 发送（空闲时发送键设置决定 Enter / Cmd/Ctrl+Enter；生成中 **Enter 始终按当前引导 / 跟进选择发送，`Cmd/Ctrl+Enter` 发送相反语义**（当前跟进 → 引导、当前引导 → 跟进，不依赖发送键设置））、`Shift+Enter` 换行、`Esc` 停止生成（先 `clear_queue` 并按 TUI 规则把排队文本恢复到输入框，再中止）、**`Alt+Up` 召回全部排队消息到输入框**（对齐 TUI `app.message.dequeue`，优先于补全面板与历史 `↑`；Windows 上照用 `Alt+Up`，不额外绑定 TUI 的 `Alt+Q` —— Windows Terminal 的快捷键保留问题在 Electron 窗口内不存在）；
  `Ctrl/Cmd+P` 下一个模型、`Shift+Ctrl/Cmd+P` 上一个模型、`Shift+Tab` 循环思考等级
  （`Shift+Ctrl/Cmd+Tab` 反向）。`Shift+Tab` **只在输入框内生效**，其它位置保留平台的反向焦点导航；
循环键在**模态（对话框 / 扩展提问抽屉）打开或设置页时不生效**，且已被内层消费的按键（如补全面板的
Tab）不再重复消费。
- **输入框补全**（`ComposerPalette`）：
  - `/` 在**文本开头**触发命令面板：候选来自 RPC `get_commands`（扩展命令 / prompt 模板 / 技能），
    末尾再附上「应用动作」——Pi 的内置 TUI 命令（`/settings`、`/hotkeys`…）在 RPC 下不可执行，
    与其列出来点了没反应，不如给出我们真能做的（清单与映射见 §7.13）。
    选中命令插入 `/name `，由用户补参数后回车发送（Pi 侧负责展开 skill 与模板）。
    应用动作的**标签一律使用与 TUI 对应的英文斜杠命令名**（`/compact`、`/copy`、
    `/export`、`/fork`、`/clone`、`/tree`、`/reload`、`/trust`、`/session`、`/new`、
    `/name`），右侧说明才是当前语言的描述 +「应用动作（本机执行）」——中文界面下也能
    直接敲 `/copy` 等英文命令用键盘筛选并回车执行。过滤同时匹配英文命令名、动作 id
    （如 `rename`、`sessionInfo`）与本地化说明，不破坏原有中文搜索。提交时也识别键入的
    应用动作命令（`parseAppActionInput`）：`/compact <说明>` 预填压缩指令，`/name <名称>`
    预填重命名对话框，其他动作仅接受精确命令；与 Pi 命令同名时精确输入让应用动作排前，
    避免回车插入同名 Pi 命令。
  - `@` 在行首或空白之后触发文件面板：候选是主进程列举的 workspace 文件
    （跳过 `node_modules`/`.git`/`dist` 等与二进制扩展名），选中插入 `@相对路径`；
    含空格的路径用 `@"…"` 形式。
    **`@` 面板文件列表刷新（M112）**：打开面板（进入 mention 触发）时立即调用主进程
    `listWorkspaceFiles(runtimeId, force=true)`（绕过 5s 缓存与在途旧扫描，本地与远程同步支持）；
    面板保持打开期间，查询变化后 250ms 防抖重扫一次，并每 2s 轮询重扫一次（解决「@ 打开期间
    目录里又出现新文件」看不到的问题；远程没有 inotify，本地/远程统一走 force 重扫，渲染层在途计数去重：仅 2s 轮询在已有在途刷新时跳过，打开面板 / 查询防抖等显式触发
    总是立即发起并作废旧在途，由请求序号与主进程 `force` 保证旧结果不覆盖；保证刚加入当前目录的文件立即/自动可见。
  - **`@` 的展开在主进程完成**（`file-mentions.ts`）：发送前把 `@路径` 换成 Pi TUI 同款的
    `<file name="绝对路径">\n内容\n</file>`。RPC 模式不接受 `@file` 命令行参数，
    所以这一步只能自己做；并且只有主进程能安全地做越界校验与大小上限。
    单文件 256KB、单次合计 512KB 为上限，越界 / 不存在 / 二进制一律**保留原 token**，
    原因写入 stderr 诊断。
  - 面板：`↑↓` 选择、`Tab`/`Enter` 确认、`Esc` 关闭（只关面板，不中止生成）；
    面板只消费 `Tab` 与**无修饰键**的 `Enter`；`Cmd/Ctrl+Enter` 仍落到发送（生成中按相反语义），
    `Shift+Enter` 仍落到换行。无匹配时面板不出现（含应用动作也要一起过滤）。
  - **高亮项滚动**：`↑↓` 循环、过滤或鼠标悬停改变高亮后，若高亮项在列表可视区外，
    自动调整列表自身 `scrollTop` 把它完整滚入可视区（在绘制前生效，首项 ↔ 末项循环时同样生效）；
    列表可见高度变化（扩展抽屉 `dense` 切换、窗口缩放、字号变化）时也要重新滚入。
    列表面板必须是外层 `max-h-[200px]/[130px]` 裁剪容器里的纵向 flex 子项
    （`min-h-0 flex-1 overflow-y-auto`，不用固定的 `max-h-56` 当实际可视区），
    使滚动容器的矩形等于真实可见区域；只滚列表面板自身，
    **不得用 `scrollIntoView`** 带动外层对话区 / 输入区滚动（§7.11 空间分配）。
- **输入区默认给两行高度**（`min-h-[46px]`）：一行高看起来像搜索框，不像「写任务」的地方。
  占位符用**常规字重**（`placeholder:font-normal`）与更浅的颜色（`muted-foreground/60`）——
  占位符加粗会让空白状态看起来像已经有内容。
- **输入区的结构**：一个边框容器装两行（内边距 20px 级，与原型 `composer-a.svg` 对齐：
  文字区 `px-5 pt-4`、元信息行 `px-5 pb-3.5`，**两行之间不画内部分隔线**，靠留白分层）—— **上一行写字**（整宽 textarea），
  **下一行是元信息 / 动作行**：左侧模型、思考等级（生成中再加「引导 / 跟进」胶囊），
  右侧发送（生成中为「追加 + 停止」）。这样文字永远占满整宽，控件不挤压输入。
- **输入区的视觉状态**（`Composer.tsx`，按状态给反馈，不让用户猜）：
  | 状态 | 视觉表现 |
  |---|---|
  | 空闲 | **浮起白卡**：`rounded-[14px]` + 1px 边 + `0 2px 6px rgba(24,20,16,.08)` 阴影；发送按钮为**幽灵图标**（无底色） |
  | 聚焦 | 描边转 `ring` 色 + `ring-[3px] ring-ring/15` 外圈光晕 + 阴影上浮到 `0 4px 14px .16`：**只改边框颜色不够，实测看不出来** |
  | 有内容 | 发送按钮变成实心 `primary`，轻微按下动效（`active:scale-95`） |
  | 生成中 | 元信息行出现「引导 / 跟进」**单胶囊**（图标 + 当前值，点击循环切换，tooltip 解释两种语义）；右侧变成「追加 ↑ + 停止 ■」；占位符同步说明当前语义 |
  | 有排队 | 输入框上方一排 chips：模式图标 + 语义标签 + 截断文本，引导用强调色、跟进用弱色；附「清空队列」与 `Alt+Up 召回编辑` 提示 |
  | 补全面板 | 与输入框**同宽**的浮层（`bg-popover` + 更强阴影，视觉上更「浮」）；选中行除底色外加**内嵌左缘强调条**（深色下 `--accent` 与卡片底色太接近，只靠底色看不出选中）；高度受限（常规 200px / 抽屉开着 130px）并内部滚动 |
  | 扩展提问抽屉 | 同样是输入框上方同宽卡片，边框用 `ring` 色提示「在等你回答」 |

  - 禁用态**不要用灰底**：`bg-muted` 的方块看起来像「坏了」，应退成幽灵图标（`text-muted-foreground/40`），
    语义是「现在还不需要按」。
  - 所有贴在输入框上方的浮层必须与输入框**严格同宽**：此前各处外层写了 `px-1`，
    导致面板比输入框窄 4px，视觉上错位。
  - **生成中的语义切换不做两段式控件**：它是「当前会把这条投递到哪儿」的状态，
    两段式在输入框里太抢眼（实测显得杂乱）。改成一个可点击循环的胶囊，
    位置在元信息行左侧，与模型 / 思考同属「这次会怎样」的信息层。
- **发送提示与组合键（§7.1 页脚）**：输入框下方的发送提示固定为：
  - 空闲：`Enter 发送 · Shift+Enter 换行`（发送键设为 `Cmd/Ctrl+Enter` 时沿用旧提示，空闲 Enter 只换行）；
  - 生成中、模式=跟进：macOS `Enter 发送 · Shift+Enter 换行 · Cmd+Enter 引导`；其他系统 `… · Ctrl+Enter 引导`；
  - 生成中、模式=引导：macOS `Enter 发送 · Shift+Enter 换行 · Cmd+Enter 跟进`；其他系统 `… · Ctrl+Enter 跟进`。
  生成中 `Enter` 始终发送当前选择，`Cmd/Ctrl+Enter` 发送**相反**语义（当前跟进 → 引导、当前引导 → 跟进），
  不受发送键设置影响；空闲时发送键设置决定单独 `Enter` 是发送还是换行（`Cmd/Ctrl+Enter` 仍可发送）。
  - 页脚右侧只保留 `!command` 直接执行 / 排队上下文提示（按需出现）与独立的「终端」按钮（§7.15）；
    不再常驻 `Esc 停止` 或当前语义说明（含在左侧发送提示里）。
- **生成中的发送（steer / follow-up）**：运行中 `prompt` 必须显式声明 `streamingBehavior`，
  否则 Pi 直接拒绝。输入区因此提供两种语义，靠一个小切换控制本次发送：
  - **引导（steer）**：本轮工具调用结束后立刻插入，能马上改方向（默认）；
  - **跟进（follow-up）**：等 agent 自己停下来后再投递，适合补充后续任务。
  - 默认值来自设置（`interaction.streamingSendMode`），在输入区切换会**写回配置**（沿用为默认），
    这样「我习惯哪种」只需表达一次。
  - 排队中的消息以 chip 挂在输入框上方，`引导` 用强调色、`跟进` 用弱色，
    顺序与投递顺序一致（引导在前）；旁边显示「清空队列」按钮与 `Alt+Up 召回编辑` 提示。
  - **Alt+Up 召回编辑**（TUI `app.message.dequeue` 同逻辑，`clear_queue`）：清空全部排队消息并把
    `steering`（先）与 `followUp`（后）逐条用空行 `\n\n` 连接，放在**当前草稿之前**（与草稿也用 `\n\n` 分隔；
    纯空白草稿不参与拼接），光标落到末尾并退出历史浏览态；不中止当前生成。恢复后顶部轻提示
    「已恢复 N 条排队消息到输入框」；无排队时提示「没有可恢复的排队消息」且不改草稿；
    连按（`event.repeat`）与在途请求去重；无排队消息时原样返回草稿（纯空白草稿也不能被吞）。
    该键在补全面板 / 普通历史 `↑` 之前消费（只认单独 Alt+Up，带 Shift/Ctrl/Cmd 的不触发）。
    「清空队列」按钮复用同一 TUI 顺序与分隔规则，恢复请求的拒绝统一走 `catch` 兜底。
  - **停止 / Esc 的收尾顺序**：先 `clear_queue`，再等 `abort` 响应（仅 `Unknown command` 之外的失败不阻断本地收尾；等待上限 1.5s），
    并在入口 / 清队列后 / abort 后校验 runtimeId 与 `agent_start` 轮次守卫：被新轮或切运行时超越的迟到 stop
    不 abort、不清 streaming、不回填旧队列；正常停止后仅在焦点空闲（body / 自身 / 停止按钮）时把焦点还给输入框，
    已移到其它控件时不抢焦点。
  - 生成中占位符随语义变化（「输入引导…」/「输入跟进…」），并提示 `!command` 可直接执行，
    避免用户猜当前会走哪条；输入以 `!` 开头时右下提示改为「直接执行、不打断本轮」，
    说明 `!command` 不进入 steer / follow-up；输入以扩展 `/命令` 开头时右下提示切换为
    「扩展命令会在本轮运行中立即执行，不影响当前生成」（M110）。
  - 发送提示（页脚左侧）随「空闲 / 生成中模式 / 系统平台」切换（见 §7.1 页脚三条）；不再单独显示常驻语义说明。
- **工作指示**（`WorkIndicator`，输入框**外**的左上方，§7.1）：
  - 方形进度环：**与 Pi TUI 同款** —— 14px 圆角方框的**边框**上有一段高亮绕四边走
    （SVG `stroke-dasharray="8 42"` + `stroke-dashoffset` 动画，周长约 50，1.3s 一圈）；
    不需要百分比，只表达「在跑」。左边缘与输入框卡片**严格对齐**：外层复用它那套
    `px-6` + `max-w-[46rem] mx-auto`，指示器自身**不加水平内边距**（早先多 4px，实测发现）；
  - 一句话：每轮工作**开始时**随机取一句（`lib/work-phrases.ts`，28 句，
    正经 / 自嘲 / 摸鱼 / 技术梗混排），文字上有**金属光泽**左右扫过
    （`.metal-sheen`：渐变裁到文字 + 背景位移，3.2s 一轮）；
  - 只在 `streaming || compacting` 时渲染，空闲时整块不存在（输入框不会上下跳）；
  - 连着两轮不重复同一句；`prefers-reduced-motion` 下动画全关（文字退为静态弱色）。
  - 文案全部走 i18n 字典（`work.phrase1..28`），中英各一份（§18）。
- 会话列表按 **机器分区 → Workspace → 会话** 三级（§7.7）；只有一台机器时机器分区整行不显示。
- 主区顶行图标：`🗀` 打开文件夹、`⌨` 打开系统终端（§7.8），`{}` 打开 System Prompt 弹窗（§7.8），
  `⚙` 打开设置页（§7.6）。图标语义见 §7.5，不重复复用。
- **状态卡**（左栏底部）承载连接态、吞吐、缓存命中率、上下文占用与扩展 `setStatus` 文本（§7.9）；主题 / 语言入口在主区顶行（§7.5）；
  原来的 36px 状态栏已整条移除，**压缩按钮不再存在**（压缩入口只剩 `/` 面板的应用动作）。
- **模型选择与思考等级放在输入框内的顶部控件行**（`ComposerSelectors`），视觉上属于输入区而不是状态卡；
  模型名左侧固定显示**提供商徽标**（等宽小字 + 弱背景），因为不同 provider 的同一模型名计费与额度不同。

### 7.2 视觉风格（极简 + 深浅色，基于 shadcn/ui）

- 组件统一使用 shadcn/ui（button / input / textarea / dialog / dropdown-menu / collapsible / tooltip / slider / switch 等），保持干净、克制的排版。
- 通过 shadcn 的 CSS 变量主题 token（`--background / --foreground / --border / --muted / --primary / --accent / --destructive` 等）实现深浅色。

#### 三层明度（颜色分区的唯一手段）

| 层 | token | 用途 | 浅色 | 深色 |
|---|---|---|---|---|
| canvas | `--canvas` | 侧栏、品牌行、状态卡所在层 | `40 12% 95.5%` 暖灰 | `240 8% 5%` |
| surface | `--background` | 主区（消息流 / 输入区） | 纯白 | `240 6% 9%` |
| sunken | `--muted` | 卡片、diff、代码块、状态卡 | `240 5% 96%` | `240 4% 14%` |

- **canvas 恒暗于 surface**：两套主题里「主区是抬起的那一层」语义一致。
- 状态卡在浅色下比 canvas 再深一阶（`--canvas-sunken`），深色下反向提亮一阶 —— 它是「canvas 上的一块下沉面板」。
- **边框只给少数元素**：`Composer` 与欢迎页主入口卡片（带边框 + 阴影的抬升元素）、浮层（dialog / popover / dropdown / tooltip）、
  以及主区顶行下方的那一条分割线。工具卡与 diff 一律用明度差，不再画边框。
  - 消息流里的小块同理**一律无边框**：思考块、`!command` 卡片、压缩卡片、重试卡片都只用
    `bg-muted/*` 的明度差；错误 / 等待这类状态改用**左侧 2px 竖条**（红 / 琥珀）表达，
    不再画一整圈边框。代码块内嵌仍用 `--code-bg` 底色。
- 工具卡片：`bg-muted/40` 圆角无边框；错误态只加左侧 2px `destructive` 竖条。
- diff：自带一层 `--code-bg` 底、无边框；文件头靠更深一档的底色区分，不画线。
- 深色：近黑底、低饱和、高对比代码块；浅色：白底、低饱和、大量留白。
- 默认跟随 `prefers-color-scheme`；**主题入口只有两个：主区顶行的主题菜单（§7.5）与设置页「外观」**。
  - 两者**写入同一份配置**（`config.theme`），不存在两套真源。
  - 状态卡**不再放主题按钮**（它属于「运行状态」，混进主题切换后一行更挤，且与顶行重复）。
  - 语言入口同样在顶行（菜单）与设置页各一个，写同一份 `appearance.language`（§18）。
  - 配置变更通过 `config:changed` 广播，两处 UI 同步更新，不会出现一处深色一处浅色。
- 字号由设置项控制（§7.6）：通过 CSS 变量 `--font-size-message` / `--font-size-code` 下发，组件不得写死字号。
- **排版要分层次**（这轮优化的核心）：不允许「到处 12px + 同一字重」。
  | 角色 | 类名 / 用法 | 字号 / 字重 |
  |---|---|---|
  | 左栏品牌行（图标 32px + 名称） | `.t-display` | **20 / 600**，字距 `-0.015em` |
  | 空态大标题 | `.t-display` | 15.5 / 600，字距 `-0.015em` |
  | 欢迎页品牌名（32px 图标旁） | `.t-display` | 18 / 600，字距 `-0.015em` |
  | 机器分区标题（本机 / 主机名） | `.t-section` | 11 / 600，字距 `0.06em` |
  | 设置分类、抽屉头 | `.t-section` | 11 / 600，字距 `0.08em`，前带 2px 短竖条 |
  | 标签（工作区名、设置名、按钮） | `.t-label` | 12.5 / 500 |
  | 会话名 | `.t-label` | 12.5 / 450 |
  | 元信息（时间、计数、耗时、字数、提示行） | `.t-meta` | 11 / 400，`tabular-nums` |
  | 工具名 / 命令 / 路径 / diff / 状态卡数值 | `font-mono` | 12（diff 行 11） |
  | 消息正文 | `.message-prose` | 14（默认，设置项可调 12–18）/ 450，行高 1.55 |
  | 输入框占位与正文 | — | 14 / 450 |
  | 徽标（提供商、`SSH`） | — | 9–9.5 / 500（比正文更小是徽标的例外） |

  - 正文 `body` 用 **450**，消息正文 `.message-prose` 同样 450 + 行高 1.55。
    **全屏只允许两档加粗**：标签 500、标题 600。正文一旦也从 500 起步，
    整屏都是「半粗」，标签与标题就失去了分量（用户实图反馈，已改）。
  - `.t-label` 固定 500；组件里不要再随手写 `font-semibold`（只留给弹窗标题与错误页大标题）。
  - 字号刻度固定为 **11 / 12.5 / 14 / 15.5**（Tailwind 里 `2xs / xs / sm / base`），不要写 `text-[0.6875rem]` 这类任意值。
  - **不要用 `antialiased`**：它在 macOS 上把字压得更细，正是「字偏细」的来源。
  - 层级优先靠「字号 + 字重 + 字距 + 结构」（细线、短竖条、徽标），不靠颜色：主色仍是黑/白。
- **哪些文字可以选中**（不是全应用都能选，也不是都不能选）：

  | 类别 | 举例 | 行为 |
  |---|---|---|
  | 内容（可选中、可复制） | 消息正文、代码块与行内代码、diff、工具输出与参数、System Prompt、错误原文、扩展提问的题干、通知文本 | `user-select: text` + `cursor: text`（`.selectable`） |
  | 操作（不可选中） | 品牌行、主区顶行、侧边栏会话名与分组、状态卡、按钮 / 菜单 / 标签、设置项文字、时间与计数等元信息 | `user-select: none` + `cursor: default`（按钮可 `pointer`） |

  - 实现：`body` 默认 `user-select: none; cursor: default`；用 `.selectable` 显式打开，
    `pre` / `code` / `kbd` / `samp` 与表单控件始终可选（它们永远是内容）。
  - **diff 的行号**保持 `select-none`：复制 diff 时不应把行号一起带走。
  - 新增组件时先判断「这是内容还是操作」，再决定要不要加 `.selectable` —— 默认不加。
- **信息密度**：层级变清楚之后不要再把字号往上堆，否则一屏放不下几句话：
  - 正文行高固定 **1.55**（1.7 在 15px 中文下太占高度），块间距 `mt-2.5`、列表项间距 `space-y-0.5`；
  - 消息流条目间距 `space-y-3`、容器内边距 `py-4`；
  - 工具 / 思考 / 压缩 / 重试卡片：外边距 `my-1.5`、头部与内容内边距 `py-1.5 / py-2`；
  - **代码块字号跟随 `--font-size-code`**（用户可在 11–16 之间调），不要写死 `text-sm`；
  - 消息字号仍由设置项控制（12–18，**默认 14**），组件只消费 `--font-size-message`。
- 消息里的标题用 `font-medium`（靠字号分层），行内 `strong` 从 700 收到 **600**：
  正文 450，600 已足够形成重读对比，再多就变成一片黑块。

#### 7.2.1 动效（必要且克制）

动画只用于「说明发生了什么」，不做装饰。统一用 CSS transition（Tailwind `transition-*`），
**不引入动画库**；一律尊重 `prefers-reduced-motion: reduce`（此时所有时长归零，只保留状态变化）。

| 交互 | 动效 | 时长 / 曲线 |
|---|---|---|
| 侧栏收起 / 展开 | 宽度 240↔0，主区宽度联动 | 200ms ease-out（与实现一致） |
| 机器分区 / 工作区折叠 | 高度过渡（`grid-template-rows: 0fr↔1fr`）+ chevron 旋转 | 150ms ease-out / 120ms |
| 会话切换 | 激活 pill 的背景色 | 120ms ease |
| 消息进入 | `opacity 0→1` + `translateY(4px→0)`（已有 `animate-fade-in`） | 140ms ease-out |
| 工具卡展开 / 思考块 | 高度过渡 | 150ms ease-out |
| Composer 聚焦 | 边框 + ring + 阴影颜色过渡 | 120ms |
| **空态 → 底部停靠** | Composer 位置过渡（§7.1.1） | 220ms ease |
| 补全面板 / 扩展抽屉 | 淡入 + 上移 6px；退出 120ms | 160ms ease-out |
| Toast / 通知 | 右侧滑入 8px + 淡入 | 180ms |
| 主题切换 | 背景 / 文字 / 边框颜色 | 200ms ease |
| 压缩 / 重试卡片 | 淡入 + 呼吸点 | 140ms |

- **流式文本不做任何位移动画**（只追加，否则会抖）；等待态用 1.2s 呼吸点。
- 抽屉 / 浮层不得用 `animate-in` 的缩放，只做淡入 + 位移。
- **全局媒体查询**（`globals.css` 末尾）：`prefers-reduced-motion: reduce` 下所有元素的 transition / animation
  时长压到 0.01ms 且只播一次；`prefers-contrast: more` 下加深 `--border` / `--muted-foreground` / `--ring`；
  `forced-colors: active` 下补 `.window-control` 边界与 `:focus-visible` 系统 Highlight 轮廓。

### 7.3 消息渲染

- 用户消息：右对齐卡片或左对齐无框，简洁。
- Assistant 消息：Markdown（GFM），代码块带语言标签 + 高亮 + 复制按钮。
- **Markdown GFM 自动链接修复（M113）**：`react-markdown` 的 `remark-gfm` 自动链接字面量会把
  紧跟 URL 的非 ASCII 标点（`。，、`）乃至强调闭合符一起吞进链接（`**https://x**。` 渲染成
  字面 `**` + 链接包含 `**。`）。`MarkdownContent` 在解析前用纯函数 `normalizeGfmAutolinks`
  （`lib/markdown-autolink-fix.ts`）扫描 Markdown：把裸 `http(s)` 改写为 `<url>`、`www.` 改写为
  `[www…](http://www…)`；维护 `*`/`**` 未闭合栈（CommonMark 左右定界），URL 尾部带匹配闭合符时
  还原闭合符，闭合符后紧跟字母/数字时用零宽 `\uFEFF` 让强调正确闭合；剥离 URL 尾部的 ASCII 句读
  / 不配对括号并放回链接之后（闭合符前）；在非 ASCII 标点处截断 URL。扫描器跳过围栏代码块
  （关闭围栏后只允许空白）、缩进代码块（4 空格 / Tab）、行内代码、引用定义行、链接标签与目标，
  仅对合法 HTML 标签 / 注释 / `<scheme:…>` 自动链接整体跳过；不触碰显式链接与代码里的文本。
- 思考块：折叠面板「思考过程」，默认收起。
- **turn 内的过程折叠**（`lib/chat-sections.ts`，规则定稿 2026-12-07）：
  - 以 user 消息切 turn；
  - **带文本输出的助手消息永远可见**，即使它同时带工具调用 —— 文本是给人看的内容，
    折叠掉等于丢信息（用户实测过「有工具调用也有文本输出的被折叠了」）；
  - turn 内连续的「纯过程」消息（只有工具调用 / 思考，**没有文本**）收进一个折叠区；
  - 纯文本的消息永不折叠；没有工具调用也没有思考的区块不成区；
  - 整轮都没有文本时（`工具→工具→工具`），整轮就是一个折叠区；
  - 折叠区标题 12.5px：`N 条过程消息 · M 次工具调用`。**N 只统计会产出节点的条目**：
    `toolResult` 会并进对应工具卡片、`MessageItem` 对它不渲染，计入就会「标题写 5 条、
    展开只有 2 条」（实测）；**有工具正在执行时**改为
    `正在执行：bash`（多个用 ` · ` 连接）并带呼吸点 —— 收起来后看不到工具卡，
    静态计数会像卡死；
  - 默认收起，展开后按原顺序渲染（内部工具卡 / 思考块仍各自可折叠）。
  - **展开后的标题条吸附在聊天区顶部**（`sticky top-0`，带底色与轻阴影）：过程内容再长，
    滚到任意位置都能直接点「收起」，不用先滚回分组起点；标题条显示向右/向下箭头与
    「收起」文字。虚拟列表行据此用 `top` 而非 `transform: translateY()` 定位，
    否则被 transform 的祖先会让 sticky 偏移。
  - **收起后把标题条拉回视口顶部**（`lib/chat-scroll.ts` 的 `revealCollapsedHeaderScrollTop`）：
    内容高度骤减时避免标题条跳回视口上方、用户找不到刚收起的分组。
  - **切换展开态时冻结贴底跟随**：展开/收起前先阻止 ResizeObserver 自动滚到底部
    （否则长分组展开瞬间 `scrollTop` 会被拉到最底），保持点击时的滚动位置；
    两帧后按真实距底距离恢复 `following`（超出阈值就显示「回到底部」）。
  - 为什么不做「按分割点切两半」：那样分割点之后的带文本消息会被一起收进去，
    而整轮无文本的 turn 又完全不会折叠（两种形态都实测出现过）。
）+ 少参数时的其余参数 |
  | 其他 | 工具名 + 首要参数 | 参数 JSON + 输出 |

  - **运行中 / 成功 / 失败必须一眼可见**：`bash` 非零退出时 Pi 会在输出末尾追加
    `Command exited with code N` 并把结果标为 error，界面据此显示退出码。
  - **图片**：`read` 图片文件时结果里有 image 块。展示载荷会把 base64 清空（§7.9 性能），
    数据留在主进程的 LRU 图片缓存里，渲染层凭 `omitted.ref` 调 `piApi.getImage(ref)` 取回：
    展开时显示**缩略图**（右下角标大小），点击打开**大图模态**（Esc / 关闭退出）。
    缓存淘汰后取不到，则显示「图片已省略」占位。
  - 渲染层只能凭 ref 取图，**不能传任意路径**，因此不构成任意文件读取（§10）。

### 7.4 Diff 视图

- `edit` 工具结果携带 Pi 已经算好的 unified `patch`，直接解析渲染（绿=新增、红=删除、行号、`@@` 块头、±N 统计）。
  不自建 diff 算法：Pi 的 patch 与它实际写入文件的结果完全一致。
- `edit` 卡片的顺序是**先 diff、后参数**：`oldText/newText` 与 diff 表达的是同一件事，
  但 diff 才是人能读的那份；参数 JSON 顶在上面会把 diff 挤出可视区（实测）。
  有 diff 时参数区额外压缩高度，只作「原样参数」的留证。
- `write` 工具不提供修改前内容，**不做伪造差异**，而是把写入内容作为代码块展示（带行数）。
- 简洁呈现，不引入完整代码编辑器（后续可加「在编辑器中打开」）。

### 7.5 窗口与顶区（无边框）

**窗口创建（main）**

- **菜单栏**（`src/main/menu.ts`）：
  - **macOS 保留一个最小应用菜单**：应用名菜单（关于 Pi Cable / 服务 / 隐藏 / 退出）+ 编辑菜单（撤销 / 复制 / 粘贴 / 全选）+ 窗口菜单（最小化 / 缩放 / 前置全部窗口）。
    没有它会丢掉 Cmd+Q、Cmd+C 这类系统约定，菜单栏里也只有一个陌生应用名。文案用 Electron 的 `role`，跟随系统语言。
  - **Windows / Linux 仍然 `Menu.setApplicationMenu(null)`**：无边框窗口不显示菜单栏。
  - 「关于」面板的内容由 `app.setAboutPanelOptions` 提供（名称 / 版本 / 一句说明）；dev 下图标是 Electron 的，打包产物用应用图标。
  - macOS 的菜单标题取进程名（dev 下显示 `Electron`），打包产物里是 `Pi Cable`。
- macOS：`titleBarStyle: "hiddenInset"` + `trafficLightPosition: { x: 14, y: 13 }`，保留原生红绿灯，不自绘。
- Windows / Linux：`frame: false`，由渲染层自绘 `─ □ ✕`。
- 窗口尺寸：默认 **1180×820**，最小 **880×600**（推导见下表）；`backgroundColor` 取深色底避免启动白闪，`show: false` + `ready-to-show` 后再显示。
- 无边框窗口必须保留拖拽与缩放能力：不设 `resizable: false`，Linux 下若发现无法边缘缩放，退回 `frame: false` + 自绘 `resize` 区域实现。

**最小尺寸推导（为什么是 880×600）**

宽度取四个硬约束中的最大值：

| 约束 | 计算 | 结果 |
|---|---|---|
| Chat：侧边栏 + 最小可读正文 | 240 + 480（正文两侧 32px 边距 × 2） | 752 |
| Chat：侧边栏折叠态 | 0 + 568（主区顶行仍占 44px 高） | 612 |
| 设置页：分类导航 + 表单 | 240 + 640 + 两侧 48（`px-6`） | 928 |
| 主区顶行：收起按钮 + 四个工具图标 + 窗口钮 | ~520 | 520 |

→ 取最大值向上取整到 **880**。设置页表单在 880 下实际可用宽度为 880 − 240 − 48 = **592**，
  介于理想 640 与下限 520 之间，因此 880 仍成立（表单按 §7.6 弹性收缩）。

高度：

| 约束 | 计算 | 结果 |
|---|---|---|
| 主区顶行 + 输入区 | 44 + 110 | 154 |
| 至少可读三条消息 | 3 × 92 | 276 |
| 预留间距与「回到底部」按钮 | | 138 |

→ 合计 **600**。

两值写死在 main 的窗口创建处，aware 与渲染层布局保持同步；若以后调整侧边栏或表单宽度，必须同步重算本表。

**自绘顶区（`BrandBar.tsx` + `MainHeader.tsx`）**

```
macOS：左栏顶部（红绿灯下）        主区顶行 44px
┌────────────────┬──────────────────────────────────────────┐
│ ● ● ●          │  ▤                    🗀  ⌨  {}  ⚙      │
│                │                                          │
│ ▣  Pi Cable    │                                          │   ← 品牌在红绿灯「下方」
├────────────────┼──────────────────────────────────────────┤

Windows / Linux：无红绿灯，窗口按钮在主区顶行最右
┌────────────────┬──────────────────────────────────────────┐
│ ▣  Pi Cable    │  ▤               🗀  ⌨  {}  ⚙   ─ □ ✕  │
├────────────────┼──────────────────────────────────────────┤
```

- **品牌不再位于顶部横栏**：`▣ Pi Cable` 在左栏顶部，**与红绿灯同一列、位于其下方**
  （macOS 用 `pt-[44px]` 让位，不是横向错开），再往下才是 `＋新建工作区`。
  随侧栏一起移动；折叠侧栏时品牌隐藏。
- 品牌尺寸比正文大两档：**图标 32px、名称 20px / 600**（`.t-display`），整组在侧栏剩余宽度内横向居中。
- **拖拽**：左栏顶部与主区顶行都声明 `-webkit-app-region: drag`；所有可交互元素 `no-drag`。
- **双击**：双击顶区空白处切换最大化 / 还原（Electron 在 Linux 不自动提供，必须显式实现）。
- **主区顶行左侧只有收起 / 展开侧栏按钮**（与 Sidebar 双向同步）。macOS 上**没有左栏时**
  （折叠 / 启动中 / 错误页）顶行加 `pl-[92px]` 让开系统红绿灯（灯组右缘 ≈67px）；
  Windows/Linux 不需要。
- **窗口状态必须首帧主动拉取**：`window:state` 是推送，`did-finish-load` 那次推送早于
  React 挂载、会被丢掉；只订阅不拉取的话 `platform` 一直是 `unknown`，上面那条
  `pl-[92px]`（依赖 `isMac`）就不生效，折叠后按钮会压在红绿灯上，直到一次
  focus/blur 才恢复。因此 `MainHeader` 挂载时先 `onState` 订阅、再 `getState()` 补齐。

  右侧依次是 `🗀 打开文件夹`、`⌨ 打开终端`、`{} System Prompt`、`⚙ 设置`；
  Windows / Linux 在其后再放 `─ □ ✕`。
- **顶栏按钮 hover 背景统一**：图标动作（收起侧栏 / 文件夹 / 终端 / System Prompt / 设置 / 主题 / 界面语言）
  均以 40×44 外层作为命中区，实际 hover / 焦点视觉面是居中的 28×28 `rounded-md`
  （`headerIconButtonClass` / `headerIconSurfaceClass`），与界面语言按钮完全一致
  （不再出现 40×44 整块 hover 与 28×28 混用）；禁用态 `opacity-40`，焦点环 `ring-2` 落在 28×28
  视觉面上；设置页「返回」为 28px 高文字按钮；Windows / Linux 窗口控制按钮仍保持 44×44 整格 hover。
- `⌨` 是**系统终端入口**（§7.8：本机 / 远程 `ssh -t`）；内嵌终端的开关是输入框下方独立的「终端」按钮（§7.15），
  面板头部也保留「在系统终端中打开」。
- 顶行**不显示会话名、workspace 名与 Git 分支**（`§7.1`）；workspace 路径只在侧栏分组标题与状态卡里出现，
  Git 分支显示在输入框右上方（§7.1）。
- 顶行下方 1px 分割线：用**完整 `--border`**（`/60` 在白底上肉眼不可见，实测已退回完整色）；**只覆盖主区，不进入侧栏**；会话 tab 栏可见时改画在 tab 栏底部（`MainHeader borderless` + `SessionTabs` 的 `after` 底线，不占高度），顶行与 tab 栏形成同一 top chrome。

- **tooltip**：图标按钮一律带 tooltip（`components/ui/tooltip.tsx`，悬停/聚焦即出），
  因为「只有图标的按钮」无法自解释；tooltip 文本必须与 `aria-label` 同源，避免两处文案漂移。
  - **必须 portal 到 `document.body` 并用 `position: fixed`**：状态卡与侧栏滚动容器有
    `overflow-hidden`（用于截断路径），早先的绝对定位提示会被整块裁掉 —— 悬停什么都看不到（真实缺陷）。
  - 定位按触发元素的实际矩形计算并在视口内夹紧；`pointer-events-none` 避免挡住鼠标反复闪烁。
- **图标语义固定，不要重复**：模型 = `Cpu`（芯片）、思考强度 = `Zap`（闪电）、
  上下文占用 = **圆形进度环**（弧长 = 占比，见 §7.9）、缓存命中率 = `Database`（缓存库）、压缩 = `Archive`（归档）、
  引导 = `ArrowUpRight`、跟进 = `CornerDownRight`。
  同一个图标不要在两个不同含义上复用 —— 曾经把 `Zap` 同时用在「思考强度」与「引导」上，
  在元信息行里两个闪电并排出现，读起来像同一个设置。
- **图标按钮要配文字标签**：如果一个图标不足以让人一眼看懂它做什么，就必须常驻一个短标签
  （例如状态卡里的「命中」、侧栏的 `SSH`），不能只靠 tooltip —— 提示要悬停才出现，等于默认不可发现。
  反例：已删除的压缩按钮曾经靠 Archive 图标 + 「压缩」短标签表达，仍被认为不可发现，最终改成只留在 `/` 面板。
- **窗口按钮状态**：最大化图标需随窗口状态切换（`□` ⇄ `❐`），由主进程监听 `maximize` / `unmaximize` 后推送 `window:state`。
- **窗口按钮键盘与高对比**：`WindowControls` 容器带 `role="group"` / `aria-label`；Tab 可进入，方向键循环、Home / End 跳首尾（`lib/window-controls-nav.ts` 纯函数带单测）；聚焦显示 `ring` 焦点框，hover / active 有 150ms 状态过渡；`forced-colors` 下补按钮边界与系统 Highlight 焦点框，`prefers-reduced-motion` 下过渡由全局规则压到 0。
- 顶区不存在时（预检失败、启动中）也应照常渲染，保证窗口可拖拽、可关闭。

**窗口控制 IPC（白名单）**

| 通道 | 方向 | 语义 |
|---|---|---|
| `window:minimize` | R→M | 最小化当前窗口 |
| `window:toggle-maximize` | R→M | 最大化 / 还原当前窗口 |
| `window:close` | R→M | 关闭当前窗口（macOS 不退出应用） |
| `window:state` | M→R | `{ maximized, focused, platform }` 推送 |

- 所有窗口操作只作用于 `BrowserWindow.fromWebContents(event.sender)`，**不接受渲染层传入的窗口 id**。

### 7.6 设置页（整页覆盖式）

> **分类依据 §0 红线**：设置页只放「应用自己的配置」与「Pi 的只读视图 / 运行时开关」。
> 写 Pi 配置文件的功能已移除；「工具」页只剩运行时开关，「技能 / MCP」页只剩只读清单与
> 允许的 CLI 操作（`pi install/remove`、`pi mcp login/logout`）。

- 入口：主区顶行的齿轮按钮；退出：顶行左侧「← 返回」或 `Esc`。
- **后端不可用时设置页仍必须能进**：预检失败时页面只显示错误说明，但顶行齿轮与
  设置导航照常工作 —— 用户正是在「后端」页里修 `pi` 路径与会话目录；
  把设置一起挡住会让「找不到 pi」变成死局（打包版实测踩过）。
- 实现方式：`App` 维护一个视图状态（`"chat" | "settings"`），**不引入路由库**；切回时聊天状态不丢（组件卸载需谨慎，对话区用 `display:none` 隐藏而非卸载，避免丢滚动位置与流式状态）。
- 布局：**左栏仍是品牌行 + 分类导航**（外观 / 后端 / SSH / 模型 / 交互 / 工具 / 技能 / MCP / 关于），右栏是表单；
  内容区最大宽度 ~640px，左栏宽 240px（与 chat 态一致，切换视图时列宽不跳）。
- 设置项生效方式分两类：外观 / 交互 / 工具（运行时开关）**即刻生效**；后端 / 模型采用
  **页内草稿 + 显式保存**（保存后提示「重启 Pi 后生效」并提供「保存并重启」）。
  - 每类设置页自带「检测 / 保存 / 保存并重启」动作，**没有全局底部操作栏**。
  - 没有全局「重置本页」按钮，也不提供隐藏的重置 IPC 通道（已删除 `config:reset`）。
  - 各分类的设置项：外观 / 后端 / SSH / 模型 / 交互见下表；工具（运行时开关）见 §19；技能见 §20.1；MCP 见 §20.2。

| 分类 | 设置项 | 默认值 | 生效方式 |
|---|---|---|---|
| 外观 | 主题：浅 / 深 / 跟随系统 | 跟随系统 | 立即（写配置） |
| 外观 | 界面语言：跟随系统 / 简体中文 / English | 跟随系统 | 立即（无需重启，§18） |
| 外观 | 消息字号 12–18px | 14 | 立即（CSS 变量） |
| 外观 | 代码字号 11–16px | 13 | 立即（CSS 变量） |
| 后端 | `pi` 可执行路径（空 = 走 PATH） | 空 | 保存后需重启 Pi |
| 后端 | 会话目录（空 = `~/.pi/agent/sessions`） | 空 | 保存后**重启应用**生效（列表扫描器与 `--session-dir` 在启动时定值；页面会显示待生效提示） |
| 后端 | 工作目录（空 = 启动应用时 cwd） | 空 | 立即用于**预填**「新建工作区」对话框与候选目录决议；不再参与启动自动开会话（§7.10.1） |
| 后端 | 打开终端时使用的终端程序（空 = 自动探测；可点「检测已安装」从下拉里选） | 空 | **立即**（每次点击都重新读配置） |
| SSH | 来自 `~/.ssh/config` 的主机（搜索筛选导入、连接状态 / 重试） | 空 | **立即**（导入后自动连接；失败可直接重试） |
| SSH | 自定义主机：名称 / 主机地址 / 端口 / 用户名 / 密码 / 私钥证书 / 密钥口令 / 跳板机 / 主机键策略，可新增 / 编辑 / 删除 / 测试连接 | 空 | **立即**（保存后自动连接；密码与口令 safeStorage 加密存 `userData/ssh-credentials.json`，不写 `config.json` 与 `~/.ssh/config`；§4.2） |
| 模型 | 默认模型（来自 `get_available_models`） | 空（不覆盖） | 下一个会话 / 重启后应用 |
| 模型 | 默认思考等级（来自 `get_available_thinking_levels`） | 空（不覆盖） | 同上 |
| 模型 | 附加系统指令（多行文本，仅追加） | 空 | 保存后需重启 Pi（§7.8） |
| 交互 | 发送键：Enter / Cmd/Ctrl+Enter | Enter | 立即（仅影响空闲时 Enter；生成中 Enter 发当前语义、Cmd/Ctrl+Enter 发相反语义） |
| 交互 | 生成中发送语义：引导（steer）/ 跟进（follow-up） | 引导 | 立即 |
| 交互 | `Esc` 中止当前生成 | 开 | 立即 |
| 交互 | 工具卡片默认展开 | 关 | 立即 |
| 交互 | 思考块默认展开 | 关 | 立即 |
| 关于 | 只读：应用版本 / Electron / Chromium / Node.js / 平台架构 / Pi 版本 / 项目主页 / 复制诊断信息 | 空 | 只读（无持久化，不依赖 Pi 运行；Pi 版本来自 `health()` 缓存） |

- 后端类设置旁必须有「检测」按钮：调用 `pi --version` 并把结果（成功版本号 / 失败原因）就地展示，避免用户保存后才发现路径错。
- 后端类设置变更时，底部提示「修改将在重启 Pi 后生效」并提供「保存并重启」按钮（调 `stop()` → `start()`）。
- 工作目录不存在时启动会失败，错误信息必须直接指明「工作目录不存在」，而不是笼统的「找不到 pi」（§6.1）。
- 默认模型 / 思考等级的实施时机：`start()` 成功后，若配置了默认值且与当前状态不一致，则依次调 `set_model` / `set_thinking_level`；用户手动切换后以手动值为准，不重复覆盖。
- **开关（`Toggle`）的视觉必须双通道**：轨道底色（关 = `bg-muted-foreground/30`，
  开 = `bg-primary`）+ 圆点位置（绝对定位 `left-0.5` ↔ `left-[18px]`）+ 开态圆点内
  一个对勾。三条理由都由实测踩出：
  - 位置**不用 `translate-x-4.5`**：它依赖 Tailwind 间距刻度，刻度里没有 4.5 时那条
    类不生成，圆点会永远停在左边；显式像素值没有这个风险。
  - 「关」的轨道不能用 `bg-muted`：浅色下与背景几乎同色，看不出是个开关。
  - 深色主题下「开」的轨道是浅色，只靠颜色容易被读成「灰底 = 关」，因此开关态
    在圆点里加对勾（主题无关的明确信号）。
- 设置页外观与主区顶行的主题菜单共享同一配置源（`config.theme`），不存在两套真源（§7.2）。
- 设置 › 关于页：只读展示品牌块（图标 + 名称 + 版本 + MIT）、版本信息（应用 / Electron / Chromium / Node.js / 平台架构 / Pi 版本）与项目主页地址及「复制诊断信息」；不打开外部浏览器、不写配置，读取失败时就地显示原因并可重试（§10：`window.piApi.appInfo()` / `health()`）。
- 设置 › SSH 页：① 来自 `~/.ssh/config` 的别名（与侧栏机器分区同源，状态/重试复用 `remoteSummaries`）；② 自定义主机列表（显示 `[user@]host[:port]`、密码 / 密钥口令是否已保存、证书路径、连接状态），支持新增 / 编辑 / 删除；对话框字段为名称、主机地址、端口、用户名、密码、私钥/证书（可用文件选择器）、密钥口令、跳板机（ProxyJump）与主机键校验（自动接受新键 / 严格校验）；编辑时名称锁定，密码与口令留空表示保持不变，可勾选清除已保存凭据；提供「测试连接」并就地显示成功（远端 OS）或失败原因；所有校验错误在对话框内就地显示。

### 7.7 会话列表：机器 → Workspace → 会话

**分组理由**：Pi 的会话天然按工作目录分目录存放（§9.1），而一个工作目录又属于某台机器
（本机，或经 SSH 接入的远程主机，§4.2）。三层结构既对得上 Pi 的存储形态，
又能在一台机器下容纳多个项目。

```
┌ Sidebar ──────────────────┐
│ ▣ Pi Cable                │  ← 品牌行（§7.5）
│ ＋ 新建工作区         ⛁    │  ← ⛁ = 新建工作区（可选本机 / 已导入远程主机）
│ ▾ 本机             13     │  ← 机器分区（可折叠、带会话总数）
│   ▾ 📁 shop         1  ＋  │  ← 当前 workspace，默认展开可收起；＋ 仅 hover 时显示
│      ● 满减规则调整        │  ← 当前会话（白色 pill）
│   ▸ 📁 percho      12     │
│ ▾ build-box  SSH     7    │  ← 远程机器：主机名等宽小字 + SSH 标签
│   ▸ 📁 api   build-box 5  │  ← 远程工作区行额外带主机徽标
│   ▸ 📁 web   build-box 2  │
│ ▸ gpu-02     SSH     4    │  ← 收起态：只留主机行与总数
└───────────────────────────┘
```

**机器分区**

- 数据来源：本机一台 + 已导入的 `~/.ssh/config` Host 别名（只读解析）+ 应用内自定义主机（§4.2、§7.6）。
  `~/.ssh/config` 本身仍只读、不改写；自定义主机资料存应用 `config.json`，密码加密存 `userData/ssh-credentials.json`。
- **只有一台机器时整行不渲染**：纯本地用户看不到这层额外元素。
- 分区行可折叠（chevron + 主机名 + 会话总数 + 运行中徽标），点击收起后其下所有工作区隐藏；折叠用 `grid-template-rows` 高度过渡（150ms，§7.2.1）。
- 远程主机连接失败时，分区内显示错误原因与就地「重试」按钮（重发 `sshSessions`，不等 30s 轮询）。
- 本地显示 `本机`（中文标签，不翻译成 `Local`/`localhost`）；远程显示主机名（等宽小字）+ `SSH` 标签。
- 分区排序：本机置顶，其余按最近活动时间倒序。
- 折叠状态持久化到 `localStorage`，键 `pi-gui-machine-expanded`（存「已展开」集合，同工作区规则）。
- **运行中徽标**：机器分区与 workspace 分组标题右侧显示绿色圆点 + 运行中数量（`data-machine-running` / `data-workspace-running`，tooltip 为「N 个会话运行中」）；**折叠时也可见**，统计来自全部 `busy` 运行时（含尚未落盘的新会话），按机器键（本机 `local` / 远程主机名）与 `workspaceScopeKey(host, workspace)` 匹配。
- **活动机器自动展开**：活动运行时换到另一台机器时（包括首次载入），自动把该机器分区加入展开集合；用户在同一次会话中手动收起当前机器不会被重新弹开（仅当再次切到别的机器再切回，或通过 tab 激活显式 reveal 时重新展开）。

**三层之间的视觉区分**（240px 宽下不靠缩进、靠字号与结构）：

| 层 | 字 | 图形 | 右侧 |
|---|---|---|---|
| 机器 | 11 / 600 / 字距 0.08em / 大写 / `dim` | chevron + 机器图标（本机 `Laptop` / 远程 `Server`） | 会话总数 |
| 工作区 | 12.5 / 500 | 📁 文件夹图标 | 会话数（纯数字）+ hover 时的 `＋` |
| 会话 | 12.5 / 450（时间 11） | 运行中圆点 / 消息图标 | `⋯` 菜单（hover） |

- **远程工作区行额外带主机名徽标**（10px 等宽、`dim`，位于计数左侧）：即使分区标题因滚动离开视野，
  每行也能自己说明在哪台机器上。本地行不带任何徽标。

**与顶部会话 tab 栏的联动（§7.16）**

- 顶部 tab 栏是并行会话的主要切换入口（替代此前侧边活动会话面板）；侧边栏不再重复列出活动会话，只保留完整历史导航与机器/工作区运行中徽标。
- **Tab → 侧边栏定位**：激活 tab（含重复点击当前 tab、关闭后自动切相邻 tab）时，App 发出递增 `seq` 的 `SidebarRevealRequest`；侧边栏据此展开目标机器分区、展开目标 workspace 分组，并把活动会话行（`data-current-session`）滚入可视区。
- **侧边栏 → Tab**：侧边栏点击打开/切换会话时，对应 tab 激活，tab 栏自动横向滚动使活动 tab 可见。
- 侧边栏折叠时**不自动展开**；仍更新机器/分组展开状态，用户再次展开侧边栏时自动滚到活动会话。
- 目标会话行尚未渲染（远程会话列表加载中）时保留 pending；列表更新出现活动行后自动补滚；加载失败则保持分区展开并显示错误/重试，重试成功后继续定位。
- 用户手动收起当前机器/分组后不会被同机重复弹开；下一次显式 tab 激活的 reveal 会重新展开（详见 §7.16）。

**数据结构（renderer 纯函数，`lib/session-groups.ts`）**

```ts
interface WorkspaceGroup {
  key: string;        // workspace 绝对路径（cwd），作为分组与折叠状态的稳定 id
  label: string;      // 展示名：末段目录名，冲突时追加父级目录名
  fullPath: string;   // 完整路径，悬停 Tooltip 展示
  sessions: SessionSummary[];  // 组内会话，时间倒序
  latestAt: string;   // 组内最近一次活动时间（会话文件 mtime），用于组间排序
  isCurrent: boolean; // 当前会话所在组，或在「还没有会话文件」时等于当前生效 workspace 的组
}
```

**展示规则**

| 项 | 规则 |
|---|---|
| workspace 名 | 取 `cwd` 末段目录名；若为家目录显示 `~`；名字相同时追加父目录名以区分（如 `projects/api` vs `work/api`） |
| 组内条目 | 会话名；无名称则用首条消息预览；再无则用相对时间。单行截断 |
| 组内排序 | 按**最近活动时间**倒序（`updatedAt` = 会话文件 mtime，缺失时回退到创建时间） |
| 组间排序 | 按组内最近活动时间倒序（**当前 workspace 不置顶**） |
| 切换会话 | **不改变顺序**：切换不会写文件，列表保持不动；用户在某个会话里发出第一条消息后，该会话的活动时间才更新、才移到最前 |
| 展开态 | 当前 workspace 默认展开，但**可点击标题收起**（本次运行内记住）；其余**默认折叠**，手动展开过的才展开 |
| 折叠状态 | 非当前分组的展开集合持久化到 `localStorage`（纯 UI 偏好，符合 §9.2），按 workspace 路径为键；存**已展开**集合（`pi-gui-workspace-expanded`），否则默认值会变成「全展开」。当前分组的收起状态只在内存里（重新启动仍默认展开） |
| 计数 | 组标题右侧显示会话条数 |
| 当前会话 | 在所属组内高亮；所属组处于折叠态时点击侧边栏折叠区不会自动展开其他组 |
| 未命名新会话 | 新建后尚未落盘（无 `sessionFile`）时，在**当前 workspace 组**顶部插入一条「新会话」占位项（组内，不是整个列表顶部） |
| 空 workspace | 当前 workspace 还没有任何会话（刚新建工作区）时**补一个空组**（排在最后，侧边栏会把它滚入视野）；它是否 `isCurrent` 与常规组同条件：**只有当前会话尚未落盘时才高亮**，否则会与旧会话所在的组同时高亮 |

**交互**

- 侧边栏顶部只有一个入口：**「新建工作区」**（打开对话框：选目录 → 校验/创建 → 切过去 → 新会话）。
- **历史工作区的新建会话在组标题右侧的 `+` 图标按钮上**（带 tooltip「在此工作区新建会话」），
  **且只在鼠标悬停该组时显示**（未悬停时整行右侧只剩计数）：一组一个 `＋` 会让列表看起来很吵，
  而这是低频动作；命中区至少 24×24，禁用态用 `opacity-60` 而不是整颗消失。
  不再需要「在其他项目新建」的下拉子菜单，也避免顶部按钮一次承载三个语义。
  - `+` 与折叠按钮是**兄弟节点**（不能把按钮套进折叠按钮，嵌套 `<button>` 是非法 DOM）。
  - 正在切换 / 启动运行时（`busy`）时禁用；未知工作区（`fullPath` 为空）不显示该入口。
- 点击组标题：折叠 / 展开（不切换会话）。**当前 workspace 的组也可收起**：点击后在本次运行内保持收起，
  再次点击恢复展开；切到别的 workspace 后按普通分组规则（默认折叠，手动展开过的才展开）。
- 点击会话：`switch_session`；若目标会话属于其他 workspace，切换后**侧栏分组高亮与空态展示的 workspace 随之更新**（Pi 会加载该会话的 cwd）。
- 组标题悬停显示完整路径。
- 组内条目提供 `⋯` 菜单：重命名（仅当前会话可重命名）、复制路径、结束运行（仅运行中的会话，§7.12）。
- **侧边栏底部不再放「重命名」按钮**：它是全局按钮但只对当前会话生效，既占空间又和 `⋯` 菜单重复；
  重命名只保留 `⋯` 菜单这一个入口（以及 `/` 面板的应用动作）。
- 空态：无任何会话时显示「还没有历史会话」，不展示空的分组标题。

**分组行的视觉规则（收起态尤其重要）**

| 项 | 规则 |
|---|---|
| 组标题 | 一行：`›`/`⌄` + 文件夹图标 + 名称 + 计数 + `+`；名称单行截断，tooltip 给完整路径。非当前组名称用 `foreground/70`（**不能比组内会话名更弱**，否则展开后「子比父更黑」） |
| 计数 | **纯数字**（等宽、偏弱）；不画带边框的小方块（看起来像输入框，且和 `+` 抢注意力）；`0` 不显示。用 `text-muted-foreground` 本体的对比度，不再叠 `/70`（11px 小字会掉到 AA 以下） |
| 机器分区之间 | 细线 + `mt-3` 留白（**只有这一层**画线）：机器名是分组标题，纯字号区分在 240px 下不够（用户实图反馈「分不清机器 / 文件夹 / 会话」）；分区内的子层再缩进 4px |
| 组间分隔 | **不画分隔线**：圆角容器上的 `border-t` 会在两端留出缺口，像表格断了；只用组容器的 `mt-2` 留白。列表容器**不能再套 `space-y-*`** —— 它特异性更高，会把留白压回 2px，组又粘成一片（实测踩过） |
| 当前 workspace | 左侧 **3px** 竖条、贯穿整行、更淡（`foreground/45`），与会话级的 2px 竖条**不同列**（会话级内缩 6px）—— 同列只差 1px 时展开后会连成「一条粗细不匀的线」（实测）；负偏移会被滚动容器裁掉，不能用 + 更实的前景色；**不铺整块底色**（收起时那块底色比任何会话都显眼）。竖条只打在标题行上，展开后不划过会话；当前组标题同样可点击折叠并有 `hover:bg-accent` 反馈，并带 `aria-current`；竖条自身 `z-10` 压在 hover 底色之上（否则折叠后的悬停底色会盖住竖条，实测） |
| hover 与命中区 | 折叠行、`+`、顶部按钮统一用整档 `hover:bg-accent`（`/50` 在白底上只有 1.06:1，等于没有反馈）；`+` 的命中区至少 24×24（`size-4 p-1`），禁用态用 `opacity-60` 而不是「整颗消失」 |
| 顶部「新建工作区」 | **无边框幽灵按钮** + 右侧服务器图标：canvas 灰底上靠文字与 tooltip 承担可点击线索，hover 时给整档 `hover:bg-accent`。不再画细边 —— 与主区顶行那条唯一的结构线冲突（同名按钮出现过两种画法） |

**性能**：分组在渲染层纯函数完成，不增加 IPC；`listSessions` 已有 mtime 缓存（§9.1），刷新开销可控。

### 7.8 快捷操作（终端 / 文件夹 / System Prompt）

**入口与交互**

| 操作 | 入口 | 行为 |
|---|---|---|
| 在当前 workspace 打开系统终端 | 主区顶行右侧的 `⌨` 图标 | 本机用系统终端打开 workspace；远程用系统终端执行 `ssh -t <host> 'cd … && exec $SHELL -l'`（host / workspace 由主进程从活动运行时读取） |
| 开关内嵌终端 | 输入框下方页脚右侧的「终端」按钮（`data-embedded-terminal-toggle`） | 切换主区底部的内嵌终端面板（§7.15，本机 shell 或远程 `ssh -t`）；无活动运行时 / workspace 时禁用 |
| 在系统终端中打开（面板内） | 内嵌终端面板头部的 `↗` 图标 | 与顶行 `⌨` 相同的 `system:open-terminal` 行为，方便在终端面板里直接切到系统终端 |
| 在文件管理器中打开 | 主区顶行右侧的 `🗀` 图标 | 本机 `shell.openPath(workspace)`；**远程不渲染**（本机文件管理器打不开远端目录） |
| 查看 System Prompt | 主区顶行右侧的 `{}` 图标 | 打开展开式弹窗，可分段查看、复制全文 |

- **「复制 workspace 路径」已移除**：顶行只留两个真动作 + `{}` + 设置（§7.5）。
  需要路径时从侧栏分组标题的 tooltip 里读。
- 三个动作都是**图标按钮 + tooltip**，各自 `no-drag`（§7.5），并带同文案的 `aria-label`；不占用下拉菜单。
- 动作失败（例如找不到终端）不得静默：错误走顶部错误横幅（与 Pi 的错误同一入口），不塞回顶行。
- **动作的目标目录必须是「当前生效的 workspace」**，即与侧栏分组标题一致的那一个：
  主进程统一取 `PiService.resolveWorkspace().path`（运行中优先用实际记录的目录），
  **不能用** `config.cwd || process.cwd()` —— 后者在「`lastWorkspace` 与进程启动目录不同」时会打开错的项目。
  同理 `health.cwd` 也必须是决议后的目录，否则渲染层拿它兜底会显示错的路径。
- 动作是否可用由「当前是否有 workspace」决定：无 workspace 时整组不渲染，而不是渲染出禁用按钮。

**打开系统终端的实现（main）**

- **解析顺序**：设置页 `backend.terminal`（用户显式指定）→ `$TERMINAL` → 已知终端列表 → 平台默认（macOS `Terminal.app` / Windows `cmd`）。
  - 设置值支持「命令 + 参数」（`kitty -1`）与绝对路径；macOS 可填 `.app` 路径（走 `open -a`）。
  - 未知终端**照用户设置启动**，工作目录靠 `spawn` 的 `cwd` 继承，不硬塞 `-e sh -c …`。
  - `$TERMINAL` 也保留完整路径与参数（早前只取 basename，`/opt/ghostty/bin/ghostty` 会被丢掉）。
  - 已知终端的「指定工作目录」参数映射集中在 `main/terminal.ts`（含 `wt -d`），带单测。
- 未设置时依次尝试：`ghostty` / `x-terminal-emulator` / `gnome-terminal` / `konsole` / `xfce4-terminal` / `kitty` / `alacritty` / `wezterm` / `foot` / `xterm`。
- **设置页提供「检测已安装」**（`system:detect-terminals`）：只读扫描 macOS 的
  `/Applications`、`~/Applications` 下的已知 `.app`，以及 PATH 里的已知可执行文件，
  列出真实存在的终端；点一项就填进 `backend.terminal`（仍可手改）。
  Windows 上列出 Windows Terminal（PATH 中的 `wt.exe`；Store 应用执行别名用 `access(F_OK)`
  检测，`existsSync`/`stat` 会因其重解析点属性报 EACCES）。
  扫描只在用户点开下拉时执行，不随设置页加载跑；一个都没找到时提示可直接填路径。
- 各终端的「指定工作目录」参数不同，按已知类型映射（`ghostty`、`gnome-terminal`、`alacritty` 用 `--working-directory=`、`konsole --workdir`、`kitty --directory`、`wezterm start --cwd`）。
- `x-terminal-emulator` 是 Debian 的符号链接封装，参数是否成立取决于它指向的真实终端：先 `realpath` 解析，命中已知终端就用它的专用参数，否则用通用的 `-e sh -c 'cd <dir> && exec $SHELL'`。
- macOS：`open -a Terminal <dir>`；Windows：`cmd /c start cmd /K cd /d <dir>`。
- 终端进程 **detached + unref**，不继承 Pi 子进程的 stdio，不能阻塞应用退出。
- 失败时把错误文本反馈给渲染层，不得静默失败。

**远程终端（`⌨` 在远程会话保留）**

- 入口与安全边界：`system:open-terminal` **仍不接受渲染层参数**；主进程查活动运行时条目，
  有 `host` 时取运行时的 `host` 与远端 `workspace`（`isValidSshAlias` 再校验一次），
  由 `ssh-targets.ts` 的 `buildSshInvocation(..., { tty: true })` 生成完整 argv（含自定义主机的
  `-p/-l/-i` 等选项），以**独立参数**交给终端，不经 shell 拼接；工作区单引号转义（`shellQuote`）。
- 终端程序解析沿用设置页 `backend.terminal` → `$TERMINAL` → 已知终端探测：
  - 已知 CLI 终端映射「运行命令」参数（`ghostty -e`、`gnome-terminal --`、`konsole -e`、
    `xfce4-terminal -x`、`kitty` 位置参数、`alacritty -e`、`wezterm start --`、`foot` 位置参数、
    `tilix -e`、`terminator -x`、`xterm -e`、`x-terminal-emulator -e`、`wt new-tab --`）；
  - macOS 的 `.app`（含默认 `Terminal.app`）：在 0700 临时目录写 `.command` 脚本并用
    `open -a <app> <script>` 启动，60 秒后（或应用退出时）清理；密码不直接写进脚本，
    另存 0600 短命文件，脚本读入环境变量后自删该文件并 `rm -f "$0"`；
  - 带密码的自定义主机：终端子进程环境带 `SSH_ASKPASS` / `SSH_ASKPASS_REQUIRE=force`；
    `.app` 路径把这些变量导出进脚本（密码仍走上述短命文件）；
  - 未知终端无法可靠传命令：返回可读错误（不静默、不硬塞参数）；
  - 本机目录打开的旧路径保持不变。
- 远程终端脱离主进程（detached + unref）；ssh 退出不影响会话，关掉终端也不影响 Pi 子进程。

**System Prompt 的来源与还原**

- RPC 没有直接读 system prompt 的命令；它作为 `message` entry（`role: "system"`）持久化在会话里，首个请求时写入。
- 通过 `get_entries` 读取全部 entry，按顺序**重放**所有 system 消息：
  - `sections` 按名覆盖，值为 `null` 表示删除该段（docs/session-format.md）；
  - `toolsAdded` 累加，`toolsRemoved` 移除，得到最终工具清单。
- 重放在 main 进程完成，向渲染层返回已合并的结构：

```ts
interface SystemPromptView {
  sections: Array<{ name: string; label: string; text: string }>;  // 重放后的生效段落，按首次出现顺序
  tools: string[];                                   // 最终生效的工具名列表
  totalChars: number;                                // 用于提示规模
}
```

- 段名 → 中文标签映射（实测得到的稳定段名）：

| 段名 | 标签 | 说明 |
|---|---|---|
| `preamble` | 基础设定 | Pi 的默认身份与行为约定 |
| `tools` | 工具清单 | 可用工具与调用说明 |
| `rules` | 行为规则 | 工具使用规则 |
| `docs` | 文档说明 | 内置文档/指南引用 |
| `addendum` | 附加指令 | 来自 `--append-system-prompt`（本应用的设置项） |
| `project_context` | 项目上下文 | `AGENTS.md` / `CLAUDE.md` 注入的内容 |
| `skills` | 技能 | 已加载技能摘要 |
| `cwd` | 工作目录 | 当前 workspace 路径 |
| 其他 | 原名 | 未知段直接显示原名，不丢内容 |

- 新会话尚无 system 消息时返回 `null`，弹窗显示「发送第一条消息后生成」。
- 弹窗：分段手风琴（默认全部展开）、右上「复制全文」、底部总字符数；不做 Markdown 渲染（prompt 本身是纯文本 + 标签）。
- `addendum` 段落旁标注「来自设置页的附加指令」并提供跳转，避免用户误以为是自己写的会话消息。

**System Prompt 编辑（仅追加）**

- 定位：给用户一个「稳定偏好」入口，而不是一个能把 agent 弄坏的开关。
- 存储：`userData/system-prompt-append.md`（纯文本文件，不属于 `config.json`）——
  因为它的值要作为**文件路径**传给 CLI，单独成文件比内联 JSON 字符串更直接，也便于用户用编辑器直接改。
- 写入：设置页「模型 › 附加系统指令」多行编辑器；保存时主进程原子写文件（临时文件 + rename），清空则删除文件。
- 生效：**不自动重启**。保存后就地提示「已保存，重启 Pi 后生效」并提供「重启 Pi」按钮（`stop()` → `start()`），由用户自己决定何时打断对话。
- 重启后的会话恢复规则（避免"改个设置就丢上下文"）：
  - 比较重启前后的 `sessionFile` 父目录（即 `<sessionDir>/<encoded-cwd>/`）。**同一 workspace → 自动 `switch_session` 切回原会话**，对话内容原样保留；
  - **workspace 变了 → 不恢复**，保持全新会话。否则切回旧会话会让 Pi 的工作目录退回旧值，用户改 cwd 的意图被静默抵消；旧会话仍可从侧边栏手动切回。
- 长度：软上限 8000 字符，超出时表单告警但仍允许保存（不静默截断）。
- **不提供** `--system-prompt`（整体替换）。实测证据：

| 启动参数 | 重放后的段 | 后果 |
|---|---|---|
| `--append-system-prompt` | `preamble / tools / rules / docs / addendum / skills / cwd` | 原生 prompt 完整，仅多一段 |
| `--system-prompt` | `preamble / skills / cwd` | **`tools` 与 `rules` 段消失**，模型不知道有哪些工具 |

  若将来确实要支持，必须在 UI 上把它标为危险选项并解释这段证据，不得默认开启。

### 7.9 运行状态信息

**数据来源**

| 指标 | 来源 | 刷新时机 |
|---|---|---|
| workspace 绝对路径 | 渲染层用 `session.sessionFile` 匹配 `sessions` 列表取 `cwd`；再回退到 `health.cwd`（主进程解析出的实际工作目录） | 切换会话 / 列表刷新 / 启动 |
| token 吞吐（tok/s） | 流式中：`usage.output` 增量 / 客户端计时；结束后：`usage.output / (durationMs/1000)` | 每个 delta（节流 250ms）/ `message_end` |
| 上下文窗口占用 | `get_session_stats.contextUsage = { tokens, contextWindow, percent }` | `agent_settled` 后、切换会话后 |
| 缓存命中率 | 会话累计：`get_session_stats.tokens` 按 `cacheRead / (input + cacheRead + cacheWrite)` 计算；本轮：当前会话最后一条带用量的助手消息的 `usage`，同口径 | 会话累计同上；本轮随 `message_update` 实时更新 |
| 累计 token / 费用 | `get_session_stats.tokens` 与 `cost` | 同上 |
| 自动重试进度 | `auto_retry_start` / `auto_retry_end`（助手回合）、`summarization_retry_*`（压缩 / 分支摘要） | 事件到达时 |

**容器：左栏底部状态卡（`StatusCard.tsx`，替代原 36px 状态栏）**

- 位置：侧栏底部，宽度 = 侧栏宽 − 两侧 10px（`mx-2.5`，240 → 220），圆角 8px（`rounded-lg`），
  底色比 `canvas` 更深一阶（浅色）/ 略亮一阶（深色），见 §7.2 三层明度。
- **单行紧凑结构 + 四格严格等宽**（五行 → 两行 → 单行 → 四等分网格）：
  `▣  ↑48 t/s  ▤77%  ◔53%`，`grid-cols-4` **严格四等分**（无 gap、每格 `w-full`
  居中、内容 `min-w-0` 截断而不是撑宽列）。
  主题与语言入口已移到主区顶行（§7.5），状态卡不再有主题按钮。
  220px 宽下只放**图标 + 短数值**：`531.7k/1M` 这类长文本会把行撑爆，
  完整 `tokens/window`、缓存绝对值与费用都在悬停提示与点击后的浮层里。
  连接态文字允许截断（`min-w-0 truncate`），先保证指标不变形。
- **连接态只用彩色图标**（不再占用文字宽度）：绿 = 就绪、琥珀 = 启动中、
  灰 = 未连接、红 = 已退出 / 错误；文案在 tooltip 与 `aria-label` 里。
  它只回答「与 Pi 是否连接」：`启动中 / 就绪 / 未连接 / 已退出 / 错误`，
  不再混入「正在生成」「压缩中」—— 那属于「这一轮干得怎么样」，已经移到输入框
  左上方的工作指示（§7.1）。两件事混在一行时，用户看到「生成中」分不清连接是否正常。
- 卡片底色比 canvas 再深一档（浅色 `--canvas-sunken: 40 10% 90%`），否则 3pp 的差在浅色屏上几乎看不出是一块面板。
- 扩展 `setStatus` 文本追加在卡片末尾（等宽小字，无则不占行，§7.11）。
- **没数据时不画假零值**：缓存无活动显示 `—`，刚压缩完的上下文显示 `—/window`（同下文口径）。
- 点击上下文那行弹出 `UsagePopover`（token / 费用明细）。
- **侧栏折叠时状态卡随之隐藏**（指标只在展开侧栏时可见）；
  因此不再有「窗口变窄时隐藏某些指标」的降级逻辑：状态卡宽度固定 220px，三项指标永远全部显示。
- **workspace 路径不再进主界面**：它只在侧栏分组标题（workspace 名 + tooltip 完整路径）里出现；
  状态卡不重复展示路径，避免窄卡里出现截断的长路径。

**展示规则**

- **workspace 路径**：家目录前缀缩写为 `~`；**中间省略**而非尾部截断（保住末段项目名），悬停显示完整路径。
  - 实现方式：拆成「父目录（可压缩）+ 末段（不可压缩）」两段渲染，不依赖 RTL 技巧。
- **tok/s**：仅在 `output > 0` 且已运行 ≥ 0.5s 时显示（否则数字会剧烈跳动）；空闲时置 `—`。
  结束后保留上一轮的最终值并以 `~` 前缀标记为估算（如 `~38 tok/s`）—— 状态卡不隐藏整行，避免卡片跳高。
- **上下文占用**：状态卡显示 **圆形进度环 + 占比**，例如 `◔ 31%`；完整 `tokens/window`
  在悬停提示（`status.ctxTitleWithUsage`）与点击后的浮层里。
  - **环用弧长表示占比**（用户要求把仪表盘图标换掉）：16px 的 SVG 圆环，从 12 点方向顺时针，
    占比为 0.3% 这种极小值时按 2% 画一个最小可见弧，避免看起来像「空」；
    `percent` 为 null（刚压缩完）时只画底色轨道。
  - **不用横向进度条**：横向条只表达「大概多少」且更占地；环在同样 16px 里同时给出占比与余量感。
  - 数字用 `formatCompactShort()`：去掉多余的 `.0`（`200.0k → 200k`、`1.0M → 1M`），
    两个数字并排时不刺眼；等宽 + `tabular-nums` 避免宽度跳动。
  - **颜色阈值保留在数字与图标上**：< 70% 中性，70–89% 预警（amber），≥ 90% 危险（destructive）——
    丢掉进度条也不能丢掉「快满了」的提示。
  - `percent` 为 `null`（刚压缩完）时显示 `—/窗口大小`；完整百分比与明细仍在悬停提示
    （`t("status.ctxTitleWithUsage")`）与点击后的 popover 里。
- **缓存命中率**：状态卡**常驻显示**（图标 `Database` + 百分比，取整）——
  **不写「缓存」二字**：标签换成图标，与上下文占用保持同一套「图标 + 数值」语法；
  没有缓存活动时图标与数字一起变弱、显示 `—`（不是 `0%`），明细在悬停 tooltip 里。
  这是用户明确要求「一眼能看到」的指标；与上下文占用同源、同刷新时机。点击上下文占用可见 popover 里的两项：
  - 「缓存命中率」（会话累计）与「本轮命中率」（最后一条助手消息）；两者都附「命中 x / 提示 y」的绝对值。
  - 口径与 Pi 的 `core/cache-stats.ts` 一致：**提示 token = input + cacheRead + cacheWrite**。
    不把 `cacheWrite` 排除在分母外，否则首轮大量写缓存的会话会虚报成高命中率。
  - 提供方从未报告缓存活动（`cacheRead + cacheWrite === 0`）时显示 `缓存 —`（悬停解释原因），
    **不写 0%**：0% 的含义是「全 miss」，与「该后端不支持缓存」不是一回事。
  - 无提示 token（会话刚建立、尚无请求）时同样显示 `—`，popover 写「无缓存数据」。
- **压缩入口**：**状态栏上的压缩按钮已删除**（§7.1）；唯一入口是 `/` 面板的应用动作「压缩上下文」，
  另外 `compaction_start` 时状态卡会额外显示一行「压缩中」呼吸态作为只读提示。
  - 点击后弹确认框（`CompactDialog`）：展示当前占用 + 「较早的消息会被摘要替换」的风险说明，
    点「开始压缩」才执行 —— 不丢消息，但模型看不到原文，误触代价较大，因此不做一键直跑。
  - 确认框里有一个**可选的自定义压缩指令**输入框（对齐 TUI `/compact [instructions]`）：
    留空即 Pi 的默认摘要策略；填了就按这段要求重写摘要。每次打开都清空，
    上一次的指令不会悄悄沿用到下一次。
  - 压缩期间状态卡末行显示「压缩中」（来自 `compaction_start/end`），
    结束后刷新统计（上下文占用会下降；刚压缩完 `percent` 为 null，显示 `—`）。
  - **压缩过程与结果都要出现在消息流里**（不能只在状态卡一闪）：
    - `compaction_start` → 消息流末尾出现「正在压缩上下文 / 压缩中」卡片（呼吸点）；
    - `compaction_end` 成功 → 该卡片换成**摘要卡片**（默认展开，Markdown 渲染，可折叠，
      标题旁显示「压缩前 N tokens」）。摘要同时由归并器作为一条 `compactionSummary` 消息插入，
      因此会随消息流滚动、与历史会话里的同类卡片长得一样。
    - **重开 / 切回后的完整历史**：`get_messages` 只返回模型当前上下文（压缩前消息已被摘要替换），
      不能用于历史回填。主进程 `getMessages()` 改为 `get_entries` → `session-history.ts`
      按当前 `leafId → parentId` 取活动分支（忽略废弃分支 / 非消息 entry / system），
      把 `message` 原样还原并把 `compaction` entry 在原位转成 `compactionSummary` 卡片；
      多次压缩各自保留摘要卡，压缩前原文全部保留，与实时压缩结束时看到的顺序一致。
      仅当响应缺少 `entries` 或 Pi 明确不支持 `get_entries`（成功响应缺 field、拒绝原文以
      `Unknown command` 开头，或极旧版 success:false 缺 `error`）时退回 `get_messages`，
      并在 stderr 写一条降级诊断；超时、传输层消失与其它拒绝（含 unsupported 其它文案）原样上抛（不二次等待）。
      `session-history` 对损坏数据（非对象 / 非法或重复 id / leafId 缺失或 null 但 entries 非空 /
      parentId 缺失、类型异常或循环 / 链断）记录 stderr 诊断，并优先回退追加顺序全部 entry，
      不静默丢压缩前历史。
      所有快照路径（启动 / 切换 / 分叉克隆后重载 / 切回后台运行时）共用该结果（§8、§7.12）。
  - **压缩何时可用由 Pi 决定**：`prepareCompaction` 找不到切点（例如最近一条消息本身就撑满
    `keepRecentTokens`，或总量太小）就返回 `Nothing to compact (session too small)`。
    自测时若想稳定触发，需要在隔离的 agent 目录里把 `compaction.keepRecentTokens` 调小
    （`PI_CODING_AGENT_DIR` + 自带 `auth.json`），否则容易误判成「压缩坏了」。
  - 会话还短时 Pi 在 `compaction_end.errorMessage` 里给 `Nothing to compact (session too small)`，
    界面映射成「当前会话还短，暂时不需要压缩」，**不按故障展示**（需要主进程把 `errorMessage` 透传过来）。
  - 斜杠面板的「压缩上下文」应用动作走同一个确认框，两条入口行为一致。
- **token 统计**：状态卡展示连接态、吞吐、缓存命中率与上下文占用；点击上下文占用弹出 popover，展示 input / output / cacheRead / cacheWrite / 命中率 / total / cost 与 `contextUsage` 原文。
- **不再有窗口宽度降级**：原「窄窗口隐藏 tok/s / 累计 token / 扩展状态」整套断点已废除 ——
  指标现在住在固定 220px 的状态卡里，宽度不会随窗口变化（侧栏折叠时整卡隐藏）。
- **吞吐量（tok/s）口径：只算最后一条消息**（`docs/json.md` 明确「top-level `usage`
  是当前 assistant response 的累计值」，不是整轮）：
  - 计时在**每条助手消息的 `message_start`** 重置，不在 `agent_start`；
  - 流式中用「增量 / 250ms 采样窗口 + 指数平滑」，反映瞬时吐字速度，
    工具执行与思考的空档不会被算进分母（早先用「累计 / 整轮耗时」，
    一次 30s 的 bash 就把速度压到个位数 —— 用户实测「不准」即由此而来）；
  - 结束时优先用**客户端测得的单条消息耗时**，Pi 的 `durationMs` 只作兜底
    （其语义未文档化，可能含工具时间）；
  - 图标是 `Gauge`（仪表盘），数值带单位 `48 t/s`，结束后的估算值仍带 `~` 前缀。
- **输入框内的选择器**（`ComposerSelectors`，属 §7.1 布局而非状态卡）：
  - 模型触发器 = 提供商徽标 + 模型名 + 下拉箭头；下拉项同样带徽标，并显示上下文窗口与是否支持思考；
  - 思考等级触发器 = 图标 + 当前等级；只有 1 个等级时整个控件不渲染；
  - 两者都用 `title` 给出说明（"选择模型（徽标是提供商）"），不做常驻文字说明，避免撑高输入区。
- 所有数字使用等宽字体并固定小数位（tok/s 取整，百分比取整），避免宽度跳动导致状态卡抖动。

**性能（历史会话加载）**

| 措施 | 做法 | 效果（实测） |
|---|---|---|
| 分帧 O(n) | 见 §6.2：分片数组 + 只在换行处 join | 50MB 一行 4.5s → 0.13s |
| 展示载荷裁剪 | 主进程 `display-payload.ts`：图片 base64 清空 + 单个文本块上限 64KB（附 `truncated.fullChars`）；实时事件（`message_*` / `tool_execution_*`）走同一套规则 | IPC 载荷 50MB → 355KB |
| 图片按需取回 | 被裁掉的图片留在主进程 LRU 缓存（最多 8 张 / 24MB；只存 base64 + mimeType，`get()` 时才拼 data URL；单张 >24MB 不缓存），渲染层凭 `omitted.ref` 调 `piApi.getImage(ref)`；缩略图与大图都从这里取 | 载荷不变大，仍可看大图；不复制每张图片的 data URL |
| 压缩后历史重建 | `getMessages()` 走 `get_entries` → 按当前 `leafId→parentId` 取活动分支，`message` 原样保留、`compaction` 原位转 `compactionSummary`；`display-payload` 仅裁剪生成给 IPC 的那份（图片/文本上限同上） | 重开会话仍显示压缩前全部原文 + 摘要卡；合成 30MB raw：JSON parse 45ms、重建/裁剪 <1ms、IPC 载荷 1.9MB（vite-node 本机实测）；代价：首次加载需传输并解析整份原始会话（含废弃分支与压缩前内容，远程经 ssh stdout），耗时 / 内存随 raw 体积线性增长且无额外体积上限（超大 / 远程会话仍显示「载入中」提示） |
| 消息列表虚拟化 | `ChatView` 用 `@tanstack/react-virtual` 按滚动位置渲染分块（折叠区算一块），`measureElement` 校正高度 | 1849 条不再整体挂载；不再需要「载入更早」按钮，生成中也不会把正在回看的内容顶走 |
| Markdown 记忆化 | `MarkdownContent` 用 `React.memo`，流式增量时只重解析变化的那条 | 流式期间不再整列重解析 |
| 后台刷新 | 切换会话只阻塞到「消息渲染完」，会话列表/统计/补全数据源 `void` 并发刷新 | 首屏不等三次往返 |
| 工具快照节流 | `stream-throttle.ts` 在解析前按 100ms 窗口丢弃中间 `tool_execution_update` | 100 次累计快照（10MB）：IPC 事件 106→10、字节 6.4MB→321KB、耗时 851→655ms |
| 流式合帧 | `event-coalescer.ts` 把 33ms 内的增量合成一条再广播 | 2000 条文本增量：IPC 事件 2006→7，渲染层 dispatch 同量级下降，文本完整（20889 字符） |
| 后台运行时不上 IPC | 见 §7.12：只有活动运行时的事件过 IPC，其余在主进程就丢弃（连合帧器都不进） | 多会话并行时 IPC 量与「一个会话」相当，而不是乘以会话数 |
| 版本探测缓存 | `PiService.health()` 的 `pi --version` 结果按「可执行路径 + 会话目录」缓存 30s；`running` / `cwd` / `workspace` 每次现算；设置页「检测」（`probePath`）成功时顺手刷新缓存 | 切一次会话少 spawn 两次进程（每次数百毫秒）；实测连调两次只 spawn 一次；「检测」通过后不会继续显示安装引导页 |
| 补全数据源缓存 | `listWorkspaceFilesCached()`：`@` 文件列表按 workspace 缓存 5s，同一目录的并发请求共享一次扫描，最多缓存 8 个 workspace；打开 `@` 面板时 `force=true` 作废旧扫描/缓存并重扫（远程 `listRemoteWorkspaceFiles` 同步支持 force） | 切换会话不再整棵树重扫（上限 4000 条）；来回切同一对会话只扫一次；刚新增文件在打开 `@` 时立即可见 |
| 会话列表扫描合并 | 渲染层 `refreshSessions` 同时只跑一轮，期间的请求记「脏」标记、结束后补扫一次；主进程 `SessionIndex.list()` 并发请求共享同一个 in-flight Promise | 多处同时刷新会话目录只扫一次 |
| 会话索引增量刷新 | watcher 原始事件立即标脏文件路径；`list()` 只重读脏文件，未标脏条目直接复用缓存摘要；目录列表按目录 mtime 缓存；无 watcher / 丢文件名时退回全量 stat | 大量会话下内容刷新避免全量 stat / readdir；流式写盘不重复解析 |
| 渲染层分包 | `SettingsView`、8 个设置分类、新建工作区 / 分支 / 导出 / 提示等对话框与扩展抽屉/模态按需 `lazy()` 加载；markdown 栈与 react 独立 vendor chunk | 主 chunk 484KB → 402KB（约 −17%）；设置页与对话框 chunk ≤16KB（按需加载，已双通道实测） |
| 远程文件列表缓存 | 一次 `find -xdev`（上限 4000 / 深度 6）；缓存上限 16 个 workspace 的 LRU、失败 5s TTL；同 workspace 并发共享 Promise；编辑 / 删除主机时按 generation 失效（旧在飞结果不回写） | 切换 workspace 命中缓存不重复 ssh；无跨挂载点遍历 |
| 远程会话列表窗口 | >1MB 文件改 `head -c 1MB` + `tail -c 64KB` 读取头 / 尾窗口；尾部无 `session_info` 时用 `grep -q` 判断是否存在再决定是否回退全扫（与本地 streamParse 同规则） | 50MB 会话避免每个 30s 轮询逐行 awk 全文 |
| 远程主机轮询与探测 | 渲染层 30s 轮询按主机数均分整个周期错峰（`computePollStaggerMs`），首次批量加载并发上限 4；主进程 `SSH_SESSIONS` 同主机 in-flight 合并；探测成功缓存 5min、失败按 30s→60s→…→5min 退避，手动 force 重试绕过退避 | 大量自定义主机不会同时起一堆 ssh，离线主机不每 30s 重连 |
| 载入提示 | `loadingSession` → 对话区顶部一条「正在载入会话…」，**不卸载**对话区 | 切换期间不丢滚动位置 |

**注意**：裁剪只影响「主进程 → 渲染层」这一份。会话文件与 Pi 的上下文都是完整内容，
模型看到的东西不变；界面上的「已截断 / 图片已省略」提示就是为此而设。

### 7.9.1 自动重试的状态指引

重试期间 Pi **什么都不发**，界面看起来像卡住 —— 因此必须有明确指引：

| 通道 | 事件（`docs/json.md` "Retry events"） | 展示 |
|---|---|---|
| 助手回合 | `auto_retry_start` / `auto_retry_end` | 消息流末尾一张卡片（**只放消息流**：状态卡太靠边，用户反馈看不到） |
| 压缩 / 分支摘要 | `summarization_retry_scheduled` / `_attempt_start` / `_finished` | 同一张卡片，标题按来源区分（「压缩失败，正在重试」/「分支摘要失败，正在重试」） |

- 卡片内容：标题、`N 秒后重试 · 第 i/m 次`、失败原因（提供方原文）、「可以按 Esc 中止」，
  以及一个「取消重试」按钮（`abort_retry`）。
  - **为什么需要这个按钮**：Esc 走的是 `abort`，会中止整轮对话；只想放弃这次重试时
    语义过重。`abort_retry` 只取消等待，`streaming` 保持不变，Pi 之后自己收尾。
  - 点下后本地立即摘掉卡片（不等 Pi 的 `auto_retry_end`），否则会继续显示倒计时。
  - **只对助手回合的重试显示**（`lib/retry.ts` 的 `canCancelRetry`）：实测 Pi 1.7.0 的
    `abort_retry` 只中止回合重试，压缩 / 分支摘要的重试走另一条通路 —— 对后者显示按钮
    会「假装取消成功」，卡片随后又冒回来。
  - Pi 取消后会发 `auto_retry_end {success:false, finalError:"Retry cancelled"}`；
    这是预期结果，`chat-state` 用「用户已取消」标记吸收它，**不能**变成红色错误横幅。
  - 取消后焦点还给输入框（卡片立即卸载，否则焦点落到 `body`）。
- **倒计时由客户端算**：协议只给 `delayMs`，`chat-state` 在事件到达时记 `startedAt`，
  `lib/retry.ts` 负责换算（向上取整到秒，到点夹到 0）。不要用一次性 `setTimeout` 做状态，
  它会和真实的下一轮错位。
- 空会话也要显示：第一轮就失败时消息流里没有任何条目，卡片不能只放在「非空分支」里
  （实测会只剩状态卡一行小字）。
- 收尾：`agent_settled` 与中止（`markStopped`）都要清掉重试状态，否则中止后仍挂着
  「N 秒后重试」。
- `get_state` **不回报**自动重试开关（只有 `autoCompactionEnabled`），所以「重试是否启用」
  只能由运行时开关镜像维护（§19.1），不要试图从 `get_state` 读。

### 7.10 新建会话与工作区（Workspace）

**要解决的问题**

Pi 的会话归属于一个工作目录（`cwd`）。当前实现只在子进程启动时决定 cwd，导致：

1. 应用安装后从桌面启动，进程 cwd 可能是 `/` 或 `$HOME`，新建的会话落在错误的目录；
2. 无法在某个**历史** workspace 里开新会话；
3. 无法先新建一个项目目录、再在其中开会话。

**技术约束（决定了方案形状）**

- Pi 的 RPC **没有** `set_cwd` 一类的命令；会话的 cwd 在子进程启动时确定（§6.1）。
- `new_session` 只会在当前子进程的 cwd 里创建会话。
- 因此「在另一个目录开会话」**必须重启子进程并换 cwd**，没有轻量路径。这个代价要在 UI 上说清楚，不能假装是瞬时操作。

**workspace 候选决议（启动不再自动开会话，见 §7.10.1）**

下面这套顺序仍用于给出**候选**工作目录（健康报告的 `cwd`、侧栏空态兜底、
「新建工作区」对话框的预填）。启动时它**不再触发 `ensure`**：不管决议出什么，
都先显示欢迎页，由用户决定在哪工作。

| 顺序 | 来源 | 说明 |
|---|---|---|
| 1 | `config.backend.cwd` | 用户在设置页显式固定的目录，最高优先 |
| 2 | `config.backend.lastWorkspace` | 程序自动维护的「上次使用的 workspace」，非用户输入；**目录已不存在则跳过** |
| 3 | 进程 cwd | 仅当它不是家目录、`/`、`/tmp` 等「不像工作目录」的路径 |
| 4 | 无 | 候选为空；欢迎页照常显示（`health.workspace.path === null`） |

判定「不像工作目录」的路径：`/`、`$HOME`、`/tmp`、`$HOME/.config` 等系统位置；Windows 上还包括盘符根目录（`C:\`）与 `%windir%`（路径比较大小写不敏感）。`prepareWorkspace` 支持 `~/` 与 `~\` 前缀展开到家目录。

**两类候选的校验规则不同，不要合并**：

- `config.backend.cwd` 是用户**显式填**的值：目录不存在时必须报错（§7.6 的「工作目录不存在」），
  否则他会以为设置没生效。
- `config.backend.lastWorkspace` 是**程序写**的值：用户对它没有「我正在用这里」的预期，
  项目被删或改名是正常情况。目录消失时**静默跳过**该候选、继续往下决议（进程 cwd 或欢迎页），
  不能让启动卡在「工作目录不存在」——那个提示对用户没有任何可操作的信息，
  而且他并没有填过这个路径。

> 反例（踩过）：验证时把 `lastWorkspace` 写成临时目录，删掉后启动只能看到原始 IPC 错误
> 「工作目录不存在：/tmp/…」，既进不了欢迎页也看不出该怎么恢复。
命中时不要在家目录静默开会话 —— 那会让 agent 的文件操作范围变得不可预期。

**两个入口（§7.7 的侧边栏）**

| 入口 | 行为 | 代价 |
|---|---|---|
| 「新建工作区」（侧边栏顶部） | 打开对话框：可选目标主机（本机 / 已导入远程主机）；本机用系统目录选择器（含「新建文件夹」）或手输路径 → 主进程校验/创建，远程手输远端路径 → `sshPrepareWorkspace` 准备目录 → 以该目录为 cwd 起新运行时 → 新会话 | 一次子进程启动（几百毫秒） |
| 组标题右侧 `+`（历史 / 当前工作区） | 在该 workspace **新起一个运行时**（新会话 = 新子进程，§7.12），旧会话空闲即回收 | 一次子进程启动 |

- 目录选择器在部分桌面环境（尤其 Wayland）体验不佳，因此对话框**必须同时提供手输路径**的逃生口。
- 对话框在 `remote.hosts` 非空时显示「目标主机」选择（本机 / 各远程主机）；切换主机清空路径输入与错误（本地路径与远端 POSIX 路径语义不同），远端隐藏目录选择器；未导入远程主机时不渲染选择器，对话框与旧版一致（§7.10.1）。
- 远程新建工作区由 `sshPrepareWorkspace(host, path, true)` 建目录并规范化，再 `ensure({ host, workspace, createDirectory:false, freshKey })`；与侧栏远程分区 `+` 的 `RemoteWorkspaceDialog` 共用同一条 ensure 语义。
- 「新建工作区」不写入 `backend.cwd`（那是用户显式固定的设置），只更新 `lastWorkspace`。
- 启动时**不自动开会话**：见 §7.10.1 的欢迎页（即使决议出了可信目录也不自动 ensure）。

**IPC 设计（白名单，路径校验在 main）**

| 通道 | 方向 | 语义 |
|---|---|---|
| `workspace:pick` | R→M | 打开目录选择器，返回**路径字符串**或 `null`（用户取消） |
| `runtime:ensure` | R→M | 统一入口：以 `RuntimeTarget` 起/复用运行时。路径校验与目录创建都在主进程（`prepareWorkspace`） |

- `RuntimeTarget.createDirectory`（默认 `true`）：「新建工作区」传 `true`（不存在就建）；
  历史工作区的 `+`、打开历史会话、载入上次会话都传 `false` —— 目录被删掉时给可读错误，
  不静默重建一个空目录。
- `RuntimeTarget.freshKey`：同一 workspace 的多个「新会话」靠它区分会话键；没有它时
  第二次「新建会话」会复用还没落盘的那个运行时（表现为点了没反应）。
- 旧的 `pi:start-in-workspace`、`workspace:resolve` 均已删除（无调用方）。

- 「新建工作区 / 在历史工作区开会话」的 cwd 是**临时覆盖**：不写 `config.backend.cwd`（那是用户显式固定的设置），
  只更新 `config.backend.lastWorkspace`。
- 主进程必须自己校验路径（渲染层不可信），拒绝相对路径与不可写目录；返回值是 **realpath**
  （Pi 的会话 header 写物理路径，侧边栏按字符串分组，不归一会出现重复空组）。

**状态与界面变化**

- 切换期间：输入框禁用，对话区顶部显示「正在载入会话…」轻提示（同一个胶囊也用于新建工作区 / 重启 Pi；
  主区顶行不带切换状态）。
- 完成后：聊天区清空、侧栏分组高亮与状态卡指标更新、`sessions` 与 `stats` 刷新。
- **不自动恢复旧对话**：按 §7.6 的规则，workspace 变化不恢复会话；旧会话仍可从侧边栏切回。
- 从欢迎页 / 对话框创建成功后，直接进入该 workspace 的对话界面，不再要求二次确认。

**约束与非目标**

- **会话切换也会改变 workspace**：`switch_session` 会加载该会话自己的 `cwd`（§6.1），
  因此主进程必须在切换成功后同步「运行态 workspace」与 `lastWorkspace`，
  否则 `health()` 仍报旧目录、重启后会回到错误项目。这条容易漏，因为它不经过重启路径。
- 同一时刻只有一个 active workspace；多 workspace 并行在 §12 非目标内。
- 不做嵌套 workspace 探测（例如在一个仓库的子目录里再识别「子项目」）。
- 不做「最近打开项目」的独立列表 —— 历史 workspace 已经由会话列表天然给出。

**验收标准**

1. 从 `/` 或 `$HOME` 启动应用，不会在该目录建会话，也不自动开会话：显示欢迎页。
2. 在历史 workspace `X` 的组标题上点 `+`，完成后侧栏分组高亮与状态卡指标属于 `X`，`get_state().sessionFile` 落在 `X` 的会话桶下。
3. 用「新建工作区」对话框创建一个全新目录 `Y` 并开会话，`Y` 出现在侧边栏的分组里。
4. 切换 workspace 后，原会话仍可通过侧边栏切回，消息完整。
5. 传入相对路径或只读目录时，界面给出可读错误，不重启子进程。

> 实现状态：除「目录选择对话框在 Wayland 下的可用性」外均已实现并验证（见 `PROGRESS.md` M5）。

### 7.10.1 启动欢迎页

**规则**：**每次启动都不自动载入上次会话**；没有活动运行时（启动时、或用户「结束运行」掉最后一个会话之后）
就显示欢迎页，给出三个显式入口。主进程里已经活着的运行时（渲染层重载、dev HMR）仍然直接接上，
不重复弹欢迎页 —— 那属于「同一进程内的恢复」，不是启动决策。

| 入口 | 行为 | 禁用条件 |
|---|---|---|
| **继续上次会话**（主入口） | 取**全局最近活动过**的那条会话（按 `updatedAt` / 文件 mtime，跨本机与已导入远程主机；不是列表第一条 —— 列表按创建时间排序），`ensure({ workspace: cwd, host?, sessionFile, createDirectory:false })`；失败原因就地显示。整张白卡可点，右侧「继续」为视觉靶心 | 没有历史会话 / 会话列表仍在读取（含远程主机仍在连接）/ 正在启动运行时（`switching`，图标换成转圈）。**入口不隐藏** —— 隐藏会让人以为没有这个能力；标题显示三态原因 |
| **最近工作区**（卡片网格） | 本机 + 已导入远程主机的工作区按最近活动时间倒序，取前 4 个排成 2×2。卡片显示工作区名、会话数、机器徽标（配置了远程主机时本机显示「本机」，远程显示 Server 图标 + 主机名 + `SSH`；单机时本机不显示徽标）、路径（本机可 `~` 缩写，远程为完整 POSIX 路径不做本机缩写）、该工作区最新会话与相对时间；点卡片载入该工作区最新会话（带 `host`）。超过 4 个时右侧显示「最近 4 个 / 共 N 个」 | 没有工作区 / 正在启动运行时（`switching`） |
| **新建工作区**（次入口） | 整行卡片，打开「新建工作区」对话框（与侧边栏同一个组件）：可选本机或已导入的远程主机；本机选目录 / 手输 → 校验创建，远程手输远端路径 → `sshPrepareWorkspace` → `ensure(host)` → 新会话（§7.10） | 正在启动运行时（`switching`） |

- 主入口三态，不能混为一谈：**正在读取**（「正在读取历史会话…」，本机扫描与远程主机连接都算读取中）/
  **没有历史**（「还没有历史会话」）/ **读取失败**（「历史会话读取失败」+ 下方原因；优先于读取中）。
  把「还在扫」说成「没有」是错误结论。
- **远程状态**：新建工作区卡片下方显示已导入远程主机的连接状态 —— 加载中显示「正在连接 {host}…」；
  `ok:false` 显示「{host} 未连接：{原因}」+「重试」按钮（重新 `sshSessions`）。全部成功且无失败时该区不占位。
- **布局**（B2 定稿）：内容块最大宽 720px，在窗口内上下居中（`m-auto`；880×600 放不下时内容区整体滚动）；
  顶部品牌为 32px 图标 + 18px 名称同行居中 + 一行 tagline；主入口是白底 1px 边框 + 轻阴影的抬升卡片
  （约 88px 高三层：eyebrow / 会话名 / 机器徽标 + 工作区名 + 时间）；最近工作区为 2 列网格
  （卡片高 116px、圆角 12px、`bg-muted` 无边框、hover 整档 `accent`）；新建工作区为 64px 整行 `bg-muted` 卡片；
  页脚环境信息（pi 版本 · 会话目录）固定在底部居中。
- **复合键**：同一路径在不同机器上是两个工作区，分组键为 `host + NUL + path`；远程分组不传本机 `homeDir`
  （远端家目录未知，拿本机家目录缩写会写错路径）。缺少 `cwd` 的损坏会话不进入欢迎页模型（无法 `ensure`）。
- 欢迎页**占满整窗**（不显示侧栏）：此时没有任何运行时，侧栏也没有可切换的对象；
  因此也不渲染 BrandBar 与状态卡，品牌只在本页出现。
- 欢迎页**顶栏不画分割线**：44px 的 `MainHeader minimal` 保留右上角「设置」入口
  （后端路径 / 主题 / 语言都在设置页里，没有入口时用户无处可去）与（Windows/Linux 的）自绘窗口按钮 ——
  后者不能省，否则无边框窗口在欢迎页上无法最小化 / 关闭。
- `showWelcome` 必须等首屏探测落定（`useRuntimes.booted`，`health` 与 `runtimeApi.list()` 并行完成后置真）：
  `activeId === null` 在 boot 完成前也成立，不等它就会在渲染层重载时先闪一帧欢迎页。
- 载入失败（目录被删、会话文件损坏）时把主进程的可读原因显示在主卡片下方，**不跳转、不清空欢迎页**，
  用户可以改选另一个入口。
- 这里「上次会话」「工作区最新会话」的目录都不创建：目录消失说明项目已被删除/改名，在空目录里恢复会话会让 agent
  的文件操作范围换到别处（§7.10 的候选校验规则）。
- 欢迎页也复用会话条目的命名规则（`sessionLabel`），避免「侧边栏叫 A、欢迎页叫 B」。
- 对话框的目标主机选择只列出已导入的 `remote.hosts`；切换主机清空路径与错误；未导入远程主机的用户看不到主机选择器，
  界面与单机旧版一致（§7.10）。

**为什么不做自动恢复**：启动时静默载入上次会话会让用户以为昨天没收尾的那轮还在跑，
也可能在一个他并没有选过的目录里起进程；而 Pi 的一个子进程就是一个会话（§7.12），
自动开会话等于替他做了「在哪工作」的决定。

### 7.1.1 空会话：输入框居中

新建会话（或切换到一个没有任何消息的会话）时，**输入框在会话区垂直居中**，而不是贴在窗口底部：

- 居中块自上而下：标题 `新会话`（15.5 / 600）→ 一行说明（11 / `dim`，形式如 `shop · 第一条消息发出后会落到左侧列表`）
  → `Composer`（同宽 46rem）→ 提示行（`Enter 发送 · Shift+Enter 换行`）；整块在会话区里垂直居中。
- 输入框自动聚焦，呈现聚焦态（`border-ring` + 2px ring + 阴影加深，见 §7.1 的视觉状态表）。
- **首条消息发出后，输入框从居中位置过渡到底部停靠**（220ms `ease`，见 §7.2.1）；此后不再回到居中。
  判据是「`messages` 为空且没有流式内容」，不看是否有 `sessionFile`。
- 空会话时状态卡的上下文占用显示 `—/窗口大小`、缓存显示 `—`（还没有请求，不让假零值冒充数据，§7.9）。
- 空态下仍显示侧栏（新建会话需要看得见它在哪一组），与欢迎页（§7.10.1，无运行时）不同。

### 7.11 扩展 UI（`extension_ui_request`）

**为什么必须有**：扩展可以调用 `ctx.ui.select/confirm/input/editor` 之类的对话框。
在 RPC 模式下这些调用会变成 `extension_ui_request` 发到 stdout，**客户端不回包，
扩展就会一直阻塞到超时**。不实现这一层，`ask_user_question` 这类工具点下去毫无反应 ——
界面上什么都不会出现，用户只会觉得「工具坏了」。

**协议**（`docs/rpc-extension-ui.md`）：请求带 `id` 与 `method`，响应是
`{"type":"extension_ui_response","id":…,"value"| "confirmed" |"cancelled"}`。
Pi 侧对**未知 id 的迟到响应直接忽略**，所以超时后补发的取消是安全的。

#### 两种呈现形态（按语义分，不是按实现方便分）

| 方法 | 形态 | 位置 / 行为 |
|---|---|---|
| `select` / `input` / `editor` | **抽屉** | 紧贴输入框上方展开，不遮挡对话；可前后翻页 |
| `confirm` | **模态** | 居中告警框；**点遮罩不关闭**，只能点按钮或按 Esc |
| `notify` | 右上角提示 | 按 `info/warning/error` 配色，5/8/10 秒后自动消失，可手动关 |
| `setStatus` | 状态卡末行 | 追加一段等宽小字（`statusText` 缺省表示清除该键）；无则不占行，**侧栏折叠时会随之隐藏**（展开侧栏即可看到） |
| `setWidget` | 输入框上 / 下 | `aboveEditor` 在输入框上方、`belowEditor` 在**输入框下方**（两块分别渲染，顺序即视觉顺序）；等宽文本块，高度受限、内部滚动 |
| `set_editor_text` | 写入输入框 | 带自增 `seq`，同一段文本也能重复触发 |
| `setTitle` | **有意忽略** | 窗口标题属产品标识（§7.5）；协议允许客户端忽略该类通知 |

**为什么这么分**：`select` / `input` / `editor` 是**任务进行中向用户要数据**
（`ask_user_question` 就是这种），用户往往还想翻上面的对话确认上下文，
弹模态会把人挡住；而 `confirm` 是**告警 / 危险确认**，必须让用户明确表态，
适合挡住界面。参考 opencode 桌面端的做法。

#### `input` 题干自带编号列表时改用勾选项

扩展想做多选只能调 `ctx.ui.input`（Pi 的 `select` 只回一个值），常见写法是把选项写进题干、
让用户手敲编号：

```
选择要启用的功能（可多选）：
1) 登录
2) 支付
3) 搜索
占位提示：如 1,3
```

抽屉会解析这种编号列表（`1.` / `1)` / `1、` / `[1]` / `A)`，至少 2 项才算），渲染成**勾选列表**：

- 多选判定：题干含「多选 / 哪些 / 多个」或占位提示里出现逗号 → 方框（可多选）；
  否则按单选处理 → 圆点，点击即提交；
- 键盘：`↑`/`↓`（或 `k`/`j`）移动、`空格` 勾选、`Enter` 提交；
- 底部显示「已选：1,3」，提交时**按选项原始顺序**用逗号拼接（`composeChoiceAnswer`），
  与用户手敲完全等价，扩展无需改动；
- 提供「手动输入」退回文本框（扩展可能要额外文字），文本框下再给「返回选项」。

实现是纯函数 `lib/option-list.ts`（解析 / 多选判定 / 拼接，带单测），抽屉只负责渲染与键盘。
识别不出来就退回普通文本框 —— 不做更激进的猜测。

#### 抽屉的交互规则

- 抽屉头：图标 + 来源（「扩展提问」）+ 队列提示（`total > 1` 时显示「还有 N 个请求排队」，
  使用 `extUi.queued`）+ 进度（`1/2`）+ `‹` `›` 翻页 + 键盘提示；
  只有 1 个问题时**不显示进度、翻页与队列提示**（避免无意义的控件）。
- 多个「要数据」的请求**可以同时排队**（多个扩展，或扩展用 `Promise.all` 并发发问），
  用户可以任意顺序回答，翻页不改变队列顺序。
- `select`：点选项即提交；键盘 `↑`/`↓`（或 `k`/`j`）移动高亮、`Enter` 选中，首尾循环。
- **长题干预设折叠（M109）**：题干（或编号选项的 `intro`）超过 4 行或 320 字符时默认折叠为
  4 行（`line-clamp-4`），下方显示「展开全部 / 收起」按钮（`aria-expanded`）；
  展开后**只有题干区**滚动，选项 / 输入交互区固定在下方（常态不滚动、不被挤出；仅超过兜底上限或极矮窗口被压缩时才内部滚动，底栏固定不被隐藏）；短题干不显示按钮。
  判定收在纯函数 `lib/ext-ui-prompt.ts` 并有单测。
- **视觉层次（M109）**：抽屉卡片与 Composer 同一套浮起白卡语言（`rounded-[14px] border bg-card` + 轻阴影 +
  `ring-1 ring-ring/40`，头部/底部用极淡分隔线与正文分层）；题干放在 `bg-muted/40` 圆角浅底块里，
  正文 12.5px（`text-xs`）/ `leading-relaxed`，不再整段 `font-medium`；头部来源用 `t-label`，快捷键提示用 `t-meta`；
  底部按钮使用标准 shadcn `Button size="sm"`（取消 `ghost`、提交 `default`，禁用态用 `disabled`）。
- **选项样式（M109）**：选项行改为无边框圆角行（默认 `bg-muted/45`，hover `bg-accent`），
  高亮项 `bg-accent` + `ring-1 ring-ring/40` + 轻微阴影；单选带 `Circle` / `CircleDot` 标记，
  编号多选沿用 `Square` / `CheckSquare` 与编号 chip；高亮项右侧显示 `Check` 提示（键盘回车会选它）。
  字体 12.5px / 行高 1.55，长选项可换行不截断。保留 `role=listbox/option`、`aria-activedescendant`、
  `data-option-index` 等既有 ARIA / 自动化锚点。
- **交互区固定（M109）**：选项列表（`select` / 编号多选）与 `input` / `editor` 的文本框放在题干滚动区之外；
  常见 ≤6 项时不滚动、不被长题干挤出或裁剪；题干滚动区单独 `flex-1 min-h-0 max-h-[min(30vh,180px)] overflow-y-auto`。
  交互区 `min-h-0 shrink max-h-[min(37vh,260px)] overflow-y-auto`：选项总高超上限或极矮窗口被 flex 压缩时内部滚动，
  底栏 `shrink-0` 固定不被隐藏；编号选择的「已选 / 手动输入」汇总放在底栏左侧（不随选项滚动）；
  键盘 ↑↓/j/k 改变高亮时只调整交互区 `scrollTop` 保持当前项可见（独立评审修复）。
- **输入题样式（M109）**：`input` / `editor` 的 Textarea 包在圆角边框容器里
  （`rounded-lg border border-input bg-background/60`，聚焦 `focus-within:border-ring` + ring 光晕），
  单行最小高 34px、编辑器最小高 96px，内部滚动；不再直接裸露透明 Textarea。
- **选项语义（ARIA）**：`select` 与编号选项都渲染为 `role="listbox"` + `role="option"`（不是普通按钮），
  容器 `tabIndex=0`、`aria-labelledby` 指向题干、`aria-activedescendant` 指向当前高亮项；
  编号多选加 `aria-multiselectable`，每项 `aria-selected` 反映勾选；打开 / 切到选项题时焦点落到 listbox，
  鼠标按下不抢焦点，保证方向键 / 空格 / Enter 始终有效。
- `input`：`Enter` 提交；`editor`：`Ctrl/Cmd+Enter` 提交，`Enter` 换行。
- `Esc` = 取消（扩展收到 `undefined`），与模态里 confirm 的 `false` 语义对应。
- 换题时重置草稿、高亮、勾选与题干展开态；`editor` 的 `prefill` 作为初始草稿。
- 元素带 `data-ext-ui="drawer"`：它是**语言无关**的定位锚点，
  自动化与快捷键都靠它（用 `aria-label` 定位会在切语言后失效，实测踩过）。

#### 模态（告警）的交互规则

- **点遮罩 / 点外部一律不关闭**（`onPointerDownOutside` / `onInteractOutside` 阻止默认）：
  误点空白就消失会让用户以为自己回答过。
- 只能点「取消」/「确认」，或按 `Esc`（显式表达取消意图 → `confirmed: false`）。
- 标题前带告警图标，副标题写明「来自扩展的告警 · 需明确确认」，让用户知道这不是产品自带弹窗。

#### 空间分配（窗口最矮 880×600 时必须成立）

输入区是「对话区之下的一摞块」：`widget(above)` / 抽屉 / 输入框 / `widget(below)`。
窗口矮的时候如果它们都不肯让位，输入框会被顶出窗口或被抽屉盖住（实测溢出 160px）。
分配规则按「谁更重要」排：

| 块 | 规矩 |
|---|---|
| 抽屉 | 唯一「必须回答」的东西：`min-h-[150px]`、`max-h-[min(60vh,420px)]`；**题干区唯一常态滚动**（`flex-1 min-h-0 max-h-[min(30vh,180px)] overflow-y-auto`），选项 / 输入交互区固定在题干滚动区之外（`min-h-0 shrink max-h-[min(37vh,260px)] overflow-y-auto`）；常见 ≤6 项时选项区不滚动、不被隐藏；选项总高超视口兜底上限或极矮窗口被压缩时才内部滚动，底栏 `shrink-0` 固定不被顶出（M109） |
| 输入框 | **始终 `shrink-0`**（整块不许被压扁，否则补全面板与发送按钮会被裁掉）；抽屉开着时用 `dense` 把输入框**自身**高度上限从 200px 降到 96px，草稿内部滚动 |
| `widget` | 两块都可压缩，先于抽屉让位；各自 `max-h-32` 内部滚动；抽屉打开时 `compact` 压到 `max-h-12`（约两行）把高度让给题干与选项（M109） |
| 对话区 | 平时 `min-h-[96px]`（至少两行）；抽屉开着时允许压到 0 |

- 抽屉外层容器是 `flex`（行方向），让抽屉被拉伸到「压缩后的高度」；
  只写 `min-h-0` 的话抽屉仍按内容撑高，会溢出父容器并盖住输入框。
- 空会话（还没有消息）但有抽屉 / widget 时不居中：标题块用 `flex-1 + justify-end`
  吃掉上方剩余空间，抽屉仍紧贴输入框并一起停在窗口底部，不留底部空洞（M109）。
- **输入区整体有视口上限**：`max-h = 100dvh − 176`（主区顶行 44 + 对话区最小 96 + 呼吸位 36）；
  会话 tab 栏可见（会话 tab ≥ 2 个，§7.16）时再扣 36px 为 `100dvh − 212`；
  抽屉开着（`dense`）时是 `100dvh − 322`（tab 可见时 `100dvh − 358`，再让出抽屉下限 150 − 4 的余量）。
  触到上限时**先收缩补全面板**（它有内部滚动），绝不让整个输入区滚动 ——
  那样发送按钮会被滚出可视区（实测）。
- 补全面板自身也限高：常规 200px、抽屉开着 130px；列表内部滚动。
- 验收数值（CSS 像素，M109 打包产物 CDP 实测）：880×600 + 两块 widget（抽屉打开时各压到 36px）+
  10 行草稿 + 长题干抽屉时，抽屉底 335 ≤ 输入框顶 366、抽屉高 225、选项全部落在抽屉内
  （交互区无溢出 clientH=scrollH）、底栏底 334 ≤ 抽屉底 335、草稿高度被限到 96 且 `overflow-y: auto`、
  `document.scrollWidth = 880`；1180×820 抽屉高 345–380（随题干展开），选项与底栏完整可见、无横向溢出。
  6 个选项时 880×600 抽屉高 312（max-h 上限内）、6 项全部在交互区内（交互区 204px 无滚动）、底栏完整、输入框仍可操作；
  12 个长选项时交互区触发兜底滚动（交互区 222/418px）、底栏仍完整在抽屉内、输入框不被顶出；
  880×600 + 两块 widget + 补全面板打开 + 12 选项：抽屉高 186、交互区 98/398 内部滚动、底栏 240–281 完整在视口内、
  输入框 430–476 可见；键盘 11 次 ↓ 后高亮 index 11、交互区 scrollTop 293 且当前项可见。

#### 共同规则

- 请求带 `timeout` 时，界面在 `timeout + 250ms` 后自动收起并补发取消
  （Pi 到点已按默认值 resolve，这条响应会被它丢弃）。留 250ms 是为了避免与其竞态。
- 窗口 / 渲染层重载后要靠 `getPendingExtensionUi()` 把仍在等待的请求补回来，
  否则 dev HMR 一次就会让扩展卡到超时。
- 子进程退出 / 启动失败时立即清空队列并停掉定时器（`status` 订阅），
  否则界面会留下永远没人回答的控件。

#### 覆盖范围（`docs/rpc-extension-ui.md` 的 9 种方法逐一对应）

| 方法 | 主进程归一化 | 渲染层 | 备注 |
|---|---|---|---|
| `select` | ✔（选项为空直接丢弃） | 抽屉 + 高亮 + 键盘 | — |
| `confirm` | ✔ | 模态（禁点遮罩关闭） | 取消 = `confirmed: false` |
| `input` | ✔ | 抽屉单行输入（占位提示） | `Enter` 提交 |
| `editor` | ✔ | 抽屉多行输入（`rows=6`，带 `prefill`） | `Ctrl/Cmd+Enter` 提交 |
| `notify` | ✔（`notifyType` 兜底 `info`） | 右上角 toast | — |
| `setStatus` | ✔（缺 `statusText` = 清除） | 状态卡末行 | — |
| `setWidget` | ✔（`widgetPlacement` 兜底 `aboveEditor`） | 输入框上 / 下两块 | — |
| `setTitle` | ✔ | 忽略 | 见上表 |
| `set_editor_text` | ✔ | 写入输入框（`seq` 去重） | 会覆盖用户草稿 |

协议里另有若干**在 RPC 模式下本就不可用**的 `ctx.ui` 方法（`custom()`、`onTerminalInput()`、
`setWorkingMessage()`、`setTheme()` 等，见同一文档的 Limitations 一节）—— 它们不会发出
`extension_ui_request`，因此界面不需要（也无法）为它们提供形态。

**安全**：请求来自第三方扩展，主进程先做归一化（`normalizeExtensionUiRequest`），
缺字段 / 类型不对 / 选项为空一律丢弃并写 stderr；渲染层只渲染文本，不执行任何内容。
响应也由主进程重新拼装，只允许 `value` / `confirmed` / `cancelled` 三种形态。

### 7.12 多会话并行（多运行时）

**为什么必须多进程**：Pi 的一个子进程只持有一个会话 —— `switch_session` 是「换掉当前会话」，
不是并行。因此「多个 workspace / 会话同时跑」的唯一实现方式是**每个会话一个 `pi --mode rpc` 子进程**。
运行时的粒度是**会话文件**（同一 workspace 下的两个会话也各占一个进程）。

**主进程结构**

- `RuntimeManager`（`src/main/runtime-manager.ts`）持有 `Map<id, Runtime>`（id 形如 `rt-1`），
  每个 Runtime = 一个 `PiService` + workspace + sessionFile + `streaming` / `busy` 标记。
- 复用规则：同一个会话（键 = 会话文件路径；新会话键 = `workspace#new`）只起一个进程。
  - **并发 `ensure` 合并**：同一会话被连点两次（双击、快速来回切）时共享同一次启动，
    绝不起两个进程 —— 否则第二次会在进程还没启动完时调 `get_state`，
    拿到的是一条「Pi 未运行」，界面上表现为「点不开会话」。
  - **复用失败自动重建**：`get_state` 失败说明那个进程其实已经不可用，
    管理器先摘掉它再新建，而不是把报错推给用户。
- 不设并发上限（用户明确要求）；需要释放时由界面的「结束运行」显式关闭。
- **只有活动运行时的事件过 IPC**：`runtime:event` / `runtime:status` / `runtime:stderr`
  只发当前显示的那个运行时的数据，其余在主进程直接丢弃 —— 渲染层只为活动会话维护状态，
  后台事件到了那边也会按 `runtimeId` 丢掉，白付一次结构化克隆（一条工具输出最多 64KB）。
  切回后台会话时读的是快照（`getMessages()` 的 `get_entries` 历史重建 / `get_state`），不依赖期间的增量。
  运行时**列表**变化（新建 / 命名 / `busy` 变化 / 关闭）仍然广播，走 `runtime:info`；
  扩展 UI 请求（`runtime:ext-ui`）也照常广播，因为它是「需要回答」的子协议。
- 每个运行时的事件仍然带 `runtimeId`，所以将来若要显示后台活动的细节，不必改协议。

**IPC 分工**

- `piApi`：只留全局操作 —— 健康检查、会话目录扫描、应用配置、窗口、目录选择、
  Pi 自身设置、被裁剪图片的按需取回。
- `runtimeApi`：所有会话级命令都带 `runtimeId`（prompt / steer / abort / 消息 / 统计 /
  压缩 / System Prompt / 扩展 UI …），因此后台会话可以继续跑而不受前台影响。
- `runtimeApi.setActive(id)` 让主进程知道「当前 workspace」，供终端、技能、MCP 这些
  按项目作用的能力使用。

**运行态与回收（重要）**

判定「有任务」的字段是 **`busy`**，而不是「有没有子进程」，也不只是 `streaming`：

```ts
busy = streaming                                   // 正在生成
    || service.getPendingExtensionUi().length > 0  // 正在等用户回答扩展提问（ask_user_question 这类）
    || service.isBashRunning()                     // `!command` 正在执行（切走不能回收杀掉）
```

`streaming` 只表示模型正在输出。**等待回答同样是任务**：扩展命令会阻塞在那里，
若按 `streaming === false` 回收进程，弹窗与整条扩展命令会一起消失（实测踩到过）。

| 情况 | 处理 |
|---|---|
| 会话有任务在跑（`agent_start` 之后、`agent_settled` 之前，正在等扩展 UI 回答，或 `!command` 正在执行） | 保持子进程；侧边栏打圆点；`⋯` 里可出现「结束运行」 |
| 切走一个**空闲**会话 | 立即回收它的子进程（`ensure` 下次会重新起并重新载入会话文件，内容不丢）；**例外**：被打开 tab 保活的运行时（`runtime:set-pinned` 列表内，§7.16）不回收 |
| 后台会话跑完（`agent_settled`）且不是当前活动 | 立即回收 |
| 当前活动会话空闲 | 保留（用户随时可能继续发消息） |

- 回收判据统一收在 `RuntimeManager.canRecycle()`，三个条件缺一不可：
  **没有任务**、**不在启动中**、**不在保护窗口内**。
  - 启动中（`ensure` 正在 spawn）绝不能回收 —— 那会把刚起来的进程杀掉，
    界面拿到的 `runtimeId` 立刻失效（实测：连点两个会话必现）。
  - 保护窗口（`PIN_MS = 5s`）覆盖「`ensure` 返回 → 渲染层 `set_active` 到达」这段 IPC 间隙；
    渲染层一 `set_active` 就解除，之后由「活动运行时」这层身份保护它。
- 好处：不会攒一堆未打开的空闲 `pi` 进程占内存；代价：切回一个未保活的空闲会话会有一次启动延迟
  （通常几百毫秒，界面会显示「正在载入会话…」）。打开的会话 tab 通过 `runtime:set-pinned`
  保活其绑定运行时（§7.16），切 tab 不重启进程；内存随打开 tab 数增长，关闭 tab / 结束运行释放。
- 回收后侧边栏条目仍在（会话已落盘），只是没有圆点。
- **附属资源在所有摘除路径上释放**：流式合帧器（含它的 33ms 定时器）由
  `RuntimeManager` 的 `onDispose` 回调统一清理。显式关闭、空闲回收、进程退出、
  启动失败四条路径都经过 `dispose()` —— 早先只有两条清了，其余路径会留下定时器与闭包对象。
- 空闲回收是**并行**的（`Promise.all`）：每个进程优雅退出最多等 2s，串行会让一次切会话
  卡上好几秒，界面表现为输入框一直禁用。
- 「结束运行」里的 `abort` 有 **1.5s 上限**：`abort` 走普通请求通道（超时 120s），
  一个卡死的后台会话会让按钮转两分钟。到点直接停进程，会话已经落盘。

**界面**

- 同一时刻只显示一个运行时；切换 = 点击侧边栏里的会话条目或顶部会话 tab（§7.16）。
  切过去时 `usePiAgent` 先用会话快照缓存同步上屏，再向主进程校验：缓存干净且
  `sessionFile`/`messageCount` 未变时跳过 `getMessages`；否则重新拉取，后台期间生成的内容「切回即见」。
- 「结束运行」掉**当前显示的**会话时，若还有别的运行时就直接切过去（后台可能正有任务在跑）；
  一个都不剩才回到「没有运行中的会话」。
- 没有任何运行中的会话时（例如刚「结束运行」了最后一个），**输入框禁用**并说明原因：
  该状态下发送没有可路由的 `runtimeId`，静默吞字比禁用更糟。
- 切换期间的「正在切换」标记是**引用计数**：并发 `ensure` 下不能被先完成的那次提前置假。
- 侧边栏用**圆点**标出**有任务**的会话（`busy` 变化时亮/灭，见上），
  会话条目的 `⋯` 菜单里有「结束运行」。
- **切换运行时必须清空上一个运行时的扩展 UI 状态**（抽屉 / 提示 / 状态条 / 小组件 / 编辑器文本）。
  否则 B 的提问抽屉会跟着出现在 A 的界面里（实测踩到过）。
- **运行态（`isStreaming` / `isCompacting`）必须取自 `get_state`**：切回一个仍在生成的会话时，
  若把消息流重置为「空闲」，composer 会走 `prompt` 而不是 `steer`，Pi 直接拒掉
  （`Agent is already processing`），消息发不出去。`chat-state` 的 `reset` 因此带
  `streaming` / `compacting` 两个入参。
- 退出流程里 `broadcast` 直接短路（`isQuitting`）：此时渲染帧已销毁，Electron 会自己打印
  `Error sending from webFrameMain: Render frame was disposed`，`try/catch` 拦不住。
- **切换会话/项目时不许整块替换界面**：`booting` 只用于首屏（`bootedRef`），
  切换过程靠顶部一条「正在载入会话…」轻提示过渡，现有消息与输入框保持可见。
  否则每切一次都会先闪一帧「正在连接 Pi」的空窗口（实测）。
- 新建但还未落盘的会话（没有 sessionFile）在侧边栏没有条目，因此**暂时没有圆点**；
  它在**第一次生成时**落盘，主进程在 `agent_start` 时会补一次 `get_state` 把
  `sessionFile` 同步进运行时（否则会话键会一直停在 `#new`、侧边栏也找不到它）。
- 运行时的会话键**只有一个**：有会话文件时是文件路径，没有时是 `<workspace>#new`。
  新建 / 切换会话时必须重建这个键 —— 只增不删会导致 `ensure` 复用到「其实是另一个会话」
  的进程（实测能把消息发错会话）。
- 结束正在运行的会话要先确认（会中止并停掉该子进程）；会话内容已落盘，之后仍可打开。
- 运行时的会话文件用**文件名**（`<timestamp>_<uuid>.jsonl`）与侧边栏条目匹配 ——
  `/tmp` 与 `/private/tmp` 这类符号链接会让完整路径比较失败（实测圆点不显示）。

**已知边界**

- 并发进程数 = 有任务的会话 + 被打开 tab 保活的会话（§7.16）；未绑定 tab 的历史会话空闲即回收，点开时才重新起进程。
- 为更快切回而保活仅对「打开的 tab」生效（`runtime:set-pinned`）；关闭 tab / 「结束运行」后回到普通空闲回收策略。
- 后端类配置（pi 路径 / 会话目录 / 附加指令）是进程级参数：设置页的「保存并重启」
  会**先关掉全部运行时再重建一个**，重建目标是渲染层认为的活动运行时所在 workspace
  （不是列表第一个）；若重启后 `health().cwd` 与它不同，则**不恢复原会话**，开新会话
  （§7.8：否则会把 Pi 的工作目录退回旧值）。

### 7.13 用 RPC 复刻的 TUI 命令

**为什么单列一节**：Pi 的内置 TUI 命令（§ `docs/slash-commands.md`）在 RPC 模式下**不可通过
`prompt` 执行**，也**不出现在 `get_commands` 里**（协议明确：它们只在交互模式生效）。
但它们背后的能力大多有对应的 RPC 命令，所以 GUI 的职责是「自己实现同一件事」，
并把入口放进 `/` 面板的**应用动作**（§7.1）——用户不必记两套不同的操作方式。

**判定口径**：只复刻**能用 RPC 完成**的命令。需要读写 Pi 配置文件（`/trust`、`/scoped-models`）
或依赖 Pi 服务端（`/share`、`/bug`、`/changelog`）的一律**不做**（§0 红线：应用不写 Pi 配置）；
调用交互式 CLI 的（`/login`）只提供**复制命令**。

面板里的应用动作**一律以 TUI 对应的英文斜杠命令名显示**（见下表第一列：
`/compact`、`/copy`、`/export`、`/fork`、`/clone`、`/tree`、`/reload`、`/trust`、
`/session`、`/new`、`/name`）；本地化只用于右侧说明，方便中文界面下用英文键盘操作。
在输入框直接键入这些命令并回车也会执行（不依赖先打开面板）：`/compact <说明>`
预填压缩指令、`/name <名称>` 预填重命名框，其他动作只接受精确命令名；与 Pi 命令
同名时，精确输入的匹配让应用动作排前。

**映射与实现状态**

| TUI 命令 | RPC | 入口 | 状态 |
|---|---|---|---|
| `/copy` | `get_last_assistant_text` | `/` 面板「复制最后回复」 | 已实现 |
| `/compact [instructions]` | `compact`（含 `customInstructions`） | `/` 面板「压缩上下文」 | 已实现（含自定义指令） |
| `/new`、`/name`、`/resume` | `new_session`、`set_session_name`、`switch_session` | 侧边栏 / 主区顶行 | 已实现（早于本节） |
| `/model`、`/thinking` | `get_available_models` + `set_model`、`get_available_thinking_levels` + `set_thinking_level` | 输入框选择器 | 已实现（早于本节） |
| `/session` | `get_session_stats` + `get_state` | `/` 面板「会话信息」 | 已实现 |
| `/export` | `export_html`（`.jsonl` 由主进程复制会话文件；**远程走 `ssh cat` 取回**） | `/` 面板「导出会话」 | 已实现（含远程会话） |
| `/fork` | `get_fork_messages` + `fork` | `/` 面板「从历史消息分叉」 | 已实现 |
| `/clone` | `clone` | `/` 面板「复制为新会话」 | 已实现 |
| `/tree` | `get_tree`（只读） | `/` 面板「会话树」 | 已实现（只读 + 从消息分叉） |
| `/reload` | 无单条命令：重启子进程并切回原会话会重读扩展 / 技能 / 模板 / 设置 | `/` 面板「重载资源」 | 已实现（重启进程） |
| `/trust` | 同 `/reload`，但重启时追加 **`--approve`**（`pi --help`：Trust project-local files for this run） | `/` 面板「信任项目文件并重启」 | 已实现（仅本次运行生效，不写任何配置） |
| 取消自动重试 | `abort_retry`（只覆盖助手回合重试） | 重试卡片上的「取消重试」 | 已实现 |
| 模型 / 思考等级循环 | `cycle_model`、`cycle_thinking_level`（反向无 RPC：取列表前一项 + `set_model` / `set_thinking_level`） | 快捷键 `Ctrl/Cmd+P`、`Shift+Ctrl/Cmd+P`、`Shift+Tab`、`Shift+Ctrl/Cmd+Tab` | 已实现 |
| `!command`（bash 模式） | `bash`、`abort_bash` | 输入框以 `!` 开头 + 运行中 `BashCard`，完成后转为 `bashExecution` 消息条目 | 已实现（实时输出；生成中也可执行；完成后进入消息流顺序） |

**做不了的部分（协议层缺失，不是没做）**

| 能力 | 缺什么 | 后果 |
|---|---|---|
| `/tree` 的分支导航 | 没有「移动 leaf / 切分支」的 RPC（只有 `get_tree` 读取） | 只能展示树 + 从某条消息 fork，不能原地切换分支 |
| `/login`、`/logout` | 没有 RPC；`pi auth login` 需要交互式终端 | 设置页只提供「复制命令」，用户在终端里执行 |
| `/share`、`/bug` | 无 RPC，且是 Pi 服务端行为 | 不做 |
| `/import` | 无 RPC；可行路径都要写 Pi 的会话目录（§0.1） | 不做（原实现已按 §0 移除，见 `PROGRESS.md` M58） |

**共同约束**

- 所有动作都走 `runtimeApi`（带 `runtimeId`），后台会话的动作不会打到前台（§7.12）。
- **反向循环是唯一一处「前端自己算顺序」**：RPC 的 `cycle_model` / `cycle_thinking_level`
  只支持正向（core 支持 `direction`，RPC 层未透传），因此反向取 `get_available_models` /
  `get_available_thinking_levels` 的前一项。这带来一个已知差异：**正向遵循 scoped models，
  反向不遵循**（scope 列表没有暴露给客户端）。上游 RPC 支持 `direction` 后，这套前端下标
  逻辑应整体删除。
- 循环类动作要带**在途去重**（控制器里的 `cyclingRef`）：长按快捷键会按系统重复率连发，
  多个 `get_state` 响应互相覆盖会让界面停在中途某个模型上。
- 会改变会话文件的操作（`fork` / `clone` / 新建）必须同步运行时的**会话键**与
  `manager.update(sessionFile)`，否则 `ensure` 会复用到「其实是另一个会话」的进程。
- `fork` 的语义是「新建一个**空**会话 + 把被分叉的消息原文还给客户端」（实测 `pi 1.7.0`：
  新会话 `messageCount` 为 0）。因此界面的动作是「把原文预填回输入框」，
  而不是「切到一条已存在的分支」。
- 分叉 / 复制得到的会话**在发出第一条消息之前没有落盘文件**（`get_state().sessionFile`
  已是新路径，但磁盘上没有它，实测 `stat` ENOENT）。侧边栏因此暂时列不出这条会话，
  这与「新建未落盘会话」是同一形态，不是缺陷。
- `fork` / `clone` 要求当前会话**已落盘**：新建后还没发过消息的会话会被 Pi 拒绝
  （`has not been saved yet`），界面把它映射成「先发一条消息」的提示。
- 动作的成功反馈用**一次性轻提示**（顶部横幅，4 秒后自动消失），失败走同一个位置的
  错误横幅（错误优先）；不弹模态、不写日志了事。
- 新增动作必须同时补：`zhCN` / `enUS` 两份文案、单元测试（纯逻辑）、
  以及用真实 `pi` 子进程验证协议形状的冒烟用例（`pi-command-parity.smoke.test.ts`）。

### 7.14 易犯的疏忽（评审反复踩到，写在这里避免再犯）

| 疏忽 | 症状 | 正确做法 |
|---|---|---|
| **远端路径没带 `host`** | 用远端 workspace/sessionFile 调 `ensure`，却在本机起了一个 pi 进程 | 凡是从「活动运行时」派生的操作（新建会话 / 侧栏 `+` / 面板动作），`ensure` 必须带 `host`；`RuntimeTarget.host` 就是这个开关 |
| **依赖数组漏项** | 回调里判断 `bash?.running` / `streaming`，依赖里没写 → 闭包拿旧值，判定失效（例如命令执行中允许了重载） | 回调里读到的每个可变值都要进依赖；宁可用 ref 也别漏 |
| **`void` 掉 Promise** | `void onStop()` 失败时是 unhandled rejection，界面零反馈 | `void x().catch(() => undefined)`，或走统一的错误横幅 |
| **无条件回填状态** | 发送失败 `setValue(text)` 把用户新敲的草稿抹掉 | 回填前判空（`setValue(cur => cur === "" ? text : cur)`） |
| **`setState` 后不刷新派生数据** | 换模型后上下文窗口变了，状态卡仍用旧分母 | 改模型 / 切会话后补 `refreshStats()` |
| **主进程解析不缓存 / 不设上限** | 每轮全量扫会话、`cat` 大文件进内存 | 首尾窗口 + TTL + 并发上限（§7.9 的性能表） |
| **只修一处调用点** | 同一个 API 有多处调用（如「回到底部」），只改了一处 | 改完 `grep` 一遍该 API 的全部调用点 |

### 7.15 内嵌终端

**定位**：用 xterm.js + node-pty 在应用内提供交互式终端，避免切到外部终端窗口。
原为实验分支 `feat/embedded-terminal`；M101 已显式取消「实验分支不得合入 develop」的限制，
按功能拆分为多个特性分支并合入 `develop`（人工验收清单仍见 `TODO.md` P0）。

**入口与布局**
- 入口是**输入框下方页脚右侧的独立「终端」按钮**（`data-embedded-terminal-toggle`，`aria-pressed`，tooltip/aria-label 为「打开/关闭内嵌终端」），切换主区底部终端面板；有活动运行时且存在 workspace 时才可用。主区顶行 `⌨` 仍只打开系统终端，不触发内嵌终端。
- 面板固定高度 **240px**（`h-60`），与主区同宽，位于主区最底部（Composer 下方）；打开时对话区与输入区自动让出空间。
  - 设置页打开时随 `<main>` 的 `hidden` 一起隐藏但**不卸载**，返回后 PTY 与 xterm 滚动内容保留。
  - 欢迎页（无运行时）不渲染面板；`terminalOpen` 回到欢迎页时自动关闭并回收。
  - 扩展提问抽屉打开（`dense`）时终端面板 `display:none` 让出高度（组件不卸载，PTY 保留），
    抽屉关闭后恢复；Composer 视口上限与草稿高度上限在终端打开时扣除 240px（`100dvh-416px`；
    会话 tab 栏可见时再扣 36px 为 `100dvh-452px`），保证 880×600 下输入框与页脚不被终端顶出窗口。
- 面板头（32px）：`Terminal` 图标 +「终端」+ shell 徽标（本地 shell basename / 远程 `ssh`）+ workspace 路径
  （本地 `~` 缩写、远程完整 POSIX 路径，tooltip 全路径）+ 退出状态（`终端已退出（{code}）` / 信号）；
  右侧依次是「重启终端」「在系统终端中打开」「关闭终端」图标按钮（带 tooltip 与 `aria-label`，`data-embedded-terminal` 为语言无关锚点）。
- 面板主体：xterm.js `Terminal` + `FitAddon`，`scrollback: 5000`、`macOptionIsMeta: true`；启动时 `fit()`，
  `ResizeObserver` 跟随容器尺寸变化（窗口缩放、设置页返回、抽屉打开）并把 `onResize` 同步给 PTY。
- 状态：`connecting`（「正在启动终端…」覆盖层）/ `ready` / `exited`（保留最后输出，头部显示退出码或信号，可重启）/
  `error`（可选中错误原文 + 重试按钮，不重复拼接前缀）。

**主进程后端（`src/main/embedded-terminal.ts`）**
- `EmbeddedTerminalManager`：`create / write / resize / ack / dispose / disposeAll / killAllSync`，每终端一个 `node-pty` 进程（id `term-N`）。
- 目标**只从主进程活动运行时解析** `(host, workspace)`；无活动运行时返回 null（报 `terminal.noWorkspace`），
  **绝不回退 `process.cwd()`**。渲染层不传路径、shell、命令或主机（§10）。
- 本机：校验 workspace 目录存在；`resolveLocalShell` 取 `$SHELL -l`（macOS 缺省 `/bin/zsh`，Linux `/bin/bash`，Windows `ComSpec`），
  `cwd = workspace`，`TERM=xterm-256color`、`COLORTERM=truecolor`。
- 远程：复用 `buildSshInvocation(host, remoteTerminalCommand(workspace), { tty: true, keepalive: true })`
  （端口 / 用户 / 证书 / 密码 askpass / ProxyJump / 保活与 §4.2 完全一致），在 PTY 里跑 `ssh`；
  远端命令执行 `cd '<workspace>' && exec "${SHELL:-/bin/sh}" -l`；Windows workspace 执行
  `powershell -NoLogo -NoExit -EncodedCommand …`（`Set-Location` 到 workspace 后保留提示符）。
- 尺寸 `normalizeTerminalSize` 夹紧到 `cols 20–400 / rows 5–200`（缺省 80×24）；单次 `write` 上限 1MiB（UTF-8 字节；渲染层先按 64K 码元分片并避免劈开代理对 / CRLF；主进程仍校验并写 stderr 诊断）。
- workspace 校验区分 `ENOENT` / `ENOTDIR`（目录不存在）、非文件夹（`terminal.dirNotDirectory`）与权限 / I/O 失败（`terminal.dirAccessFailed` 带 errno），不把一切 stat 失败都报成不存在。
- 生命周期：
  - 渲染层关闭面板 / 切换 workspace（React `key = host|workspace`）/ 重启时 `dispose`；
  - 窗口关闭、`webContents` 整页 reload（`did-start-navigation` 主帧）、`render-process-gone`、应用退出
    （`before-quit`）由主进程 `disposeAll()` 统一回收（5s 硬兜底 `killAllSync()`），避免旧 shell 成为孤儿；
  - `disposeAll` / `killAllSync` 递增 generation，`create()` 在 `await stat` 后若代际变化则放弃 spawn
    （防止「点开瞬间关窗」留下无人管理的进程）；
  - 输出按 16ms 合帧；单批 ≥64KB 时暂停 PTY，渲染层 `xterm.write` 回调后发 `ack` 再恢复（流控，防 `yes` 洪泛）；
    暂停后 5s 等不到 ack 自动恢复兜底（渲染层重载 / 丢 ack 不卡死）；合帧定时器不覆盖已有定时器；
  - 主动 dispose 的 id 已被摘除，不向界面推送「退出」；进程自行退出 / `exit` 命令发送 exit 事件；
  - POSIX 只用安全组信号（先 `kill(-pid, 0)` 探活避免 pid 复用误伤；`forceKillProcessTreeByPid` 在进程组消失时
    不再补裸 pid SIGKILL）；Windows `pty.kill()` 不带信号，强制结束走 `taskkill /T /F`（§7.15 评审修复）；
  - `terminate` 的 600ms 升级定时器与 1.5s 等待定时器都 `unref` 并在 `finally` 清理。

**渲染层交互与边界**
- `window.terminalApi`：`create(options?)` / `write(id, data)` / `resize(id, cols, rows)` / `ack(id)` / `dispose(id)`
  + `onData` / `onExit` 订阅；`WRITE` / `RESIZE` / `ACK` 走 `ipcRenderer.send`（不等回执），其余 invoke。
- 创建响应前到达的输出 / 快速退出按 id 缓冲，`create` 成功后按顺序交付，避免首屏提示符或立即退出的 shell 丢失；
  输出写入 callback 内发 ack（流控）。创建期间布局变化会让 `terminal.cols/rows` 与 create 请求尺寸不同：
  响应返回后若 fit 本身改变了尺寸由 onResize 同步，若 fit 无变化但尺寸已过期则补发一次 resize（不重复 IPC）。
- 组件挂载目标用最近一次有效 `{host, workspace}`：切换会话 / 运行时的短暂 workspace 空档不卸载终端（PTY 不被误杀），
  只有真正拿到新目标（React key = host|workspace）才重挂；回欢迎页 / 关闭面板才卸载。
- 焦点：创建完成时只有焦点仍在原处（或面板内 / body）且不在其它输入框时才聚焦 xterm，
  防止异步启动抢占用户在 Composer 正在输入的内容；重启按钮聚焦终端。
- 主题：从 `--background` / `--foreground` 等 CSS 变量解析背景 / 前景 / 光标 / 选区（隐藏探针转 hex），
  ANSI 16 色浅 / 深两套；`MutationObserver` 监听 `<html>` 的 class/style（主题、字号切换）并 `fit()`。
- `prefers-reduced-motion: reduce` 时 `cursorBlink = false`，并监听媒体查询变化。
- 快捷键：终端聚焦时 App 不抢 `Ctrl/Cmd+P`、`Shift+Tab`（目标位于 `[data-embedded-terminal]` 内直接 return）；
  `Esc` 由 xterm 自身处理，不触发停止生成。

**已知限制**
- 固定高度（暂无拖拽调整 / 多标签 / 分屏 / 搜索）；无 shell / 终端程序设置项（使用系统 `$SHELL`）；
- 远程真实主机与 Windows / Linux 打包尚未人工验收，已列入 `TODO.md` P0；
- 文件链接识别、图片粘贴等 xterm 增强未接入。

### 7.16 会话 tab 栏（多运行时并行与侧栏联动）

**定位**：消息区上方的会话 tab 栏是并行会话的主要切换入口；侧边栏保留历史导航与机器/工作区运行中徽标，不再重复列活动会话面板（原 `ActiveSessionsPanel` 已移除）。目标是本机 + 多台远程主机同时运行时，一眼看到并一键切到活动会话，且侧边栏自动定位到对应 session。

**Tab 语义（生命周期与运行时解耦）**

- 一个 tab = 一个已打开的会话：`host? + workspace + sessionFile?` + 当前绑定的 `runtimeId?`。
- tab 是**渲染层内存状态**（`useSessionTabs` + `lib/session-tabs.ts` 纯函数），**不写 localStorage**；应用重启回到欢迎页；渲染层重载（dev HMR / preload 重建）时根据主进程仍存活的运行时重建 tab。
- **打开的 tab 保活其绑定运行时**：`useSessionTabs` 在 tabs/runtime 绑定变化时调用 `runtime:set-pinned`（完整存活运行时 id 列表），主进程 `RuntimeManager` 对列表内的运行时不做空闲回收；切 tab 直接 `activate`，不重启 pi 进程。关闭 tab / 侧边栏「结束运行」/ 运行时退出后解除保活并回收。
- **不为 detached tab 保活**：运行时被手动结束时 tab 变 detached（元数据保留），点击时重新 `ensure`（与侧边栏点历史会话同一路径，显示「正在载入会话…」）；tab 元数据不持久化，不写 localStorage。
- 去重：同一 `host + sessionFile`（符号链接差异用文件名 basename 兜底）只对应一个 tab；未落盘新会话用当前 `runtimeId` 绑定，首次生成落盘后更新同一个 tab 的 `sessionFile`。
- 从已有 sessionFile 切换到另一个 session（fork / clone / `/new` / `switch_session`）时：旧 tab 保留为 detached（可点击重新 ensure），新会话建新 tab。
- 运行时被回收 / 结束 / 崩溃：已落盘 tab 保留为 detached；未落盘新会话无法恢复，移除 tab；没有任何运行时且回到欢迎页（非重启 Pi 的过渡态）时清空 tabs。
- tab 标题/主机徽标从本地与远程会话摘要取（`sessionLabel` 等），回退 `runtime.title` →「新会话」；重命名后随会话列表刷新自动更新。

**布局与视觉**

- 位置：`MainHeader` 下方、chat 区（含错误横幅/对话/输入区）上方；设置页隐藏 `<main>` 时随之一同隐藏但保留状态；欢迎页不渲染。
- 显示条件：**打开的 tab ≥ 2 时显示**；只剩 1 个 tab 时收起 tab 栏（单会话保持极简与高度）。
- 高度 **36px**（`py-1` + tab `h-7`）；与顶行合为同一 top chrome：tab 栏可见时 `MainHeader` 隐藏自身底线（`borderless`），由 tab 栏底部 `after` 绝对定位 1px 线（完整 `--border`，不占高度）画整条唯一结构线；不可见时顶行保持原底线。仍不新增第二条分割线。
- 行内容：状态点（运行中 `emerald-500`、当前空闲弱化前景色、切换/载入中旋转图标）、多机时主机徽标（等宽小字、超长截断）、会话名（单行截断）、workspace 短名（弱化小字）、关闭按钮 `×`（独立按钮，不嵌套在 tab button 里；命中区 24×24）。
- tab：`h-7`、`min-w-[120px] max-w-[200px]`、`shrink-0`、`rounded-md`；当前 tab 用 `bg-accent` + 底部 2px 强调条 + `aria-selected="true"`；非当前 hover `bg-accent/60`。
- tab 栏 `overflow-x-auto`（隐藏滚动条，支持滚轮横向滚动）；活动 tab 变化时 `scrollIntoView({ inline: "nearest", block: "nearest" })`。
- tooltip：完整 `host · workspace` 与会话文件路径。
- **高度约束**：tab 栏可见时 Composer 视口上限与草稿上限按 §7.11/§7.15 再扣 36px（常规 `100dvh-212`、抽屉 `100dvh-358`、终端 `100dvh-452`）；不可见时不扣。

**打开 / 激活 / 关闭**

- 所有会话打开入口（侧边栏会话、欢迎页继续/最近工作区、新建工作区、组标题 `+`、`/new`、fork、clone、ensure 返回）统一同步为 tab；不重复创建。
- 点击 tab：绑定运行时存活则 `runtimes.activate(runtimeId)`；detached 则用 `{host, workspace, sessionFile, createDirectory:false}` 重新 `ensure`（进行中 tab 显示 loading 并去重连点）；失败走错误横幅并保留 tab。
- **关闭 tab（`×`）**：
  - 运行中（busy）的绑定运行时：弹与侧边栏「结束运行」相同的确认框，确认后 abort + dispose + 移除 tab；取消不改状态。
  - active 且空闲，且关闭后还有其他 tab：优先选右侧相邻 tab，否则左侧；切换/ensure 相邻 tab 后停止旧运行时并移除旧 tab。
  - 关闭到只剩 1 个 tab 时 tab 栏自动收起（单会话保持极简）；最后一个会话的结束/回收走侧边栏「结束运行」，回到欢迎页时清空 tabs。
  - 非 active 且空闲（或 detached）：先停止绑定空闲运行时再移除 tab；detached 直接移除 tab。
- 侧边栏「结束运行」不清除已落盘 tab（变 detached，可点击重开）；未落盘新会话则移除 tab。

**侧栏定位联动（Tab ↔ Sidebar）**

- App 维护 `SidebarRevealRequest = { seq, host?, workspace, sessionFile? }`；每次 tab 激活（含重复点击当前 tab、关闭后自动切相邻 tab、ensure 成功切过去）递增 `seq` 发出请求。
- Sidebar 收到请求：
  1. 机器键 `host ?? "local"` 无条件加入 `expandedMachines`（显式定位覆盖手动收起；用户之后再次手动收起仍生效，直到下次定位/切机器）。
  2. workspace 作用域键 `workspaceScopeKey(host, workspace)` 从 `collapsedCurrent` 移除并加入 `expanded`（`revealWorkspaceGroupState` 纯函数；兼容远程列表尚未加载完/暂非 current 的兜底）。
  3. 在状态提交后的 `requestAnimationFrame` 中滚动 `listRef` 内的活动会话行（`SessionItem` 当前行与未落盘「新会话」占位行都带 `data-current-session=""`），使用 `scrollIntoView({ block: "nearest", inline: "nearest" })`；连续请求取消上一个 rAF 只执行最后一次。
- 目标行尚未出现在 DOM（远程会话列表 loading）时保留 pending；`sessions` / `remoteHosts` 更新出现活动行后自动补滚；列表加载失败则保持分区展开并显示错误/重试，不报错；目标始终不存在时静默结束。
- Sidebar 接收 `sidebarCollapsed`：折叠时不滚动，但照常更新展开集合；当 `true → false` 展开时自动滚动到活动会话。
- 反向联动：侧边栏点击会话 → tab 激活 + tab 栏把活动 tab 滚入可视区；同一份 active 状态不两边不同步。
- 保留现有 `nextAutoExpandMachine` 作为普通活动机器切换的兜底；显式 reveal 优先级更高，可强制展开同机/同分组。

**无障碍与键盘**

- 容器 `role="tablist"` + `aria-label`（走 i18n）；每个 tab `role="tab"` + `aria-selected`；关闭按钮 `aria-label` 含会话名；焦点环 `focus-visible:ring-1`。
- `←` / `→` 在 tab 间移动并激活，`Home` / `End` 跳首尾（roving tabindex / 焦点跟随）；不劫持 `Ctrl+W`；`Ctrl+Tab` 后续可选。
- tab 栏不接收流式 `entries` / token 数据，只依赖 `runtimes`、tabs 元数据与会话摘要；`memo` 比较忽略回调引用，确保流式 33ms 重渲染不重绘 tab 栏。

**性能约束**

- 不新增 pi/ssh 子进程（保活的打开 tab 沿用其已有进程，关闭 tab 释放）；只新增低频 `runtime:set-pinned` IPC（tabs/runtime 绑定变化时且签名变化才发），**不转发后台运行时事件**，保持 §7.9/§7.12「只有活动运行时过 IPC」的优化；只渲染活动运行时的一份 `usePiAgent`/ChatView，不挂载隐藏的其它会话视图。
- **会话快照缓存（`lib/pi-snapshot-cache.ts`）**：切走时在 layout cleanup 同步写入当前会话快照（messages/state/streaming/compacting/dirty/status/models/levels/stats）；切回时 `useLayoutEffect` 在绘制前提交缓存，后台再向主进程确认。缓存键统一按 `host + 文件名`（未落盘新会话无稳定键，不写缓存）；恢复时流式态取活动运行时的权威 `streaming`，`stats` 无条件随缓存恢复（缓存为 null 也清旧值）。缓存干净（离开时无任务、非流式/压缩）且 `get_state` 的 `sessionFile` / `messageCount` 未变、非流式时**跳过 `getMessages`**（大会话整段历史传输 + 重建 ChatView 是切 tab 卡顿主因）；否则重新拉取并 reset；缓存写入放在 `refreshStats()` 之后避免把上一会话统计写进新快照。缓存仅内存 LRU 6 个会话，不写 localStorage/Pi 配置。
- 切换 tab 的加载成本：保活运行时为 `get_state`/`getModels`/`getThinkingLevels` 轻量校验（命中干净缓存时无 `getMessages`）；detached tab 重新 `ensure`。
- 联动只发生在激活时：O(1) 查询 + 一次 rAF 滚动，不监听 scroll 事件、不做持续 DOM 查询。

**实现文件**

- `src/renderer/src/lib/session-tabs.ts`（+ `.test.ts`）：tab 模型、与运行时同步/合并/去重、detached 处理、关闭后选相邻 tab、reveal 状态辅助
- `src/renderer/src/hooks/useSessionTabs.ts`：tab 状态、与 `runtimes`/会话摘要同步、`openTab` / `activateTab` / `closeTab`
- `src/renderer/src/components/SessionTabs.tsx`：tablist UI、横向滚动、键盘与 ARIA
- `App.tsx`：接入 tab 栏、统一所有打开会话入口绑定 tab、关闭/确认协调、`SidebarRevealRequest`、Composer `tabsVisible` 高度补偿
- `Sidebar.tsx` / `SessionItem.tsx` / `WorkspaceGroup.tsx`：移除活动会话面板；reveal 请求展开机器/分组并滚动 `data-current-session`；保留运行中徽标与 `nextAutoExpandMachine`
- `lib/workspace-prefs.ts`：新增 `revealWorkspaceGroupState` 纯函数
- `lib/sidebar-activity.ts`：保留 `countRunningRuntimes` / `nextAutoExpandMachine`；删除活动面板专用的 `selectActiveRuntimes`
- `src/shared/i18n.ts`：新增 `tabs.*`（区域名、关闭、运行中/载入中等）中英成对文案

**验收要点**

1. 本机 + 多台远程机器多个打开/运行中会话时，tab 栏显示全部已打开会话及运行状态点/主机徽标，点击 tab 立即切换（存活运行时 activate、detached 重新 ensure）。
2. 点击 tab 后侧边栏自动展开对应机器与 workspace 分组并滚动到活动会话，活动行高亮；重复点击当前 tab 也能重新定位。
3. 侧边栏折叠时点 tab 不自动展开侧栏；展开侧边栏后自动定位到活动会话。
4. 关闭 idle tab 切相邻 tab；关闭 busy tab 先确认；关闭到只剩 1 个 tab 时 tab 栏收起；侧边栏结束最后一个运行时回到欢迎页并清空 tabs；关闭后无残留进程。
5. 远程会话列表加载中/失败后重试，出现目标行后自动完成侧栏定位；未落盘新会话可定位到占位行。
6. tab 栏只在 ≥2 tab 显示；单会话无额外高度；880×600 + 终端/抽屉/补全面板/多行草稿不把输入框顶出窗口。
7. 流式输出期间 tab 栏不随 token 重渲染；不产生后台事件 IPC；不改动空闲回收。

## 8. 状态管理（Renderer）

三个 hook，职责互不重叠：

**`useRuntimes`（多运行时）**

- 状态：`runtimes`（全部运行中的会话）、`activeId`、`health`、`switching`、`error`。
- 命令：`ensure(target)`（`RuntimeTarget`：workspace / sessionFile / createDirectory / freshKey）/
  `activate(id)` / `dispose(id)` / `restartAll()` / `reload(id)`。
- 首屏决议：**只**读健康状态与主进程里已有运行时；**不自动确保任何会话**。
  没有运行时 → 欢迎页（§7.10.1）；已有运行时（渲染层重载 / dev HMR）→ 直接接上。
- `health` 是首屏唯一必拉的数据（欢迎页也要用它判断 `pi` 是否可用与家目录）；
  `App` 因此优先读这一份，`usePiAgent` 在 `runtimeId === ""` 时不再重复拉。

**`useSessionTabs`（会话 tab 状态，§7.16）**

- 状态：`tabs`（打开会话的有序元数据：id / host / workspace / sessionFile / runtimeId / title）、`activeTabId`、`openingTabId`（detached tab 重新 ensure 期间的加载态）。
- 同步：`runtimes` 变化时根据 `runtimeId` / `host+sessionFile` 去重并绑定/解绑，未落盘新会话首条消息落盘后原地更新 tab；从已落盘会话切到新会话（fork/clone/`new`/`switch_session`）时旧 tab detached、新会话建新 tab；没有运行时且回到欢迎页时清空 tabs。
- 动作：`openTarget`（打开/激活会话并建/绑定 tab）、`activateTab`（存活运行时 activate，detached 则 ensure）、`closeTab`（busy 走确认，idle 切相邻或回欢迎页）；`tabs`/`runtimes` 变化时把存活绑定 id 列表经 `runtimeApi.setPinned` 发给主进程保活（§7.16）；不持久化、不转发后台事件。

**`usePiAgent(runtimeId)`（单个运行时的会话与流式）**

- 状态：`messages`（含流式重建）、`toolCalls`（`Map<toolCallId, …>`）、`session`（当前会话信息）、`models` / `currentModel` / `thinkingLevel`、`isStreaming`、`pendingQueue`。
- 统计状态（§7.9）：`stats`（`get_session_stats` 结果）、`throughput`（tok/s）、`workspace`（由 `sessions` 推导的当前 cwd）。
- 初始化：`start()` → `get_state` + `getMessages()`（主进程以 `get_entries` 重建完整历史，含压缩前原文，§7.9）+ `get_available_models` + `sessionIndex.list()`；随后按 §7.6 应用默认模型 / 思考等级。
- 订阅：main 通过 IPC push 事件，preload 转发，hook 内按 §6.4 归并。
- 统计刷新：`agent_settled` / 会话切换后调 `getSessionStats()`；流式中用 `message_update.usage` 本地计算吞吐，不每帧请求。
- 命令：`send` / `steer` / `followUp` / `clearQueue` / `stop` / `abortRetry` / `newSession` /
  `switchSession` / `getForkMessages` / `getTree` / `forkFrom` / `cloneSession` / `renameSession` /
  `setModel` / `setThinkingLevel` / `cycleModel` / `cycleThinkingLevel` / `restart` /
  `getSessionStats` / `getSystemPrompt` / `readLastReply` / `exportSession`（§7.13 的应用动作）。
  `send` 只负责「未在生成」的 `prompt`；生成中由 `steer` / `followUp` 分派，
  避免一条路径里塞两种语义（曾经就是「生成中一律 followUp」，用户无法选）。

**`useSettings`（应用配置）**

- 启动时 `config:get` 拉取全量配置；返回 `settings` / `update(patch)` / `reset(scope)` / `dirty`（后端类是否有未保存改动）。
- 订阅 `config:changed` 推送，保证多窗口或外部改文件后仍一致。
- 外观与交互类设置变化时，hook 负责把值下发到 DOM（`html` 的 `dark` 类、`--font-size-*` 变量），组件不直接操作 DOM。
- 主区顶行的主题 / 语言菜单、设置页主题单选、Composer 发送键、工具卡片默认展开态均从它读取，不各自读 localStorage。

## 9. 持久化：会话与配置

### 9.1 会话文件

- 目录：`~/.pi/agent/sessions/<url-encoded-cwd>/<timestamp>_<uuid>.jsonl`（可用 `PI_GUI_SESSION_DIR` 覆盖）。
- 每文件首行是 `session` header：`{type:"session",version:3,id,timestamp,cwd}`。
- **本地会话目录有文件监控**（§9.1）：`fs.watch(root, { recursive: true })` 防抖 600ms，
  **只在「会话文件集合」变化（新增 / 删除 / 改名）时**广播 `pi:sessions-changed`，
  渲染层收到就 `refreshSessions`。刻意**不按内容变化广播**：流式输出会不停写同一个文件，
  按内容刷新等于每 600ms 重扫一遍会话目录（大文件时是真实的 IO 灾难）。
  重命名后的名字变化由 `renameSession` 自己刷新，不依赖监控。
- `SessionIndex`（main 进程）**流式解析**每个文件（恒定内存；首尾窗口读取、必要时回退全扫），提取 header、最后一条 `session_info` 的名称、首条用户消息预览；按 `mtime+size` 缓存解析结果与摘要，未变化不重解析；有 watcher 时只重读被标脏的文件（并发 `list()` 共享同一个 in-flight Promise）。
  - 不能只读文件头部：重命名追加的 `session_info` 可能离文件末尾很远。
- `name` 优先取 `session_info` 记录，缺失则显示首条消息预览，再缺失才回退到目录名 + 时间。
- 不直接改会话文件内容；重命名走 `set_session_name`（作用于当前加载会话）。

### 9.2 应用配置（设置页的数据源）

- 位置：`app.getPath("userData")/config.json`（Linux 上即 `~/.config/Pi Cable/config.json`；
  目录名来自 `productName`，改产品名会改变该路径）。
- 唯一管理者是主进程的 `ConfigStore`：
  - 读取时**逐字段校验并合并默认值**，缺失 / 类型错误 / 多余键均不报错，保证旧版本配置能平滑升级；
  - 写入用「临时文件 + `rename`」原子替换，避免崩溃时留下半截 JSON；
  - 文件损坏时回退到全默认值，并把损坏文件重命名为 `config.json.bak` 保留现场。
- 通道：`config:get` / `config:set`（部分更新 patch）/ `config:reset`（按分类重置）；变更后广播 `config:changed`。
- 字段分两类：
  - **用户设置**（`piPath` / `sessionDir` / `cwd` / 主题 / 字号等）：只有用户操作才改动；
  - **程序维护**（`backend.lastWorkspace`）：由主进程在切换 workspace 成功后写入，用于下次启动决议（§7.10），
    设置页不暴露该字段，`config:set` 也要拒绝渲染层直接写它。
- **优先级**：环境变量 > 配置文件 > 内置默认值。
  - `PI_GUI_PI_PATH` 与 `PI_GUI_SESSION_DIR` 仍可覆盖（便于自动化测试）。
  - 被环境变量覆盖的项在设置页显示为只读并注明原因，不静默忽略。
- 启动顺序：`ConfigStore` 加载 → 取 `piPath` / `sessionDir` / `cwd` → 检查 `system-prompt-append.md` → 构造 `Target` 与 `SessionIndex` → `health()` → `start()`。
- 附加系统指令**不放进 `config.json`**：它是大段文本且需要作为文件路径传给 CLI，独立为 `userData/system-prompt-append.md`（§7.8）。
- **SSH 凭据**：自定义主机资料（`remote.customHosts`：名称 / 主机地址 / 端口 / 用户名 / 身份文件）在 `config.json`；
  密码绝不进 `config.json`，由 `SshCredentialStore` 用 Electron `safeStorage` 加密存 `userData/ssh-credentials.json`（0600），
  `config:reset("remote")` 不会删密码文件（残留密钥不可用于无对应主机的连接；删除自定义主机时才删对应项）。
- 渲染层**不得**直接读写 localStorage 存业务配置；`localStorage` 仅可用于无语义的界面偏好（如侧边栏折叠态、workspace 分组折叠态）。

## 10. 安全

- `contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`。
- preload 仅通过 `contextBridge` 暴露以下**白名单命名空间**，每个方法对应 `ipc-channels.ts` 里的一条通道；不暴露任意 `ipcRenderer` / `shell` / `fs`：

  | 命名空间 | 职责 |
  |---|---|
  | `window.piApi` | 全局能力：应用信息（版本 / Electron / Chromium / Node / 平台，关于页用）、健康检查、`pi --version` 探测、会话列表扫描、System Prompt（按活动运行时）、被裁剪图片按需取回、附加指令读写 |
  | `window.runtimeApi` | 会话级命令（全部带 `runtimeId`）：prompt / steer / abort / 消息 / 统计 / 压缩 / 扩展 UI 应答，以及 `onEvent` / `onStatus` / `onStderr` / `onRuntime` / `onExtensionUi` 订阅 |
  | `window.configApi` | `config.json` 读写与变更订阅（§9.2） |
  | `window.windowApi` | 最小化 / 最大化 / 关闭 + 窗口状态订阅与查询（§7.5） |
  | `window.systemApi` | 在当前 workspace 打开终端 / 文件管理器（不接受路径参数，§7.8）；终端按活动运行时自动走本机目录或远程 `ssh -t` |
  | `window.terminalApi` | 内嵌终端桥：`create / write / resize / ack / dispose` + `onData / onExit`（§7.15）；目标由主进程从活动运行时解析，渲染层不能传路径 / shell / 主机 |
  | `window.workspaceApi` | 目录选择器与路径校验（§7.10）、当前 workspace 的 Git 分支只读查询（§7.5） |
  | `window.piSettingsApi` | Pi 运行时四开关读写（§19，不写 Pi 配置文件本体；由 Pi 经 RPC 自行落盘） |
  | `window.skillsApi` | 技能只读清单 + 安装/卸载（`pi install/remove`，§20.1） |
  | `window.mcpApi` | MCP 只读清单 + 探测 / 登录/登出（§20.2） |
  | `window.sshApi` | 自定义 SSH 主机列表（含 hasPassword / hasPassphrase，不回传凭据）/ 保存 / 测试连接 / 删除 / 私钥文件选择（§4.2） |
- 窗口控制不接受渲染层传入的窗口标识，只操作消息来源所属窗口（§7.5）。
- 快捷操作（§7.8）的特殊约束：
  - `system:open-terminal` / `system:open-folder` **不接受任意路径参数**，只使用主进程已解析的当前 workspace；渲染层无法借此执行任意程序。
  - 终端进程做白名单选择（§7.8），不拼接用户可控字符串到 shell；参数以数组形式传给 `spawn`，不经过 shell 解释（Windows 上用户配置的 `.cmd`/`.bat` 终端经 `cmd.exe` 启动时也按批处理转义规则处理参数，§6.1）。
  - 内嵌终端（§7.15）：`terminal:write` 只接受已创建的 id 与字符串（≤1MiB UTF-8 字节），`resize` 尺寸夹紧；`create` 不接受路径 /
    shell / 主机，只从活动运行时取目标；PTY 本身是用户显式打开的交互式 shell（可输入任意命令是终端语义，不是额外授权）。
  - 附加系统指令的文件名固定为 `userData/system-prompt-append.md`，不接受渲染层传路径；文本原样写入，不做解释与模板展开。
- `webPreferences.webSecurity` 保持开启；无边框窗口**不得**为拖动而开启 `nodeIntegration` 或降级 `sandbox`。
- 渲染层永远拿不到文件系统与 shell：读配置走 `config:*`，执行命令走 Pi 的 `bash` 工具。
- SSH 凭据：密码 / 密钥口令只从渲染层单向提交到主进程（`ssh:connection-save` / `ssh:connection-test`），
  主进程加密落盘后不再回读给界面；只有 `ssh:connection-list` 返回 `hasPassword` / `hasPassphrase` 布尔值。
  用户名 / 主机地址 / 端口 / 路径 / 跳板机全部经 `ssh-connections.ts` 校验后才进入 `ssh` 的独立 argv
  （主机地址与跳板机拒绝 `-` 开头与空白/控制字符）；密码 / 口令经环境变量 + 0700 askpass 脚本提供，
  不出现在命令行参数里（§4.2）。
- `shell.openExternal` 等敏感 API 仅在 main 中按白名单使用（如打开外部链接）。
  - 只放行 `http(s)`：消息内容来自模型，`file:` / 自定义 scheme 可能唤起本机应用。
  - 必须挂 `will-navigate` 拦截：窗口一旦导航到远程页面，preload 仍会注入，
    远程页就能拿到 `piApi` / `configApi` 等桥（据此可改 `piPath` 等危险配置）。

## 11. 构建与运行

```bash
npm install
npm start                # Electron Forge 开发模式（Vite dev server + HMR）
npm run dev              # 同 npm start（别名）
npm run start:no-sandbox # 同上，关闭 Chromium 沙箱（SUID sandbox 未配置时使用）
npm run package          # 打包到 out/Pi Cable-<platform>-<arch>/（含 .app / 可执行文件）
npm run make             # 在 package 基础上产出当前平台安装包（out/make，§11.1 / §11.2）
npm run make:dmg          # 只产 dmg（`--targets dmg`）
npm run icons:msix        # 重新生成 resources/msix/Assets 下的清单图标
npm run package:msix      # Windows 上把 Forge 打包目录封装成 MSIX（需 Windows SDK MakeAppx）
npm run typecheck        # tsc --noEmit 全量类型检查
npm run lint             # 格式卫生检查（LF/无 Tab/无行尾空白/末尾换行）+ tsc（含未用检查）
npm run format:check     # 仅格式卫生检查（scripts/check-format.mjs）
npm test                 # Vitest 单元测试（<5s，含假传输与真实 pi 冒烟）
npm run clean            # 删除 out/ 与 .vite/（构建产物与 dev 缓存，可随时重建）
npm run clean:all        # 连 node_modules/ 一起删（重装依赖时用）
```

- `out/` 是 Forge 的打包产物，本机常有 400MB+；`.vite/` 是 dev 构建缓存。
  两者都在 `.gitignore` 里，但占本地磁盘，换分支或交给别人之前先 `npm run clean`。
- 清理走 `scripts/clean.mjs` 而不是 `rm -rf`：Windows 的 cmd 没有 `rm`；
  脚本只接受仓库内的相对路径（拒绝 `/` 这类误输入），并打印释放了多少空间。

- `npm start` 的 `prestart` 会检查 `chrome-sandbox` 的 setuid 位，缺失时打印可照做的修复提示
  （不自动改权限、不自动关闭沙箱）。该检查**仅 Linux 生效**：macOS / Windows 没有这个机制。
- **开发热更新（实测结论）**：
  - renderer：Vite dev server + React Fast Refresh，改组件即时生效（`[vite] hmr update`）。
  - preload：watch 重建后插件通知渲染层整页重载（`reload-renderers`），重新执行 `contextBridge` 注入。
  - main：watch 重建会更新 `.vite/build/main.cjs`，但 **Electron 不会自动重启**：
    Forge 8 把 dev 构建放到子进程，插件的 `hotRestart` 在子进程里调 `requestAppRestart()`
    找不到注册的 handler（实测重启前后 PID 不变）。当前做法：改完 main 在 Forge 交互界面按 `r`
    重启，或中止后重跑 `npm start`。这属于上游限制，不是本项目可以修的。
  - 因为 main 需要重启，main 进程仍必须能干净退出（`§6` 生命周期：stdin EOF + SIGTERM）。
  - **dev 下不加单实例锁**（`app.isPackaged` 为 false 时跳过 `requestSingleInstanceLock`）：
    开发时几乎总留着一个旧窗口，加了锁就会「`npm start` 起不来、看到的永远是旧构建」。
    打包版仍然加锁。
- 产物布局（`@electron-forge/plugin-vite` 约定，**不要手改**）：
  `.vite/build/main.cjs`、`.vite/build/preload.cjs`、`.vite/renderer/main_window/index.html`；
  打包后的 app 里这些路径不变，因此主进程用相对 `__dirname` 定位 preload 与 index.html。
- 要求 Node ≥ 20、`pi` 在 PATH 上（或 `PI_GUI_PI_PATH` 指定）。
- **内嵌终端的原生依赖**（§7.15）：`node-pty` 必须保持运行时 `require`，不能被打进主进程 bundle ——
  `vite.main.config.ts` 把它加入 `rollupOptions.external`；Forge 的 Vite 插件默认只复制 `/.vite`，
  `forge.config.ts` 的自定义 `ignore` 额外放行 `/node_modules` 与 `/node_modules/node-pty`（含 prebuilds 与 `spawn-helper`），
  `rebuildConfig.ignoreModules = ["node-pty"]` 跳过 node-gyp 重编并使用 N-API prebuild。
  `scripts/ensure-pty-helper.mjs` 在 `postinstall` / `prestart` / `predev` / `prepackage` / `premake` 修正 POSIX `spawn-helper` 可执行位；
  Linux 没有 prebuild 时仍需安装阶段的 node-gyp 工具链编译 `build/Release`。
- 首次运行前执行 `pi --version` 校验可用性。
- 本节只讲「怎么构建」。功能改完必须按 §16 自测，并把结果记到 §14 的进度文档。

### 11.1 macOS dmg 安装包

| 项 | 约定 |
|---|---|
| 产物 | `out/make/dmg/arm64/Pi Cable-<版本>-arm64.dmg`（maker 不设 `name` 时 Forge 用这个文件名） |
| 内容 | `Pi Cable.app` + `Applications` 符号链接（拖进 Applications 即安装） |
| 卷名 | `Pi Cable`（`title`） |
| 卷图标 | `resources/icons/icon.icns`（与 §17 同一份矢量源的产物，不另绘图） |
| 磁盘镜像格式 | `ULFO`（`hdiutil` 压缩只读）；不用默认的 `UDZO`，新系统上 appdmg 写 `.DS_Store` 会失败 |
| 背景 | 用 `electron-installer-dmg` 自带的通用背景（白底 + 箭头，无品牌标识）；不另做一张 658×498 的位图 |
| 签名 | **未签名、未公证**：仓库没有 Apple 开发者证书 |

- **必须做一次 ad-hoc 重签**（`forge.config.ts` 的 `postPackage` 钩子执行
  `codesign --force --deep --sign - <app>`）：不签时 Forge 产出的 bundle 是
  `Identifier=Electron` + `Info.plist=not bound` 的半签名状态，macOS 的 TCC
  （本地网络、屏幕录制等）无法把授权与这个应用对应起来 —— 表现为「设置 › 隐私与安全性 ›
  本地网络 里已经允许 Pi Cable，应用仍然连不上 ssh」。重签后 `Identifier` 取
  `appBundleId`（`com.picable.app`）、Info.plist 被绑定，`codesign --verify --deep` 通过。
  - 不要用 Forge 的 `osxSign`：没有开发者证书时它 `security find-identity -v` 失败，
    而 `continueOnError: true` 会让打包静默继续，产出的仍是半签名 bundle（实测）。
  - ad-hoc 签名**不是**发行签名：仍不公证、不满足 Gatekeeper 的首次打开要求
    （右键「打开」或 `xattr -dr com.apple.quarantine`）。
- 首次打开被 Gatekeeper 拦时，右键「打开」即可；或在终端 `xattr -dr com.apple.quarantine "/Applications/Pi Cable.app"`。
- `npm run make:dmg` 的 `--targets` **只能写 maker 名 `dmg`**，不能写包名 `@electron-forge/maker-dmg`：
  写包名时 Forge 找不到同名 maker，会退回 `{ name: <包名>, config: undefined }`，
  结果是**配置被静默丢弃**（实测产出 UDZO + Electron 默认卷图标）。
- dmg 只在 macOS 上可产（appdmg 依赖 `hdiutil`）；其它平台 `npm run make` 只出 zip。

### 11.2 GitHub Actions 发行打包（release 分支自动触发）

`.github/workflows/release-package.yml` 在 **push 到 `release/*` 分支**（例如 `release/0.2.0`）时自动运行
（也保留 `workflow_dispatch` 手动触发）：

| Job | Runner | 产物 |
|---|---|---|
| `validate` | `ubuntu-latest` | `npm ci` + `npm run lint` + `npm test` 门禁 |
| `package-macos` | `macos-latest` | `out/make/dmg/**/*.dmg`、`out/make/zip/darwin/**/*.zip` |
| `package-windows` | `windows-latest` | Squirrel `PiCableSetup.exe`（含 `.nupkg` / `RELEASES`）、Windows zip、**MSIX**（`out/make/msix/**/*.msix`，并附签名公钥 `.cer`） |
| `package-linux` | `ubuntu-latest` | `out/make/deb/**/*.deb`、`out/make/rpm/**/*.rpm`、Linux zip |

- Linux RPM 使用 `resources/rpm/spec.ejs` 自定义模板：`electron-installer-redhat` 把应用放在
  `%{_topdir}/BUILD/usr`，而 rpm 4.18 的 `%mkbuilddir` 会把 `%install` 工作目录切到
  `BUILD/<name>-<version>-build`，默认模板的 `cp usr/*` 会失败；自定义模板改从
  `%{_topdir}/BUILD/usr/*` 复制。
- 三个打包 Job 都依赖 `validate`；`npm run make` 按当前平台选择 Forge makers：
  `MakerZIP`（三平台）+ `MakerDMG`（darwin）+ `MakerSquirrel`（win32）+
  `MakerDeb` / `MakerRpm`（linux）。Linux runner 需先装 `rpm` / `fakeroot`（工作流已包含）。
- **MSIX**（Windows 专属）：
  - `scripts/package-msix.mjs` 把 `out/Pi Cable-win32-x64/` 复制到 `out/msix/stage-x64/`，
    写入 `AppxManifest.xml`（Desktop Bridge `EntryPoint="Windows.FullTrustApplication"` +
    `rescap:Capability runFullTrust`），调用 Windows SDK 的 `makeappx.exe pack` 产出 MSIX；
    本地可 `npm run package:msix -- --stage-only --package-dir <dir>` 只校验 staging / 清单；
  - 清单图标由 `npm run icons:msix` 从 `resources/icons/icon-512.png` 生成到 `resources/msix/Assets`
    （StoreLogo 50×50 / Square44x44Logo / Square150x150Logo），仓库已提交；
  - 签名证书：仓库 secrets `WINDOWS_CERT_PFX_BASE64` + `WINDOWS_CERT_PASSWORD` 时使用正式证书
    （`MSIX_PUBLISHER` 自动取证书 Subject）；未配置时 CI 用一次性自签名证书（Subject `CN=Pi Cable`）
    并在产物中附上公钥 `.cer` 供测试机信任。可用仓库变量 `MSIX_IDENTITY_NAME` 覆盖 Identity Name
    （默认 `com.picable.app`）；`scripts/sign-msix.ps1` 调用 SDK `signtool.exe` 签名并校验
    `AppxManifest.xml` / `AppxSignature.p7x` 条目。
  - MSIX 的 `MakeAppx` / `signtool` 依赖 Windows SDK（`windows-latest` runner 自带）；其它平台不会执行 MSIX。
- 工作流产物用 `actions/upload-artifact` 上传（保留 14 天）；`publish-release` job 汇总三平台 artifacts 后通过 GitHub CLI 自动发布到 GitHub Releases 页面：标签为 `v<package.json version>`（已存在则更新 notes 并 `--clobber` 上传资产；不存在则以 `GITHUB_SHA` 建 tag），notes 优先取 `docs/release-<version>.md`。
- **签名边界**：macOS dmg/zip 仍为 ad-hoc 重签（未公证），Squirrel Setup 未签名；只有配置了仓库
  secrets 后 MSIX 才使用正式证书。正式发布/上架仍见 §11.1、`docs/beta-and-microsoft-store-readiness.md`。


## 12. 未来扩展（本轮不做）

- SSH 远程（M63 / M66 / M68 已交付）：`SshTransport`、机器分区、远程文件/导出/终端、
  设置 › SSH 页的 ssh config 主机导入与自定义主机（主机/端口/用户/密码/证书，§4.2）。
- 文件树 / 项目目录选择器 / 多 workspace。
- 会话树的可交互视图与分支导航（`/tree` 只读 + 从消息分叉）。
- 图片输入、语音输入。
- MCP / 扩展 / 技能的**只读**查看 UI 已交付（§20）；后续只做只读增强（如扩展清单、日志查看）；
  **任何「在界面里直接写 Pi 配置」的管理功能一律不实现**（§0.1）。
  通过允许的 `pi install` / `pi mcp login` 完成的安装与登录不算违规（§0.2 第 5 条）。
- 命令面板的**参数级补全**（例如 `/model` 之后补全模型名、`/skill:` 之后补全技能参数）：
  目前只补全命令名本身，参数由用户手写。
- 发行级分发的剩余部分：**代码签名 / 公证 / 自动更新 / 安装器（pkg）/ 商店上架**。
  dmg 自测包已产出（§11.1），但它未签名，只用于本机与内部分发。
- 快捷键自定义、多窗口。

## 13. 编码约定

- **注释必须详尽，且一律使用中文**：
  - 每个函数 / 方法 / hook 都需函数级 JSDoc 注释，说明「做什么、入参出参、副作用、错误处理」。
  - 关键分支、非显而易见的逻辑、协议解析、状态归并、性能/安全相关的代码需必要的行级注释，解释「为什么」而非复述代码。
  - 对 RPC 帧解析的每个分支，注释必须指向对应文档章节（`docs/rpc.md` / `docs/json.md` / `docs/rpc-commands.md`）。
  - 共享类型与 IPC 边界（`src/shared/`、preload 的 `window.piApi`）每个字段需注释说明含义与数据来源。
  - 代码标识符（变量、函数、类型名）保持英文；注释文字、JSDoc 描述、文档、提交说明一律中文。禁止中英混写注释。
- TypeScript 严格模式；共享类型放 `src/shared/`，禁止 main/renderer 互相 import 运行时文件。
- 组件细粒度拆分；一个文件一个主要职责；避免 `any`（IPC 边界可放宽但需注释）。
- 样式用 Tailwind 工具类 + shadcn/ui 组件；主题 token 走 CSS 变量（shadcn 的 `--background`/`--foreground` 等），禁止内联魔法色值。
- 无边框窗口相关样式集中写在 `BrandBar.tsx` 与 `MainHeader.tsx`，拖拽区与可点击区必须显式声明（`drag` / `no-drag`），不允许隐式依赖父子继承。
- **渲染进程禁止引用任何 Node 全局**（`process`、`Buffer`、`__dirname` 等）：沙箱下它们不存在，dev 模式会抛 `ReferenceError` 并整页白屏，而生产构建可能因 define 替换而不报错 —— 这类问题只在 dev 暴露。需要环境信息（家目录、cwd 等）一律由主进程通过 IPC 提供。
- 渲染层必须有错误边界（`ErrorBoundary`）：未捕获的渲染异常在桌面应用里表现为白屏，用户既看不到原因也无法恢复。
- shadcn/ui 组件放 `src/renderer/src/components/ui/`，用 `npx shadcn@latest add` 生成，保持可升级性。
  - 仓库根目录有 `components.json`（v3 配置：`tailwind.config.js` + HSL 变量 + 我们的
    `@renderer/*` 别名），CLI 因此能直接跑；**不要手写** `ui/` 下已有的组件。
  - **布尔开关必须优先用 shadcn 的 `switch`**（Radix 版）：它的滑块是 flex 子元素
    + `data-[state=checked]:translate-x-5`（合法刻度）。手写版曾用
    `translate-x-4.5`（Tailwind 3.4 间距刻度里没有 4.5，类不生成）且滑块是
    `absolute` 但没写 `left`（静态位置被按钮的 `text-align: center` 居中），
    结果两态都停在中间 —— 用户看到的「关着但圆点在右边」即由此而来（§7.6）。
  - 手写控件时，**每个 Tailwind 类都要确认会被生成**：拿不准就用
    `npx tailwindcss -c tailwind.config.js -i src/renderer/src/styles/globals.css -o /tmp/tw.css`
    生成一遍再 grep，别靠记忆（`translate-x-4.5` 就是这样漏掉的）。
- IPC channel 常量集中在 `src/shared/ipc-channels.ts`，禁止硬编码字符串散落。
- 对 RPC 协议代码，每个帧解析分支必须有明确注释并指向对应文档章节。

## 14. 进度追踪（PROGRESS.md）

项目根目录的 `PROGRESS.md` 是**唯一的进度真源**，与 `AGENTS.md` 分工如下：`AGENTS.md` 说「应该做到什么」，`PROGRESS.md` 说「已经做到什么、验证到哪一步、还差什么」。

### 14.1 必须记录的内容

| 区块 | 内容 |
|---|---|
| 里程碑 | 按可交付的能力切分（如 M1 对话内核 / M2 窗口与设置 / M3 快捷与状态），每项写状态：已完成 / 进行中 / 未开始 |
| 验收记录 | 每个需求点一行：`需求 → 验证方式 → 结果`，结果只能写「通过 / 失败 / 未验证」，失败的必须写原因 |
| 已知问题 | 环境问题（平台差异、依赖下载）、技术债（性能、未做的优化）、已知局限（功能边界） |
| 下一步 | 只写「本里程碑接下来做什么」；跨里程碑的待办一律放 `TODO.md`（见 §14.4） |

### 14.2 更新时机（强制）

- **需求本身变化时**：先在 `AGENTS.md` 改对应条目（§7 / §8 / §5），再动代码，且两者必须同一个提交。
- **开始一项功能前**：先在 `PROGRESS.md` 把它标为「进行中」，写清验收标准。
- **功能完成后**：按 §16 自测，把逐条结果填进「验收记录」，再改状态。
- **发现缺陷时**：立刻记入「已知问题」，修复后保留记录并标注修复方式（便于回溯为什么这么改）。
- **每次会话结束前**：更新「下一步」，保证下一个人（或下一次会话）能直接接着做。

### 14.3 写作要求

- 中文、简明、可核对；不写「基本完成」「应该没问题」这类无法验证的表述。
- 只记录事实：做过什么、怎么验证的、结果如何。
- 与 `AGENTS.md` 冲突时以 `AGENTS.md` 为准，并同步修正 `PROGRESS.md`。

### 14.4 与 TODO.md 的分工

- `PROGRESS.md`：**已经发生了什么**（里程碑状态、验收记录、已知问题）；面向回溯。
- `TODO.md`：**接下来要做什么**（按 P0–P4 优先级排列）；面向执行。
- 完成一项待办后：从 `TODO.md` 删除该条，在 `PROGRESS.md` 的验收记录里增加一行「需求 → 验证方式 → 结果」。
- 两份文档的「未验证项」必须一致：`PROGRESS.md` 里标「未验证」的，`TODO.md` 的 P0 里必须有对应条目。

## 15. 提交规范（Git）

分支怎么开、什么时候能合、谁能进 `master`，见 §15.5；本节先说提交本身怎么写、什么时候推。

### 15.1 语言

- **提交信息一律中文**：标题与正文都用中文；仅类型前缀与代码标识符保留英文（如 `fix: 修复 dev 模式白屏`）。
- 禁止中英混写的句子；禁止只写 `update`、`fix bug`、`changes` 这类无信息量标题。

### 15.2 格式

```
<类型>: <一句话说明改了什么>

为什么改（问题/动机，1–3 句）

改了哪些点（必要时分条）

如何验证（命令或操作 + 结果）
对应 AGENTS.md §X.Y
```

类型取值：`feat` / `fix` / `refactor` / `perf` / `docs` / `test` / `chore`。

- 标题不超过 50 个字符，不以句号结尾。
- 正文按需省略，但**必须包含「如何验证」**——它是后续回归的唯一线索。

### 15.3 粒度与边界

- **一次提交只做一件事**：功能、重构、格式化不混在同一个提交里。
- 提交只能在特性分支上产生（`master` / `develop` 上只允许合并节点，见 §15.5）。
- 提交前必须通过 `npm run lint`（格式门禁 + `tsc --noEmit`，含 `noUnused*`）、`npm test` 与 `npm run package`（打包校验替代已移除的 `npm run build`）。
- 不提交 `out/`、`node_modules/`、`*.log`、本机 `config.json`（已在 `.gitignore`）。
- 只提交与本次改动相关的文件，不用 `git add -A` 一把梭。
- 涉及需求变更时，`AGENTS.md` 的修改必须与代码在同一个提交里，保证规范与实现不脱节。

### 15.4 提交后必须推送

- **每次 `git commit` 之后必须立即 `git push`**，不把提交留在本地。
  理由：本地积压的提交在换机器、误删工作区、磁盘故障时最容易丢；远端才是唯一可信的副本。
- 推送后当场核对，三项都要满足才算完成：
  - `git status -sb` 里没有 `ahead N`；
  - `git log --oneline @{u}..HEAD` 输出为空；
  - 工作区无未提交改动（本次改动已全部入库）。
- 推送失败必须当场处理或如实报告，禁止静默跳过：
  - **非快进**（远端有新提交）：先 `git pull --rebase` 再推；
    禁止 `git push --force`——它会覆盖别人的提交。
  - **鉴权 / 网络失败**：把原始错误输出贴出来报告，不得只写「推送失败」了事。
  - **无远端**：明确告知用户「本仓库没有 remote，提交只存在于本地」，不要假装已推送。
- 只推送本次相关的分支与提交；不顺手推其他分支、不改远端记录。
- 推送的是**当前特性分支**；`develop` / `master` 的更新只通过 §15.5 的合并动作产生，不单独推送本地改动。

### 15.5 分支模型（master / develop / 特性分支）

三个层级，职责不重叠：**特性分支做一件事 → `develop` 汇合与测试 → `master` 只放已审查的发布**。

| 分支 | 角色 | 允许进来的东西 | 保护规则 |
|---|---|---|---|
| `master` | 发布分支：任何提交都代表可交付状态 | 只接受 `develop` 的合并（紧急情况另见 `hotfix/*`） | **禁止直接提交**；禁止 force push |
| `develop` | 集成分支：功能在这里汇合、测试、被审查 | 只接受特性分支的合并 | **禁止直接提交**（连文档勘误也走分支）；禁止 force push |
| 特性分支 | 一件事的临时容器 | 从 `develop` 最新提交切出 | 合并后删除（本地 + 远端） |

**命名**

- 前缀与提交类型一一对应：`feat/`、`fix/`、`refactor/`、`perf/`、`docs/`、`chore/`、`test/`、`hotfix/`。
- `<主题>` 用小写英文短横线、2–4 个词，说清「这一件事是什么」：`feat/multi-runtime`、`fix/dot-not-clearing`。
- 分支名与实际内容不符（`feat/xxx` 里全是 fix）说明该拆分支，先拆再干活。

**开分支（唯一入口）**

```bash
git switch develop
git pull --ff-only
git switch -c feat/<主题>
git push -u origin feat/<主题>      # 首个提交前就建好远端分支，换机器能接着做
```

- **只能从 `develop` 最新提交切出**：不从 `master` 切（那会把未进 develop 的提交带进来），也不从别的特性分支切（两个特性会互相纠缠）。
- 开分支前 `develop` 必须是干净的、与远端一致的。

**特性分支上的日常**

- 沿用 §15.1–§15.4：中文提交信息、一次一件事、提交后立即推送。
- 与 `develop` 同步用 **rebase**：`git switch feat/x && git rebase develop`。
  - 不要 `git merge develop` 到特性分支 —— 会产生「反向合并」，把别人的合并节点混进特性历史，之后既难 review 也难 revert。
  - rebase 改写了已推送的历史时，只允许对**特性分支**用 `git push --force-with-lease`；这是整个仓库唯一允许 force 的场景。

**合入 `develop` 的门禁**（五条全过才准合）

1. `npm run lint`（格式门禁 + `tsc --noEmit`，零未使用/零类型错误）；
2. `npm test` 全绿（新增纯逻辑必须补用例）；
3. `npm run package` 成功；
4. 按 §16 做双通道自测，结果已写进 `PROGRESS.md` 的验收记录；
5. 已 `rebase develop` 且无冲突。

```bash
git switch develop && git pull --ff-only
git merge --no-ff feat/<主题> -m "merge: <主题> 合入 develop"
git push
git branch -d feat/<主题>
git push origin --delete feat/<主题>
```

- 用 `--no-ff`：每个特性在 `develop` 上留下一个合并节点，出问题可以整体 `git revert -m 1 <合并提交>`。
- 合并提交的正文写清「做了什么 + 验证结论」，方便以后追「这个特性什么时候进的 develop」。

**提升到 `master`（发布动作，必须由用户显式点头）**

门禁比合入 `develop` 更严，**缺一条就不提**：

1. `develop` 已完成 §16 双通道测试（本轮所有里程碑，不只是最后一个提交）；
2. **代码审查已完成**：结论写进 `PROGRESS.md` 的「审查记录」，发现的问题要么修完、要么记为「不修的理由」；
3. `typecheck` / `test` / `package` 三绿，且产物**实际启动过一次**；
4. `PROGRESS.md` 的里程碑状态与 `TODO.md` 已同步（`PROGRESS` 里标「未验证」的，`TODO` 的 P0 必须有对应条目，见 §14.4）；
5. 用户明确说「可以合 master」——不自行决定提升，也不顺手提升。

```bash
git switch master && git pull --ff-only
git merge --no-ff develop -m "merge: 发布 <里程碑范围> 到 master"
git push
```

- 前提：**`master` 必须包含 `develop` 的全部提交**，即 `git log master..develop` 为空。
  非空说明 `develop` 上有还没发布的内容，或有人往 `master` 直接提交过导致分叉 —— 先查清再合并，
  不要用合并掩盖。
  - 反方向（`git log develop..master`）在发布后**不会**为空：`--no-ff` 产生的那一个合并节点
    只存在于 `master` 上。它允许存在，但应当**只有合并节点**（`git log --merges develop..master`），
    出现普通提交就说明有人绕过了流程。
- 提升后在 `PROGRESS.md` 记一行「`master` 已包含到 `<commit>`」，作为发布点。

**缺陷修复的路径**

- 一般缺陷：从 `develop` 切 `fix/<主题>` → 修复 + 补回归用例 → 合入 `develop`（同上五条门禁）→ 随下一次提升进 `master`。
- `master` 上已发布版本存在**阻断性**缺陷、而 `develop` 暂时不可发布时，才用 `hotfix/<主题>`：

```bash
git switch master && git pull --ff-only && git switch -c hotfix/<主题>
# 修复 + 验证 + 提交 + 推送
git switch master  && git merge --no-ff hotfix/<主题> && git push
git switch develop && git merge --no-ff hotfix/<主题> && git push   # 必须回灌
```

  回灌这一步不能省：否则下次 `develop` 提升到 `master` 时会把修好的版本覆盖回去。
  提交信息里注明 `hotfix` 与对应的 `master` 提交号，`PROGRESS.md` 记一条。

**禁止清单**

- 禁止直接 commit / push 到 `master`、`develop`；这两个分支上新增的提交只能是合并节点。
- 禁止对 `master` 使用 `--force` / `--force-with-lease`（任何情况，没有例外）。
- 禁止对 `develop` 使用 `--force` / `--force-with-lease`，**唯一例外**见下一节。

**`develop` 的唯一例外：重写提交信息（2026-12-07 补）**

起因：一次 `git commit -m "…"` 的正文里含反引号（`` `/` ``、`` `/trust` ``），被 shell 当命令替换执行，
提交正文被吃掉几个词；要修就得重写已合入 `develop` 的历史。

允许「重写 `develop` 的**提交信息**」，但四条同时满足，缺一不可：

1. **单人仓库**：确认没有其他协作者基于该 `develop` 继续工作（`git log --all --author` 自查）。
2. **只改 message，不改内容**：`git commit --amend` 或重做 merge 节点；重写前后 `git diff` 必须为空，
   树内容一个字节都不许变。
3. **必须用 `--force-with-lease`**，绝不裸 `--force`：远端被别人更新时它会直接拒绝，不会覆盖。
4. **重写后当场核对并记录**：`@{u}..HEAD` 为空、`git log origin/develop` 与本地一致、
   工作区干净；并在 `PROGRESS.md` 的「已知问题 / 事故记录」里留一条（含原因、范围、结果）。

仍然禁止的：改写 `develop` 的**提交内容**（改动文件）、合并记录被人引用后的重写、以及
对 `master` 的任何 force 操作。写提交信息时优先用 `git commit -F <file>`（heredoc 用 `<<'EOF'`），
避免 shell 把反引号 / `$` 展开 —— 这条规则本来就是那次事故换来的。
- 禁止从 `master` 或另一个特性分支切特性分支。
- 禁止让特性分支跨过两个里程碑还不合并（该拆或该合）。
- 禁止让 `master` 与 `develop` 分叉（`master` 必须是 `develop` 的祖先）。

**当前分支状态**不写在这里（会过期）：以 `git branch -vv` 与 `PROGRESS.md` 的发布记录为准。

## 16. 自测要求（功能完成后强制执行）

「代码能构建」不等于「功能可用」。本节来自真实事故：某一轮只验证了构建产物，而 dev 模式下一行渲染层代码引用了 `process` 导致整页白屏，问题被完全漏掉。

### 16.1 双通道验证（缺一不可）

| 通道 | 命令 | 必须确认 |
|---|---|---|
| dev 模式 | `npm start`（Linux 无沙箱权限时用 `npm run start:no-sandbox`） | 窗口有内容、无控制台异常、HMR 可用 |
| 生产构建 | `npm run package` 后启动 `out/Pi Cable-<platform>-<arch>/Pi Cable.app`（Linux/Windows 为对应可执行文件） | 产物可启动、功能与 dev 一致 |

两条通道的运行时差异（define 替换、dev server、HMR 注入）会掩盖不同类别的问题，只测一条等于没测。

### 16.2 必须覆盖的验证面

- **逐条对照需求**：把本次涉及的 `AGENTS.md` 条目抄成检查项，一条一条过，不允许抽样。
- **正常路径**：功能按预期工作。
- **错误路径**：非法输入、目录不存在、进程缺失、配置损坏、IPC 拒绝——至少各验证一例，并确认界面给出可读提示而非白屏/静默失败。
- **状态切换**：切换会话、切换主题、调整字号、重启子进程后，状态是否仍然自洽。
- **外部协议**：涉及 Pi RPC 的行为，必须核对 `docs/rpc.md` / `docs/json.md` / `docs/rpc-commands.md`，或实测确认；不得凭记忆或推测下结论。
- **界面改动**：必须实际打开窗口观察（必要时截图），不能只凭「DOM 渲染成功」判断。

### 16.3 记录与收尾

- 自测结果按 §14.2 写进 `PROGRESS.md` 的「验收记录」，失败的写清现象与原因。
- 自测中发现的问题**修完必须重跑同一条用例**，不能只改代码了事。
- 自测过程产生的副作用必须清理：删掉测试用的临时配置、恢复被改动的设置项、结束测试启动的进程、移除测试标记（如写入 prompt 的调试文本）。
- 改动完成后提交并**推送**（§15.4）：本地不留未推送的提交，否则「已验证」只在一个人的磁盘上成立。
- 不得把「看起来正常」「应该没问题」当作结论；写不出验证方式的，就是还没验证。

### 16.4 独立评审（subagent 优先）

- 特性收尾、**尤其是涉及协议 / 安全 / 并发 / 路径与凭据**的改动，必须做一次**独立评审**：
  - 优先用 **subagent 工具**：干净上下文，只给它 diff 与相关规范条款，不给「我是怎么想的」。
  - 没有 subagent 工具时，用 `bash` 调起 agent 的 CLI 建临时 subagent，例如
    `pi -p "$(cat /tmp/review.md)"`（prompt 里放 diff + `AGENTS.md` 的 §0 / §7 / §16 片段）。
- 评审只报**真实缺陷**：越界（§0）、竞态、丢数据、错误映射、未处理的失败路径、
  资源泄漏；**不报风格偏好**。每条给出 `文件:行` + 复现路径 + 建议修法。
- 结论写进 `PROGRESS.md` 的「审查记录」；修完注明 commit，不修的写清理由。


## 17. 品牌与图标

### 17.1 名称

**Pi Cable** —— 缆线。一端接人、一端接 Pi，中间这段负责把意图稳定地送过去。
名称与图标是同一件事的两种说法：都不强调「智能」，只强调**通路**。

### 17.2 设计基底（不可随意改动）

四个图层叠出整个图标，顺序即绘制顺序：

| 层 | 形状 | 作用 |
|---|---|---|
| 1 底板 | 1024×1024 圆角方，`rx = 224` | 平台图标外形（约 22%，接近 macOS 圆角） |
| 2 端口面板 | 两条竖线 + 两条横线，位置 `400` / `624` | 3×3 的端口阵列，交代「接线在哪儿」 |
| 3 插头外壳 | **左下角**一大块暖白方块 `152..448 / 620..916`，`rx = 52` | 亮起的一格就是插头本体；比旧版更大，让格内 π 有分量 |
| 4 插头与缆线 | 深色套环 + 格内加粗 π + **走成 π 形**的暖白粗缆线（圆角拐角 + 末端外翘小钩） | 粗缆线自身就是 π：左腿从套环上升 → 圆角转横梁 → 圆角转下行右腿 → 末端小钩收笔；格内的大 π 与大 π 缆线一大一小互相呼应 |

**构图意图**：旧版把 π 缩在左下角的小插头里、缆线单独做「几」字，π 在多数尺寸下看不清；
v6 改为让**缆线自己走成占满画面的 π**（横梁位于 `y=320`、双腿落在 `x=300 / 728`），
π 成为第一眼看到的主体；左下角放大后的插头格内再放一个加粗 π 作为呼应，
视线沿着套环 → 左腿 → 横梁 → 右腿 → 小钩走一圈。

**为什么用圆角拐角而不是直角折线**：直角折线读起来像电路板走线，硬且局促；
圆角（`Q` 控制点即角点，半径约 `116`）既保留「直立左腿 + 水平横梁 + 下行右腿」的 π 骨架，
又有线缆的柔软感。三个骨架特征缺一不可 —— 少掉左腿的直立或横梁的平直，
整条线就会退化成「拱门」，π 辨识度消失。

**两处「飘逸」细节**（都刻意保持克制，否则会牺牲骨架）：

- **圆角拐角**：横梁两端各一个 116 半径的圆角，把「Π」的硬角化开；半径再小显得生硬，
  再大则横梁变短、整条线趋于拱门。
- **末端的小钩**：右腿到底后**向外（向右上）**卷起，收笔像一根自然垂落又微微回弹的线头，
  也是「几」字最后的钩。
  - **方向必须向外**：向内卷会指向插头，把视线又拽回左下，与「缆线向外送信号」的意图相反。
  - 钩的横向跨度约 `110px`（从右腿中心线 `x≈728` 到钩尖 `x≈838`）。
    再小则与降腿粘连成一坨，看不清是钩；再大则像鱼钩。
  - U 形转弯的半径必须留出负空间，否则 74px 的描边会在转弯处糊成实心块（实测踩过）。

**坐标基线**（改动任何一项都要同步更新此表并重跑图标）：

| 元素 | 数值 |
|---|---|
| 画布 | `viewBox 0 0 1024 1024` |
| 底板圆角 | `rx=224` |
| 网格线 | `x/y = 400, 624`；`stroke-width=5`；`stroke-opacity=0.11` |
| 插头外壳（左下大格） | `x=152 y=620 w=296 h=296 rx=52` |
| 套环（接头） | `x=266 y=574 w=68 h=90 rx=20`，跨在外壳上边缘 `y=620` 上（水平居中于 `x=300`） |
| 缆线（π 形） | 起点 `M300 618`；左腿 `L300 436` → 圆角 `Q300 320 416 320` → 横梁 `L612 320` → 圆角 `Q728 320 728 436` → 右腿 `L728 682` → 末端小钩 `C728 748 738 778 760 792` + `C788 808 824 794 838 758`（**向外**右上卷起）；`stroke-width=74`，圆头 + 圆角连接 |
| 圆角转弯半径 | 约 `116`：太小拐角生硬、太大趋于拱门 |
| π 横梁（格内） | `M212 738 Q300 708 388 738`，`stroke-width=48` |
| π 左腿（格内） | `M256 732 L248 850`，`stroke-width=46` |
| π 右腿（格内） | `M344 734 L352 846`，`stroke-width=46` |

> 缆线与 π 的描边都必须保留 `stroke-linecap="round"`；缆线的 `Q`/`L` 连接还必须带
> `stroke-linejoin="round"`，否则拐角处会出现硬边，缩小后更明显。

### 17.3 配色

| 变量 | 值 | 语义 |
|---|---|---|
| 底板渐变 | `#1c2129 → #0b0e12`（左上→右下） | 近黑石墨；与界面深色主题同源 |
| 插座渐变 | `#F2EEE4 → #DFD8C9`（上→下） | 暖白，与界面 `--card` 的暖调一致 |
| 线稿（π / 套环） | `#12161C` | 比底板更深，用于「挖空」效果 |
| 缆线 | `#EDE9DF` | 与插座同色系，强调「是同一根线」 |

禁止引入品牌色、饱和度高亮、渐变以外的视觉效果（阴影/发光/模糊一律不用）。

### 17.4 尺寸规则

- **矢量源只有一份**：`resources/icon.svg`，所有位图由它生成，不允许手工修图。
- **必须导出的尺寸**：16 / 24 / 32 / 48 / 64 / 128 / 256 / 512 PNG，外加多尺寸 `.ico`（16–256）
  与 macOS 的 `.icns`（由 `iconutil` 打包；仅在 darwin 上生成）。
- **32px 是验收线**：缩到 32px 时，「暖白插头方块（内含 π）」「走成 π 的暖白粗缆线」与「末端小钩」三者都要能分辨。
  - 若新增细节导致 32px 变糊，优先**删细节**而不是加粗线条。
- **16px 允许退化**：只剩「暖白方块 + π 形缆线轮廓」即可，不要求辨识格内 π。
- 所有描边必须 `stroke-linecap="round"`，保证缩小后端点不发方。

### 17.5 技术约束（踩过的坑）

- **只用纯几何 + `linearGradient`**：不要滤镜、不要 `mask`、不要外链字体、不要在图标里放文字。
- **栅格化必须用 Electron**（`npm run icons` → `scripts/generate-icons.cjs`）：
  ImageMagick 内置的 SVG 渲染器不支持 `url(#gradient)`，实测会整块丢掉底板；Chromium 才是交付环境。
- 渲染窗口受物理屏幕高度限制（本机 864），因此以 800×800 渲染再用 `nativeImage.resize` 缩小，
  始终保持「由大缩小」，不会糊。
- `.ico` 由脚本手写容器（头 + 条目 + 内嵌 PNG），不引入图像处理依赖。
- `.icns` 走系统 `iconutil`：脚本按 Apple 的命名写一个临时 `.iconset` 再打包；
  **没有它**，打包产物的 Dock 图标与「关于」面板图标都会退回 Electron 默认图标（实测）。

### 17.6 修改流程（强制）

1. 只改 `resources/icon.svg`；
2. 跑 `npm run icons`；
3. 目视检查 512（细节）与 32（可辨识度），两者都过才算完成；
4. 若改了 §17.2 的坐标，同步更新坐标表；
5. 图标变更与代码变更一起提交，提交信息里写清设计意图。

### 17.7 使用位置

| 位置 | 资源 |
|---|---|
| Linux 窗口图标 | `resources/icons/icon-256.png`（`BrowserWindow.icon`） |
| 渲染层品牌标记（`BrandBar` / 欢迎页品牌标） | **直接引用 `resources/icon.svg`**：`import iconUrl from "../../../../resources/icon.svg?url"`。Vite 会把约 2.9KB 的矢量图内联成 data URL（< 4KB 阈值），产物里不额外生成文件，也不存在路径解析问题。**不在组件里手绘复制品**：早期版本用了一版简化内联 SVG，与真图标不一致（已改） |
| 打包 | `productName: "Pi Cable"` + `packagerConfig.icon = resources/icons/icon`（darwin 用 `icon.icns`、win32 用 `icon.ico`、linux 用 `icon.png`） |
| 桌面入口（未来） | `.desktop` 的 `Icon=` 与 `StartupWMClass=` 需与 `productName` 对齐 |

## 18. 多语言（i18n）

### 18.1 设置项与解析

- 配置字段：`appearance.language`，取值 `"system" | "zh-CN" | "en-US"`，默认 `"system"`。
- `system` 的解析规则：系统 locale 以 `zh` 开头 → `zh-CN`，其余一律 `en-US`。
  - 主进程用 `app.getLocale()`，渲染进程**不自行判断** —— 见下条。
- 解析结果放进 `ConfigSnapshot.language`，渲染层直接消费。
  这样「主进程产生的文案」与「界面文案」永远同语，不会出现「界面英文 + 报错中文」。
- 切换语言立即生效：写配置 → 主进程广播 `config:changed` → 渲染层 `t` 换实现并重渲染，**不需要重启**。

### 18.2 结构

| 位置 | 作用 |
|---|---|
| `src/shared/i18n.ts` | 中英字典（`zhCN` 为唯一真源、`enUS` 必须完整覆盖）、`translate()`、`resolveLanguage()` |
| `src/main/i18n.ts` | 主进程侧 `tm()`：模块级当前语言，由 `ConfigStore` 在加载/更新时刷新 |
| `useSettings().t` / `.language` | 渲染层唯一的翻译入口 |

**不引入 i18n 库**：只有两种语言、单窗口、无复数规则，字典 + 一个 `replace` 足够；
引入库会带来运行时体积与配置复杂度，收益不足。

**为什么 `zhCN` 是唯一真源**：`MessageKey = keyof typeof zhCN`，
`enUS` 声明为 `Record<MessageKey, string>`，所以**漏翻或写错键名会直接编译失败**，
不需要靠人工比对。新增文案的顺序固定为：先加中文 → 编译器要求补英文。

### 18.3 硬性规则

- **界面文案禁止硬编码**：所有面向用户的字符串必须经 `t()`（渲染层）或 `tm()`（主进程）。
  允许保留中文的地方只有三类：日志/stderr 诊断、代码注释、以及渲染层不认识数据时的兜底 label。
- **主进程的用户可见错误也必须翻译**：路径校验、找不到 `pi`、终端启动失败、命令超时等。
  这些文案出现在界面上，漏掉就会破坏语言一致性。
- **不要翻译的内容**：
  - 产品名 `Pi Cable`；
  - 用户数据（会话名、消息内容、workspace 路径）；
  - 协议标识（`bash` / `edit` / `read`、模型 id、思考等级原始值 `off`/`high`…）；
  - 命令与路径。
- **段名映射双份是故意的**：`system-prompt.ts` 里的 `SECTION_LABELS` 只是兜底，
  真正的标签由 `SystemPromptDialog` 按语言取字典；未知段名回退到原始 label，保证内容不丢。
- **同步 DOM**：`<html lang>` 要随语言更新（`useSettings` 负责），供系统朗读与表单行为使用。
- **日期与数字**：相对时间（`time.*`）走字典；绝对日期用 `toLocaleDateString()` 并传当前语言；
  数字一律 `toLocaleString()`，不写死分隔符；费用（Pi 目前只报 USD）用
  `Intl.NumberFormat(language, { style: "currency", currency: "USD", … })` 输出（`en-US` → `$0.0123`、
  `zh-CN` → `US$0.0123`），未知值仍显示 `—`。

### 18.4 新增文案的步骤（强制）

1. 在 `zhCN` 里加键，命名形如 `<区域>.<含义>`（如 `settings.backend.cwd`）；
2. 编译器会因 `enUS` 缺失而报错 —— 补齐英文；
3. 组件里用 `t("...")`，主进程里用 `tm("...")`；
4. 需要插值时用 `{name}` 占位符，不要把句子拆成多段拼接（语序会变）；
5. 动过文案后按 §16 自测：**中英各看一遍**，重点检查长英文是否撑破布局。

### 18.5 当前覆盖范围

- 界面：品牌行、主区顶行、侧边栏、对话区、输入区、状态卡、设置页全部分类、System Prompt 弹窗、
  启动欢迎页、错误页与错误边界。
- 主进程：健康检查、传输层启动失败、工作目录校验、终端启动、命令超时、目录选择对话框。
- 未覆盖（有意）：stderr 诊断日志、扩展/协议返回的原始错误文本。

## 19. Pi 运行时开关（原「Pi 设置与 Provider 管理」）

> **本章已按 §0 红线收缩**：应用不再读写 Pi 的 `settings.json` / `models.json`。
> 保存下来的只有**第一层运行时开关**（走 RPC，落盘方是 Pi），以及一份历史记录。

### 19.1 唯一保留：运行时四开关

| 开关 | RPC | 界面 | 生效 | 落盘方 |
|---|---|---|---|---|
| 引导消息投递（`steeringMode`） | `set_steering_mode` | 设置 › 工具 | 立即 | **Pi** |
| 跟进消息投递（`followUpMode`） | `set_follow_up_mode` | 同上 | 立即 | **Pi** |
| 自动压缩（`compaction.enabled`） | `set_auto_compaction` | 同上 | 立即 | **Pi** |
| 自动重试（`retry.enabled`） | `set_auto_retry` | 同上 | 立即 | **Pi** |

- 读：`get_state` 的运行时真值（`buildRuntimeSettings`，`src/main/pi-runtime-settings.ts`），**不读配置文件**。
- 写：只调 RPC setter，应用**不写** `settings.json`（§0.2 第 6 条授权：落盘与否由 Pi 决定）。
- `get_state` **不回报** `autoRetryEnabled`，主进程用本地镜像补偿（`pi-service.ts` 的 `autoRetryEnabled`），
  进程重启后回到默认 `true`；界面不得声称这是 Pi 的持久值。
- 文案必须写清「这些开关由 Pi 自己写进它的 settings.json」，不要写「不写入配置文件」。

### 19.2 与应用配置的优先级（仍然有效）

| 事项 | Pi 的 `settings.json` | 应用 `config.json` | 生效 |
|---|---|---|---|
| 启动模型 / 思考等级 | `defaultProvider` / `defaultModel` / `defaultThinkingLevel` | `model.defaultModel` / `model.defaultThinkingLevel` | 应用启动时经 RPC **覆盖**；应用对 Pi 的这几项**只读** |

### 19.3 已移除（历史记录，不得恢复）

| 原能力 | 曾写入 | 移除原因 | 替代做法 |
|---|---|---|---|
| 工具集（`defaultTools`） | `settings.json` | §0.1：不写 Pi 配置 | 用 `--tools` / `--exclude-tools` **命令行参数**；或在 Pi 侧自行配置 |
| 上下文与成本（`compaction.*` / `enabledModels` / `notices.*`） | `settings.json` | 同上 | 同上；`compaction.enabled` 仍可用运行时开关 |
| Provider 管理（`models.json` 的 `providers`） | `models.json`（含明文 apiKey） | 同上 | 由用户在 Pi 里配置（`models.json` 或 `pi auth login` 的复制命令） |

> 移除对应 `TODO`/里程碑记录见 `PROGRESS.md` M58。**不要**把「恢复方式」写回来：
> 任何「界面写 Pi 配置」的设计都属 §0.1，需先改 §0 才能讨论。

## 20. Skills 与 MCP（只读 + 允许的 CLI）

> **本章已按 §0 红线收缩**：应用**不写** `settings.json` / `mcp.json`。
> 技能与 MCP 的页面只做「只读清单 + 允许的 CLI 动作」，配置由用户在 Pi 侧维护。

### 20.1 Skills（只读清单 + 安装/卸载）

**发现位置**（Pi 文档 `docs/skills.md`）：用户/项目 skills 目录，加上 Agent Skills 约定的
`~/.agents/skills/` 与 `.agents/skills/`；`settings.skills` 里显式列出的文件/目录也会被纳入。

**界面数据来源**：扫描上述目录并解析 `SKILL.md` 的 frontmatter（`name` / `description` /
`disable-model-invocation`）。不依赖 `get_commands`：后者只含注册成命令的技能。

| 操作 | 实现 | 红线 |
|---|---|---|
| 列表（名称 / 描述 / 作用域 / 是否被 Pi 排除 / 路径） | 只读扫描（含读 `settings.skills` 判断 `-path` 排除） | 允许（只读） |
| 安装 | `pi install <source>`（npm: / git / 本地路径） | 允许（§0.2 第 5 条，写 `packages` 的是 Pi） |
| 卸载 | `pi remove <source>` | 允许（同上） |
| 启用 / 禁用、`enableSkillCommands` 总开关 | **已移除** | 违规（写 `settings.json`），不实现 |

- **不自己实现安装**：包解析、依赖、`packages` 字段维护都是 Pi 的职责。
- 扫描是只读的，可以随页面加载自动执行；安装/卸载会产生外部网络请求，必须由用户显式点击。
- 「已禁用」标记只反映 Pi 配置里的排除项，界面**不可改**。

### 20.2 MCP（只读清单 + 探测 / 登录）

**配置文件**：用户级 `<agentDir>/mcp.json`，项目级 `<workspace>/.pi/mcp.json`（需 project trust）。

| 操作 | 实现 | 红线 |
|---|---|---|
| 列表（scope / transport / 密钥键名 / enabled / exposure 等） | 只读解析两个文件并合并 | 允许（只读；密钥值永不回显） |
| 连接探测 | `pi mcp list --json` | 允许（只读语义 + 用户显式触发） |
| OAuth 登录 / 登出 | `pi mcp login|logout <server>` | 允许（§0.2 第 5 条，写凭据的是 Pi） |
| 新增 / 编辑 / 删除 / 开关 / 改 exposure | **已移除** | 违规（写 `mcp.json`），不实现 |

**密钥处理**：

- `env` 与 `headers` 的**值**从不回显；界面只显示键名与「已设置」。
- `${ENV}` 与 `!command` 这类间接值可以只读回显（不含密钥本体）。

**探测与登录的边界**：

- `pi mcp list` 会**真的启动 npx 子进程 / 发 HTTP 请求**：不随页面加载自动探测，
  必须是用户点击；超时（默认 30s）后杀掉子进程并报「探测超时」；探测期间禁用按钮。
- `pi mcp login` 会打开浏览器等待回调（默认 300s）：显示「正在等待浏览器完成登录…」并提供取消；
  完成后重新探测一次；超时或取消都杀掉子进程，不留孤儿进程。
- 两者都会产生外部副作用，因此把 `stderr/stdout` 尾部展示在界面上便于排障。

### 20.3 CLI 调用规范（仍然有效）

- 统一走 `pi-cli.ts` 的 `runPi(args, options)`：
  - 可执行文件来自设置（§7.6）；
  - **不给子命令加 `--agent-dir`**：实测 Pi 1.7.0 的 `install` / `remove` /
    `mcp list` / `mcp login` 全部把它判为未知选项；因此子命令只能操作**真实** agent 目录，
    `PI_GUI_AGENT_DIR` 只影响本应用的文件读写；
  - `spawn` 而非 `exec`，参数以数组传递，不拼 shell；一律带超时，超时后 `SIGKILL`；
  - 返回 `{ code, stdout, stderr }`，由调用方决定如何展示。
- **不在 GUI 里复刻 Pi 的子命令逻辑**：`install` / `remove` / `mcp list` / `mcp login`
  一律调官方 CLI，保证契约一致。

### 20.4 生效时机

| 改动 | 生效 |
|---|---|
| `pi install` / `pi remove`（技能与包的增减） | 重启 Pi 后 |
| MCP 配置文件的变化（**在 Pi 侧修改**） | 重启 Pi 后 |
| MCP 连接探测、登录 / 登出 | 立即（不影响运行中的会话） |

### 20.5 验收标准

1. 技能页列出 `~/.agents/skills` 下的技能（名称、描述、路径、作用域）以及「已禁用」只读标记。
2. 技能页**没有**启用/禁用开关，也没有 `enableSkillCommands` 总开关。
3. 安装一个 `npm:` 来源后，`settings.json` 的 `packages` 由 `pi install` 写入（不是本应用写的）。
4. MCP 页在 `mcp.json` 不存在时显示空态，不报错。
5. MCP 页**没有**新增/编辑/删除/开关/exposure 入口；`enabled` 只读展示。
6. 探测按钮返回每个 server 的 state 与工具数；不点按钮时**不产生任何连接**。
7. 含明文 `env`/`headers` 值的 server，界面只显示键名，不回显值。
8. `pi mcp login` / `logout` 由用户显式点击触发，可取消，超时不留下孤儿进程。

> 实现状态：写盘部分已按 §0 移除（见 `PROGRESS.md` M58）；`pi install` / `pi mcp login`
> 的真实联网路径仍是未验证项（`TODO.md` P0）。
