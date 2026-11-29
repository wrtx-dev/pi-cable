# 待办事项

> 按优先级排列的待办清单。与 `PROGRESS.md` 的分工：
> `PROGRESS.md` 记录「已经做到什么、怎么验证的」，本文件记录「接下来要做什么」。
> 完成一项就把它移到 `PROGRESS.md` 的验收记录里，并从这里删除。
>
> 最后更新：2026-11-29（新增 Skills 与 MCP，见 PROGRESS.md M8）

## P0 — 补齐未验证项（AGENTS.md §16 要求）

| 项 | 说明 | 验证方式 |
|---|---|---|
| 错误边界可用性 | `ErrorBoundary` 只写了没验 | 在渲染层人为 `throw new Error()`，确认显示错误页而非白屏，且「重载界面」可用 |
| 打开文件夹 | `shell.openPath` 路径从未真正执行 | 点击 workspace 菜单「在文件管理器中打开」，确认文件管理器定位到该目录 |
| 环境变量覆盖只读 | 代码有分支，未在真实环境变量下复测 | 以 `PI_GUI_PI_PATH=/usr/bin/pi` 启动，确认设置页该字段禁用并注明来源 |
| 目录选择对话框（需人工） | `dialog.showOpenDialog` 在 Wayland 下是否可用未确认；原生对话框无法自动化驱动 | 在 Wayland 与 X11 各点一次「选择项目文件夹」 |
| 窗口管理器图标（需人工） | 任务栏/Alt-Tab 是否取到图标无法在无 WM 环境下验证 | 在 GNOME / KDE / Hyprland 下各看一眼图标与 WM Class |

## P2 — 多语言收尾

| 项 | 说明 |
|---|---|
| 英文措辞审校 | 字典由我按技术产品惯用语翻译，需母语者或熟悉产品的人过一遍（尤其设置页长句） |
| 英文长文本回归 | 每次新增文案都要在中英两种语言下检查布局（英文普遍更长，容易撑破状态栏与按钮） |
| 更多语言 | 字典已是 `Record<MessageKey, string>` 结构，新增语言只需补一份完整映射 |
| 数字/日期本地化细化 | 目前相对时间走字典、绝对日期用当前语言；货币与千分位可再按 locale 精调 |

## P3 — Skills / MCP 收尾

| 项 | 说明 |
|---|---|
| 技能安装的真实验证 | 需要联网执行 `pi install npm:…`，会改写真实 `packages`；应在专用机器或用例里验证 |
| OAuth 完整登录 | 需要真实 OAuth server + 浏览器交互；目前只验证了错误路径 |
| 探测结果与 agent 目录不一致 | `pi mcp list` 不接受 `--agent-dir`，测试时列表与探测可能指向不同目录；正常使用（无 override）不受影响 |
| MCP 项目级条目编辑 | 目前编辑总是在用户级文件；项目级条目（`.pi/mcp.json`）只能切换 enabled/exposure |
| 工具的 `toolExposure` 与 `timeout` | 主进程已保留字段但界面未暴露 |

## P4 — Pi 设置补完

| 项 | 说明 |
|---|---|
| 压缩阈值 / 模型范围 / 成本提示的 UI | 主进程已支持写入 `compaction.*`、`enabledModels`、`notices.*`，界面当前只暴露工具集与运行时开关 |
| Provider 编辑时保留未知字段 | 写入前已保留，但界面上看不到 Pi 支持的其它 provider 字段（如 `headers`、`modelOverrides`） |
| 联网探测 endpoint | 目前只做本地校验，不验证 baseUrl 是否真的可达（避免用户以为已经能用了） |
| 运行时开关的最小权限 | `set_auto_compaction` 等会持久化到 Pi 的 settings.json，需在界面上说明「这项会被 Pi 记住」 |
| OAuth 的替代方案 | 目前只给命令；若将来 Pi 提供 RPC，可改为 GUI 内流程 |

## P5 — 体验与性能

| 项 | 说明 |
|---|---|
| renderer 分包 | 当前单 chunk 1.43 MB；把 markdown/highlight 拆成异步 chunk |
| 会话列表增量刷新 | 现为全量流式扫描（46 个 3ms 可接受）；上千会话需索引或增量 |
| 设置项「检测」用草稿值 | 目前只能检测已保存的 `pi` 路径，应支持未保存草稿的临时探测 |
| 会话条目右键菜单 | 现在只有底部「重命名」；组内条目应自带 `⋯` 菜单（重命名/复制路径） |

## P6 — 打包与分发

| 项 | 说明 |
|---|---|
| electron-builder 配置 | 需 `build/` 或 `resources/` 图标接入（`icon.png` / `icon.ico` 已就绪），产出 AppImage/deb/dmg/nsis |
| 自动更新 | 依赖发布渠道确定后再做 |
| `.desktop` 文件 | Linux 桌面集成，图标与 WM Class 需与 `productName` 对齐 |

## P7 — 功能扩展（原 AGENTS.md §12）

| 项 | 说明 |
|---|---|
| SSH 传输 | `SshTransport` 实现 + 远程目标管理 UI（接口已预留，§4.2） |
| 文件树 / 项目选择器 | chat-first 之外的第二种布局 |
| 会话树 / fork / clone | 底层 RPC 已支持，缺 UI |
| 图片输入、语音输入 | 协议支持 `images` 字段，界面未做 |
| 命令面板 | `/` 斜杠命令、skills、prompt templates（`get_commands` 已可用） |
| 压缩上下文按钮 | `compact` 命令未接界面 |

## 已决定不做（避免反复讨论）

- 多窗口 / 多 workspace 并行（同时只持有一个 workspace）
- 会话文件内容的手工编辑（一律走 Pi 的 RPC 命令）
- 自建 diff 算法（一律消费 Pi 计算的 patch）
- System Prompt 整体替换（实测会删掉 `tools`/`rules` 段）
