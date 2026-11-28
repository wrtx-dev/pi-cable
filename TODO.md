# 待办事项

> 按优先级排列的待办清单。与 `PROGRESS.md` 的分工：
> `PROGRESS.md` 记录「已经做到什么、怎么验证的」，本文件记录「接下来要做什么」。
> 完成一项就把它移到 `PROGRESS.md` 的验收记录里，并从这里删除。
>
> 最后更新：2026-11-29

## P0 — 补齐未验证项（AGENTS.md §16 要求）

| 项 | 说明 | 验证方式 |
|---|---|---|
| 错误边界可用性 | `ErrorBoundary` 只写了没验 | 在渲染层人为 `throw new Error()`，确认显示错误页而非白屏，且「重载界面」可用 |
| 打开文件夹 | `shell.openPath` 路径从未真正执行 | 点击 workspace 菜单「在文件管理器中打开」，确认文件管理器定位到该目录 |
| 环境变量覆盖只读 | 代码有分支，未在真实环境变量下复测 | 以 `PI_GUI_PI_PATH=/usr/bin/pi` 启动，确认设置页该字段禁用并注明来源 |
| 目录选择对话框 | `dialog.showOpenDialog` 在 Wayland 下是否可用未确认 | 新建会话流程接通后，在 Wayland 与 X11 各点一次 |

## P1 — 新建会话与工作区（AGENTS.md §7.10）

| 项 | 说明 |
|---|---|
| 启动时 workspace 决策 | 从桌面启动时 cwd 不可靠，需按 `config.cwd` → 上次 workspace → 进程 cwd 的优先级解析；落在 `/`、家目录、`/tmp` 时进入「选择项目」引导页而不自动启动 |
| 已记录 `lastWorkspace` | 新增自动维护字段，切换成功后写入 |
| 临时 cwd 覆盖 | `PiService.start({ cwd })` 支持不落配置的临时工作目录 |
| 目录选择与创建 | `workspace:pick`（dialog）与 `workspace:resolve`（校验 + `mkdir -p`） |
| 新建会话三入口 | 当前项目 / 其他项目（历史 workspace 下拉）/ 新建文件夹 |
| 切换过渡态 | 重启子进程期间禁用输入、显示「正在切换到 X…」 |

## P2 — 体验与性能

| 项 | 说明 |
|---|---|
| renderer 分包 | 当前单 chunk 1.43 MB；把 markdown/highlight 拆成异步 chunk |
| 会话列表增量刷新 | 现为全量流式扫描（46 个 3ms 可接受）；上千会话需索引或增量 |
| 设置项「检测」用草稿值 | 目前只能检测已保存的 `pi` 路径，应支持未保存草稿的临时探测 |
| 会话条目右键菜单 | 现在只有底部「重命名」；组内条目应自带 `⋯` 菜单（重命名/复制路径） |
| 图标在窗口管理器中的表现 | 需在 GNOME/KDE/Hyprland 下各确认一次 `.desktop` 图标与任务栏图标 |

## P3 — 打包与分发

| 项 | 说明 |
|---|---|
| electron-builder 配置 | 需 `build/` 或 `resources/` 图标接入（`icon.png` / `icon.ico` 已就绪），产出 AppImage/deb/dmg/nsis |
| 自动更新 | 依赖发布渠道确定后再做 |
| `.desktop` 文件 | Linux 桌面集成，图标与 WM Class 需与 `productName` 对齐 |

## P4 — 功能扩展（原 AGENTS.md §12）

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
