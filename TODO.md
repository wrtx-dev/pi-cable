# 待办事项

> 按优先级排列的待办清单。与 `PROGRESS.md` 的分工：
> `PROGRESS.md` 记录「已经做到什么、怎么验证的」，本文件记录「接下来要做什么」。
> 完成一项就把它移到 `PROGRESS.md` 的验收记录里，并从这里删除。
>
> 最后更新：2026-12-17（M68 后按代码/测试重新盘点；已删除 M46–M68 已完成的过期条目）

## P0 — 人工验收未覆盖（代码已实现，自动化无法替代）

### 对话与通用界面

| 项 | 说明 | 验证方式 |
|---|---|---|
| 两个会话同时生成（M56 遗留） | 进程层并发、ensure 去重已有冒烟；**模型真实流式**的事件隔离未实测（需真实模型/凭据） | 两个会话各发一条 prompt：两边内容不互串、侧栏两个圆点同时亮、关掉一个另一个继续 |
| 真实会话完整界面（M62） | 假 pi/截图已验证布局；缺一次真实会话完整对话核对（工具卡 / diff / 状态卡数值）与深色两列对比度 | 起真实会话发一条带 `edit` 的 prompt；深色逐项核对 |
| 打包产物与 dmg 安装 | `npm run package` 产物已多次启动验证；**dmg 本身**（卷图标、拖入 Applications、首次右键打开、窗口页与 dev 一致）未逐项人工过 | 双击 `out/make/dmg/arm64/Pi Cable-0.1.0-arm64.dmg` → 拖进 Applications → 启动核对欢迎页/侧栏/设置 |
| 导出保存对话框 | 原生 `dialog.showSaveDialog` 无法自动化；写文件分支已有单测 | 界面点「导出会话」：`.html` 与 `.jsonl` 各导出一次并打开确认 |
| 目录选择对话框 | 原生 `dialog.showOpenDialog` 在 Wayland 下是否可用未确认 | 在 Wayland 与 X11 各点一次「选择项目文件夹」 |
| 窗口管理器图标 | 任务栏 / Alt-Tab 图标与 WM Class | 在 GNOME / KDE / Hyprland 各看一眼 |
| 打开文件夹 | 代码路径已有；未真正拉起过系统文件管理器 | 点一次标题栏「在文件管理器中打开」，确认弹出当前 workspace |
| 扩展 UI 队列提示 | 两个 `extension_ui_request` 排队时副标题应显示「还有 N 个请求排队」 | 测试扩展一次性发起两个 `ctx.ui.select`（第二个不回答），核对副标题 |
| 扩展 UI 超时自动收起 | 带 `timeout` 的请求到点应自动关闭并补发取消 | 观察是否在 `timeout + 250ms` 后消失且不留错误 |
| 扩展 UI 重载补回 | dev HMR/窗口刷新后仍在等待的对话框应恢复 | 打开对话框后触发 renderer 热更新，观察是否复现 |
| 扩展 UI 非法载荷 | 缺 `id` / 未知 `method` / 空选项应被丢弃且不崩 | 用测试扩展发畸形 `extension_ui_request` |
| 渲染异常兜底 | `ErrorBoundary` 无真实抛错证据 | 临时让组件 `throw`，确认显示错误页而非白屏 |
| 渲染层写 `lastWorkspace` 被拒 | 主进程 `config:set` 会剥离，无端到端证据 | DevTools 调 `window.configApi.set({ backend: { lastWorkspace: "/tmp" } })`，应被忽略且 `config.json` 不变 |
| 输入框历史 / 开关视觉 / 工具输出滚动 / 工作指示观感 | 代码与单测存在，视觉与手感需人工 | 按 AGENTS §7.1 / §7.2.1 / §7.6 / §7.9 手测：↑↓ 历史、浅/深色开关、持续输出贴底、工作指示文案与光泽 |
| 自定义会话目录端到端 | `SessionIndex.list()` 已修根目录 `.jsonl` 扫描，缺一轮真实对话验证 | `PI_GUI_SESSION_DIR=/tmp/x` 跑一轮对话，侧栏应出现会话、状态栏显示 `/tmp/x` |

