# 待办事项

> 按优先级排列的待办清单。与 `PROGRESS.md` 的分工：
> `PROGRESS.md` 记录「已经做到什么、怎么验证的」，本文件记录「接下来要做什么」。
> 完成一项就把它移到 `PROGRESS.md` 的验收记录里，并从这里删除。
>
> 最后更新：2026-12-17（M68 设置 › SSH + 自定义主机；真实终端窗口、真实 SSH 主机认证等 P0 人工验收仍在）

## P0 — 落实「不侵入 Pi」红线（AGENTS.md §0）

红线（2026-12-02 确立）：应用不修改 Pi 的**代码 / 配置文件 / 配置目录**；只允许 CLI 参数
（如 `-e`、`--append-system-prompt`、`--session-dir`）与 RPC 命令。
**灰区已裁定**：RPC setter（Pi 自己写 settings.json）与 `pi install/remove`、`pi mcp login/logout`
**允许**；`/import` 写 Pi 会话目录**禁止**。
**已完成**：settings.json 镜像 / models.json Provider / Skills 开关 / MCP 写盘 / `/import` 均已移除，并由 `src/main/redline.test.ts` 守卫（见 `PROGRESS.md` M58）。

| 项 | 现状 | 建议方案 / 验收 |
|---|---|---|
| 统一「是否落盘」文案 | `i18n.ts` 的运行时说明已经统一为「由 Pi 自己写进它的 settings.json」 | 已完成 |

## P0 — 补齐未验证项（AGENTS.md §16 要求）

| 项 | 说明 | 验证方式 |
|---|---|---|
| 两个会话同时生成（M56 遗留） | M56 用真实 `pi` 子进程验证了「两个运行时并存、关一个另一个仍在」，也验证了界面里并发 ensure 只起一个进程；但**模型真的在流式**时的事件隔离没有实测（要消耗 token 与凭据） | 两个会话各发一条 prompt：两边内容互不串台、侧边栏两个圆点同时亮、关掉一个另一个继续 |
| 打包产物启动（环境限制） | M64 已部分解除：dmg 里的 `Pi Cable.app` 拷到 `/tmp` 后直接启动，进程存活 12s、无崩溃、userData 有新写入。仍需人工看一眼窗口内容（欢迎页 / 侧栏）是否与 dev 一致 | 双击 `out/make/dmg/arm64/Pi Cable-0.1.0-arm64.dmg` → 拽进 Applications → 启动，逐页对照 dev 截图 |
| 导出保存对话框（需人工） | 导出走原生 `dialog.showSaveDialog`，无法自动化；写文件分支已单测覆盖（`.html` / `.jsonl` / 空会话） | 在真实界面点一次「导出会话」，选 `.html` 与 `.jsonl` 各导出一次，确认文件可打开且内容正确 |
| 目录选择对话框（需人工） | `dialog.showOpenDialog` 在 Wayland 下是否可用未确认；原生对话框无法自动化驱动 | 在 Wayland 与 X11 各点一次「选择项目文件夹」 |
| 窗口管理器图标（需人工） | 任务栏/Alt-Tab 是否取到图标无法在无 WM 环境下验证 | 在 GNOME / KDE / Hyprland 下各看一眼图标与 WM Class |
| 扩展 UI 队列提示 | 两个对话框同时到达时副标题应显示「还有 N 个请求排队」；本次只验证了单个 | 测试扩展一次性发起两个 `ctx.ui.select`（第二个不回答），核对副标题 |
| 扩展 UI 超时自动收起 | 带 `timeout` 的请求到点应自动关闭并补发取消 | 用带超时的对话框请求，观察是否在 timeout+250ms 后消失且不留错误 |
| 扩展 UI 重载补回 | dev HMR 或窗口刷新后，仍在等待的对话框应恢复显示 | 打开对话框后触发一次 renderer 热更新，观察弹窗是否复现 |
| `!command` 的流式输出与中止 | 目前卡片在命令结束时一次出现（未消费 `bash_execution_update`），中止按钮只验证了 RPC 通道 | 跑一条 `sleep 30`：运行中卡片应显示「等待输出…」并可点「中止」，中止后状态变「已中止」 |
| 扩展 UI 非法载荷 | 缺 `id` / 未知 `method` / 空选项应被丢弃且不崩 | 用测试扩展发一个畸形 `extension_ui_request`（可直接改测试扩展的 payload） |
| 打开文件夹 | `shell.openPath(workspace)` 目前只走了代码路径，没真正拉起过文件管理器 | 点一次标题栏「在文件管理器中打开」，确认弹出的是当前 workspace |
| 渲染异常兜底 | 错误边界只在代码里存在，没有人为抛错的证据 | 临时让某个组件 `throw`，确认显示错误页而不是白屏 |
| 界面重构双通道验收（M62） | `typecheck` / `test` / `package` 已绿，但**没有起真实会话**看一条完整对话（工具卡、diff、状态卡数值排布），也没跑打包产物；深色模式只截图看过一次 | ① `npm start` 起一次真实会话发一条带 `edit` 的 prompt，核对工具卡/diff/状态卡；② 切深色截图核对两列对比度；③ 在允许未签名构建的环境启动打包产物 |
| 空态 → 底部停靠动效（M62 未做） | 空会话时输入框居中是**直接切换**，没有 220ms 过渡；`flex justify-center` 无法直接过渡，需要额外的位置动画方案 | 实现后用录屏或逐帧截图确认过渡存在 |
| 渲染层写 `lastWorkspace` 被拒 | 主进程在 `config:set` 里剥离该字段，但没有端到端证据 | DevTools 调 `window.configApi.set({ backend: { lastWorkspace: "/tmp" } })`，应被忽略且 `config.json` 不变 |

