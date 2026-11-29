# 待办事项

> 按优先级排列的待办清单。与 `PROGRESS.md` 的分工：
> `PROGRESS.md` 记录「已经做到什么、怎么验证的」，本文件记录「接下来要做什么」。
> 完成一项就把它移到 `PROGRESS.md` 的验收记录里，并从这里删除。
>
> 最后更新：2026-11-29（M13 修复 lastWorkspace 失效；P1 剩自定义会话目录扫描）

## P0 — 补齐未验证项（AGENTS.md §16 要求）

| 项 | 说明 | 验证方式 |
|---|---|---|
| 目录选择对话框（需人工） | `dialog.showOpenDialog` 在 Wayland 下是否可用未确认；原生对话框无法自动化驱动 | 在 Wayland 与 X11 各点一次「选择项目文件夹」 |
| 窗口管理器图标（需人工） | 任务栏/Alt-Tab 是否取到图标无法在无 WM 环境下验证 | 在 GNOME / KDE / Hyprland 下各看一眼图标与 WM Class |

## P1 — 缺陷修复

| 项 | 说明 | 验证方式 |
|---|---|---|
| 自定义会话目录下列表为空 | Pi 在显式传 `--session-dir` 时把会话文件**平铺**写在该目录（只有默认目录才是 `<sessions>/<encoded-cwd>/`），而 `SessionIndex.list()` 只扫一层子目录，导致侧边栏「还没有历史会话」、状态栏 workspace 回退到启动时 cwd（详见 PROGRESS.md §3） | `SessionIndex.list()` 同时扫描根目录下的 `.jsonl`；用 `PI_GUI_SESSION_DIR=/tmp/x` 跑一轮对话后，侧边栏应出现该会话、状态栏显示 `/tmp/x` |

## P2 — 多语言收尾

| 项 | 说明 |
|---|---|
| 英文措辞审校（需人工） | 字典由我按技术产品惯用语翻译，需母语者过一遍（尤其设置页长句） |
| 更多语言 | 字典已是 `Record<MessageKey, string>` 结构，新增语言只需补一份完整映射 |
| 货币格式化 | 费用目前固定 4 位小数 + `$`；多币种或多 locale 时再按 `Intl.NumberFormat` 精调 |
| IPC 错误前缀裸露 | 渲染层直接展示 `Error invoking remote method 'pi:start': Error: …`，用户要自己略过前缀读后半句；在 preload 统一剥离前缀可一并改善所有命令的错误提示 |

## P3 — Skills / MCP 收尾

| 项 | 说明 |
|---|---|
| 技能安装的真实验证（需联网） | `pi install npm:…` 会改写真实 `packages` 并拉包；应在专用机器上验证 |
| OAuth 完整登录（需真实 server） | 需要真实 OAuth server + 浏览器交互；目前只验证了错误路径 |

## P4 — Pi 设置补完

| 项 | 说明 |
|---|---|
| OAuth 的替代方案 | 目前只给 `pi auth login` 命令；若将来 Pi 提供 RPC，可改为 GUI 内流程 |
| Provider 页形态待定 | 界面当前隐藏（`SHOW_PROVIDER_SETTINGS = false`）。待定问题：写用户级还是项目级、是否支持「只为某个项目生效」、apiKey 是否允许明文写入。定稿后改回 `true` 并补验收 |

## P5 — 体验与性能

| 项 | 说明 |
|---|---|
| 会话列表增量刷新 | 现为全量流式扫描（46 个 3ms 可接受）；上千会话需索引或增量 |
| 主 chunk 仍 609KB | markdown 栈已拆出，剩余主要是图标库与 radix；可再按路由拆分 |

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
