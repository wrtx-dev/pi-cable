# Pi Cable

> 缆线 —— 一端是你，一端是 Pi，中间这段是给信号走的路。

**Pi Cable 是 [Pi coding agent](https://github.com/earendil-works/pi) 的桌面客户端。**
把终端里的 Pi 搬进一个窗口：对话流在中间，会话与项目在左边，上下文与花费在底部。

仓库与目录名沿用 `pi-agent-gui`，应用名是 **Pi Cable**。

![对话与工具调用](docs/screenshots/chat.png)

*流式对话、可折叠的思考过程、工具卡片（参数 / 差异 / 输出）。`edit` 卡片直接展开 Pi 给出的 unified diff；
底部状态栏常驻上下文占用、缓存命中率与累计 token。*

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
- **生成中追加**：运行中可发**引导**（本轮工具调用后立刻插入）或**跟进**（本轮结束后投递），排队内容分组显示、可一键清空并回填输入框。
- **输入框补全**：`/` 列出可执行的斜杠命令（扩展 / 提示模板 / 技能）与几个本机动作；`@` 引用 workspace 文件，发送时按 Pi 的 `<file name>` 格式展开内容。
- **扩展 UI**：`ask_user_question` 这类「要信息」的提问在输入框上方展开抽屉（多题可前后翻页、↑↓ 选择、Enter 确认）；`confirm` 告警保持居中模态且误点外部不会消失。

**上下文与成本**

- 状态栏一眼看到：连接态、当前项目、tok/s、缓存命中率、上下文占用（`5.3k/1M`）。
- 手动**压缩上下文**：确认后执行，压缩过程与摘要都出现在消息流里 —— 切走再切回、重启应用后摘要仍在。
- 点击上下文占用查看 token 明细（输入 / 输出 / 缓存读写 / 合计 / 费用）。

**会话与项目**

- 历史会话按 **workspace 分组**（当前项目置顶自动展开），支持新建 / 切换 / 重命名。
- **多会话并行**：有任务的会话各占一个 `pi` 子进程，可以同时让几个项目各跑各的；
  侧边栏用圆点标出**真的有任务在跑**的会话，点一下切过去就能看到它跑到哪儿了。
  空闲会话切走后会立刻回收子进程（会话内容已落盘，再打开就恢复），不会攒一堆空进程。
- 「新建会话」可以选当前项目、历史项目，或**新建一个项目文件夹**；
  从桌面图标启动时如果定位不到项目，会先让你选一次，不会在 home 目录乱建会话。
- 切到别的项目的会话后，标题栏与状态栏的 workspace 会跟着变。

**Pi 自身的配置**

- 设置页：外观（主题 / 语言 / 字号）、后端（pi 路径 / 会话目录 / 工作目录）、模型（默认模型 / 思考等级 / 附加系统指令）、交互（发送键 / 默认展开 / 生成中语义）。
- 工具集勾选、运行时开关（引导与跟进投递模式、自动压缩、自动重试）。
- 技能列表（来源与路径、逐个启用或禁用、`pi install` 安装）、MCP 服务器管理（启用、暴露方式、按需探测连接、OAuth 登录）。
- 中英双语，切换立即生效（含主进程的错误提示）。

> 自定义 Provider 的界面暂时隐藏，等写入语义定稿后再放出。

**桌面体验**

- 无边框窗口 + 自绘标题栏（可拖拽、双击最大化、平台自适应窗口按钮，无系统菜单栏）。
- 标题栏快捷动作：打开终端 / 打开文件管理器 / 复制项目路径；`{}` 查看**生效的** System Prompt（按段展示、可复制）。

## 截图

> 截图取自纯虚构的演示环境（路径在 `/tmp` 下、会话与内容均为示例数据），不含任何真实项目信息。

**扩展 UI：`pi --mode rpc` 的 9 种 `ctx.ui` 调用都有对应的界面**

![扩展提问抽屉、文本块与通知](docs/screenshots/extension-ui.png)

*`select` 走贴着输入框的抽屉（可翻页、`↑↓` 选择、`Enter` 确认）；`setWidget` 的文本块分列输入框上下；
`notify` 是右上角提示；`setStatus` 落到底部状态栏；侧边栏绿点标出正在跑的那个会话。*

![扩展的确认框](docs/screenshots/confirm.png)

*`confirm` 是**必须明确表态**的模态：点遮罩不会关闭，回车默认落在「取消」一侧。*

**设置页**

![设置：工具集与运行时开关](docs/screenshots/settings.png)

*八类设置：外观 / 后端 / SSH / 模型 / 交互 / 工具 / 技能 / MCP。SSH 页管理 ~/.ssh/config 导入主机与自定义主机（主机 / 端口 / 用户 / 密码 / 证书）；工具页同时展示当前生效的工具集与 Pi 的运行时开关
（后者由 Pi 自己写进 `settings.json`）。*

## 快速开始

需要 **Node.js ≥ 20**，并且 `pi` 在 `PATH` 上（或在设置页 / `PI_GUI_PI_PATH` 指定路径）。

```bash
pi --version          # 先确认 Pi 可用
npm install
npm start             # 开发模式（Vite dev server + React HMR）
```

其他命令：

```bash
npm run package          # 打包到 out/Pi Cable-<platform>-<arch>/
npm run make             # 在打包基础上产出 zip（out/make）
npm run typecheck        # 类型检查
npm test                 # 单元测试（纯函数）
npm run icons            # 改了 resources/icon.svg 之后重新生成图标
npm run clean            # 清理 out/ 与 .vite/（构建产物与缓存，可随时重建）
```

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
| Pi 设置 | `~/.pi/agent/settings.json` |
| Pi Provider | `~/.pi/agent/models.json` |
| 会话文件 | `~/.pi/agent/sessions/<编码后的 cwd>/<时间戳>_<id>.jsonl`（由 Pi 自己管理） |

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