### SSH / 远程

| 项 | 说明 | 验证方式 |
|---|---|---|
| 真实远程会话端到端 | 假 ssh/pi 已覆盖 UI；真机完整走一轮（开历史会话 → prompt → 工具卡 / diff / 状态卡） | `thinkpad` 等真机操作 + 截图 |
| dmg 版 SSH 连通性 | macOS 本地网络权限 / 重签后的 TCC 授权 | 安装新 dmg → 首次连接允许「本地网络」→ 导入主机能列会话；失败时重启应用重授权 |
| 远程终端真实窗口（M66） | 自动化只到 `open -a`/假 kitty 的 argv 与脚本；真实 GUI 终端未点开 | 远程会话点 `⌨`：macOS Terminal/已配置 `.app` 打开新窗口并停在远端 workspace；Linux 已知终端同理 |
| 自定义 SSH 主机真实连接（M68） | 假 ssh 验证了选项 / askpass 环境 / 密码加密落盘 / 增删改；真实密码认证与私钥证书未对真机验证 | 「设置 › SSH › 添加自定义主机」分别用密码与私钥各连一次：应显示会话、可开会话与终端；重启后密码仍可解密连接；删除后不可用 |
| `accept-new` 写 `known_hosts` | 自定义主机首次连接由 ssh 自己写 `known_hosts`（不改 `~/.ssh/config`） | 首次连接新主机成功；之后修改 known_hosts 键应报主机键不匹配 |
| 远端列表/轮询/重命名/导出/reload | M63 自动化与假 ssh 已过，但真实主机上的 30s 轮询、重命名刷新、`.jsonl` 导出、`/reload` 需人工过一遍 | 按 PROGRESS M63 验收表逐项操作 |
| 启动连接提示 / 机器分区视觉 | 假 ssh 验证逻辑，视觉需人工 | 启动见「正在连接…→ 已连接 N 个会话」；机器分区与文件夹/会话一眼可区分（浅/深色） |

### Skills / MCP / 外部联网

| 项 | 说明 | 验证方式 |
|---|---|---|
| `pi install` / `pi remove` 真实联网 | 调用的是允许的 Pi CLI（§0.2 第 5 条），会真正拉包并改 Pi 的 `packages`；仅在假数据/错误路径验证过 | 在专用机器/测试 npm 包上安装卸载一次并核对 `settings.json` 由 Pi 写入 |
| OAuth 完整登录 | `pi mcp login` 需真实 OAuth server + 浏览器回调；目前验证了错误/取消路径 | 真实 server 走完一次登录并 `probe` 成功 |
| 登录/登出并发与外部副作用 | cancel/超时/禁用已有代码；真实浏览器流程需确认无孤儿进程 | 登录中取消、超时各一次，检查 `ps` 无残留子进程 |

## P1 — 待实现功能与代码缺陷

