# 待办事项

> 按优先级排列的待办清单。与 `PROGRESS.md` 的分工：
> `PROGRESS.md` 记录「已经做到什么、怎么验证的」，本文件记录「接下来要做什么」。
> 完成一项就把它移到 `PROGRESS.md` 的验收记录里，并从这里删除。
>
> 最后更新：2026-12-02（M57 完成：可用 RPC 复刻的 TUI 命令已全部实现）

## P0 — 落实「不侵入 Pi」红线（AGENTS.md §0）

红线（2026-12-02 确立）：应用不修改 Pi 的**代码 / 配置文件 / 配置目录**；只允许 CLI 参数
（如 `-e`、`--append-system-prompt`、`--session-dir`）与 RPC 命令。
**灰区已裁定**：RPC setter（Pi 自己写 settings.json）与 `pi install/remove`、`pi mcp login/logout`
**允许**；`/import` 写 Pi 会话目录**禁止**。
本轮不改代码，先把现存违规登记在册；移除前不得新增入口、不得扩展写入范围。

| 项 | 现状 | 建议方案 / 验收 |
|---|---|---|
| 移除 `settings.json` 写入（§19.2 第二层） | `pi-settings.ts` 写 `defaultTools` / `compaction.*` / `enabledModels` / `notices.*` | 删除写入路径与「工具集 / 上下文」页的保存；工具清单改为**只读展示** `getSystemPrompt().tools`。验收：grep 无 `writePreserving(settingsFilePath…)` |
| 移除 `models.json` 写入（§19.2 第三层 / Provider 页） | `pi-settings.ts` 写 `providers`（含明文 apiKey） | 删除 `saveProvider` / `removeProvider` 与 Provider 页；自定义 provider 引导用户改配置文件。验收：grep 无 `modelsFilePath()` 写入 |
| 移除 Skills 写盘（§19.4 / §20.1） | `pi-skills.ts` 写 `enableSkillCommands` / `skills` | 技能页改为**只读列表**（名称/描述/来源）+ 复制命令；`pi install/remove` 按钮**保留**（§0.2 第 5 条） |
| 移除 MCP 写盘（§20.2） | `pi-mcp.ts` 写 `mcp.json` | MCP 页改为只读（server、scope、密钥键名）；`pi mcp login/logout` 与 `pi mcp list` 探测**保留**（§0.2 第 5 条） |
| 改造或移除 `/import`（§7.13） | `import-session.ts` 把文件复制进 `<agentDir>/sessions` | 方案 A：复制到应用自管目录，启动时用 `--session-dir` 指向它；方案 B：移除导入。验收：不动 `<agentDir>` 下任何文件 |
| 统一「是否落盘」文案 | `i18n.ts:567` / `pi-settings.ts:376` 说「不写入配置文件」，`i18n.ts:704` 说「Pi 会写」 | 统一为「由 Pi 自己写进它的 settings.json」（§0.3 裁定） |

## P0 — 补齐未验证项（AGENTS.md §16 要求）

| 项 | 说明 | 验证方式 |
|---|---|---|
| 两个会话同时生成（M56 遗留） | M56 用真实 `pi` 子进程验证了「两个运行时并存、关一个另一个仍在」，也验证了界面里并发 ensure 只起一个进程；但**模型真的在流式**时的事件隔离没有实测（要消耗 token 与凭据） | 两个会话各发一条 prompt：两边内容互不串台、侧边栏两个圆点同时亮、关掉一个另一个继续 |
| 打包产物启动（环境限制） | 本机 AMFI 拦截未签名的 Electron 框架（`Unrecoverable CT signature issue`），产物 255ms 退出；`npm run package` 本身成功 | 在允许未签名构建的环境（或签名后）启动 `out/Pi Cable-<platform>-<arch>/`，确认界面与 dev 一致 |
| 导出保存对话框（需人工） | 导出走原生 `dialog.showSaveDialog`，无法自动化；写文件分支已单测覆盖（`.html` / `.jsonl` / 空会话） | 在真实界面点一次「导出会话」，选 `.html` 与 `.jsonl` 各导出一次，确认文件可打开且内容正确 |
| 目录选择对话框（需人工） | `dialog.showOpenDialog` 在 Wayland 下是否可用未确认；原生对话框无法自动化驱动 | 在 Wayland 与 X11 各点一次「选择项目文件夹」 |
| 窗口管理器图标（需人工） | 任务栏/Alt-Tab 是否取到图标无法在无 WM 环境下验证 | 在 GNOME / KDE / Hyprland 下各看一眼图标与 WM Class |
| 扩展 UI 队列提示 | 两个对话框同时到达时副标题应显示「还有 N 个请求排队」；本次只验证了单个 | 测试扩展一次性发起两个 `ctx.ui.select`（第二个不回答），核对副标题 |
| 扩展 UI 超时自动收起 | 带 `timeout` 的请求到点应自动关闭并补发取消 | 用带超时的对话框请求，观察是否在 timeout+250ms 后消失且不留错误 |
| 扩展 UI 重载补回 | dev HMR 或窗口刷新后，仍在等待的对话框应恢复显示 | 打开对话框后触发一次 renderer 热更新，观察弹窗是否复现 |
| 导入文件对话框（需人工） | 导入走原生 `dialog.showOpenDialog`，无法自动化；会话校验与文件名规则已单测，`switch_session` 环节有真进程冒烟 | 点一次「导入会话」选一个 `.jsonl`，确认会话出现在侧边栏并可直接对话 |
| `!command` 的流式输出与中止 | 目前卡片在命令结束时一次出现（未消费 `bash_execution_update`），中止按钮只验证了 RPC 通道 | 跑一条 `sleep 30`：运行中卡片应显示「等待输出…」并可点「中止」，中止后状态变「已中止」 |
| 扩展 UI 非法载荷 | 缺 `id` / 未知 `method` / 空选项应被丢弃且不崩 | 用测试扩展发一个畸形 `extension_ui_request`（可直接改测试扩展的 payload） |
| 打开文件夹 | `shell.openPath(workspace)` 目前只走了代码路径，没真正拉起过文件管理器 | 点一次标题栏「在文件管理器中打开」，确认弹出的是当前 workspace |
| 渲染异常兜底 | 错误边界只在代码里存在，没有人为抛错的证据 | 临时让某个组件 `throw`，确认显示错误页而不是白屏 |
| 渲染层写 `lastWorkspace` 被拒 | 主进程在 `config:set` 里剥离该字段，但没有端到端证据 | DevTools 调 `window.configApi.set({ backend: { lastWorkspace: "/tmp" } })`，应被忽略且 `config.json` 不变 |

