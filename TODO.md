# 待办事项

> 按优先级排列的待办清单。与 `PROGRESS.md` 的分工：
> `PROGRESS.md` 记录「已经做到什么、怎么验证的」，本文件记录「接下来要做什么」。
> 完成一项就把它移到 `PROGRESS.md` 的验收记录里，并从这里删除。
>
> 最后更新：2026-11-30（M17 回归+审查：新增 P1 五条、P2 六条）

## P0 — 补齐未验证项（AGENTS.md §16 要求）

| 项 | 说明 | 验证方式 |
|---|---|---|
| 目录选择对话框（需人工） | `dialog.showOpenDialog` 在 Wayland 下是否可用未确认；原生对话框无法自动化驱动 | 在 Wayland 与 X11 各点一次「选择项目文件夹」 |
| 窗口管理器图标（需人工） | 任务栏/Alt-Tab 是否取到图标无法在无 WM 环境下验证 | 在 GNOME / KDE / Hyprland 下各看一眼图标与 WM Class |
| 扩展 UI 队列提示 | 两个对话框同时到达时副标题应显示「还有 N 个请求排队」；本次只验证了单个 | 测试扩展一次性发起两个 `ctx.ui.select`（第二个不回答），核对副标题 |
| 扩展 UI 超时自动收起 | 带 `timeout` 的请求到点应自动关闭并补发取消 | 用带超时的对话框请求，观察是否在 timeout+250ms 后消失且不留错误 |
| 扩展 UI 重载补回 | dev HMR 或窗口刷新后，仍在等待的对话框应恢复显示 | 打开对话框后触发一次 renderer 热更新，观察弹窗是否复现 |
| 扩展 UI 非法载荷 | 缺 `id` / 未知 `method` / 空选项应被丢弃且不崩 | 用测试扩展发一个畸形 `extension_ui_request`（可直接改测试扩展的 payload） |

## P1 — 缺陷修复

| 项 | 说明 | 验证方式 |
|---|---|---|
| 主进程广播在帧销毁时抛错 | `broadcast()` 只判 `window.isDestroyed()`；dev 重载时抛 Render frame was disposed（审查 #1） | 双重判 + try/catch；dev 下改 preload 触发整页重载，日志无该错误 |
| 崩溃后扩展弹窗残留 | `handleExit()` 不清 `pendingExtensionUi`，渲染层不感知退出（审查 #2） | 启动后 `kill -9` pi 子进程，弹窗应自动关闭；回答不再发往已死进程 |
| StrictMode 重复启动 Pi / 重载杀会话 | effect cleanup 调 `stop()`，dev 起两次 Pi（审查 #3） | 用 ref 防重复 boot 或移除 cleanup 的 stop；dev 启动只产生一个会话文件 |
| SessionItem 嵌套 button | 外层 button 内嵌 Radix trigger button，React 报 validateDOMNesting（审查 #4） | 改为 div[role=button] 或把菜单移出按钮；dev 控制台无该警告 |
| diff 解析吞内容行 | hunk 内以 `+++ `/`--- `/`diff --git`/`index ` 开头的内容行被当文件头（审查 #5） | 造一条新增 `+++ b/x` 的 patch，解析后该行应出现在 lines 中 |
| 自定义会话目录下列表为空 | Pi 在显式传 `--session-dir` 时把会话文件**平铺**写在该目录（只有默认目录才是 `<sessions>/<encoded-cwd>/`），而 `SessionIndex.list()` 只扫一层子目录，导致侧边栏「还没有历史会话」、状态栏 workspace 回退到启动时 cwd（详见 PROGRESS.md §3） | `SessionIndex.list()` 同时扫描根目录下的 `.jsonl`；用 `PI_GUI_SESSION_DIR=/tmp/x` 跑一轮对话后，侧边栏应出现该会话、状态栏显示 `/tmp/x` |

## P2 — 安全与工程质量（审查 #6–#14）

| 项 | 说明 |
|---|---|
| 导航拦截与协议白名单 | 加 `will-navigate` 拦截；`openExternal` 仅放行 http/https（审查 #6） |
| IPC 入参校验 | skills 路径、extension_ui_response 结构等按 §10 做运行时校验（审查 #7） |
| 配置文件写入权限 | 临时文件创建时即 0600（审查 #8） |
| Dialog 关闭文案 i18n | `ui/dialog.tsx` 的 sr-only 中文（审查 #9） |
| html lang 用主进程解析结果 | `applyAppearance` 不再读 navigator.language（审查 #10） |
| 补纯函数单测 | 引入 vitest，覆盖 jsonl / diff / cache-stats / session-groups / chat-state / workspace（审查 #14） |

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
| 跟踪 Forge `hotRestart` 上游修复 | Forge 8 的 dev 构建在子进程，主进程改动不会自动重启（见 PROGRESS「平台限制」）；若上游修复，恢复 §11 的自动重启并复测 |
| 跟踪 `tool_call` 修改后的事件 | 若 Pi 未来提供携带最终参数的事件，工具卡应改以它为准（见 PROGRESS「平台限制」） |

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