| 项 | 说明 | 建议 / 验收 |
|---|---|---|
| `!command` 实时输出 | `PiService.runBash` 只等最终响应，**未消费 `bash_execution_update`**；运行中卡片只显示「等待输出…」，结束后一次性出现（§7.13） | 在 `pi-service`/`chat-state`/`BashCard` 消费增量事件，运行中持续更新输出；同时人工验证 `sleep 30` 中止 |
| 空态 → 底部停靠过渡 | 空会话输入框垂直居中直接切换为底部停靠，**缺少 220ms 过渡**（§7.1.1、§7.2.1）；`justify-center` 无法直接动画 | 采用位置/高度过渡方案，删掉/替换 `justify-center` 条件；逐帧截图或录屏确认 |
| 「重置本页」定夺 | `configApi.reset` / `ConfigStore.reset` 已存在，但**没有任何 UI 调用**（§7.6 曾规划） | 二选一：设置页底部补入口，或删除重置通道与 i18n；不要长期留死通道 |
| `RuntimeManager.reuse()` 并发竞态 | `ensure` 只在新建分支写 `inflight`；已有运行时并发复用同时失败后会各自新建，`byKey` 只留后者（评审第 1 轮 #4） | reuse 路径也登记 in-flight 或二次检查；补并发单测 |
| Sidebar 回调稳定化 | `Sidebar = memo(..., 忽略 on*)`；`App` 每次渲染仍新建内联回调（性能评审 #6 未做项） | 需要时用 `useCallback` 稳定关键回调并评估 Profiler 帧数（当前为可选项） |
| 死代码 / 未使用 / lint | 无 ESLint/Prettier；`noUnusedLocals`/`noUnusedParameters` 当前报数十项（如 `IPC_EXT_UI`、`withRuntime`、多份未用 import/类型；M46 列的 `finalThroughput` 现已正常使用、`$TERMINAL` 绝对路径已修） | 清理未用项，开启 `noUnusedLocals`/`noUnusedParameters`（或分级），加 lint/format 门禁 |
| 缺单测的模块 | 以下纯逻辑仍无直接单测：`system-prompt.ts`（段重放）、`config-store.ts`（normalize/merge 通用部分，目前只有 remote 校验）、`display-payload.ts`（裁剪/图片 LRU）、`pi-runtime-settings.ts`（归一化）；`throughput.ts` 已有 | 各补 3–6 例单测，纳入 `npm test` |
| 自定义 SSH 进阶能力 | 目前一个 `password` 同时用于 `SSH_ASKPASS` 的密钥口令/登录密码，**没有独立密钥 passphrase**；自定义主机不支持 ProxyJump / 跳板机、StrictHostKeyChecking 档位选择、独立「测试连接」按钮 | 按需增加：证书口令字段、ProxyJump 主机、主机键策略选项、测试连接；都要走 `ssh-targets.ts` 并补单测 |
| SSH 独立评审补做 | M66/M68 的 reviewer 子代理与 `pi -p` 多次调用超时；只有实现者自查 + 449 例单测 | 评审服务恢复后对 `ssh-credentials.ts`、`ssh-targets.ts`、`ssh-connections.ts`、`remote-files.ts` 批量脚本、`system-actions.ts` 远程终端做一次只读评审并记录 |
| 文档与实现漂移 | `README.md` 仍有过期描述（「自定义 Provider 界面暂时隐藏」「标题栏/状态栏」「复制项目路径」等）；`AGENTS.md` §2.3 / §4.1 图示 / §4.2 标题仍写「SSH 预留/本轮不做」；`PROGRESS.md` 仍把 M62 / M63 / M59 标「进行中」 | 统一校正为已实现状态（注意 §0 红线：Provider 页永久不实现），并把 `PROGRESS` 里程碑状态同步 |

## P2 — 性能 / 技术债

| 项 | 说明 |
|---|---|
| `SessionIndex.list()` 并发合并 | 目前每次全量扫描；多入口（watch/切换/刷新）并发时仍各自扫一遍；可加 in-flight Promise 合并（主进程会话列表扫描缓存已有） |
| 会话列表增量刷新 | 现为流式全量扫描（46 个 3ms 可接受）；上千会话需索引或增量；`watcher` 已只列目录 |
| 渲染层 bundle | 当前 `index-*.js` ≈477KB、markdown 懒加载 ≈346KB、react ≈131KB；如启动解析成为瓶颈可再拆分 |
| 远程文件列表 | 一次 ssh `find` 已实现；缓存上限 8 个 workspace、失败 5s TTL；海量目录/并发引用可再评估合并脚本 |
| 远程会话列表 | M66 已改 `find -exec stat {} + | 单 awk`（每文件不再各起进程）；超大文件仍在 awk 内逐行读，可考虑头/尾窗口读取 |
| 自定义主机会话列表缓存 | 编辑/删除后清缓存；大量自定义主机时探测缓存与 30s 轮询成本可再按主机分组优化 |