## P0 — SSH 远程（M63）

| 项 | 说明 | 验证方式 |
|---|---|---|
| ~~`SshTransport` MVP~~ | 已完成：`LocalProcessTransport.start()` 支持 `kind:"ssh"`，远端命令 `cd … && exec pi --mode rpc …`（逐段单引号转义） | 待真机：`ssh thinkpad pi --version` 可用后，在界面里对 `thinkpad` 起运行时并发一条 prompt |
| ~~ssh config 主机发现~~ | 已完成：`ssh-config.ts` 只读解析 `Host`/`Include`，跳过通配与否定项；6 例单测 | — |
| ~~远端 OS 探测~~ | 已完成：`ssh-probe.ts` 跑 `uname -s/-m` + `command -v pi`，8s 超时 + `BatchMode=yes`；4 例单测 | 真机：`ssh thinkpad` 探测返回 `Linux`/`x86_64` |
| ~~远程会话列表~~ | 已完成：`remote-sessions.ts`（按 OS 选 stat 方言、一条 ssh 回传 TSV、tail 64KB 取名称）；11 例单测含一次真跑 sh 的集成用例 | — |
| ~~运行时 host 维度~~ | 已完成：`RuntimeTarget.host`、会话键 `<host>|…`、`PiService.start({host, remotePiPath})`；远程跳过本机路径守卫 / `--session-dir` / 附加指令，不写 `lastWorkspace` | 3 例单测（host 不同 → 两个运行时；远端路径不被 resolve 改写） |
| ~~侧栏接远程会话~~ | 已完成：机器分区按 ssh config 自动出现，远程会话按 workspace 分组，点击即 `ensure({host, workspace, sessionFile})` | 真机验收待做（见下条） |
| ~~远程新建工作区~~ | 已完成：机器分区 `+` → 手输路径 → `ssh mkdir -p` + `pwd -P` → `ensure({host, workspace})`；含 `~/` 远端展开与 `~/.pi` 拦截 | 7 例单测 + `thinkpad` 真机建目录 |
| ~~远程会话列表~~ | 已完成（方案 A）；另加主机导入（`remote.hosts`）与展开时懒加载 | — |


### 远程收尾（P0，自动化部分已完成）

自动化验收已覆盖：探测 / 列会话 / RPC 往返 / 远程建目录 / `.pi` 拦截 / 119MB 会话取回 / 打包启动。
**以下只能人工验收**（需要看窗口与交互），完成后从本表删除：

