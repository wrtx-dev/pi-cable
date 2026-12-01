# 待办事项

> 按优先级排列的待办清单。与 `PROGRESS.md` 的分工：
> `PROGRESS.md` 记录「已经做到什么、怎么验证的」，本文件记录「接下来要做什么」。
> 完成一项就把它移到 `PROGRESS.md` 的验收记录里，并从这里删除。
>
> 最后更新：2026-12-01（M46 全量评审：5 项中等问题 + 10 项低优先级建议入档）

## P0 — 补齐未验证项（AGENTS.md §16 要求）

| 项 | 说明 | 验证方式 |
|---|---|---|
| 目录选择对话框（需人工） | `dialog.showOpenDialog` 在 Wayland 下是否可用未确认；原生对话框无法自动化驱动 | 在 Wayland 与 X11 各点一次「选择项目文件夹」 |
| 窗口管理器图标（需人工） | 任务栏/Alt-Tab 是否取到图标无法在无 WM 环境下验证 | 在 GNOME / KDE / Hyprland 下各看一眼图标与 WM Class |
| 扩展 UI 队列提示 | 两个对话框同时到达时副标题应显示「还有 N 个请求排队」；本次只验证了单个 | 测试扩展一次性发起两个 `ctx.ui.select`（第二个不回答），核对副标题 |
| 扩展 UI 超时自动收起 | 带 `timeout` 的请求到点应自动关闭并补发取消 | 用带超时的对话框请求，观察是否在 timeout+250ms 后消失且不留错误 |
| 扩展 UI 重载补回 | dev HMR 或窗口刷新后，仍在等待的对话框应恢复显示 | 打开对话框后触发一次 renderer 热更新，观察弹窗是否复现 |
| 扩展 UI 非法载荷 | 缺 `id` / 未知 `method` / 空选项应被丢弃且不崩 | 用测试扩展发一个畸形 `extension_ui_request`（可直接改测试扩展的 payload） |
| 打开文件夹 | `shell.openPath(workspace)` 目前只走了代码路径，没真正拉起过文件管理器 | 点一次标题栏「在文件管理器中打开」，确认弹出的是当前 workspace |
| 渲染异常兜底 | 错误边界只在代码里存在，没有人为抛错的证据 | 临时让某个组件 `throw`，确认显示错误页而不是白屏 |
| 渲染层写 `lastWorkspace` 被拒 | 主进程在 `config:set` 里剥离该字段，但没有端到端证据 | DevTools 调 `window.configApi.set({ backend: { lastWorkspace: "/tmp" } })`，应被忽略且 `config.json` 不变 |

## P1 — 缺陷修复

| 项 | 说明 | 验证方式 |
|---|---|---|
| 提升后的回归观察 | 本次提升包含多运行时（M30–M32），后续新功能从 `develop` 分支开发时留意运行态与回收行为是否回归 | 每个特性合并前后各跑一次「切换会话 + 后台任务 + 结束运行」用例 |
| 自定义会话目录端到端补验（代码已修） | `SessionIndex.list()` 现在同时扫描根目录下的 `.jsonl` 与符号链接目录，针对「自定义 `--session-dir` 时 Pi 平铺写文件」的缺陷（§9.1）；尚缺一次真实对话验证 | 用 `PI_GUI_SESSION_DIR=/tmp/x` 跑一轮对话，侧边栏应出现该会话、状态栏显示 `/tmp/x` |

### P1.1 M46 评审发现（中，需修）

证据与修法见 `PROGRESS.md` 的「M46」。