## P1 — 缺陷修复

| 项 | 说明 | 验证方式 |
|---|---|---|
| 提升后的回归观察 | 本次提升包含多运行时（M30–M32），后续新功能从 `develop` 分支开发时留意运行态与回收行为是否回归 | 每个特性合并前后各跑一次「切换会话 + 后台任务 + 结束运行」用例 |
| 自定义会话目录端到端补验（代码已修） | `SessionIndex.list()` 现在同时扫描根目录下的 `.jsonl` 与符号链接目录，针对「自定义 `--session-dir` 时 Pi 平铺写文件」的缺陷（§9.1）；尚缺一次真实对话验证 | 用 `PI_GUI_SESSION_DIR=/tmp/x` 跑一轮对话，侧边栏应出现该会话、状态栏显示 `/tmp/x` |

> M46 的 5 项「需修」已在 M47 全部修复（见 `PROGRESS.md` M47 的对照表），此处不再保留待办。

### P1.2 M46 评审发现（低，建议修）

| 项 | 说明 |
|---|---|
| 死代码 8 类 + 开 `noUnusedLocals` | `imageStore.clear`、`PiService.noteWorkspace/restart/startInWorkspace/listSessions`、`finalThroughput`（`usePiAgent` 内联重算了一份）、`parentDirectory`、`IPC_EXT_UI`、`PiAgentController.newSession/switchSession`、单运行时 `SYSTEM_PROMPT` 通道都无调用方 |
| 「重置本页」定夺 | `configApi.reset` 与 `ConfigStore.reset` 都在，但没有任何 UI 调用；§7.6 曾承诺设置页底部操作栏。要么补回入口，要么删掉这条遗道 |
| `$TERMINAL` 绝对路径被丢弃 | `system-actions.ts:195-200` 只取 basename 查 PATH，绝对路径与带参数的写法都被忽略（§7.8） |
| 5 个模块缺单测 | `system-prompt.ts`（段重放）、`config-store.ts`（normalize/merge）、`display-payload.ts`、`throughput.ts`、`pi-settings.ts` |
| 无 lint / format 门禁 | 无 eslint / prettier；`noUnusedLocals: false` 使上两类问题能长期存在 |

## P2 — 多语言收尾

| 项 | 说明 |
|---|---|
| 扩展提问抽屉的无障碍语义 | 选项目前是普通 `<button>`；改成 `listbox` / `option` + `aria-activedescendant` 需要连带做焦点管理，M35 审查记为「不修」，留作专项 |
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
| 会话树分支导航 | `/tree` 只读已实现；切换分支所需 RPC 尚不存在 |
| 图片输入、语音输入 | 协议支持 `images` 字段，界面未做 |

## 已决定不做（避免反复讨论）

- 多窗口 / 多 workspace 并行（同时只持有一个 workspace）
- 会话文件内容的手工编辑（一律走 Pi 的 RPC 命令）
- 自建 diff 算法（一律消费 Pi 计算的 patch）
- System Prompt 整体替换（实测会删掉 `tools`/`rules` 段）