| 项 | 验收方式 |
|---|---|
| dmg 版 SSH 连通性 | 安装新 dmg（ad-hoc 已重签）→ 若系统提示「本地网络」允许 → 导入主机后能列会话。若仍失败：先在「隐私与安全性 › 本地网络」里**关掉再打开** Pi Cable（旧的授权记录指向旧签名），重启应用 |
| 开关视觉 | 手测：设置 › 工具 / 交互 的开关，关=灰轨+左侧圆点，开=主色轨+右侧圆点+对勾；浅色与深色都看一遍 |
| 输入框历史 | 手测：发几条后按 ↑ 能翻到上一条（含 `!ls`），↓ 回到草稿，多行草稿里方向键仍能移动光标 |
| 工具输出滚动 | 手测：跑一个持续输出的 bash，画面应一直贴底；完成后卡片随消息流上移 |
| 工作指示观感 | 手测：发送后输入框左上方出现方形进度 + 一句文案，金属光泽左右扫过；结束后消失；连续两轮文案不同；浅色 / 深色都要看 |
| 机器分区视觉 | 手测：机器名（大写 + 图标 + 上分隔线）与文件夹/会话能一眼区分 |
| 本地列表实时性 | 手测：在 Pi 里新建会话 → 侧栏几秒内出现（无需切会话） |
| 远程列表定时刷新 | 手测：远端新建会话后 ≤30s 自动出现在侧栏 |
| 启动连接提示 | 启动 → 主区顶部出现「正在连接 thinkpad…」→ 变成「已连接…N 个会话」 |
| 侧栏分区与列表 | 展开分区看到会话（首条消息预览），深色下也正常 |
| 打开远程会话 | 点条目 → 进入对话 → 发一条 prompt → 工具卡 / diff / 状态卡指标正常 |
| `@` 补全 | 远程会话输入 `@` 能看到远端文件，选中后发送，模型收到文件内容 |
| 重命名刷新 | 重命名远程会话 → 侧栏立即更新（不重启） |
| 导出 `.jsonl` | `/` 面板导出 → 本地文件完整 |
| `/reload` | 远程会话重载后仍在侧栏、可继续对话 |
| 远程终端真实窗口（M66） | 在远程会话点 `⌨`：macOS Terminal / 已配置 `.app` 应打开新窗口并停在远端 workspace（自动化已用假 `open` / 假 kitty 验证脚本权限与 argv，但未真实点开窗口）；Linux 各已知终端同理 |
| 自定义 SSH 主机真实连接（M68） | 自动化用假 ssh 验证了选项 / askpass 环境变量 / 密码加密落盘 / 增删改与欢迎页；真实主机密码认证与私钥证书连接尚未对真机验证 | 在真实主机上通过「设置 › SSH › 添加自定义主机」分别用密码与私钥文件各连一次：应显示会话列表、可打开会话与远程终端；重启应用后密码仍可连接（safeStorage 解密）；删除主机后密码不可再用 |
| `accept-new` 写 known_hosts | 自定义主机首次连接会由 ssh 自己写入 `~/.ssh/known_hosts`（不改 `~/.ssh/config`）；需确认用户可接受且主机键变化时仍拒绝 | 首次连接新主机应成功；之后修改 known_hosts 里的键应报主机键不匹配 |


| 项 | 说明 | 验证方式 |
|---|---|---|
| 远端会话端到端验收 | 拆掉 `@`、导出这类本机假设之后，在 `thinkpad` 上完整走一轮：开历史会话 → 发 prompt → 工具卡 / diff → 状态卡指标 | 真机操作 + 截图 |
| ~~`@` 文件补全~~ | 已完成：`remote-files.ts` 走 ssh `find`（prune + 4000 上限 + 5s 缓存） | 真机 3675 条 |
| ~~`.jsonl` 导出~~ | 已完成：远程走 `ssh cat` 写本地 | 真机取回成功 |
| ~~远程 System Prompt~~ | 已完成：远程保留 `{}` | typecheck + 复用既有运行时通道 |

### 远程 P1（已完成）

| 项 | 结果 |
|---|---|
| 重命名后列表不刷新 | 已修：`force` 绕过成功缓存；在飞期间记 pending 并在结束后补跑 |
| 多主机 toast 覆盖 | 已修：批量连接聚合成「N 台主机 / M 个会话」，失败另给一条 |
| 远端自定义 agentDir | 已修：脚本按 `PI_CODING_AGENT_DIR` 解析，否则 `$HOME/.pi/agent/sessions` |