| 项 | 位置 | 说明 | 验证方式 |
|---|---|---|---|
| 侧边栏拿不到家目录 | `renderer/src/App.tsx:388` | `homeDir={settings?.backend.cwd ? undefined : undefined}` 两支都是 `undefined`，§7.7 的 `~` 缩写与同名目录消歧实际不生效 | 改传 `health?.homeDir` 后开两个同名目录（`projects/api`、`work/api`）看侧边栏标签是否带父级名；`homeDir` 为家目录时看是否显示 `~` |
| NaN 写入 Pi 配置 | `main/pi-settings.ts:163-168` | 压缩两个数字字段未校验 `Number.isFinite`，界面输入非数字时 `NaN` 会以 `null` 写进 `settings.json`（§19.3） | 在「工具 › 上下文」把 `reserveTokens` 填成 `abc` 保存：应报错且 `settings.json` 不变 |
| IPC 失败无界面反馈 | `ComposerSelectors.tsx:103,163`、`RenameSessionDialog.tsx:58`、`useSettings.tsx:136` | 切模型 / 切思考等级 / 重命名 / 写配置均 `void` 掉且无 catch，失败只在 DevTools 留 unhandledrejection | 停掉运行时后重命名会话、切模型：应看到顶部错误横幅而不是静默无反应 |
| 中文硬编码 + 正则耦合 | `MessageItem.tsx:152`、`lib/chat-state.ts:178`、`ToolCallCard.tsx:230` | 「正在生成…」「[图片 …]」不走 `t()`；图片占位还被中文正则过滤，一旦本地化就会静默失效（§18.3） | 切 en-US 看两处文案；改成英文后确认工具卡片图片缩略图上没有多出占位行 |
| 占位字号绕过变量 | `MessageItem.tsx:120` | Suspense 占位写死 `text-[0.9375rem]`，消息字号调成 18 时首帧仍按 15px 排版（§7.2） | 字号设 18 后切换会话，Markdown 分块加载那一帧不应跳字号 |

### P1.2 M46 评审发现（低，建议修）

| 项 | 说明 |
|---|---|
| 死代码 8 类 + 开 `noUnusedLocals` | `imageStore.clear`、`PiService.noteWorkspace/restart/startInWorkspace/listSessions`、`finalThroughput`（`usePiAgent` 内联重算了一份）、`parentDirectory`、`IPC_EXT_UI`、`PiAgentController.newSession/switchSession`、单运行时 `SYSTEM_PROMPT` 通道都无调用方 |
| 「重置本页」定夺 | `configApi.reset` 与 `ConfigStore.reset` 都在，但没有任何 UI 调用；§7.6 曾承诺设置页底部操作栏。要么补回入口，要么删掉这条遗道 |
| `--no-session` 注释残留 | `pi-transport.ts:40,165` 与 §6.1「刻意不带」矛盾 |
| 重复 / 悬挂 JSDoc | `pi-service.ts:677-694`、`usePiAgent.ts:441`（后者还提到已删掉的 `lastError`） |
| 注释错位与断言 | `index.ts:320`（`@` 补全注释贴在 IMAGE handler）、`index.ts:299`（`window!` 非空断言） |
| `$TERMINAL` 绝对路径被丢弃 | `system-actions.ts:195-200` 只取 basename 查 PATH，绝对路径与带参数的写法都被忽略（§7.8） |
| 会话缓存只增不删 | `session-index.ts:65` 的 `Map` 不清理已删除文件 |
| 会话名无长度上限 | `index.ts:690` 直接写进会话文件并被侧边栏渲染 |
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
| 会话树 / fork / clone | 底层 RPC 已支持，缺 UI |
| 图片输入、语音输入 | 协议支持 `images` 字段，界面未做 |
| 命令面板 | `/` 斜杠命令、skills、prompt templates（`get_commands` 已可用） |
| 压缩上下文按钮 | `compact` 命令未接界面 |

## 已决定不做（避免反复讨论）

- 多窗口 / 多 workspace 并行（同时只持有一个 workspace）
- 会话文件内容的手工编辑（一律走 Pi 的 RPC 命令）
- 自建 diff 算法（一律消费 Pi 计算的 patch）
- System Prompt 整体替换（实测会删掉 `tools`/`rules` 段）