## P3 — 多语言与无障碍

| 项 | 说明 |
|---|---|
| 英文措辞审校（需人工） | 字典由中文翻译；需母语者过一遍长句（设置页 / SSH 对话框 / 错误文案） |
| 扩展提问抽屉语义 | 选项是普通 `<button>`；可改 `listbox` / `option` + `aria-activedescendant`（M35 审查记为暂不修，留作专项） |
| 更多语言 | 字典是 `Record<MessageKey, string>`，新增语言需补一份完整映射 |
| 货币格式化 | 费用固定 `$` + 4 位小数；多币种/多 locale 时改 `Intl.NumberFormat` |
| 自绘窗口按钮细节 | 动效、高对比模式、键盘遍历优化（§2.2 / §12 遗留） |

## P4 — 上游依赖 / 外部跟踪

| 项 | 说明 |
|---|---|
| Electron Forge `hotRestart` | Forge 8 dev 主进程重建不自动重启（上游限制，见 PROGRESS 平台限制）；上游修复后可简化开发流程 |
| Pi `tool_call` 修改后最终参数 | 若 Pi 未来提供最终参数事件，工具卡应改以它为准（现在可能与实际执行不一致） |
| Pi RPC 能力缺口 | `/tree` 分支切换缺命令；`/login`、`/share`、`/bug` 无 RPC；`/import` 禁止写 Pi 会话目录（§0）；等待 Pi 提供协议能力或保持不做 |
| 打包签名环境 | 无 Apple 开发者证书；dmg 仅 ad-hoc 重签，未公证；需有证书环境才能验证 Gatekeeper/通知/自动更新 |

## P5 — 分发与打包

| 项 | 说明 |
|---|---|
| macOS 签名 / 公证 | 当前未签名未公证，首次需右键打开；若要分发需开发者证书 + notarize |
| 自动更新 | 依赖发布渠道 |
| 其他平台安装包 | 目前 Forge `package` + zip（三平台）+ macOS dmg；Linux AppImage/deb、Windows NSIS、`.desktop` / WM Class 对齐未做 |
| 发行渠道 | 未做商店上架 / 发布流程 |

## P6 — 功能扩展（AGENTS.md §12，非本轮 MVP）

| 项 | 说明 |
|---|---|
| 文件树 / 项目目录选择器 / 多 workspace | chat-first 不做 IDE 式文件树；当前仅多会话并行，多 workspace 并行不做 |
| 会话树分支导航 | `/tree` 只读 + 从消息分叉已实现；协议没有移动 leaf/切分支命令 |
| 图片输入、语音输入 | 协议有 `images` 字段但界面不做；`read` 工具图片预览已有 |
| 扩展清单 / 事件日志 UI | 目前只有扩展 UI 请求与通知；只读增强未做（任何写 Pi 配置的管理功能永久不做） |
| 命令面板参数级补全 | 目前只补全命令名，不补全 `/model` 后的模型名、`/skill:` 后参数等 |
| 快捷键自定义、多窗口 | 未做（多窗口为明确非目标） |
| 远程 SSH 进阶 | ProxyJump/跳板机、独立密钥口令、主机键策略选项、单主机测试连接（见 P1） |

## 已决定不做（避免反复讨论）

- 多窗口 / 多 workspace 并行（同时只持有一个 workspace）
- 会话文件内容的手工编辑（一律走 Pi 的 RPC 命令）
- 自建 diff 算法（一律消费 Pi 计算的 patch）
- System Prompt 整体替换（实测会删掉 `tools`/`rules` 段）
- 界面直接写 Pi 配置文件：Provider 管理、工具集、技能开关、MCP 增删改、`/import`（§0 红线；Provider 页永久不恢复）
- 自建 agent / fork Pi / 在应用进程内嵌 Pi SDK（§4）