## P0 — 性能（评审 2026-12-07）

| 项 | 说明 | 验证方式 |
|---|---|---|
| ~~会话扫描改增量~~ | 已完成：只读首尾 64KB 窗口 + `list()` 8 并发上限 | 5MB 会话 1ms（临时用例验证，已删除） |
| ~~watcher 只列目录~~ | 已完成：`readPaths` 改纯 readdir（`list()` 的 inflight 合并仍未做） | — |
| Markdown 重解析节流 | 流式时 120–150ms 解析一次，帧间只追加纯文本 | 2 万字回答期间不出现长任务（performance 面板） |
| ~~Sidebar memo~~ | 已完成 `memo(Sidebar)`；**回调稳定化未做**（仍每次渲染新建箭头函数，memo 会失效） | Profiler 帧数对比 |

## P1 — 缺陷修复

| 项 | 说明 |
|---|---|
| `RuntimeManager.reuse()` 未登记 inflight | 并发两次复用同时失败会为同一会话各建一个进程，`byKey` 只留后者（评审第 1 轮 #4） |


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
| 5 个模块缺单测 | `system-prompt.ts`（段重放）、`config-store.ts`（normalize/merge）、`display-payload.ts`、`throughput.ts`、`pi-runtime-settings.ts` |
| 无 lint / format 门禁 | 无 eslint / prettier；`noUnusedLocals: false` 使上两类问题能长期存在 |
| SSH 完善（M66/M68）独立评审补做 | 2026-12-17 的 reviewer 子代理与 `pi -p` 多次只读评审调用均超时（无输出）；M66 已做实现者逐文件自查 + 435 例单测；M68 已做逐文件自查 + 449 例单测，待评审服务恢复后补一次独立 review（重点 `ssh-credentials.ts`、`ssh-targets.ts`、`ssh-connections.ts`、`remote-files.ts` 批量脚本、`system-actions.ts` 远程终端） |

## P2 — 多语言收尾

| 项 | 说明 |
|---|---|
| 扩展提问抽屉的无障碍语义 | 选项目前是普通 `<button>`；改成 `listbox` / `option` + `aria-activedescendant` 需要连带做焦点管理，M35 审查记为「不修」，留作专项 |
| 英文措辞审校（需人工） | 字典由我按技术产品惯用语翻译，需母语者过一遍（尤其设置页长句） |
| 更多语言 | 字典已是 `Record<MessageKey, string>` 结构，新增语言只需补一份完整映射 |
| 货币格式化 | 费用目前固定 4 位小数 + `$`；多币种或多 locale 时再按 `Intl.NumberFormat` 精调 |
| IPC 错误前缀（已覆盖主要错误面） | `readableIpcError` 已用于设置页、`usePiAgent`（载入失败 / reportError / compact）、`useRuntimes`、`useSettings`、`BackendSettings`、`ModelSettings`；后续新代码请沿用该函数 |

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
| OAuth 的替代方案 | 目前只给 `pi auth login` 命令。**不实现** GUI 内直接 spawn `pi auth login`（会写 Pi 的 `auth.json`，§0.1）；只有 Pi 提供 RPC 才可考虑 |
| Provider 页 | **不实现**（踩 §0 红线：写 `models.json`）。Provider 页与 `saveProvider` / `removeProvider` 已随 M58 移除；自定义 provider 由用户在 Pi 侧配置 |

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
| 文件树 / 项目选择器 | chat-first 之外的第二种布局 |
| 会话树分支导航 | `/tree` 只读已实现；切换分支所需 RPC 尚不存在 |
| 图片输入、语音输入 | 协议支持 `images` 字段，界面未做 |

## 已决定不做（避免反复讨论）

- 多窗口 / 多 workspace 并行（同时只持有一个 workspace）
- 会话文件内容的手工编辑（一律走 Pi 的 RPC 命令）
- 自建 diff 算法（一律消费 Pi 计算的 patch）
- System Prompt 整体替换（实测会删掉 `tools`/`rules` 段）
