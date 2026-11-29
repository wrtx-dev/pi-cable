# Pi Cable

> 缆线 —— 一端是你，一端是 Pi，中间这段是给信号走的路。

用 **Electron + React** 为 [Pi coding agent](https://github.com/earendil-works/pi) 做的桌面图形界面。
仓库与目录名仍沿用 `pi-agent-gui`，应用名是 **Pi Cable**。

需求与实现规范以 [AGENTS.md](./AGENTS.md) 为唯一权威来源；本文件只讲「怎么跑起来」。

## 特性

- **流式对话**：实时输出、Markdown + GFM 渲染、代码高亮、思考过程可折叠。
- **输入框补全**：`/` 列出可执行的斜杠命令（扩展 / 模板 / 技能）与几个本机动作；
  `@` 引用 workspace 文件，发送时按 Pi 的 `<file name>` 格式展开内容。
- **上下文管理**：状态栏 ctx 旁有「压缩」按钮（确认后执行）；压缩过程与摘要都出现在消息流里，
  切走再切回或重启应用后摘要仍在。
- **生成中追加**：运行中可发**引导**（本轮工具调用后立刻插入）或**跟进**（本轮结束后投递），
  排队内容以分组 chip 展示，可一键清空并回填到输入框。
- **工具调用透明**：`bash` / `read` / `edit` / `write` 的参数、输出、耗时一览无余。
- **差异审查**：`edit` 的改动以 unified diff 展示（行号、增删统计）；`write` 展示写入内容。
- **会话管理**：按 **Workspace 分组**列出历史会话（当前项目置顶自动展开），新建/切换/重命名。
- **多项目切换**：「新建会话」可指定在当前项目、其他历史项目，或新建一个项目文件夹；
  从桌面启动时若定位不到项目，会先让你选一次（不会在家目录乱建会话）。
- **无边框窗口**：自绘标题栏（可拖拽、双击最大化、平台自适应窗口按钮），无系统菜单栏。
- **中英双语**：界面语言可跟随系统或手动指定，切换立即生效（含主进程的错误提示）。
- **Pi 自身设置**：工具集勾选、运行时开关（引导/跟进投递、自动压缩、自动重试）。
  （自定义 Provider 的界面暂时隐藏，等形态定下来再放出来。）
- **技能与 MCP**：技能列表（含来源与路径）、逐个启用/禁用、`pi install` 安装；
  MCP 服务器的增删改、启用与暴露方式、按需探测连接、OAuth 登录。
- **设置页**：外观（主题/语言/字号）、后端（pi 路径/会话目录/工作目录）、模型（默认模型/思考等级/附加系统指令）、交互（发送键/Esc/默认展开）。
- **快捷操作**：标题栏目录名旁的三个图标可直接打开终端 / 文件管理器 / 复制路径（均带 tooltip）；`{}` 按钮查看生效的 System Prompt。
- **扩展 UI**：`ask_user_question` 这类「要数据」的提问在输入框上方展开**抽屉**（可多题前后翻页，↑↓ 选择、Enter 确认）；
  `confirm` 告警保持居中模态且**误点外部不会消失**；通知、状态栏条目与输入框预填同样支持。
- **运行状态**：workspace 完整路径、实时 token 吞吐（tok/s）、**缓存命中率**（会话累计 + 本轮）、上下文窗口占用、token 与费用明细。

## 截图

> 截图取自一个纯虚构的演示环境（路径在 `/tmp` 下、会话与内容均为示例数据），不含任何真实项目信息。

![对话与工具调用](docs/screenshots/chat.png)

*流式对话、可折叠的思考过程、工具卡片（参数 / 差异 / 输出）—— `edit` 的改动直接消费 Pi 算好的 unified patch。*

![设置：工具与运行时开关](docs/screenshots/tools.png)

*设置页分类：外观 / 后端 / 模型 / 交互 / 工具 / 技能 / MCP。这一页是工具集与运行时开关（截图拍摄于 Provider 页隐藏之前，故图中多一项）。*

## 环境要求

- Node.js ≥ 20
- `pi` 在 `PATH` 上（或通过 `PI_GUI_PI_PATH`、设置页指定路径）

```bash
pi --version   # 先确认可用
```

## 开发

```bash
npm install
npm start                # Electron Forge 开发模式：Vite dev server + React HMR
```

> 开发时改 **主进程**代码需要手动重启应用：Forge 会重建 `.vite/build/main.cjs`，但不会自动重启
> Electron（上游限制）。在 Forge 的交互界面按 `r` 重启，或中止后重跑 `npm start`。
> 改渲染层代码有 HMR；改 preload 会自动整页重载。

改了 `resources/icon.svg` 之后重新生成图标：

```bash
npm run icons            # 输出 icon-{16..512}.png、icon.png、icon.ico 到 resources/icons/
```

图标由 Electron 的 Chromium 栅格化（`ImageMagick` 内置 SVG 渲染器不支持渐变，会丢背景）。

其他脚本：

```bash
npm run package          # 打包到 out/Pi Cable-<platform>-<arch>/
npm run make             # 在打包基础上产出 zip（out/make）
npm run typecheck        # 全量类型检查
npm run start:no-sandbox # 开发模式，但关闭 Chromium 沙箱（SUID sandbox 未配置时）
```

### 常见环境问题

| 现象 | 原因 | 处理 |
|---|---|---|
| `The SUID sandbox helper binary was found, but is not configured correctly` | `chrome-sandbox` 没有 `root:root` + `4755` | 用 `npm run start:no-sandbox`；或修正该文件权限 |
| 启动即 `SIGSEGV` / 白屏，日志出现 GPU 错误 | Wayland 会话下该 Electron 版本与合成器不兼容 | 强制 X11：`npx electron-forge start -- --ozone-platform=x11` |
| 界面提示「找不到可用的 Pi」 | `pi` 不在 `PATH` | 安装 Pi，或到「设置 › 后端」填可执行文件路径 |
| 保存设置后提示重启 | 后端类设置只在启动子进程时读取 | 点「保存并重启 Pi」（同 workspace 下会自动切回原会话） |

## 配置与数据位置

| 内容 | 路径 |
|---|---|
| 应用配置 | `~/.config/Pi Cable/config.json`（Linux；由主进程原子写入） |
| 附加系统指令 | `~/.config/Pi Cable/system-prompt-append.md`（为空则该功能关闭） |
| Pi 自身设置 | `~/.pi/agent/settings.json`（工具集、压缩、提示开关；Pi 自己也会写运行时项） |
| Pi 自定义 Provider | `~/.pi/agent/models.json`（可用 `PI_GUI_AGENT_DIR` 指向其它 agent 目录） |
| 会话文件 | `~/.pi/agent/sessions/<encoded-cwd>/<timestamp>_<uuid>.jsonl`（Pi 自身管理） |

优先级：环境变量（`PI_GUI_PI_PATH` / `PI_GUI_SESSION_DIR`）> 配置文件 > 内置默认值。

## 实现要点

- 后端通过 **RPC 子进程**接入：`pi --mode rpc`，JSONL 帧协议严格遵守 Pi 的 `docs/rpc.md` / `docs/json.md` / `docs/rpc-commands.md`；**不带 `--no-session`**，否则会话不落盘、无法恢复。
- 主进程 `PiService` 只依赖 `PiTransport` 接口，本地实现为 `LocalProcessTransport`；SSH 传输为预留扩展点（AGENTS.md §4.2）。
- 渲染进程只能通过 preload 暴露的命名空间访问主进程：`piApi`（会话）、`configApi`（配置）、`windowApi`（窗口）、`systemApi`（终端/文件夹）。`contextIsolation` + `sandbox` 全开。
- System Prompt 无 RPC 读取命令，靠 `get_entries` **重放** system 消息的 `sections` 覆盖链还原；修改只支持「追加」（`--append-system-prompt`），因为 `--system-prompt` 实测会删掉 `tools` / `rules` 段。
- 状态归并集中在 `src/renderer/src/lib/chat-state.ts`：`*_delta` 追加、`*_end` 覆盖、`message_end` 整体替换。

## 文档

| 文件 | 内容 |
|---|---|
| `AGENTS.md` | 需求与实现规范（唯一权威来源） |
| `PROGRESS.md` | 进度：里程碑、逐条验收记录、已知问题 |
| `TODO.md` | 待办：按 P0–P4 优先级排列的下一步 |

## 目录

```
resources/
├─ icon.svg   # 图标设计源文件
└─ icons/     # 生成的位图与 .ico
src/
├─ shared/     # 三端共享类型与 IPC 通道常量
├─ main/       # PiService / Transport / ConfigStore / 会话扫描 / 窗口与快捷操作
├─ preload/    # contextBridge 暴露 piApi、configApi、windowApi、systemApi
└─ renderer/   # React 界面（components / hooks / lib / styles）
```
