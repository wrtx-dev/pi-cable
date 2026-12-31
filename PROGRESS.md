# Pi Cable 进度追踪

> 本文件是进度的唯一真源（规范见 AGENTS.md §14）。
> `AGENTS.md` 说「应该做到什么」，这里说「已经做到什么、验证到哪一步、还差什么」。
> 结果只写「通过 / 失败 / 未验证」，不写「基本完成」。

最后更新：2026-12-31（M113：Markdown GFM 自动链接吞中文标点/星号修复；M112：@ 文件补全打开期间自动刷新最新文件；M111：发布 0.3.0——版本号 0.2.2→0.3.0、重写发布说明、合入 master、tag v0.3.0、GitHub Actions Run 52997530408 全绿、GitHub Release v0.3.0 上线 11 资产；M110：流式中扩展命令误走 steer/follow-up 修复；M109：扩展 UI 抽屉视觉与长题干预设折叠；M108：切换 tab 性能优化——打开 tab 保活绑定运行时 + 会话快照缓存；M107：顶部会话 tab 栏与侧栏定位联动（取代 M106 侧栏活动面板），已完成；M106：侧边栏「活动会话」快捷面板 + 机器/工作区运行中徽标 + 活动机器自动展开；M105：Windows 本地运行验证与修复（`pi.cmd` 启动 / PATH 分隔符 / 行尾门禁 / 单测跨平台）；M104：修复远程工作区出现在本机列表；M103：支持 Windows OpenSSH 服务器；M102：修复 @ 补全看不到新文件；M101：取消实验限制、拆分特性分支合入 develop；M100：分支未合并代码独立审计与逐项修复；M99：重开会话保留压缩前完整历史；M98：顶栏按钮 hover 背景统一 28×28；M97：修复吸顶过程标题遮挡「回到底部」按钮；M96：胶囊收窄至约 32px、数字上下排列 + 分隔线；M95：用户导航按对话区高度动态切形态 + 纵向窄胶囊；M94：用户消息导航少量用纵向指示块；M93：用户消息快速导航；M92：Alt+Up 召回排队消息；M91：内嵌终端入口与发送提示调整；M90：agent 切分支即时刷新；M89：内嵌终端）

---

## 1. 里程碑

| 里程碑 | 内容 | 状态 |
|---|---|---|
| M1 对话内核 | RPC 传输、流式归并、工具卡片、diff 视图、会话扫描与切换 | 已完成 |
| M2 窗口与配置 | 无边框窗口、自绘标题栏、设置页、配置持久化 | 已完成 |
| M3 快捷与状态 | workspace 快捷菜单、System Prompt 查看、运行统计 | 已完成 |
| M4 品牌与资产 | 产品名 Pi Cable、以「插座 + 缆线」为意象的 SVG 图标、多尺寸位图与 .ico、文档体系 | 已完成 |
| M5 新建会话与工作区 | 启动决议、三入口建会话、切切换过渡、`lastWorkspace` 同步（§7.10） | 已完成 |
| M6 多语言 | 中英字典、语言设置项、主进程文案同步（§18） | 已完成 |
| M7 Pi 设置与 Provider | 工具集、运行时开关、settings.json 镜像、models.json provider（§19） | 已完成 |
| M8 Skills 与 MCP | 技能列表/开关/安装、MCP 增删改/开关/探测/登录（§20） | 已完成 |
| M9 待办收尾 | 补验 P0、补完 Pi 设置 UI、分包与会话菜单、MCP 项目级编辑 | 已完成 |
| M10 SSH 远程 | `SshTransport` + 远程目标管理 UI | 已完成（M63/M66/M68 交付） |
| M11 打包发布 | electron-builder 发行包、自动更新 | 未开始（明确不在本轮范围；dmg 自测包见 M64） |
| M12 缓存命中率 | 状态栏会话缓存命中率、浮层明细（会话累计 + 本轮） | 已完成 |
| M13 启动健壮性 | `lastWorkspace` 失效时跳过并回退（§7.10） | 已完成 |
| M14 标题栏快捷动作 | 终端/文件夹/复制改为图标按钮 + tooltip，动作指向生效 workspace | 已完成 |
| M15 扩展 UI | `extension_ui_request` 子协议：对话框 / 通知 / 状态 / 组件 / 预填（§7.11） | 已完成 |
| M16 状态栏瘦身 | ctx 改紧凑形态、缓存常驻、模型/思考搬进输入框并带提供商徽标（§7.1、§7.9） | 已完成 |
| M17 构建链迁移 | electron-vite → Electron Forge（`@electron-forge/plugin-vite`），dev 用 `npm start`（§3、§11） | 已完成 |
| M18 审查修复 + 单测 | 15 项审查发现全部修复，引入 Vitest（27→32 例）（§3、§10、§11） | 已完成 |
| M19 扩展提问抽屉 | select/input/editor 改为输入框上方抽屉、可翻页；confirm 模态禁止点外部关闭（§7.11） | 已完成 |
| M20 steer / follow-up | 生成中二选一追加、排队 chips 分组、一键清空并回填（§7.1、§7.6、§8） | 已完成 |
| M21 输入框补全与压缩 | `/` 命令面板（含应用动作）、`@` 文件引用与主进程展开、ctx 浮层的压缩入口（§7.1、§7.9） | 已完成 |
| M22 压缩入口外移 | 压缩从 ctx 浮层菜单改为状态栏独立按钮 + 确认框，并透传 `errorMessage`（§7.9） | 已完成 |
| M23 压缩可视化 | 压缩中卡片 + 摘要卡片（含历史重现）；tooltip 改 portal 修复被裁切；按钮加文字标签（§7.2、§7.9） | 已完成 |
| M24 输入区视觉 | 聚焦光圈、幽灵禁用态、动作区与语义切换分离、同宽浮层、chips 与选中行强调（§7.1） | 已完成 |
| M25 输入区两行式 | 文字在上占满整宽；模型/思考移到左下与发送同行；steer/follow-up 收成单胶囊（§7.1） | 已完成 |
| M26 图标与 ctx 显示 | 思考强度改闪电；状态栏 ctx 用 Gauge 图标 + `tokens/window`，去掉进度条（§7.2、§7.9） | 已完成 |
| M27 缓存图标 | 缓存命中率去掉「缓存」文字标签，改用 `Database` 图标 + 百分比（§7.2、§7.9） | 已完成 |
| M28 加载性能 | JSONL 分帧改 O(n)、展示载荷裁剪、消息窗口化、Markdown 记忆化、后台刷新（§6.2、§7.9） | 已完成 |
| M29 工具卡片 | bash 显示命令/状态/输出；read 显示摘要/预览/图片缩略图与大图（§7.3、§7.9） | 已完成 |
| M30 多会话并行 | 每个会话一个 pi 子进程；侧边栏圆点、切换即见、结束运行（§7.12） | 已完成 |
| M31 运行态语义与补验 | 「有任务」= 生成中或等扩展回答（`busy`）；圆点熄灭、扩展 UI 状态隔离；M30 遗留 4 项补验（§7.12） | 已完成 |
| M32 晋升前代码审查 | `master..develop`（19 文件 / +1720−493）逐文件审查，17 项发现全部修复并有端到端验证（§7.12、§15.5） | 已完成 |
| M33 扩展 UI 全模式核查 | 对照 `docs/rpc-extension-ui.md` 核对 9 种 `extension_ui_request`，补 3 处形态缺陷并重拍 README 截图（§7.11） | 已完成 |
| M34 最小窗口布局 | 880×600 + 抽屉 + 两块 widget + 多行草稿时输入框被顶出窗口 / 被抽屉覆盖（§7.11 空间分配） | 已完成 |
| M35 晋升前审查 | 对 M33 / M34 的改动做代码审查，8 项发现（2 项会直接影响可用性）全部处理（§7.11） | 已完成 |
| M36 重试状态指引 | 请求失败后的自动重试此前完全没有指引：补消息流卡片 + 状态栏进度 + 两条重试通道（§7.9.1） | 已完成 |
| M37 切回会话后发送被拒 | 切走再切回一个仍在生成的会话，消息发不出去（`Agent is already processing`）：运行态没从 `get_state` 同步（§7.12） | 已完成 |
| M38 切换会话闪一下 | 每次切会话整窗先闪成「正在连接 Pi」空窗口（`booting` 每次载入都置真 + `switching` 整块替换）（§7.1、§7.12） | 已完成 |
| M39 侧边栏排序时机 | 切换会话就重排（当前 workspace 置顶 + 创建时间排序）：改为按会话文件 mtime 排序，切换不动、发消息才动（§7.7） | 已完成 |
| M40 排版与层级 | 界面「字偏细、到处一个样」：建立 11/12.5/14/15.5 四档 + 450/500/600 三档字重 + 语义类；重试状态只留消息流（§7.2、§7.9.1） | 已完成 |
| M41 消息窗口密度 | M40 之后消息区字号与行距偏大：行高 1.7→1.55、块间距与卡片内边距收紧、代码块跟随代码字号（§7.2） | 已完成 |
| M42 空态居中 | 空态「开始与 Pi 协作」整体偏左：M36 给它加的 `flex` 包裹层让 `EmptyState` 缩成内容宽度（§7.2） | 已完成 |
| M43 布局审计 | 系统排查输入区被顶出窗口的组合：补全面板 + 20 行草稿 + 抽屉 + 两层 widget 时溢出 62px；给输入区加视口上限并让补全面板先收缩（§7.1、§7.11） | 已完成 |
| M44 可选文字边界 | 全应用文字都能选中（连按钮、状态栏也是）：改为默认不可选，内容区用 `.selectable` 显式打开并配 `cursor: text`（§7.2） | 已完成 |
| M45 晋升前审查 | 对 M36–M44 的改动做审查，发现 2 处问题（兜底文案泄漏键名、注释自相矛盾）并修复（§7.12） | 已完成 |
| M46 全量代码评审 | 全仓 24k 行逐层评审：5 项需修（1 项写坏 Pi 配置文件）、10 项建议修、4 处文档与实现不符已校正（§7.6、§10） | 已完成（代码待办在 TODO P1） |
| M47–M55 | 见下方分节（M46 修复、消息时机排查、侧边栏入口收敛、勾选项、终端设置、ctx 圆环、macOS 菜单、RPC/IPC 效率、流式合帧） | 已完成 |
| M56 多会话并行专项评审 | 对「一个会话一个子进程」这条路做专项 review 并连续修复：并发 ensure 起两个进程、启动中被回收、复用失败报错、合帧器泄漏、后台事件挤占 IPC、`pi --version` 每次切会话重跑、文件列表整树重扫、扫描风暴、无运行时静默吞字（§7.9、§7.12） | 已完成 |
| M61 启动欢迎页 | 启动不自动载入上次会话；无运行时显示欢迎页（载入上次会话 / 从新工作区开始），失败原因就地显示；结束最后一个运行时后回到欢迎页 | 已完成 |
| M60 分组行视觉 | 组标题去分隔线、计数改纯数字（0 不显示）、当前 workspace 只留 3px 竖条、顶部新建工作区改幽灵按钮+细边 | 已完成 |
| M63 SSH 远程 | `SshTransport`（`ssh <alias> pi --mode rpc`）+ ssh config 主机发现 + 机器分区真正生效；首个目标 `thinkpad`（§4.2、§7.7） | 已完成（真实远端端到端见 TODO P0 人工项） |
| M62 界面重构 | 两列布局（左栏 canvas 灰 / 主区白，无分隔线）、品牌进左栏顶部、主区 44px 顶行（收起 + 文件夹/终端/{}/设置）、状态栏 → 左下状态卡、工具卡与 diff 去边框、机器分区 → 工作区 → 会话三级侧栏、空会话输入框居中（§7.1、§7.1.1、§7.2、§7.5、§7.7、§7.8、§7.9） | 已完成 |
| M59 侧边栏工作区入口 | 顶部「新建工作区」（对话框：选目录/手输 → 校验创建 → 切过去 → 新会话）；历史工作区的「新建会话」改为组标题右侧 + 按钮（tooltip）；空 workspace 补组并滚入视野 | 已完成 |
| M58 落实「不侵入 Pi」红线 | 按 §0 移除写 Pi 配置文件的功能：`settings.json` 镜像 / `models.json` Provider / Skills 开关 / MCP 写盘 / `/import`；保留运行时四开关（Pi 落盘）与允许的 CLI；新增红线守卫测试 | 已完成（settings/models、skills、mcp、/import 已移除；红线守卫测试入档） |
| M57 用 RPC 复刻 TUI 命令 | 逐条实现可用 RPC 完成的内置命令（§7.13）：`/copy`、`/session`、`/compact [instructions]`、取消重试、模型/思考循环、`/export`、`/import`、`/fork`、`/clone`、`/tree`（只读）、`/reload`、`!command`；每条带单测 + 真进程冒烟 + 界面验证 + 子代理评审 | 已完成（11 条；不可用 RPC 复刻的 `/trust`、`/scoped-models`、`/login`、`/share`、`/bug`、`/changelog` 已记录理由） |
| M64 macOS dmg 安装包 | Forge 增加 `@electron-forge/maker-dmg`：卷名 / 卷图标 / `ULFO` 格式，`npm run make` 同时产出 zip 与 dmg，另给 `npm run make:dmg`（§11.1） | 已完成（未签名，未公证） |
| M65 起始页改版（B2） | 欢迎页改为「继续上次会话 + 最近工作区（本机与已导入远程主机混排，2×2 取前 4）+ 新建工作区」；机器徽标与远程完整 POSIX 路径；顶栏保留设置入口；新建工作区对话框支持选择目标主机（§7.10、§7.10.1） | 已完成 |
| M66 SSH 完善 | 设置页远程主机管理（搜索/状态/重试）、远程会话终端（`ssh -t`）、远程 `@` 合并单次 ssh、远程会话列表合并进程、机器分区折叠过渡与失败就地重试（§4.2、§7.6、§7.7、§7.8） | 已完成（真实终端窗口见 TODO P0 人工项） |
| M68 设置 › SSH + 自定义主机 | 独立 SSH 设置页；自定义 SSH 主机（名称/主机地址/端口/用户/密码/私钥证书）新增/编辑/删除；密码 safeStorage 加密存 userData/ssh-credentials.json；所有 ssh 调用统一走 ssh-targets（端口/用户/-i/askpass/accept-new）；`npm run dev` 别名（§4.2、§7.6） | 已完成（真实主机密码/证书连接见 TODO P0 人工项） |
| M67 图标改版 v6 | 原图标 π 缩在左下角看不清：改为粗缆线自己走成占满画面的 π（圆角拐角 + 末端小钩），左下插头格放大到 296 并在格内放加粗 π 呼应（§17.2、§17.4） | 已完成 |
| M73 GitHub Actions 发行打包 | `.github/workflows/release-package.yml`：`release/*` 分支触发，三平台打包（macOS dmg+zip / Windows Squirrel Setup+zip+MSIX / Linux deb+rpm+zip），Windows 额外产出 MSIX（MakeAppx + signtool，自签或 secrets 正式证书）；本地 `npm run make` 验证 mac 产物与 `package-msix --stage-only` 清单 | 已完成（2026-12-18 release/0.2.0 首次三平台 + MSIX 全量构建通过） |
| M78 0.2.1 发布 | 版本号 0.2.0 → 0.2.1（patch），新增 `docs/release-0.2.1.md`；合并 M76/M77 到 `master`（`ab46db6`），打 tag `v0.2.1`，推送 `release/0.2.1` 触发 GitHub Actions Run 50138919493 全绿；GitHub Release `v0.2.1` 自动上线（11 个资产） | 已完成 |
| M79 退出清理残留子进程 | 单次 Cmd+Q 后仍有 `ssh` 探测 / `pi` CLI / `pi --version` 或 Pi 启动竞态产生的子进程存活（PPID=1），触发 macOS 26/27「应用仍在后台运行」提示：新增统一子进程登记表（SIGTERM→SIGKILL、整组 kill、退出清理等待）、`RuntimeManager.disposed`、`PiService.startGeneration`、before-quit 清理状态机（§16.4 独立评审修复 7 条） | 已完成 |
| M80 生成中 `!command` + 英文斜杠命令 | 回合运行中可直接执行 `!command`（绕过 steer/follow-up 走 RPC `bash`，不打断当前生成；占位/提示同步切换）；`/` 面板应用动作标签统一为英文斜杠命令名（`/compact` `/copy` `/export` `/fork` `/clone` `/tree` `/reload` `/trust` `/session` `/new` `/name`），说明保留本地化（§7.1、§7.13） | 已完成 |
| M81 `!command` 完成卡片进入消息流 | 修复 `!command` 完成后临时 `BashCard` 一直钉在输入框上方、新消息只能插在其前面且界面闪烁：正常结束后追加为 `bashExecution` 消息条目（与历史重载同构），按时间顺序留在消息流；空态 / 非空不再因残留卡片切换渲染树（§7.1、§7.13） | 已完成 |
| M82 顶行显示当前 Git 分支 | 主区顶行中间新增只读 Git 分支胶囊（分支图标 + 分支名；游离 HEAD 用 commit 图标 + 7 位短 commit），无仓库时隐藏；主进程只读解析 `.git/HEAD`（向上找根、worktree `.git` 指针、bare、detached），远程经 `runSsh` 只读 `git symbolic-ref` / `rev-parse`；切 workspace / 窗口聚焦 / 生成结束刷新（§7.5、§7.10、§10） | 已完成 |
| M83 UI 优化：分支位置 / 侧边栏品牌 / 当前目录收起 | Git 分支胶囊从主区顶行移到**输入框右上方**（与工作指示同一行、右缘对齐 Composer；空态随输入框居中）；BrandBar 图标 28→32、名称 18→20 并在侧栏剩余宽度横向居中；当前 workspace 分组支持点击收起（默认展开，本次运行内记忆），其它分组仍默认折叠；同步 AGENTS、README、TODO（§7.1、§7.2、§7.5、§7.7） | 已完成 |
| M84 折叠目录 hover 遮挡指示条 | 当前 workspace 目录收起后，鼠标悬停的 `hover:bg-accent` 背景块盖住左侧 3px 当前竖条：Tooltip 包裹层 `relative` 在 ::before 之后绘制；给竖条加 `before:z-10 before:pointer-events-none`（§7.7） | 已完成 |
| M85 0.2.2 版本号与本地 dmg | `package.json` / `package-lock.json` 版本 0.2.1 → 0.2.2（patch），新增 `docs/release-0.2.2.md`（后续 M111 因增量含新功能改为 0.3.0，文档重命名为 `docs/release-0.3.0.md`）；`npm run make:dmg` 产出 `out/make/dmg/arm64/Pi Cable-0.2.2-arm64.dmg`（119M，sha256 `35f6eef1…`，hdiutil VALID，Info.plist 0.2.2）；仅本地测试包，未触发三平台 GitHub Release | 已完成 |
| M86 设置 › 关于页 | 设置页新增「关于」分类（Info 图标，排最后）：品牌块（图标 / 名称 / 版本 / MIT）、版本信息（应用 / Electron / Chromium / Node.js / 平台架构 / Pi 版本，全部由主进程 `app:info` 与 `health()` 提供）、项目主页地址与复制诊断信息；不打开外部链接、不写配置；`window.piApi.appInfo()` 新增（§7.6、§10） | 已完成 |
| M87 补全面板方向键滚动 | 斜杠 / `@` 补全面板按方向键移动高亮时，高亮项进入不可见区域后滚动条不跟随（列表容器未随 index 调整 scrollTop）；改为 `useLayoutEffect` 按高亮项与容器矩形调整列表 `scrollTop`，只滚列表自身；补纯函数单测 | 已完成 |
| M88 Cmd/Ctrl+Enter 按引导/跟进发送 | 输入框选择引导/跟进时，Cmd/Ctrl+Enter 两种发送键配置下都按当前选择路由到 steer / follow_up（空闲时普通发送）；面板打开时不抢组合键、Shift+Enter 仍换行、Alt 组合不发送；提示文案同步 | 已完成 |
| M90 agent 切分支后即时刷新 | agent 的 `bash` 工具执行 `git switch/checkout` 后，Git 分支胶囊在 `tool_execution_end` 即时刷新（本地每次 bash；远程 git/gh 命令过滤）；主进程 force 绕过旧 in-flight 且旧结果不写缓存；`!command` 远程过滤、streaming 仅结束时兜底 | 已完成 |
| M89 内嵌终端 | xterm.js + node-pty 在主区底部内嵌终端面板（本机 shell / 远程 ssh），经白名单 IPC 与主进程 PTY 交互；主题/尺寸/流控/回收完整；独立评审 11 项全部修复；M101 拆分合入 develop | 已完成（已合入 develop；待人工验收） |
| M91 内嵌终端入口与发送提示 | 顶行 `⌨` 恢复系统终端；内嵌终端改由输入框下方页脚独立「终端」按钮开关；发送提示按空闲 / 生成中模式 / 系统显示（macOS Cmd，其它 Ctrl），生成中 Enter 当前语义、Cmd/Ctrl+Enter 相反语义；终端打开时为输入区预留空间，抽屉打开时终端暂时隐藏；M89 旧记录同步校正 | 已完成 |
| M92 Alt+Up 召回排队消息 | 对齐 TUI `app.message.dequeue`：Alt+Up 调用 `clear_queue`，将 steering + followUp 按空行分隔恢复到当前草稿之前并置光标末尾；无排队/恢复轻提示；补全面板与历史 ↑ 前优先；清空队列按钮、Esc / 停止共用 TUI 规则；失败不误报空队列 | 已完成 |
| M93 用户消息快速导航 | 参考 ChatGPT / DeepSeek harness：对话区右侧悬浮导航胶囊（≥2 条 user 消息显示固定宽 `当前/总数`，上一条/下一条 + 目录 DropdownMenu）；点击立即跳转到对应 user 消息，滚动/长回答中段/贴底/切会话激活项正确；880×600 不遮气泡与滚动条 | 已完成 |
| M94 用户消息导航形态 | 少量提问（2–6 条）用纵向指示块（当前项拉长、逐条可点 + Tooltip 预览，无胶囊容器）；≥7 条才用胶囊（上一条/`当前/总数` 目录/下一条）；矮对话区内部滚动防裁切 | 已完成 |
| M95 用户导航动态形态 | 阈值不再固定 6 条：按当前对话区高度计算指示块容量（600px 约 22 条；880×600 约 14 条），放不下才切胶囊；胶囊保持纵向但宽度收窄（`min-w-11` 约 44px，计数变长自然增宽），右侧预留随胶囊宽度动态加宽 | 已完成 |
| M96 胶囊数字上下排列 | 胶囊宽度由约 44px 收窄到约 32px（`min-w-8`），当前第几个与总数上下排列、中间 1px 细分隔线；右侧预留最小 52px，4 位以上按位数加宽 | 已完成 |
| M97 回到底部层级修复 | 「回到底部」按钮 `z-30` 高于吸顶过程折叠标题 `z-20`；矮对话区重叠时按钮不被遮挡且可点击 | 已完成 |
| M98 顶栏 hover 背景统一 | 图标动作（侧栏 / 文件夹 / 终端 / System Prompt / 设置 / 主题 / 语言）统一 40×44 命中区 + 28×28 `rounded-md` hover/焦点视觉面（与语言按钮一致）；返回按钮高 28px；窗口按钮保持 44×44 | 已完成 |
| M99 压缩后完整历史 | 会话重开 / 切回不再用 `get_messages`（模型当前上下文），改由 `get_entries` 按 `leafId→parentId` 重建活动分支：保留压缩前原文、`compaction` 原位转摘要卡、多次压缩保留多张卡；图片缓存延迟拼 data URL / 超大不缓存（M100 审计移除活动运行时清空调用）；`get_entries` 仅缺 `entries` / 明确不支持时降级 | 已完成 |
| M100 分支审计修复 | 审计整个 `feat/embedded-terminal` 未合并代码（终端后端/UI、Composer/发送、历史/导航），逐项修复并逐项独立复审通过：进程树 PID 复用、PTY ack 超时/定时器、1MiB 字节与分片、stat 诊断、stop 等待 abort + 轮次守卫、焦点安全恢复、终端目标保持、历史异常诊断、导航边界等 | 已完成 |
| M101 取消实验限制并拆分合入 develop | 显式取消实验分支不得合入限制并更新文档；将原 12 个提交按功能拆成 7 个特性分支（终端/队列/导航/回底层级/顶栏/历史/审计修复）依次从 `develop` 切出、逐分支过 lint/test/package 门禁并 `--no-ff` 合入 develop；修正 M99/M100 记录 | 已完成 |
| M102 @ 补全强制刷新 | 打开 `@` 面板时 force 绕过 5s 缓存/旧在途扫描（本地+远程），新增文件立即可见；请求序号防旧结果覆盖；补单测 | 已完成 |
| M103 Windows OpenSSH 服务器 | 连接测试/probe 回退 PowerShell；会话列表/workspace/文件/@/导出/Git/终端/Pi RPC 的 Windows 分支；GBK 错误解码；Windows 路径分组兼容 | 已完成 |
| M104 远程工作区串入本机列表 | 活动运行时在远程主机时，不再把远端 workspace / sessionFile 传给本机分组，避免本机分区补出远端 workspace 空组或错高亮 | 已完成 |
| M105 Windows 本地运行 | `windows-spawn.ts`（`pi.cmd` 解析 + 批处理 cmd.exe 转义）；修复 PATH 拼接、终端探测/打开的 Windows 路径与执行别名（wt.exe）；补充 `.gitattributes` LF 归位与 package-lock；Windows 下单测全绿 | 已完成（dev + 打包产物 CDP/隔离会话实测；Linux 打包与 Windows askpass 见 TODO P0） |
| M106 侧边栏活动会话定位 | 固定「活动会话」快捷面板（跨机器列运行中/当前会话，点击直接 activate）；机器与工作区标题运行中徽标（折叠可见）；活动机器切换自动展开；纯函数 sidebar-activity + 6 例单测 | 已被 M107 取代（删除侧栏活动面板，保留运行中徽标与活动机器自动展开） |
| M107 会话 tab 栏与侧栏定位联动 | 消息区上方会话 tab 栏（打开会话元数据；≥2 tab 显示；不转发后台事件）；激活 tab 自动展开机器/工作区并滚动侧栏活动会话；关闭确认/相邻切换；删侧栏活动面板；纯函数与 CDP 双通道验收 | 已完成（dev + 打包产物 CDP 实测；真实多远程主机视觉见 TODO P0） |
| M108 切换 tab 性能优化 | 打开 tab 绑定的运行时常驻保活（`runtime:set-pinned`），切 tab 不重启 pi 进程；会话快照缓存（LRU 6）layout 阶段先上屏，干净缓存 + messageCount/sessionFile 未变时跳过 `getMessages`；修复大会话切 tab 卡顿（实测 1035 条消息：live 切换 ~617ms→~116ms / 小会话 ~43ms；detached 原 ~2.1s） | 已完成（lint/test/package、dev CDP 实测；多机真实远程见 TODO P0） |
| M109 扩展 UI 抽屉改版 | 抽屉卡片/头部/底部与 Composer 统一视觉；长题干预设折叠 4 行 + 展开/收起；选项/输入交互区固定在题干滚动区外（常规不滚动，超上限或极矮窗口被压缩时兜底内部滚动，底栏固定）；选项无边框圆角行 + 单选/多选标记 + 高亮 Check；输入题包边框容器；头部队列提示；widget compact + 空会话贴底；补纯函数与单测 | 已完成 |
| M110 流式中扩展命令路由 | 生成中扩展 `/命令` 不再误走 steer/follow-up（Pi 拒绝排队）；按扩展命令列表路由到 `prompt` 立即执行 + 异常回退；补纯函数单测与提示文案 | 已完成 |
| M111 发布 0.3.0 | 0.2.1 之后的增量含新功能（内嵌终端 / 会话 tab 栏 / 用户消息导航 / Windows 支持等），版本号由预置的 0.2.2 改为 0.3.0；重写 `docs/release-0.3.0.md`（补齐 M85–M110 变更与验证口径）；合并 `develop` → `master`（`4272df7`），打 tag `v0.3.0`，推送 `release/0.3.0` 触发 GitHub Actions Run 52997530408（validate + macOS / Windows+MSIX / Linux + publish-release 全 success），GitHub Release `v0.3.0` 自动上线（11 个资产） | 已完成 |
| M112 @ 补全打开期间刷新 | `@` 面板打开立即 force 重扫；保持打开时查询变化 250ms 防抖重扫 + 每 2s 轮询重扫（显式触发覆盖旧在途、轮询在途跳过、旧结果序号守卫）；补文档 | 已完成 |
| M113 Markdown 自动链接修复 | remark-gfm 自动链接吞掉 URL 后的中文标点与 `**`/`*` 闭合符；新增解析前扫描 `normalizeGfmAutolinks`（http→`<url>`、www→显式链接、强调闭合还原、跳过代码/链接等）+ 8 例单测 | 已完成 |
| M77 过程展开保持 scrollTop | 切换过程分组展开态时冻结自动贴底（`freezeFollowRef`），展开后不再被 ResizeObserver 拉到最底部；双层 rAF 等布局/虚拟列表测量稳定后按真实距离恢复 `following`；`entries` 跟随 effect 同样受冻结保护 | 已完成（dev CDP 实测：展开保持 scrollTop/标题位置，稳定后正确显示「回到底部」；lint/test 通过） |
| M76 过程折叠区吸顶与收起回位 | `CollapsedSection` 展开后标题条 `sticky top-0` 吸在聊天区顶部，带箭头与「收起」；虚拟列表行改用 `top` 而非 `transform` 以免破坏 sticky；收起后用 `revealCollapsedHeaderScrollTop` 把标题拉回视口顶部；新增 `lib/chat-scroll.ts` 单测 | 已完成（dev + 打包版实测 sticky/滚动回位） |
| M75 GitHub Release 自动发布 | `.github/workflows/release-package.yml` 新增 `publish-release` job：下载三平台 artifacts 后用 `gh release create/upload` 自动发布/更新 GitHub Releases 页面，notes 取 `docs/release-<version>.md`，`contents: write` 权限，仅 `release/*` 分支触发；2026-12-18 Run 50126382413 四 job 全 success，上线 https://github.com/wrtx-dev/pi-cable/releases/tag/v0.2.0（11 个资产） | 已完成 |
| M74 0.2.0 发布 | `package.json` 0.2.0 + 发布说明；合并 `develop` → `master`（`65a8b9c`），标签 `v0.2.0`；`release/*` 统一触发：`release/0.2.0` 打包通过（run 50119156647，macOS/Windows/MSIX/Linux 全绿）；修复 npm 10 lock、RPM 4.18 spec 工作目录、Linux CI 错误注解 | 已完成（首次产物在 Actions artifacts；随后由 M75 发布到 GitHub Release；未做 Apple 公证 / Windows 正式签名 / Store 上架） |
| M72 子代理复审修复 | 子代理只读复审发现 13 项（3 High / 6 Medium / 4 Low）：抽屉按键冒泡与 IME、single-choice 点击提交、runtime moveTo 远端路径、reuse 竞态、SessionIndex dirty/fullRescan/cwd/空名校验、formatCost locale 缓存、SSH_SESSIONS in-flight、coalescer 无 id 合并、SSH 删除凭据回滚；逐项单独修复 + 独立子代理复核全部通过（§7.5、§7.9、§7.11、§9.1） | 已完成（67 文件 / 511 例全绿） |
| M71 P3 可处理项 | 扩展抽屉 `listbox` / `option` + `aria-activedescendant` 与焦点管理；费用按界面语言 `Intl.NumberFormat`（USD）；全局 reduced-motion / high-contrast / forced-colors 规则；自绘窗口按钮焦点环、方向键/Home/End 遍历与高对比边界；英文措辞自动审校与小修（§7.2.1、§7.5、§7.11、§18.3） | 已完成（英文母语者终审与新增语言留 TODO P3） |
| M70 P2 性能与技术债清理 | `SessionIndex` 并发合并 + watcher 增量刷新 + 目录 mtime 缓存；渲染层设置/对话框按需分包（主 chunk 484→402KB）；远程文件列表 LRU/失效/-xdev；远程会话大文件 head/tail 窗口；自定义主机轮询错峰 + 批量并发 4 + 探测失败退避 + 会话请求合并 | 已完成 | `!command` 实时输出；空态输入框 220ms 停靠过渡；移除无 UI 的配置重置通道；`RuntimeManager.ensure` 复用并发竞态；严格未用检查 + 零依赖格式门禁；补 5 个模块单测；自定义 SSH 密钥口令 / ProxyJump / 主机键策略 / 测试连接；用户消息可选中复制；README/AGENTS 漂移校正；`pi -p` 独立评审修复 3 项（§4.2、§7.1.1、§7.6、§7.9、§7.13、§11） | 已完成（真实主机高级字段见 TODO P0） |

## 2. 验收记录

### M1 对话内核

| 需求 | 验证方式 | 结果 |
|---|---|---|
| 流式对话与 Markdown 渲染 | 真实对话一次 bash 任务，观察正文/思考块/工具卡交错渲染 | 通过 |
| 思考过程可折叠 | 同上，思考块默认折叠、点击展开、字数角标正确 | 通过 |
| 工具调用透明（参数/输出/耗时） | 触发 `bash`、`read`、`write`、`edit` 四类工具，展开核对 | 通过 |
| `edit` 差异视图 | 让 agent 修改 `/tmp/pi-gui-demo.txt`，核对 `@@` 块头、行号、红删绿增、`+1 -1` | 通过 |
| `write` 展示写入内容 | 让 agent 创建文件，核对「写入内容 N 行」与输出 | 通过 |
| 会话扫描与列表 | 读取本机 46 个会话，`listSessions` 耗时 3ms（含缓存） | 通过 |
| 会话名解析（`session_info` 在文件尾） | 重命名后回读，名称正确显示 | 通过（首版只读头部导致漏读，已改流式全量扫描） |
| 会话切换与消息回填 | 侧边栏点击其他项目会话，418 条消息正常回填 | 通过 |
| 用户消息不重复 | 修复后重跑同一轮对话，用户气泡只出现一次 | 通过 |

### M2 窗口与配置

| 需求 | 验证方式 | 结果 |
|---|---|---|
| 无边框窗口 + 自绘标题栏 | dev 与产物两通道截图核对：无系统标题栏、`─ □ ✕` 自绘 | 通过 |
| 标题栏拖拽与双击最大化 | 人工拖动窗口、双击空白处观察最大化/还原 | 通过 |
| 移除默认菜单栏 | 三平台均调用 `Menu.setApplicationMenu(null)`；Linux 窗口无应用菜单 | 通过 |
| 最小尺寸 880×600 | 窗口无法被拖到更小尺寸 | 通过 |
| 设置页整页覆盖 | 点击齿轮进入、`←返回`/`Esc` 退出，对话区状态保留 | 通过 |
| 外观设置即时生效 | 切换主题、增减字号，界面立即变化 | 通过 |
| 后端设置 + 保存并重启 | 改工作目录→保存→重启；同 workspace 下对话保留 | 通过 |
| 工作目录不存在时的报错 | 填入非法路径→重启，提示「工作目录不存在」而非「找不到 pi」 | 通过（首版误报为找不到 pi，已修） |
| 配置原子写入与校验 | 检查 `~/.config/pi-agent-gui/config.json` 结构与字段钳制 | 通过 |
| 环境变量覆盖在 UI 只读 | `PI_GUI_PI_PATH` / `PI_GUI_SESSION_DIR` 存在时字段禁用并注明来源 | 通过（代码路径，未在真实环境变量下复测） |

### M3 快捷与状态

| 需求 | 验证方式 | 结果 |
|---|---|---|
| workspace chip 菜单 | 打开菜单，核对完整路径 + 三个动作项 | 通过 |
| 打开终端（探测链） | 核对 `$TERMINAL=ghostty` 被识别、`x-terminal-emulator` 经 realpath 解析 | 通过（仅校验命令构造，未实际弹出终端窗口） |
| 打开文件夹 | 调用 `shell.openPath`，返回空字符串即成功 | 未验证（会弹出用户文件管理器，未执行） |
| System Prompt 查看 | 对话后打开 `{}`，8 段 34,072 字符，工具清单 9 项，标签为中文 | 通过 |
| 附加系统指令生效 | 写入 marker → 重启 → 读回 `addendum` 段包含 marker | 通过 |
| 附加系统指令不影响工具 | 同上，`tools`/`rules` 段仍在，工具数 9 | 通过 |
| 上下文占用与 token 统计 | 真实对话后核对 `17.3k / 1.0M 2%` 与明细浮层 | 通过 |
| tok/s 吞吐 | 对话结束后显示 `~28 tok/s`（末轮均值，带估算标记） | 通过 |
| workspace 路径显示 | 状态栏显示 `~/projects/pi-agent-gui`，窄窗口压缩父目录保留项目名 | 通过 |
| 状态栏主题快捷切换 | 点击深色→配置 `theme=dark` 且 `<html class="dark">`；再还原 system | 通过 |

### M4 品牌与资产

| 需求 | 验证方式 | 结果 |
|---|---|---|
| 产品名与界面一致性 | 窗口标题、`document.title`、标题栏均显示 `Pi Cable` | 通过 |
| userData 目录随产品名变化 | 启动后出现 `~/.config/Pi Cable`（由 `productName` 决定） | 通过 |
| 图标 SVG 渲染正确 | Electron 栅格化后目视：深底圆角方块、3×3 网格、左下插头（外壳 + 套环 + π 插脚）、带轻 S 与末端小钩的几字形缆线 | 通过 |
| 多尺寸清晰度 | 生成 16/24/32/48/64/128/256/512 并拼图比对；32px 可辨识「插头方块 + 几字折线」，16px 退化为方块 + 折线 | 通过 |
| .ico 容器有效 | Pillow 读取确认含 7 个尺寸（16–256） | 通过 |
| 图标生成可复现 | `npm run icons` 一条命令产出全部位图与 .ico | 通过 |
| 待办文档 | `TODO.md` 按 P0–P4 排列，与 `PROGRESS.md` 的「未验证」项对应 | 通过 |

### M5 新建会话与工作区（§7.10）

| 需求 | 验证方式 | 结果 |
|---|---|---|
| 从 `$HOME`/`/` 启动不自动开会话 | 以 `cwd=/` 启动，`health().workspace` 为 `{path:null,source:"none"}`，界面显示选择项目引导页 | 通过 |
| 引导页展示最近项目 | 注入空 `lastWorkspace` 后启动，引导页列出 5 个历史项目（含完整路径与相对时间） | 通过 |
| 在历史项目新建会话 | 点引导页「pi-agent-gui」→ 新会话文件落在 `--home-monkey-projects-pi-agent-gui--` 桶，chip 与状态栏同步 | 通过 |
| 从侧边栏切到其他项目新建 | 菜单 →「在其他项目新建」→ percho：新会话落在 `--home-monkey-projects-percho--`，`lastWorkspace` 更新为 percho | 通过 |
| 切换后旧会话仍可切回 | 从 percho 切回 pi-agent-gui 的历史会话，3 条消息完整回填 | 通过 |
| 新建目录可作 workspace | `workspaceApi.resolve('/tmp/pi-cable-ws-test')` 返回 `ok` 并 `mkdir -p`；在该目录建会话成功 | 通过 |
| 相对路径被拒绝 | `resolve('../relative/path')` → 「请填写绝对路径（以 / 开头）」 | 通过 |
| 不可写目录被拒绝 | `resolve('/etc/pi-cable-no-perm')` → 「无法创建目录：EACCES」 | 通过 |
| 切换会话同步 workspace | 切到 percho 的会话后 `health().workspace` 与 `lastWorkspace` 同为 percho | 通过 |
| `config.cwd` 不被临时切换污染 | 切换后 `config.backend.cwd` 仍为空 | 通过 |
| 渲染层无法写 `lastWorkspace` | `config:set` 中该字段被显式剥离（代码路径），未做端到端复测 | 未验证 |
| 目录选择对话框（`dialog.showOpenDialog`） | 需要人工点击原生对话框，自动化无法驱动 | 未验证 |

### M6 多语言（§18）

| 需求 | 验证方式 | 结果 |
|---|---|---|
| 语言设置项立即可用 | 设置 › 外观 › 语言切到简体中文，`nav` 文案立即变化，无需重启 | 通过 |
| `system` 解析 | 配置置为 `system` 后 `ConfigSnapshot.language` 为 `zh-CN`（系统 locale 为 zh） | 通过 |
| 英文界面完整 | `language=en-US` 后截图核对：标题栏、侧边栏、空态、输入区提示、状态栏全部英文 | 通过 |
| 主进程文案同步 | 切成英文后 `workspaceApi.resolve('../x')` 返回英文；切回中文返回中文 | 通过 |
| `<html lang>` 同步 | 切换后 `document.documentElement.lang` 随之变化 | 通过 |
| 字典完整性 | `enUS` 声明为 `Record<MessageKey, string>`，漏翻即编译失败；typecheck 零错误 | 通过 |
| 插值不拆句 | 提示语 `{key} to send · Shift+Enter for newline` 整句翻译，非分段拼接 | 通过 |
| 英文长文本布局 | 设置页与状态栏在英文下无溢出（截图核对 763px 宽度） | 通过 |

### M7 Pi 设置与 Provider（§19）

> **历史记录（2026-12-02）**：本节的「写 settings.json / models.json」验收项已随 §0 红线移除
> （M58），保留原文只为回溯当时的实现与验证；代码现状见 §19 与 `src/main/redline.test.ts`。

全部写入测试在独立 agent 目录（`PI_GUI_AGENT_DIR=/tmp/pi-agent-sandbox`）进行，
未触碰真实 `~/.pi/agent`。

| 需求 | 验证方式 | 结果 |
|---|---|---|
| 第一层立即生效 | `updateRuntime({steeringMode:"all"})` 后 `getRuntime` 返回 `all`；改回后恢复 | 通过 |
| 自动压缩开关 | `autoCompaction` false/true 往返，`get_state.autoCompactionEnabled` 同步 | 通过 |
| 自动重试开关 | 同上往返；因 `get_state` 不回报该字段，改用主进程本地镜像 | 通过（修正了「读回永远为开」的缺陷） |
| 工具集写入 | 写 `defaultTools: ["read","edit","write"]`，文件中排序后正确落盘 | 通过 |
| 未知字段保留 | 写入后 `packages` / `lastChangelogVersion` / `extensionChangelogVersions` / `modelThinkingLevels` 逐字保留 | 通过 |
| 文件权限 | `settings.json` / `models.json` 及 `.bak` 均为 `600` | 通过 |
| 写前备份 | 首次写入生成 `.bak`，内容为写入前原文件 | 通过 |
| 损坏文件拒绝写入 | 把 settings.json 改成非法 JSON：`get()` 报 corrupt，`update()` 抛「已拒绝写入」，文件内容不变 | 通过 |
| Provider 新增 | 写 `ollama`（baseUrl + 模型 id），重启后 `get_available_models` 出现 `qwen2.5-coder:7b` | 通过 |
| 明文密钥不回显 | 写入 `sk-plaintext-…` 后 `getProviders()` 返回 `apiKey: null`、`hasSecret: true` | 通过 |
| 间接密钥可回显 | `$OLLAMA_KEY` 原样回显；未定义环境变量时 Pi 不加载该 provider 的模型（符合预期） | 通过 |
| agent 目录一致性 | 设置 `PI_GUI_AGENT_DIR` 后 Pi 子进程也收到 `--agent-dir`，真实 `~/.pi/agent/settings.json` 不再被改动 | **已作废（2026-12-02 更正）**：Pi 1.7.0 不支持 `--agent-dir`，该断言不成立；`PI_GUI_AGENT_DIR` 只影响本应用的读写，见 `AGENTS.md` §19.1 |
| Provider 输入校验 | 非法名称 / 非 http(s) baseUrl / 空模型列表分别返回中文错误 | 通过 |

### M8 Skills 与 MCP（§20）

> **历史记录（2026-12-02）**：技能开关与 MCP 增删改（写 `settings.json` / `mcp.json`）已随 §0
> 移除（M58）；本节保留的验收项中只有「只读清单 / 探测 / 登录登出」仍然有效。

| 需求 | 验证方式 | 结果 |
|---|---|---|
| 技能列表 | 扫描到 8 个技能，含 name / description / path / scope / origin | 通过 |
| 总开关 | 关闭 `enableSkillCommands` 后沙箱 settings.json 出现 `"enableSkillCommands": false` | 通过 |
| 逐个禁用 | 禁用某技能后 `skills` 出现 `-<绝对路径>`，视图 `enabled: false` | 通过 |
| 空态 | MCP 页在 mcp.json 不存在时显示空态、无报错 | 通过 |
| 新增 server | 写入 stdio server 后 mcp.json 结构正确（command/args/env/description） | 通过 |
| 修改 enabled / exposure | 原地更新同一条目，其它字段保留 | 通过 |
| 明文密钥不回显 | 明文 `Authorization` header：`headerKeys` 有键名、`headerShown` 为空、`hasSecret: true` | 通过 |
| 间接值回显 | `DEMO_KEY=${DEMO_TOKEN}` 原样回显且 `hasSecret: false` | 通过 |
| 连接探测 | 临时在真实 mcp.json 写入一个必失败的 server，探测返回 `state:"failed"` 与 error；删除文件后返回空列表 | 通过 |
| 登录错误路径 | 对不存在的 server 调 login，返回 Pi 的原文错误 | 通过 |
| 技能安装/卸载 | 会真实联网并改写 `packages`，未执行 | 未验证 |
| OAuth 完整登录 | 需要真实 OAuth server 与浏览器交互，未执行 | 未验证 |
| 子命令 agent-dir 隔离 | 实测 `pi <sub> --agent-dir` 全部报未知选项，已从 CLI 封装中移除 | 通过（发现并修正） |

### 文档与截图

| 需求 | 验证方式 | 结果 |
|---|---|---|
| README 截图不泄露真实信息 | 演示环境隔离在 `/tmp/pi-cable-demo`（自造 sessionDir + 虚构会话 + 会话内容由脚本生成），逐项核对：无用户名、无真实项目路径、模型名替换为 `demo-coder-1` | 通过 |
| 截图内容真实性 | 走真实渲染路径（switch_session 载入会话，diff 由 DiffView 解析 fixture 的 unified patch），仅数据为虚构 | 通过 |
| 会话目录传给 Pi | `PI_GUI_SESSION_DIR` 指向演示目录后，新会话落盘在该目录（此前只会被列表扫描读到，Pi 仍写默认目录） | 通过 |

### M9 待办收尾

| 需求 | 验证方式 | 结果 |
|---|---|---|
| 错误边界可用性 | 临时在 `ChatView` 注入 `throw new Error()`：显示「界面渲染出错」+ 组件栈 + 重载/重试按钮，非白屏；验证后立即还原 | 通过 |
| 打开文件夹 | `systemApi.openFolder()` 触发 `nautilus --new-window <workspace>`；测后关闭该窗口 | 通过 |
| 环境变量覆盖只读 | `PI_GUI_PI_PATH=$(which pi)` 启动：`overrides` 含 `backend.piPath`，该输入框 `disabled=true`，并显示「已被环境变量覆盖」提示 | 通过 |
| 压缩阈值 / 模型范围 / 成本提示 UI | 写入 `compaction.reserveTokens/keepRecentTokens`、`enabledModels`、`notices.*` 后核对 settings.json，`packages` 等字段保留 | 通过 |
| Provider 未知字段提示 | 条目返回 `unknownKeys`，列表与编辑表单提示「未在此编辑的字段会原样保留」 | 通过 |
| Provider endpoint 联网探测 | `probeProvider('https://registry.npmjs.org/')` → `reachable:true, status:200`；不可达地址返回失败详情；只在点击时执行 | 通过 |
| 运行时开关持久化说明 | 运行时组下方增加说明「这些开关由 Pi 自己写进 settings.json」，与 §19.2 实测一致 | 通过 |
| renderer 分包 | 构建产物：`index` 1.43MB → 609KB，`markdown` 753KB（懒加载），`react` 202KB | 通过 |
| 会话条目 ⋯ 菜单 | 条目出现「重命名 / 复制所在路径」；重命名仅对当前会话可用（其余禁用） | 通过 |
| 设置页「检测」用草稿值 | `probePi('/nonexistent/pi')` 返回本地化错误、`probePi('')` 返回版本；不再要求先保存 | 通过 |
| 英文长文本回归 | 切换 en-US 逐页检查：8 个导航 hint 缩短后不再截断；工具页/Provider 页无溢出 | 通过 |
| 数字本地化 | `SystemPromptDialog` 的字符数改用当前语言 `toLocaleString(language)` | 通过 |

### M13 启动健壮性

| 需求 | 验证方式 | 结果 |
|---|---|---|
| `lastWorkspace` 失效时跳过 | 隔离 userData（`--user-data-dir`）写入 `/tmp/…/does-not-exist`，从项目目录启动：`health().workspace = { path: <项目>, source: "process" }`，状态栏就绪、主进程无 `pi:start` 报错 | 通过 |
| 无可用候选时进引导页 | 同上但从 `$HOME` 启动：`source: "none"`，界面显示「先选一个项目」，Pi 未启动（`get-state` 报 TransportGone） | 通过 |
| `config.cwd` 仍严格报错 | 把 `config.backend.cwd` 指向不存在目录：依旧提示「工作目录不存在：…（可在「设置 › 后端」修改）」且不启动 | 通过 |
| 真实配置恢复 | 被测试写脏的真实 `lastWorkspace` 改回项目目录后启动：状态栏 `~/project/pi-cable`、22 条会话正常 | 通过 |
| 类型检查与构建 | `npm run typecheck` 零错误；`npm run build` 三目标成功 | 通过 |

### M14 标题栏快捷动作

| 需求 | 验证方式 | 结果 |
|---|---|---|
| 三个动作不再藏在菜单里 | 标题栏目录名右侧直接出现 `>_` / 文件夹 / 复制三个图标；目录名为纯文本（不再有下拉箭头），右侧重复的文件夹按钮已移除 | 通过 |
| tooltip（悬停） | CDP `Input.dispatchMouseEvent` 真实移动鼠标：只显示当前按钮的提示，文案为「在终端中打开 / 在文件管理器中打开 / 复制路径」 | 通过 |
| tooltip（键盘） | 连按 Tab：焦点落到第 1、2 个图标按钮时对应提示出现（`focus-visible`），鼠标点击后不再残留（早先 `focus-within` 会让提示一直挂着） | 通过 |
| tooltip 定位与样式 | 截图核对：提示出现在图标下方、使用主题 token、`pointer-events-none` 不挡点击 | 通过 |
| 复制路径 | 先写哨兵值再点击：剪贴板变为 workspace 路径，图标变对勾、提示变「已复制路径」，1.5s 后复原 | 通过 |
| 中英文案 | 切 en-US：`Open in terminal` / `Open in file manager` / `Copy path` / `View system prompt` 等 | 通过 |
| 错误路径（打开终端失败） | 删除当前 workspace 目录后点终端图标：未启动任何终端，顶部横幅显示「目录不存在：/tmp/pc-ui/workspace2」 | 通过 |
| 动作指向生效 workspace | 配置 `lastWorkspace=/tmp/pc-ui/workspace2`、进程 cwd 为另一个目录：点文件夹后 Finder 停在 `/private/tmp/pc-ui/workspace2`；复制得到同一路径 | 通过（顺带修正 `currentWorkspace()` 用的是 `process.cwd()`） |
| workspace 展示与实际 cwd 一致 | 同场景下 chip、tooltip、空态路径、状态栏均为 `workspace2`（此前 `health.cwd` 返回进程 cwd，导致四处显示错目录） | 通过（顺带修正） |
| 图标审查 | 逐个核对 `title` / `aria-label`：本次为标题栏 6 个图标按钮与状态栏主题三态补上 tooltip；会话条目 `⋯`、Markdown 复制、Composer 发送/停止、上下文占用触发器原本已有提示或自带文案，保持不变 | 通过 |
| 类型检查与构建 | `npm run typecheck` 零错误；`npm run build` 三目标成功 | 通过 |

### 设置页：隐藏 Provider 面板

| 需求 | 验证方式 | 结果 |
|---|---|---|
| 导航不再出现 Provider | 产物与 dev 两通道打开设置页：左侧只有 7 项，文案与 `settings.nav.*` 一致，中英各看一遍 | 通过 |
| 面板不可达 | 面板渲染处同时受 `SHOW_PROVIDER_SETTINGS` 保护；`SettingsPane` 类型保留，改回 `true` 即可恢复 | 通过 |
| 其它面板不受影响 | 依次点工具 / 技能 / MCP / 模型：内容正常、无控制台异常 | 通过 |
| 主进程能力未移除 | Provider 相关 IPC 与 `models.json` 读写代码未改动（仅界面入口隐藏） | 通过 |

### M15 扩展 UI 子协议

| 需求 | 验证方式 | 结果 |
|---|---|---|
| `ask_user_question` 能弹出界面 | 隔离环境（临时 userData + 会话目录）用真实模型发一条必须调用该工具的请求：界面弹出「[选择] 选哪个？」+ 两个选项 | 通过 |
| 回答能回送到工具 | 选 A 后：`toolResult` 文本为 `User has answered your questions: "选哪个？"="A"`，助手据此回复「你选了 A。」 | 通过 |
| 取消语义 | 按 Esc 后连续取消剩余对话框：扩展收到 `undefined` / `false`，最终通知为 `{"ok":false}` | 通过 |
| select / input / confirm / editor 四类 | 临时测试扩展（通过 `PI_GUI_PI_PATH` 的 shim 注入 `-e`）依次触发：标题、选项、预填（`line1\nline2`）、按钮文案均正确；提交后通知回报 `{"choice":"Banana","text":"hello-ui","ok":true,"edited":"line1\nline2"}` | 通过 |
| notify | 上方结果以右上角提示出现，类型决定配色，5s 后自动消失（info） | 通过 |
| setStatus / setWidget / set_editor_text | 执行测试扩展的 `/ui-panel`：状态栏出现 `ext-status-ok`、输入框上方出现两行 WIDGET、输入框被预填为 `PREFILL from extension` | 通过 |
| 队列与来源标注 | 对话框副标题显示「来自扩展的请求」；排队时显示「还有 N 个请求排队」（代码路径，未构造并发用例） | 未验证 |
| 超时自动收起 | 带 `timeout` 的请求会在 `timeout+250ms` 后自动关闭并补发取消（代码路径，未构造真实超时用例） | 未验证 |
| 重载后补回弹窗 | `getPendingExtensionUi()` 在订阅后补一次（dev HMR 场景，未实测重载） | 未验证 |
| 非法载荷 | 缺 `id` / 未知 `method` / 空选项：主进程写 stderr 并丢弃，不影响会话 | 未验证（代码路径，未构造非法请求） |
| 类型检查与构建 | `npm run typecheck` 零错误；`npm run build` 三目标成功 | 通过 |

### 危险 bash 的批准 / 修改（M15 补充）

| 需求 | 验证方式 | 结果 |
|---|---|---|
| 批准对话框能弹出 | 临时扩展在 `tool_call` 里对含 `rm -rf` 的 bash 调 `ctx.ui.select`，界面弹出「危险命令：…」+ 允许/阻止/修改后执行 | 通过 |
| 放行 | 点「允许」：`/tmp/pc-approve/ws/target` 被删除，退出码 0，工具卡显示命令与输出 | 通过 |
| 阻止 | 点「阻止」：目录仍在，会话中 `toolResult.isError = true`、内容「被测试扩展阻止」；展开工具卡可见「失败」+ 原因 | 通过 |
| 修改后执行 | 点「修改后执行」→ 输入框改成 `rm -rf /tmp/pc-approve/ws/other` → 提交：`other` 被删、`target` 保留，证明执行的是新命令 | 通过 |
| 修改后的记录一致性 | 同一用例核对会话 JSONL：assistant toolCall 仍是原始命令，`toolResult.details = null`，没有事件携带新命令 | 未通过（Pi 语义限制，已记入「平台限制」） |

### M16 状态栏瘦身与输入框选择器

| 需求 | 验证方式 | 结果 |
|---|---|---|
| 上下文占用不再占宽 | 产物与 dev 两通道看状态栏：只剩 `ctx` + 32px 进度条 + 百分比（截图核对，宽度约 80px，此前带 `62k / 200k` 全数字） | 通过 |
| 完整数字仍可查 | 悬停上下文占用：title 为「上下文 {used} / {window}（{percent}）· 点击查看 token 与费用明细」；点开 popover 仍是完整分项 | 通过 |
| 缓存命中率常驻 | 新会话状态栏显示「缓存 —」（不是 0%），有数据后显示「缓存 56%」；不再有 < 1000px 隐藏规则 | 通过 |
| 模型选择移入输入框 | 输入框容器内顶部出现模型触发器（提供商徽标 + 模型名 + 下拉箭头），状态栏不再出现模型名 | 通过 |
| 提供商一眼可辨 | 触发器与下拉项均显示等宽小字徽标：`DEEPSEEK` / `OPENCODE-GO`；下拉项另显示上下文窗口与「支持思考」 | 通过 |
| 思考等级移入输入框 | 触发器显示图标 + 当前等级（中文「高」/ 英文 `High`）；只有 1 个等级时不渲染 | 通过 |
| 窄窗口不溢出 | CDP 设视口 880×600：输入框控件行 `scrollWidth <= clientWidth`，状态栏完整显示 连接态 / 路径 / 缓存 / ctx / 主题 | 通过 |
| 深色 / 英文 | 深色截图核对徽标与文字对比度；切 en-US：`Select model` 提示、`Cache —`、思考显示 `High` | 通过 |
| 类型检查与构建 | `npm run typecheck` 零错误；`npm run build` 三目标成功 | 通过 |

### M17 构建链迁移（Electron Forge）

| 需求 | 验证方式 | 结果 |
|---|---|---|
| 移除 electron-vite | `package.json` 无 `electron-vite` 依赖与脚本；`electron.vite.config.ts` 删除，换成 `forge.config.ts` + 三个 `vite.*.config.ts`；`npm ls electron-vite` 为空 | 通过 |
| dev 通道（`npm start`） | 窗口正常渲染，四个桥齐全；改 `globals.css` 出现 `[vite] hmr update`；改 preload 触发 `reload-renderers` | 通过 |
| preload 产物路径 | 插件默认输出 `index.cjs`，与主进程写死的 `preload.cjs` 不一致导致首屏报 `Cannot read properties of undefined`；改为钉住 `entryFileNames` 后 `.vite/build/preload.cjs` 存在、桥可用 | 通过（发现并修正） |
| 生产构建（`npm run package`） | 产出 `out/Pi Cable-darwin-arm64/Pi Cable.app`，启动后界面与 dev 一致（截图核对） | 通过 |
| 渲染层产物位置 | 覆盖 `root` 后插件默认 outDir 落到 `src/renderer/.vite`，打包缺 index.html 报 `ERR_FILE_NOT_FOUND`；显式指回 `.vite/renderer/main_window` 后 app 内路径存在 | 通过（发现并修正） |
| 打包资源 | Linux 图标用 `process.resourcesPath/icons/icon-256.png`（`extraResource` 复制），dev 仍取仓库 `resources/` | 通过 |
| 分发产物 | `npm run make` 生成 `out/make/zip/darwin/arm64/*.zip` | 通过 |
| 主进程热重启 | Forge 8 把 dev 构建放子进程，`hotRestart` 调 `requestAppRestart()` 无 handler：改 main 后 PID 不变（TTY 下同样不重启） | 未通过（上游限制，见「平台限制」与 §11） |
| 沙箱前置检查 | 脚本加平台判断：macOS 不再打印无关的 Linux 指引；Linux 行为不变（代码路径，未在 Linux 复测） | 通过 |
| 类型检查 | `npm run typecheck` 零错误 | 通过 |

### M17 迁移后回归冒烟（2026-11-30）

环境：临时 userData（`--user-data-dir`）+ 临时 workspace `/tmp/pc-reg/ws`；
dev 通道用 `npx electron-forge start -- --user-data-dir=…`，产物通道直接启动
`out/Pi Cable-darwin-arm64/Pi Cable.app`。测试后临时目录与 `--private-tmp-pc-reg-ws--`
会话桶均已删除。

| 面 | 用例 | 结果 |
|---|---|---|
| dev 启动 | 四个桥、首屏渲染、`health()` 返回正确 workspace、无控制台异常 | 通过 |
| 流式对话 | `isStreaming` 置位；Markdown + 代码块 + hljs 高亮 + 复制按钮 | 通过 |
| 工具调用 | bash `echo smoke-ok`：卡片出现、输出可见 | 通过 |
| 会话 | 重命名同步标题栏；`listSessions` 24 条；侧边栏显示；UI 新建清空；切回回填 | 通过 |
| 设置页 | 7 个分类（无 Provider）；字号 15→16 即时生效并落盘；深色主题；中英切换；Esc 返回 | 通过 |
| 输入框选择器 | 模型触发器带 `DEEPSEEK` 徽标；下拉项带徽标与上下文窗口；思考等级 high→off 且界面同步 | 通过 |
| workspace 动作 | 复制路径写入剪贴板并显示「已复制路径」；悬停 tooltip 可见 | 通过 |
| System Prompt | 弹窗分段（基础设定 / 工具清单 / 行为规则），含 bash | 通过 |
| 用量浮层 | 缓存命中率 + 本轮命中率 + 费用 | 通过 |
| 扩展 UI | select → input → notify 全链路，结果 `{"choice":"乙","text":"smoke-text"}` | 通过 |
| 错误路径 | `PI_GUI_PI_PATH=/definitely/missing/pi`：显示「找不到可用的 Pi」+ 路径 | 通过 |
| 产物通道 | file:// 加载、对话、设置页、英文切换、复制路径、状态栏 | 通过 |
| 控制台 | 仅一条 `validateDOMNesting <button> in <button>` 警告（见审查 #4）；其余无异常 | 有缺陷 |

测试方法导致的三次误报（非产品缺陷，记录以免下次重复踩）：
直接调 `window.piApi.newSession()` / `startInWorkspace()` 会绕过 hook 的状态同步；
未关闭的 Radix 模态会挡住后续点击；`Escape` 派发到 window 不会关闭 Radix 弹层。

### M18 审查项修复

| # | 修复方式 | 验证 |
|---|---|---|
| 1 | `broadcast()` 双判 `window/webContents.isDestroyed()` + try/catch | dev 下触发整页重载（改 preload/CSS），主进程日志不再出现 Render frame was disposed |
| 2 | `handleExit()` 清 `pendingExtensionUi`；`useExtensionUi` 订阅 status，`exited/error` 时清空弹窗并停表 | 打开扩展弹窗后 `kill -9` pi 子进程：3s 内弹窗消失，`health().running=false` |
| 3 | boot 用 `bootStartedRef` 只跑一次、cleanup 不再 `stop()`；`HealthReport.running` + boot 复用已在运行的 Pi | dev 启动只有一个 `pi` 子进程；连续两次 `Page.reload`，`sessionFile` 保持不变 |
| 4 | SessionItem 改为 div 包裹「行按钮 + ⋯ 菜单」两个兄弟节点 | dev 控制台不再出现 `validateDOMnesting` 警告 |
| 5 | `parseUnifiedPatch` 只在块外识别文件头 | 新增单测：hunk 内 `+++ b/x` / `index ` 开头的行被保留 |
| 6 | 加 `will-navigate` 拦截（同文档 hash 放行）；`openExternal` 仅放行 http(s) | 代码路径 + 产物冒烟（链接仍走系统浏览器） |
| 7 | skills 路径要求绝对路径且无控制字符；`extension_ui_response` 校验 id 与三选一载荷 | 单测不覆盖（需构造坏 IPC），代码路径已加校验与本地化错误 |
| 8 | 临时配置文件 `writeFile(..., { mode: 0o600 })` | 代码路径；写入后 `chmod 600` 保留 |
| 9 | `DialogContent` 增加 `closeLabel`，三个调用方传 `t("common.close")` | 英文界面下关闭按钮朗读文案正确 |
| 10 | `applyAppearance(settings, resolvedLanguage)` 使用主进程解析结果 | 切换中英后 `<html lang>` 与界面语言一致 |
| 11 | `start()` 失败分支把 `this.transport` 置空 | 代码路径 |
| 12 | 删除 StatusBar 的 `windowState` 死代码与 App 中未使用的状态 | typecheck 通过，状态栏无 `data-maximized` 节点 |
| 13 | `SessionIndex.list()` 同时扫根目录 `.jsonl` 与符号链接目录（顺带修掉 §9.1 的自定义会话目录缺陷） | 单测未覆盖（需真实目录）；手动用 `PI_GUI_SESSION_DIR` 待补验 |
| 14 | 引入 Vitest 2 + `vitest.config.ts` + 6 个测试文件（27 例） | `npm test` 全绿 |
| 15 | AGENTS §2.2/§7.6/§18.5 分类数改为 7 类并注明 Provider 隐藏 | 文档复查 |

仍未验证（转入 TODO）：
- #13 的自定义会话目录端到端（需要一次真实对话）；
- #7 的非法 IPC 载荷（需要构造恶意渲染层调用）；
- 扩展 UI 的「超时自动收起」「重载后补回」两条代码路径。

### M19 扩展提问抽屉

| 需求 | 验证方式 | 结果 |
|---|---|---|
| 提问不再用模态 | 临时扩展用 `Promise.all` 并发发两题：界面出现抽屉、`[role="dialog"]` 数量为 0，对话区不被遮挡 | 通过 |
| 抽屉贴在输入框上方 | DOM 位置比较：抽屉位于 Composer 的 textarea 之前（`compareDocumentPosition` 判为 FOLLOWING） | 通过 |
| 多题可前进后退 | 显示 `1/2` + `‹ ›`；点 `›` 到第 2 题（变成 input）、点 `‹` 回到第 1 题（恢复选项列表） | 通过 |
| 单选题只有 1 题时不显示翻页 | 答掉一题后剩余 1 题，进度与翻页按钮消失（避免无意义控件） | 通过 |
| 选项键盘导航 | `↑`/`↓` 移动高亮（含首尾循环），`Enter` 提交；最终结果 `first:"蓝"` 证明高亮与提交一致 | 通过 |
| 点选项即提交 | 点「绿」→ 结果 `first:"绿"`，抽屉切到下一题 | 通过 |
| 文字题 | `input` 用 `Enter` 提交、`editor` 用 `Ctrl/Cmd+Enter`（代码路径 + input 实测） | 通过 |
| 取消语义 | `Esc` 取消一题后切到剩余题目；两题都取消后扩展收到 `undefined`（通知里无 `first`/`second` 键） | 通过 |
| 告警保持模态 | `confirm` 居中模态，带告警图标与「需明确确认」副标题 | 通过 |
| **点外部不关闭** | 对遮罩连发 3 轮 `pointerdown/mousedown/pointerup/mouseup/click`，模态仍在；`Esc` 才等同于取消 | 通过 |
| 中英与深色 | 切 en-US 后抽屉仍在、文案为 `Extension asks` / `Enter submit`；深色截图核对对比度 | 通过 |
| 产物通道 | 打包后同流程：抽屉展开、点选项、告警模态、点外部不关闭、结果回传；控制台无异常 | 通过 |
| 单元测试 | 新增 `extension-ui-queue.test.ts`（分类、顺序、`clampIndex` 边界），总计 32 例 | 通过 |

过程中两次误判（测试脚本问题，已修正后复测）：用 `className.includes('bg-accent')` 判高亮会命中
非高亮项的 `hover:bg-accent/60`；用 `aria-label`（已翻译）定位抽屉在切语言后失效 ——
因此给抽屉加了语言无关的 `data-ext-ui="drawer"` 锚点。

### M20 steer / follow-up

| 需求 | 验证方式 | 结果 |
|---|---|---|
| 生成中可切换语义 | 输入区出现「引导 / 跟进」两段切换；默认读 `interaction.streamingSendMode`（初始为 steer） | 通过 |
| 切换写回配置 | 点「跟进」后 `configApi.get().settings.interaction.streamingSendMode === "followUp"` | 通过 |
| 引导真的影响本轮 | 流式中追加「本轮回答的最后一行必须是 STEER_OK」→ 本轮 assistant 文本以 `STEER_OK` 结尾（脚本断言通过） | 通过 |
| 跟进在本轮后投递 | 追加「之后请再说一句 FOLLOWUP_OK」→ 本轮结束后出现第二条 assistant 消息，含 `FOLLOWUP_OK` | 通过 |
| 事件队列清空 | 两轮后 `getState().pendingMessageCount === 0` | 通过 |
| 排队 chips 分组 | 两条排队消息同时存在：`引导 <文本>`（强调色，`bg-accent`）与 `跟进 <文本>`（弱色），顺序为引导在前 | 通过 |
| 清空队列 | 点「清空队列」→ chip 消失、`pendingMessageCount` 归零、两条文本被回填进输入框（`"引导条目AAA\n跟进条目BBB"`） | 通过 |
| 占位符随语义变化 | steer 显示「生成中：输入引导，本轮工具调用后立刻插入…」；切 follow-up 后显示「输入跟进，本轮结束后投递…」 | 通过 |
| 设置页入口 | 设置 › 交互 出现「生成中发送」两段控件（引导 / 跟进） | 通过 |
| 英文文案 | 切 en-US：切换器为 `Steer` / `Follow-up` | 通过 |
| 产物通道 | 打包后：追加 UI 出现、排队 chip 出现、本轮输出含 `PROD_STEER`、控制台无异常 | 通过 |
| 单元测试 | `queue.test.ts`：flatten 顺序、hasQueued、清空回填、`queue_update` 覆盖两队列、reset 清空；总计 37 例 | 通过 |

测试脚本的一次误判（已修正）：最初用「输入框容器」的 innerText 找 chip，
而 chips 渲染在容器**外面**（输入框上方一行），导致误报「chip 未出现」。

### M21 斜杠命令 / `@` 文件引用 / 压缩入口

| 需求 | 验证方式 | 结果 |
|---|---|---|
| `/` 打开命令面板 | 输入 `/`：面板出现，候选含 `/websearch`、`/mcp`、`/skill:*` 等（来自 `get_commands`）+ 三个应用动作 | 通过 |
| 过滤与空态 | `/web` → 3 项；`/zzzzz` → 面板不出现（应用动作也一起过滤，曾漏过） | 通过 |
| 键盘操作 | `↑↓` 移动高亮、`Tab`/`Enter` 插入 `/命令 `（带尾随空格）、`Esc` 关闭面板且不中止生成 | 通过 |
| 关闭后重开 | Esc 关闭后继续输入会重新打开；删光重打同样的内容也能打开（曾因快照相等而永不出现） | 通过 |
| `@` 打开文件面板 | 输入 `@`：列出 `src`、`README.md`、`src/magic.ts`（跳过 node_modules 与二进制） | 通过 |
| `@` 过滤与插入 | `@magi` → 命中 `src/magic.ts`；Enter 插入 `@src/magic.ts `；插入后光标落位正确、面板关闭 | 通过 |
| 目录下钻 | `@sr` → 选中 `src` 后变 `@src/`，面板保持打开继续补全 | 通过 |
| `@` 展开为文件内容 | 发送后 user 消息为 `<file name="/…/src/magic.ts">\nexport const MAGIC_NUMBER = 42;\n\n</file>`，模型据此答出 42 | 通过 |
| 越界与缺失 | 单测：`@../../etc/passwd` 保留原文并标 `outside`；`@nope/x.ts` 标 `missing`；邮箱里的 `@` 不触发 | 通过 |
| 压缩入口 | ctx 浮层底部「压缩上下文」；点击展开两步确认（「较早的消息会被摘要替换…」） | 通过 |
| 压缩执行 | 会话 57.5k 上下文时调用：返回 `{tokensBefore: 57529, estimatedTokensAfter: 25126}`，会话文件新增 `compaction` entry | 通过 |
| 会话太短时 | Pi 返回 `Nothing to compact`：界面显示「当前会话还短，暂时不需要压缩」，不崩、不误报 | 通过 |
| 中文查询命中动作 | `/压缩` → 命中「压缩上下文」 | 通过 |
| 产物通道 | 打包后：`/` 面板 18 项、`@` 面板、插入 `@src/magic.ts`、展开为文件内容、浮层压缩入口均在；控制台无异常 | 通过 |
| 单元测试 | `composer-trigger.test.ts`（13 例）+ `file-mentions.test.ts`（7 例），总计 57 例 | 通过 |

仍未验证（转入 TODO）：
- 压缩成功后「上下文占用」的下降幅度：Pi 的 `keepRecentTokens` 默认 20k，
  本次测试构造的最近一条消息本身就 ~25k，因此统计回落不明显（属 Pi 的保留策略，非缺陷）。

过程中修掉的三个真实交互缺陷（都是实测暴露的）：
1. 应用动作不参与查询过滤 → 输入 `/zzzzz` 仍弹面板；
2. 点击遮罩/选区事件把刚关闭的面板重新打开 → Esc 看起来无效；
3. 插入候选后光标位置晚一拍 → 面板用旧光标重算又被打开。

### M22 压缩入口外移

| 需求 | 验证方式 | 结果 |
|---|---|---|
| 压缩不再藏在菜单里 | 状态栏 ctx 右侧出现独立 `Archive` 图标按钮；打开 ctx 浮层后检查：浮层内已无「压缩上下文」项 | 通过 |
| 按钮可发现 | 悬停显示 tooltip「压缩上下文」；`aria-label` 同名（无障碍与自动化都靠它） | 通过 |
| 点击弹确认框 | 对话框显示标题、当前占用、风险说明与「取消 / 开始压缩」；截图核对 | 通过 |
| 取消不执行 | 点「取消」直接关闭，无 RPC 调用（统计与消息数不变） | 通过 |
| 会话太短时提示 | 空会话点「开始压缩」：显示「当前会话还短，暂时不需要压缩」，不再出现「压缩失败，详情见 stderr 诊断」 | 通过（发现并修正，见下） |
| 斜杠面板入口一致 | `/压缩` → 选中「压缩上下文」→ 走同一个确认框 | 通过 |
| 产物通道 | 打包后：按钮存在、tooltip 正确、确认框弹出、太短提示正确；控制台无异常 | 通过 |

本轮修正的真实缺陷：
- `compaction_end` 的 `errorMessage` 此前被丢弃，界面只能给「压缩失败」的通用文案。
  现在主进程透传该字段，界面把 `Nothing to compact` 映射成友好提示。
  注意：这一改动在 main 进程，**dev 下必须手动重启**才能生效（§11 的已知限制），
  第一次复测时正是因此误判为「修复无效」。

### M23 压缩可视化与工具提示修复

| 需求 | 验证方式 | 结果 |
|---|---|---|
| 压缩过程进消息流 | 触发压缩后 200ms 粒度轮询：消息流末尾出现「正在压缩上下文」卡片（呼吸点 + 「压缩中」） | 通过（截图核对） |
| 压缩结果进消息流 | 结束后同一位置变成「上下文已压缩」卡片，默认展开并渲染摘要 Markdown（Goal / Constraints / Progress…），标题右侧显示压缩前 token | 通过（截图核对） |
| 历史会话也能看到摘要 | 压缩后 `get_messages()` 含 `role: "compactionSummary"`；切到新会话再切回，摘要卡片仍在 | 通过 |
| tooltip 能被看见 | 悬停压缩按钮：`[role=tooltip]` 的 `parentElement === document.body`、矩形非零、不被 footer 的 `overflow-hidden` 裁掉 | 通过（截图核对） |
| 按钮可发现性 | 状态栏按钮由纯图标改为「图标 + 压缩」；压缩中文字变「压缩中」 | 通过 |
| 产物通道 | 打包后：按钮标签、tooltip、确认框、压缩中卡片、摘要卡片全通过；控制台无异常 | 通过 |
| 类型检查与单测 | `npm run typecheck` 零错误；`npm test` 57 例全绿 | 通过 |

排查记录（避免下次误判）：
- 前两次「压缩没反应」是 Pi 侧的 `Nothing to compact`：压缩需要**切点**，
  当最近一条消息本身就超过 `keepRecentTokens`（默认 20k）或历史太短时会被拒绝。
  改用隔离 agent 目录（`PI_CODING_AGENT_DIR` + 复制 `auth.json` + `keepRecentTokens: 2000`）
  后稳定复现成功，功能本身没问题。
- 期间还踩到 §11 的已知限制：改 main 进程后 dev 不会自动重启，第一次复测实际跑的是旧 bundle。

### M24 输入区视觉优化

| 改动 | 验证方式 | 结果 |
|---|---|---|
| 聚焦反馈 | 截图对比空闲/聚焦：聚焦时边框转 `--ring` 并出现 2px 光圈 + 阴影加深（此前只改边框色，几乎看不出来） | 通过（截图核对） |
| 发送按钮禁用态 | 空输入时退成幽灵图标（无灰底），有内容时变实心 primary 并带按下动效 | 通过（截图核对） |
| 生成中动作区 | 「引导 / 跟进」分段移到控件行右侧；动作区只剩「追加 ↑ + 停止 ■」，停止按钮改描边 + hover 变危险色 | 通过（截图核对） |
| 排队 chips | 圆角矩形容器 + 模式图标（↗ / ↵）+ 语义标签，引导强调色、跟进弱色，宽度上限 24rem | 通过（截图核对） |
| 补全面板 | 与输入框同宽（去掉了外层 `px-1` 造成的 4px 缩窄）；`bg-popover` + `shadow-md` 与输入框分层；选中行加内嵌左缘强调条 | 通过（截图核对，深浅两套） |
| 同宽一致性 | 扩展提问抽屉与 `setWidget` 文本块也一并去掉 `px-1`，三者与输入框对齐 | 通过 |
| 行为未回归 | 面板打开/`↓` 移动高亮/`Esc` 关闭仍正常；`npm test` 57 例、typecheck 零错误 | 通过 |
| 产物通道 | 打包后随机抽查空闲/聚焦/补全面板，样式与 dev 一致，控制台无异常 | 通过 |

排查记录：深色下补全面板选中行最初只靠 `bg-accent`，与卡片底色（240 5% 10% vs 240 4% 17%）
差异太小几乎看不出选中；改为叠加内嵌左缘强调条后清晰可辨。另有一次截到「白色横条」是主题切换
过渡中的瞬态，复测即恢复正常。

### M25 输入区两行式布局

| 需求 | 验证方式 | 结果 |
|---|---|---|
| 模型 / 思考移到左下 | DOM 位置断言：模型选择器与发送按钮的垂直中心差 < 6px（同一行），且模型在左、发送在右 | 通过 |
| 文字占满整宽 | 输入框矩形在元信息行之上（`textarea.bottom <= row.top`），不再被控件挤窄 | 通过 |
| 生成中语义收成单胶囊 | 生成中元信息行出现「⚡引导 / ↵跟进」胶囊，与追加按钮同一行且位于其左侧 | 通过 |
| 胶囊点击切换 | 点击后配置 `interaction.streamingSendMode` 由 `followUp` 变为 `steer`，胶囊文字同步 | 通过 |
| 占位符同步 | 切换后占位符变成「生成中：输入引导，本轮工具调用后立刻插入…」 | 通过 |
| 排队 chips | chips 仍在输入框上方，图标改为 ⚡（引导）/ ↵（跟进），与胶囊图标一致 | 通过（截图核对） |
| 深浅两套 | 深色下胶囊、chips、动作按钮对比度正常 | 通过（截图核对） |
| 行为未回归 | 面板/`↓`/`Esc`、追加与停止仍正常；typecheck 零错误；npm test 57 例 | 通过 |

设计说明：两段式控件（引导|跟进）放在输入框里太抢眼，实测显得杂乱；
它是「这条会投递到哪儿」的状态，因此收成一个可点击循环的胶囊，和模型 / 思考同属信息层。

### M26 思考图标与上下文占用显示

| 需求 | 验证方式 | 结果 |
|---|---|---|
| 思考强度用闪电图标 | 思考触发器的 svg class 为 `lucide-zap`；模型仍为 `lucide-cpu`；触发器文字只有等级（「高」） | 通过 |
| 图标不重复 | 引导胶囊与排队 chips 改用 `ArrowUpRight`，不再与思考强度共用闪电 | 通过（截图核对） |
| ctx 用图标 | 状态栏上下文区域含 `svg.lucide-gauge`，不再有 `ctx` 文本 | 通过 |
| 去掉进度条 | 该区域内 `h-[3px]` 进度条元素数量为 0 | 通过 |
| 显示 `tokens/window` | 空会话显示 `0/1M`，有数据时显示 `5.2k/1M`；无 `.0k` / `.0M` 冗余 | 通过 |
| 深色与产物 | 深色截图核对对比度；产物通道同样断言通过，控制台无异常 | 通过 |
| 单测与类型 | `npm test` 57 例、`typecheck` 零错误 | 通过 |

过程中修掉一个自己引入的缺陷：把 `//` 注释写进了 JSX 子节点，导致注释文本被渲染到
思考触发器里（`// 闪电表示…高`）。改为 `{/* … */}` 后触发器只剩「高」，已加断言防止回归。

### M27 缓存命中率改用图标

| 需求 | 验证方式 | 结果 |
|---|---|---|
| 缓存改图标 | 状态栏出现 `svg.lucide-database`，且整条状态栏不再包含「缓存」二字 | 通过 |
| 有数据时显示百分比 | 第二轮请求后（首轮无缓存读取）显示 `49%`，`title` 为「命中 5.1k / 提示 10.5k」 | 通过 |
| 无数据时降级 | 空会话显示 `—`，图标与数字同时变弱；`title` 说明「本轮之前没有缓存用量数据」 | 通过（截图核对） |
| 与 ctx 视觉语法一致 | 相邻两项都是「图标 + 等宽数值」：`⛁ 49%`、`◔ 5.3k/1M` | 通过（深浅两套截图） |
| 产物通道 | 打包后同样断言（图标存在、无文字标签、数值格式正确）；控制台无异常 | 通过 |
| typecheck / 单测 | 零错误；`npm test` 57 例全绿 | 通过 |

测试备忘：缓存命中率需要**至少两轮请求**才会出现（首轮没有可读的缓存）；
只发一轮时显示 `—` 是预期行为，不要当成缺陷。

### M28 历史会话加载性能

测试数据：真实会话两例 —— 「1849 条消息 / 10MB」与「162 条消息 / 82MB（其中 50MB 是 base64 图片）」。
测量方式：CDP 驱动侧边栏真实点击，记录 `firstPaint`（正文首次变化）与 DOM 稳定耗时；
主进程内用临时探针定位到具体阶段（探针已移除）。

| 阶段 | 优化前 | 优化后 | 手段 |
|---|---|---|---|
| `getMessages`（82MB 会话） | 4871ms | **130ms** | JSONL 分帧从 `buffer += chunk`（O(n²)）改为分片数组 + 换行处 join |
| IPC 载荷（82MB 会话） | 50.3MB | **355KB** | 图片 base64 清空（界面不渲染历史图片）+ 文本块 64KB 上限 |
| 切换 82MB 会话（点击 → 首屏） | ~4.5s | **279ms** | 上述两项 |
| 切换 1849 条会话（点击 → 首屏） | 1386ms | **119ms** | 分帧修复 + 窗口化 + 后台刷新 |
| 1849 条会话的 DOM 节点 | 22866 | **529** | 默认只挂最近 40 条，更早的按需加载 |
| 流式期间的重解析 | 每个 delta 重解析整列 Markdown | 只解析变化的那条 | `MarkdownContent` 加 `React.memo` |

其它改动：
- 切换会话时 `loadingSession` 在对话区顶部显示「正在载入会话…」，**不卸载**对话区（不丢滚动位置）；
- 会话列表 / 统计 / 补全数据源的刷新改为 `void` 并发，不阻塞首屏；
- `broadcast` 在 `webContents.isLoading()` 时跳过推送 —— 修掉 dev 热更新时刷屏的
  `Render frame was disposed`（Electron 自己打印，catch 拦不住）；
- 新增回归单测：2MB 单行按 64KB 分块到达仍能正确重组。

**踩坑记录（重要，避免下次误判）**：
1. 第一轮测量出「切换要 1.4–5s、甚至 47s」的怪异数字，其实是窗口在后台导致
   `requestAnimationFrame` 被节流 —— 用 CDP `Page.bringToFront` +
   `Emulation.setFocusEmulationEnabled` 后才是真实值。自动化测 UI 性能必须先确保页面在前台。
2. 改完 `display-payload` 后复测「载荷仍是 50MB」，因为 **main 进程改动在 Forge dev 下不会自动重启**
   （§11）—— 重启后才是 355KB。
3. 82MB 会话里 50MB 全是 base64 图片、文本只有 0.1MB，所以「文本截断」对它无效；
   真正的瓶颈是分帧算法与图片载荷。

### M29 工具卡片分派渲染

| 需求 | 验证方式 | 结果 |
|---|---|---|
| bash 展开显示命令 | 展开卡片：出现「命令」块 `$ echo hello-tool`，**不再展示参数 JSON** | 通过 |
| bash 运行中态 | 跑 `sleep 12 && echo …`，卡片头部与状态行都是「运行中」，输出区显示「等待输出…」 | 通过（截图核对） |
| bash 成功态 | 结束后头部显示耗时，状态行「执行成功 12.0s」，输出块给出 `zz-running-marker` | 通过 |
| bash 失败态 | `ls /nonexistent-xyz`：状态行「执行失败（退出码 1）」，输出红色、含 `No such file or directory` | 通过（截图核对） |
| read 文本摘要 | `read notes.md`：摘要行显示 `notes.md`、`63 行`；预览 24 行 + 「显示其余 N 行」，点击后正文长度 563 → 1428 | 通过 |
| read 图片缩略图 | `read gradient.png`：摘要显示 `image/png · 119KB`（不再显示「1 行」），下方出现 240×240 缩略图，右下角标注大小 | 通过（截图核对） |
| 点击看大图 | 点缩略图打开模态：弹层 266×290、图片 240×240 居中；Esc / 关闭可退出 | 通过（截图核对） |
| 载荷不被撑大 | 图片仍在主进程裁剪，渲染层凭 ref 取；实时事件（tool_execution_*）也走同一裁剪规则（修复前实时图片没有 ref，缩略图出不来） | 通过 |
| 单测与类型 | 新增 `contentImages` / `contentTruncatedChars` 用例；`npm test` 58 例；`typecheck` 零错误 | 通过 |

设计说明：
- `bash` 的「参数 JSON」对用户没有价值，命令本身才是信息；`timeout` 这类次要参数收成行尾小字。
- 图片数据仍然不进入 IPC 载荷（§7.9 性能），只在主进程留一份 LRU 缓存，渲染层凭 `ref` 按需取 ——
  这样既能看大图，又不会把 50MB 的历史载荷带回来。

### M30 多会话并行（多运行时）

形态按用户选择确定：**侧边栏多选**（不加标签栏）、后台继续运行、**不设并发上限**、
关闭运行中的会话先确认。

| 需求 | 验证方式 | 结果 |
|---|---|---|
| 每个会话一个子进程 | 起 A（wsA）→ 另 `ensure` B（wsB）→ `runtimeApi.list()` 返回两个运行时，workspace 分别正确 | 通过 |
| 两个会话同时生成 | 两边各跑 `sleep 15 && echo`，同时刻两个运行时 `streaming: true` | 通过 |
| 侧边栏运行中标记 | 侧边栏出现 2 个 `bg-emerald-500` 圆点，指向两条新会话 | 通过 |
| 点击切换（跨 workspace） | 点 wsB 的会话条目：状态栏 workspace 变成 `/private/tmp/pc-multi/wsB`，状态「就绪」，聊天区显示该会话内容；wsA 仍在后台生成 | 通过 |
| 结束运行入口 | 会话 `⋯` 菜单出现「结束运行」（仅运行中的会话） | 通过 |
| 运行时释放 | `dispose` 后 `runtimeApi.list()` 清空 | 通过 |
| 状态补齐 | 切换运行时后状态栏不再显示「未连接」（`runtimeApi.getStatus` 在绑定运行时补齐） | 通过 |
| 符号链接路径 | 圆点改用**文件名**匹配：`/tmp` 与 `/private/tmp` 写法不同也能对上（此前圆点为 0） | 通过（发现并修正） |
| 类型与单测 | `typecheck` 零错误；`npm test` 60 例通过 | 通过 |
| 启动/关闭无报错 | 启动 + 跑一轮 + 关闭运行时后，主进程日志中 `Error occurred in handler` 与 `Failed to serialize` 均为 0 | 通过 |
| 空闲进程回收 | 切到 B（有任务）后，空闲的 A 进程立即消失；切回 A 时重建（`rt-1` → `rt-3`）；切到 C 后 A 再次被回收而 B 保留 | 通过 |
| 跑完即回收 | B 在后台跑完（`agent_settled`）后其运行时被回收，列表只剩 C | 通过 |
| 圆点只标运行态 | B 有任务时圆点 1 个；A/C 空闲时圆点为 0；侧边栏条目本身仍在 | 通过 |

过程中修掉的问题：
1. 删除单运行时 IPC 时误删了全局的 `pi:list-sessions` → 侧边栏直接报「No handler registered」；
2. 侧边栏圆点用完整路径比较，`/tmp` 与 `/private/tmp` 对不上，圆点永远是 0；
3. 切换运行时后状态栏显示「未连接」，因为 `onStatus` 只推增量 —— 补了 `runtimeApi.getStatus()`；
4. 没有活动运行时，渲染层仍用空 id 调 `runtime:*`，终端刷屏「会话进程已结束」——
   在 hook 里加空 id 守卫，并让只读接口在运行时消失时返回空值（不再抛错）；
5. 广播运行时信息时直接展开内部条目，把 `PiService` 实例也带上了，
   结构化克隆失败（`Failed to serialize arguments`）—— 改为 `manager.info(id)` 只发纯数据。

上述 4 项遗留已在 M31 逐条补验（见下）。

### M31 运行态语义与 M30 补验（多运行时）

补验用了隔离环境：`PI_CODING_AGENT_DIR` / `PI_GUI_SESSION_DIR` / `--user-data-dir` 全部指向 `/tmp/pc-v`，
`PI_GUI_PI_PATH` 指向包装脚本（`pi -e /tmp/pc-v/ext.js`），扩展注册命令 `/ask-slow`（`ctx.ui.select` + `ctx.ui.notify`）。
自动化通过 CDP 驱动真实界面（点侧边栏、点 `⋯`、点弹窗按钮），不直接调内部函数。

| 需求 | 验证方式 | 结果 |
|---|---|---|
| 后台会话的扩展提问不出现在前台 | B 里跑 `/ask-slow` 后切到 A：A 的界面无抽屉 | 通过 |
| 前台会话的扩展提问正常显示 | B 为活动会话时 `[data-ext-ui="drawer"]` 出现且标题为「后台会话的提问」 | 通过 |
| 切走再切回，提问仍在 | 切到 A（抽屉消失）→ 点回 B → 抽屉重现，选「乙」后扩展收到 `ANSWER 乙` | 通过 |
| 等待回答的会话不被回收 | B 等回答期间 `busy: true`、切走后仍在 `runtimeApi.list()` 里 | 通过 |
| 等待回答也算「运行中」 | 等回答时侧边栏圆点在（1 个），回答后归 0 | 通过 |
| 「结束运行」确认弹窗完整交互 | 打开 `⋯` → 点「结束运行」→ 弹窗文案含「中止」→ 点「取消」运行时仍在且弹窗关闭 → 再确认「中止并结束」后运行时消失、圆点归 0 | 通过 |
| 设置页「保存并重启」重启多个运行时 | 两个运行时都在跑（A、B 同时 `sleep 120`）→ 后端页改动 `cwd` → 保存 → 点「保存并重启 Pi」：旧的两个运行时全部关闭，只按渲染层认定的活动 workspace 重建一个 | 通过 |
| 空闲回收回归 | A 跑完变空闲 → 点 B：A 进程立即消失（列表只剩 B）→ 点回 A：重新拉起并回填历史 | 通过 |
| 圆点点亮/熄灭时序 | 生成期间圆点亮；`agent_settled` 后 2s 内熄灭；`busy` 不再为真 | 通过（修复后） |
| 类型与单测 | `npm run typecheck` 零错误；`npm test` 60 例通过 | 通过 |
| dev 通道 | `npm start`（Forge dev）+ CDP 全流程，无渲染层控制台异常 | 通过 |
| 生产通道 | `npm run package` → 运行 `out/Pi Cable-darwin-arm64/Pi Cable.app`，运行时可用、`busy` 归零、无控制台异常 | 通过 |

本轮修掉的 4 个缺陷（都由补验暴露，静态阅读与单测都发现不了）：

1. **「有任务」只看 `streaming`，等扩展回答的会话会被当成空闲回收掉**：切走即杀进程，
   弹窗与整条扩展命令一起消失。改为 `busy = streaming || 有等待回答的扩展请求`，
   回收判定与圆点都用 `busy`（`RuntimeInfo.busy` 新增字段）。
2. **`busy` 从真变假时没有广播**（`runtime-manager.update` 只在结果非零时推 `runtime:info`），
   圆点会永远亮着。改为「任一字段真的变化即推送」。
3. **`notify` / `setStatus` 这类一次性请求也被算作有任务**：`notify` 之后没有回答事件，
   圆点再也灭不掉。改为只按 `getPendingExtensionUi().length > 0` 判定。
4. **切换运行时不清理扩展 UI 状态**：B 的提问抽屉会跟到 A 的界面里。
   `useExtensionUi` 增加 `runtimeId` 变化时清空 dialog / toast / status / widget / editor 文本的 effect。

顺带确认的边界（已写入 AGENTS.md §7.12）：新建但**尚未落盘**的会话（无 sessionFile）
在侧边栏没有条目，因此不会显示圆点；产生第一条消息后正常出现。

### 构建产物清理（chore）

| 需求 | 验证方式 | 结果 |
|---|---|---|
| 一键清理构建产物 | 新增 `scripts/clean.mjs` 与 `npm run clean` / `npm run clean:all`；执行后 `out/`（425.2 MB）与 `.vite/`（1.0 MB）被删除，打印「共释放 426.2 MB」 | 通过 |
| 清理后仍能构建 | `npm run clean` 之后重跑 `npm run package` 成功、`out/` 重新生成，`npm test` 60 例与 `typecheck` 均通过 | 通过 |
| 防误删 | 脚本对仓库外路径（如 `/`）直接拒绝；目录不存在时打印「跳过」而不是报错 | 通过 |

选择自写脚本而不是引入 `rimraf`：只删三个固定目录，不需要依赖，且能顺手打印释放空间。

### 虚拟列表现状（核查结论，非改动）

| 项 | 事实 |
|---|---|
| 是否引入虚拟列表库 | **没有**。`package.json` 28 个依赖逐一核对，无 `react-window` / `react-virtualized` / `@tanstack/react-virtual` / `react-virtuoso`；全仓库 grep 同样无命中 |
| 当前长列表策略 | `ChatView.tsx` 手写增量渲染：初始只渲染最后 `PAGE_SIZE = 40` 条，头部「载入更早」每次 +40；配合 M28 的显示层裁剪（图片 base64 置空、单条文本 64KB 上限） |
| 效果 | 打开一个 1.1 万行历史会话：DOM 节点 22866 → 529，耗时 4.9s → 0.13s（M28 记录） |

### M32 develop 晋升前的代码审查（多运行时）

按 §15.5 的发布门禁，`master..develop`（19 文件、+1720/−493，主要是 `runtime-manager.ts`、
`useRuntimes.ts`、`usePiAgent.ts`、`main/index.ts` 的 IPC 层）做了一轮逐文件审查。
17 项发现全部修复，其中 5 项属于「会发错消息 / 会杀错进程」级别。

| # | 严重度 | 位置 | 问题 | 修复 |
|---|---|---|---|---|
| 1 | 高 | `hooks/usePiAgent.ts` | 11 个回调（`send`/`steer`/`followUp`/`clearQueue`/`compact`/`stop`/`newSession`/`switchSession`/`renameSession`/`setModel`/`setThinkingLevel`）的依赖数组漏了 `runtimeId`，切换会话后闭包仍指向**旧运行时**：输入框发的消息会进上一个会话 | 依赖补上 `runtimeId`，并注释说明「单测覆盖不到」 |
| 2 | 高 | `main/runtime-manager.ts` | 会话键只增不删：`new_session` 后 `#new` 仍指向该进程、切换会话后旧路径也仍指向它，再 `ensure` 会复用到「其实是另一个会话」的进程 | 新增 `reindex()`，一个运行时任一时刻只有一个键 |
| 3 | 高 | `main/index.ts` | `new_session` 用 `sessionFile: undefined` 想清空，但 `undefined` 在 `update` 里表示「不改」，结果新会话仍挂着上一个文件 | `update` 支持 `sessionFile: null` 表示清空 |
| 4 | 高 | `main/index.ts` | `agent_settled` 的后台回收没看 `busy`：正在等扩展提问回答的后台会话会被直接杀掉 | 回收前再判一次 `busy` |
| 5 | 高 | `main/index.ts` | 新会话第一次生成才落盘，`sessionFile` 不会同步进运行时 → 侧边栏找不到该会话（无圆点）、键停在 `#new` | `agent_start` 时若没有 `sessionFile` 就补一次 `getState` 并广播 |
| 6 | 中 | `main/index.ts` | `switch_session` 只更新条目 workspace，没同步 `backend.lastWorkspace`（§7.10 明文要求，且不经过重启路径最易漏） | 补 `store.setLastWorkspace(cwd)`，改用 `manager.moveTo()` |
| 7 | 中 | `main/index.ts` | pi 进程退出后运行时条目留在表里，侧边栏那条会话点一下就报「进程已结束」 | 退出事件里摘除条目并广播 `closed` |
| 8 | 中 | `main/index.ts` | `setActive(未知 id)` 被当成「没有活动运行时」，顺手把空闲运行时全回收了，界面变「未连接」 | 未知 id 直接忽略 |
| 9 | 中 | `hooks/useRuntimes.ts` | 关掉活动运行时后 `activeId` 置空，但还有别的运行时 → 界面停在「未连接」死路 | 自动切到剩余的第一个 |
| 10 | 低 | `hooks/usePiAgent.ts` | `runtimeId` 为空时残留上一个运行时的「生成中 / tok/s」 | 空 id 分支清空会话与状态 |
| 11 | 低 | `hooks/useRuntimes.ts` | `dispose(id, abort?)` 声明了 `abort` 却没用 | 先用 `abort` 让 Pi 收尾 |
| 12 | 低 | `SessionItem.tsx` | 圆点 `title="运行中"` 硬编码中文（§18.3） | 走 `t("sidebar.runningHint")` |
| 13 | 低 | `ConfirmDialog.tsx` | 原生 `button`；焦点落在右上角关闭按钮上（回车虽不会误确认，但不符合危险操作的默认语义） | 改用 shadcn `Button`，打开后把焦点放到「取消」 |
| 14 | 低 | `App.tsx`、`SettingsView`、`BackendSettings` | `onRefreshModels` 是个空函数（「以为要做、其实没人做」） | 整条传参链删除，重启后由 `usePiAgent` 因 runtimeId 变化自动重拉 |
| 15 | 低 | `runtime-manager.ts` | 构造函数 JSDoc 重复 `@param onStatus` | 修正 |
| 16 | 低 | `App.tsx` | 会话列表刷新的签名用 `streaming` 而非 `busy` | 改 `busy` |
| 17 | 低 | `runtime-manager.ts` | `ensure` 复用运行时不刷新 `busy`；`dispose` 的 `stop()` 失败会让「关闭」报错 | 新增 `refreshFlags()`；`stop` 失败吞掉（条目已摘除） |

验证（隔离环境 + CDP 驱动真实界面，点侧边栏 / 点菜单 / 点弹窗按钮）：

| 需求 | 验证方式 | 结果 |
|---|---|---|
| 切换会话后发送到正确会话 | 点 wsB 的会话 → 在输入框输入并发送 → `grep CLICK-B` 只命中 wsB 的会话文件，wsA 文件 0 命中 | 通过 |
| 新建会话键正确 | `new_session` 后 `sessionFile` 为 `null` → 同 workspace `ensure` 复用同 id → 首次生成后 `sessionFile` 自动补上 → 再 `ensure` 得到**新** id | 通过 |
| 跨 workspace 切换会话 | 把活动运行时切到 wsA 的会话：条目 workspace 变 `/private/tmp/pc-r/wsA`，`config.backend.lastWorkspace` 同步为 wsA | 通过 |
| 伪造运行时 id | `setActive('rt-999')`：不抛错、不回收、状态栏不变 | 通过 |
| 结束运行确认框 | 弹窗默认焦点在「取消」（`activeElement.textContent === "取消"`），回车不结束；点「中止并结束」才结束且圆点归 0 | 通过 |
| 进程崩溃不留僵尸 | `kill -9` 掉 pi 进程：`runtimeApi.list()` 归 0，侧边栏圆点归 0，状态栏不再残留「生成中」 | 通过 |
| 关掉活动运行时 | 两个都在跑时 `dispose` 活动那个：剩下一个仍在，界面自动切过去（不显示「未连接」） | 通过 |
| 后台会话的扩展提问 | B 里 `/ask-slow` → 抽屉出现 → 点侧边栏切到 A：抽屉消失、B 保留 → 点回 B：抽屉重现 → 选「乙」后扩展收到 `ANSWER 乙`，圆点归 0 | 通过 |
| 空闲回收回归 | A 跑完变空闲 → 点 B：A 进程被回收（列表只剩 B）→ 点回 A：重建并回填历史 | 通过 |
| 输入框与 `/` 面板 | 输入框回车发送正常；`/` 面板打开、应用动作「新建会话」可用 | 通过 |
| 类型 / 单测 | `npm run typecheck` 零错误；`npm test` 60 例通过 | 通过 |
| 双通道 | dev（`npm start`）全流程 + `npm run package` 产物启动冒烟，均无渲染层控制台异常 | 通过 |

审查过程中自己踩的坑（记下来免得重复）：
- 测试扩展的命令 handler 签名是 `(args, ctx)`；写成 `(ctx)` 会把参数当 ctx，`ctx.ui` 为
  `undefined`，表现为「命令执行成功但没有弹窗」（`extension_error: Cannot read properties of undefined (reading 'select')`）。
- 用 `runtimeApi.ensure()` 直接切运行时**不会**改变渲染层的 `activeId`（那是 `useRuntimes` 的职责），
  验证「切换后界面状态」必须点侧边栏，否则测的是假路径。

### M33 扩展 UI 全模式核查（`docs/rpc-extension-ui.md`）

Pi 1.7.0 的扩展 UI 子协议共 **9 种方法**：4 种要回答的（`select` / `confirm` / `input` / `editor`）
与 5 种 fire-and-forget 的（`notify` / `setStatus` / `setWidget` / `setTitle` / `set_editor_text`）。
逐一核对「主进程归一化 → 渲染层形态 → 实测」，结论：

| 方法 | 界面形态 | 实测方式 | 结果 |
|---|---|---|---|
| `select` | 输入框上方抽屉：候选列表 + 高亮 + `↑↓`/`j`/`k` + `Enter`、可翻页 | 测试扩展 `/demo-select`，抽屉出现、点选项后扩展收到值 | 通过 |
| `confirm` | 居中模态：告警图标 + 「来自扩展的告警 · 需明确确认」；点遮罩不关闭，取消 = `false` | `/demo-confirm`，弹窗文案与按钮回调正确；回车落在「取消」 | 通过 |
| `input` | 抽屉单行输入，带 `placeholder` | `/demo-input`：`rows=1`、`placeholder="feat/short-name"` | 通过 |
| `editor` | 抽屉多行输入（`rows=6`），带 `prefill` | `/demo-editor`：`rows=6`、`value` 为预填的三行提交信息 | 通过 |
| `notify` | 右上角 toast，按 `info/warning/error` 配色，5/8/10s 自动消失 | `/demo-notify`，截图可见 toast；过期后 DOM 中消失 | 通过 |
| `setStatus` | 状态栏 chip（多键并存、整体截断） | `/demo-status`，状态栏出现「同步 3 个远程分支…」 | 通过（修正后，见下） |
| `setWidget` | `aboveEditor` 在输入框上方、`belowEditor` 在输入框下方 | `/demo-widget` 同时投两块，实测 `top` 分别 521 / 912（composer 在 807） | 通过（修正后） |
| `set_editor_text` | 写入输入框（`seq` 去重，重复同一文本也会再写一次） | `/demo-editor-text`，输入框出现「帮我把 CHANGELOG 补上 v0.2 的条目」 | 通过 |
| `setTitle` | **有意忽略**（窗口标题属产品标识，§7.5） | `/demo-title` 不改变标题栏，仅扩展自己 notify 提示 | 通过（设计如此） |

协议文档 Limitations 一节列出的 `custom()` / `onTerminalInput()` / `setWorkingTheme()` 等
在 RPC 模式下**不会发出请求**，界面无从提供形态，因此不在核查范围。

本轮修掉的 3 处形态缺陷：

| # | 问题 | 后果 | 修法 |
|---|---|---|---|
| 1 | `widgetPlacement: "belowEditor"` 被渲染到输入框**上方**（两块都走同一个插槽） | 扩展想贴在下方的提示跑到上方，与协议语义相反 | `App` 把两块拆开：`above` 在 `Composer` 前、`below` 在 `Composer` 后，并给下方块留 `pb-1.5` 免得贴着状态栏 |
| 2 | `setStatus` 的 chip 在 <1000px 时整块 `hidden` | 窄窗口下扩展进度条完全消失 | 改为始终显示、只做整体截断 |
| 3 | `edit` 卡片把参数 JSON 排在 diff 前面 | diff 被挤出可视区，展开卡片看不到改动 | diff 提到前面，参数区在有 diff 时压到 `max-h-24` |

顺带修掉的两个（探路时发现，走各自的分支）：

| # | 问题 | 分支 |
|---|---|---|
| 4 | `usePiAgent` 的 `refreshStats` / `refreshPaletteSources` / `syncSessionState` 依赖数组为空 → 状态栏 ctx / 缓存 / 累计 token 恒为 `—` / `0 tokens` | `fix/status-stats-stale` |
| 5 | 渲染层重载（Ctrl+R / HMR 全量刷新）后标题栏把 macOS 当成 Windows，画出 `─ □ ✕` | `fix/window-state-reload` |

截图（`docs/screenshots/`，用隔离环境 + 虚构项目 `/tmp/pc-shot/demo/{shop,blog}` 重拍）：

| 文件 | 内容 |
|---|---|
| `chat.png` | 用户消息 → 思考折叠 → `bash` → `edit`（`+2 −2` 的真实 diff）→ 参数 → 输出；底部状态栏有 ctx / 缓存 / token |
| `extension-ui.png` | 抽屉（`select`）+ 上下两块 `setWidget` + `notify` toast + `setStatus` chip + 侧边栏绿点 |
| `confirm.png` | `confirm` 模态（遮罩不可关闭，取消键默认聚焦） |
| `settings.png` | 设置页「工具」分类（工具集 + Pi 运行时开关），替代此前拍摄于 Provider 页隐藏之前的旧图 |

截图流程本身也是验证：每一步都用 CDP 读取真实 DOM 的位置/文本确认形态正确，再落图；
过程中暴露的 5 个缺陷都已修复并复测。

### M34 最小窗口（880×600）下输入区被挤出窗口

**现象**：窗口拉到最小尺寸 880×600，同时有「上下两块 `setWidget` + 扩展提问抽屉 + 多行草稿」时，
输入框被顶到窗口外（实测 `textarea` 底部 762，窗口高 600），或者反过来被抽屉盖住
（抽屉按内容撑高溢出父容器，绘制在输入框上层）。1180×820 下不易复现，所以之前没发现。

**根因**：输入区是对话区之下的若干「`shrink-0` 块」，总额超出可用高度时没有任何一块肯让位；
抽屉卡片外层还多包了一层 `w-full`，导致卡片永远按内容撑高、不受父容器约束。

**修法**（按「谁更重要」排空间，§7.11 有表）：

| 块 | 改动 |
|---|---|
| 抽屉 | 去掉多余包装层；卡片 `flex min-h-[150px] flex-col`，正文区 `overflow-y-auto`（标题跟着滚，选项不会被压没） |
| 输入框 | 新增 `dense` 属性：抽屉开着时可收缩、内部滚动；平时仍 `shrink-0` |
| `widget` | 两块改为可压缩（`flex min-h-0` + `pre flex-1`），先于抽屉让位 |
| 对话区 | 平时 `min-h-[96px]`；抽屉开着时 `min-h-0`（`compact` 属性） |

验证（CDP 读真实 DOM 的 `getBoundingClientRect`，两个尺寸 × 有/无抽屉）：

| 用例 | 结果 |
|---|---|
| 1180×820 无抽屉：输入框在窗口内 | 通过（`outside=-205`） |
| 1180×820 长标题抽屉：不覆盖输入框 / 不被顶出 / 抽屉高 229 | 通过 |
| 880×600 无抽屉：输入框在窗口内 | 通过（`outside=-174`） |
| 880×600 长标题抽屉：不覆盖（`overlap=-21`）、不被顶出（`outside=-103`）、抽屉高 156 | 通过 |
| 880×600 + 两块 widget + 12 行 editor 抽屉：抽屉内输入框 145 高、输入框与状态栏间隙为正 | 通过 |
| `typecheck` / `npm test`（60 例）/ `npm run package` | 通过 |

**没有做的事**：没有引入布局库，也没有给窗口加新的最小尺寸限制 —— 880×600 是 §7.5 推出来的
可用下限，修的是「内容超了没人让位」，而不是把下限改大。

### M35 晋升前的代码审查（M33 / M34 改动）

范围：`master..develop` 里 M33（扩展 UI 形态 + 截图）与 M34（最小窗口布局）的代码
（7 个源文件 + `scripts/clean.mjs`）。方法：逐个文件读完整实现，再用 CDP 在真实界面上
针对「可疑点」跑定向用例（不是只看 diff）。

| # | 严重度 | 位置 | 问题 | 处理 |
|---|---|---|---|---|
| 1 | 高 | `ExtensionUiDrawer.tsx` | M34 把滚动从选项列表挪到了题干区，但键盘 `↑/↓` 移动高亮后没有把它滚进可视区：选项多、抽屉矮时用户看不到「回车会选哪个」 | 加 `scrollIntoView({ block: "nearest" })`（effect 依赖高亮下标 + 题目 id），实测连按 9 次 ↓ 高亮始终可见 |
| 2 | 中 | `Composer.tsx` | `dense` 用「整块可收缩」实现：真被压缩时补全面板 / 排队区 / 发送按钮会被裁掉（只是当时的用例没触发） | 改为**始终 `shrink-0`**，`dense` 只把输入框自身高度上限 200 → 96px，草稿内部滚动 |
| 3 | 中 | `scripts/clean.mjs` | 仓库内路径判定用 `path.startsWith(cwd + "/")`：Windows 分隔符是 `\`，`C:\repo\out` 会被判成仓库外，脚本直接拒绝干活 | 改用 `path.relative()`（`""` / `..` 开头 / 绝对路径都拒绝） |
| 4 | 低 | `ExtensionUiToasts.tsx` | 文件头 JSDoc 有一行漏了 `*`，注释结构被破坏 | 补 `*` |
| 5 | 低 | `StatusBar.tsx` | 扩展状态条处残留旧注释「多了就让位给核心指标」，与新行为（始终可见）相反 | 删除旧注释 |
| 6 | 低 | `App.tsx` | widget 区块两条注释重复表述同一件事 | 合并 |
| 7 | 低 | `ExtensionUiDrawer.tsx` | 删掉外层包装后缩进错位；`count` 的三元判断在 `!isSelect` 已返回后属于冗余 | 整理缩进、简化判断 |

**记录为「不修」**：抽屉里的选项仍是 `<button>`，没有换成 `listbox` / `option` 语义。
改成 listbox 需要连带做焦点管理与 `aria-activedescendant`，收益（读屏会读「按钮 + 文案」）
不抵风险；留作后续无障碍专项（TODO P2）。

复查（修复后用 CDP 读真实 DOM，dev 与 `npm run package` 产物各跑一遍）：

| 用例 | 结果 |
|---|---|
| widget 上下两块高度（回归 `flex-1` 塌陷） | 通过（128 / 86） |
| 状态栏两个扩展 chip 在 880px 宽不横向溢出 | 通过（`scrollWidth === clientWidth`） |
| 880×600 + 两块 widget + 10 行草稿 + 长标题抽屉：抽屉底 302 ≤ 输入框顶 323 | 通过 |
| 同上：输入框与状态栏间隙 145、草稿高度 96 且 `overflow-y: auto`、抽屉高 164 | 通过 |
| 1180×820：间隙 169、抽屉 225、草稿上限 200 | 通过 |
| 连按 9 次 ↓：高亮项始终在可视区（`scrollTop` 0 → 203） | 通过 |
| `typecheck` / `npm test`（60 例）/ `npm run package` | 通过 |

### M36 自动重试的状态指引

**先确认是「没开发」而不是「RPC 没有」**：`docs/json.md` 的 "Retry events" 里两条通道都存在 ——
`auto_retry_start` / `auto_retry_end`（助手回合）与 `summarization_retry_scheduled` /
`_attempt_start` / `_finished`（压缩与分支摘要）。我们的主进程也已经在归一化前一类（后一类
此前**没解析**），`chat-state` 也存了 `retry`，但**没有任何组件渲染它**：重试期间界面等于静止，
用户只能看到「生成中」停在那里。

| 需求 | 验证方式 | 结果 |
|---|---|---|
| 助手回合重试有卡片 | 假 pi 发 `auto_retry_start`（attempt 1/3，delayMs 8000）→ 消息流末尾出现告警色卡片，含标题、`8s 后重试 · 第 1/3 次`、原因、Esc 提示 | 通过 |
| 状态栏不再只写「生成中」 | 同一时刻状态栏显示「重试 1/3」（带旋转图标），`生成中` 消失 | 通过 |
| 倒计时会走 | 两次采样 8s → 6s | 通过 |
| 第二次重试次数递增 | 假 pi 在 9s 时发 attempt=2 → 卡片显示 `第 2/3 次` | 通过 |
| 压缩重试有独立标题 | 假 pi 发 `summarization_retry_scheduled` + `_attempt_start(source: compaction)` → 卡片标题「压缩失败，正在重试」，次数与倒计时正确；`_finished` 后卡片消失 | 通过 |
| 空会话（第一轮就失败）也能看到 | 修前卡片只在「非空消息流」分支里渲染，首轮重试时只剩状态栏一行小字；改到空态也渲染后复测 | 通过（发现并修正） |
| 中止后不残留 | `markStopped` 与 `agent_settled` 都清重试状态（单测覆盖） | 通过 |
| 单测 | 新增 `lib/retry.test.ts`（8 例）+ `chat-state.test.ts` 重试用例（7 例），`npm test` 75 例通过 | 通过 |
| 双通道 | dev 与 `npm run package` 产物各跑一遍上面的用例 | 通过 |

实现要点（已写入 AGENTS §7.9.1）：
- 倒计时由客户端算（协议只给 `delayMs`），`startedAt` 在事件到达时记录，`lib/retry.ts` 纯函数换算；
- 状态栏在重试期间**替换**「生成中」—— 那一轮已经失败，继续写「生成中」会误导；
- 两条通道共用一张卡片，标题按 `kind` / `source` 区分；
- `get_state` 不回报自动重试开关（只有 `autoCompactionEnabled`），开关仍由运行时镜像维护（§19.2）。

### M37 切回正在生成的会话后，消息发不出去

**现象**（用户日志）：切走再切回同一个会话，在输入框回车后报
`Error invoking remote method 'runtime:prompt': Error: Agent is already processing.
Specify streamingBehavior ('steer' or 'followUp') to queue the message.`

**成因**：`prompt` 在生成中会被 Pi 拒，正确的做法是走 `steer` / `followUp`；而走哪条由
渲染层的 `chat.streaming` 决定。多运行时下切回一个**仍在后台生成**的会话时，
`usePiAgent` 会 `dispatch({ type: "reset", entries })` 整体重置消息流，而 `reset` 把
`streaming` 固定成 false —— 界面于是认为空闲，composer 发 `prompt`，被 Pi 拒掉。
`get_state` 明明返回了 `isStreaming: true`，只是没人用它。

**修法**：

1. `chat-state` 的 `reset` 接受 `streaming` / `compacting`（来自 `get_state`），新增
   `setRunState` 用于纠正过期判断；`agent_settled` / `markStopped` 仍会清运行态；
2. `usePiAgent` 的 `load()` 与 `switchSession()` 在重置时带上 `state.isStreaming` /
   `state.isCompacting`（`switchSession` 顺便改成先取状态再重置）；
3. 兜底：`send` 收到「already processing」时改投 `steer` 并提示
   「这一轮还在生成，消息已作为引导插入」，而不是把原始报错甩给用户。
   判定抽成 `lib/pi-errors.ts` 的 `isAlreadyProcessing()`（有单测钉住文案）。

顺带修掉日志里另一条噪音：退出时 `RuntimeManager.disposeAll` → `setStatus` →
`broadcast` 会在渲染帧已销毁后 `send`，Electron 自己打印
`Error sending from webFrameMain: Render frame was disposed`。现在 `broadcast` 在
`isQuitting` 时直接短路（`before-quit` 置位）。

验证：

| 用例 | 验证方式 | 结果 |
|---|---|---|
| 复现（修前） | 临时撤掉 `load()` 的 `streaming` 参数：A 跑 `sleep 90` → 点 B → 点回 A → 输入框占位仍是「向 Pi 描述你的任务…」（应为「生成中：输入引导…」） | 通过（确认成因） |
| 修后状态同步 | 同样路径：切回 A 后占位变为「生成中：输入引导，本轮工具调用后立刻插入…」，状态栏显示「生成中」 | 通过 |
| 修后能发出去 | 生成中回车：无 `already processing` 报错、未走兜底、消息出现在会话里 | 通过 |
| 兜底判定 | `isAlreadyProcessing()` 3 例单测（原文 / 大小写 / 不误判） | 通过 |
| 退出不再刷日志 | 打包产物启动 → `kill -TERM` → 日志中 `Render frame was disposed` 计数 0 | 通过 |
| 双通道 | dev 与 `npm run package` 产物各跑一遍上面的用例 | 通过 |
| `typecheck` / `npm test` | 零错误 / 78 例通过（新增 3 例） | 通过 |

**没做的事**：没有在 `send` 里先做一次 `get_state` 判断（每条消息多一个往返）；
也没有把 `prompt` 被拒当成「悄悄重试」——只有明确命中那一条文案才改投 `steer`。

### M38 切换会话时窗口整块闪一下

**现象**：点侧边栏另一条会话，窗口会先闪一下 —— 侧边栏、消息、输入框整块消失，
只剩标题栏与一个居中的加载提示，随后才换成新会话。

**成因**有两处，都会把聊天区**整块替换**成占位：

1. `usePiAgent` 的载入 effect 每次 `setBooting(true)`：`booting` 是首屏标志（App 直接
   `return` 成「正在连接 Pi」页面），切换运行时也会走这里，于是整窗闪一下；
2. App 的 `switching ? <整块占位> : <聊天区>`：点会话时 `runtimes.ensure()` 会置
   `switching`，同样把聊天区换掉。

**修法**：

- `booting` 只在首屏置真（`bootedRef`），之后的载入保持现有内容；
- `switching` 不再替换聊天区，改为聊天区顶部一条轻提示（`chat.loadingSession`，
  文案从「正在切换项目…」改成中性的「正在载入会话…」，因为点会话也走这条路径）；
- 顺带删掉不再使用的 `chat.switchingWorkspace` 两个语言的词条。

验证（真实界面，两条会话各有一条消息）：

| 用例 | 验证方式 | 结果 |
|---|---|---|
| 修前复现 | 把 `setBooting(true)` 还原成每次载入都置真，70ms 抓帧：第一帧只剩标题栏（侧边栏 / 消息 / 输入框全无） | 通过（确认成因） |
| 修后不闪 | 同样抓帧：全程有输入框、有消息文本、无「正在连接 Pi」占位；中间帧只多一条顶部轻提示 | 通过 |
| DOM 采样 | 40ms 采样 157 帧，`hasComposer` / `hasMessage` 全为真，无 boot 文案 | 通过 |
| 文案 | 切换过程只出现「正在载入会话…」 | 通过 |
| 双通道 | dev 与 `npm run package` 产物各跑一遍 | 通过 |
| `typecheck` / `npm test` | 零错误 / 78 例通过 | 通过 |

**没做的事**：没有加过渡动画（淡入淡出）来「掩盖」闪动 —— 根因是整块替换，先把它去掉；
动画属于后续体验优化（TODO P5）。

### M39 切换会话后侧边栏立即重排

**现象**：点侧边栏另一条会话，列表立刻重排（被点的会话所在的 workspace 跳到最上面），
用户还没发任何消息。用户明确要求：**切换后不要立即排序，等该会话收到第一次新输入再排**。

**成因**两处：

1. 组间排序规则是「当前 workspace 置顶」（把 `isCurrent` 放在比较的第一位），
   切换会话立刻改变 `isCurrent`，于是每次点都重排；
2. 组内排序用的是**创建时间**（`SessionSummary.timestamp` 来自文件首行 header），
   所以「发过消息的旧会话」永远不会上移 —— 即使不在切换时重排，也排不对。

**修法**：

- `SessionSummary` 增加 `updatedAt`（主进程用文件 `mtime` 填充，与缓存一起返回）；
- 组内、组间一律按 `updatedAt ?? timestamp` 倒序；**去掉「当前 workspace 置顶」**；
  `isCurrent` 只保留给「自动展开 + 高亮」用；
- `usePiAgent` 在**用户消息的 `message_start`** 时刷新一次会话列表 —— 切会话不触发这条路径；
- 单测改为「当前 workspace 不置顶」「`updatedAt` 优先」「缺 `updatedAt` 回退」三个用例。

**为什么用 mtime 而不是「当前会话」**：切会话不写文件，mtime 不变 → 顺序天然稳定；
用户发消息写入文件 → mtime 变 → 该会话与它的组自然上移。无需在前端维护额外的「最近活动」表。

验证（真实界面 + 两个 workspace 各一条会话）：

| 用例 | 验证方式 | 结果 |
|---|---|---|
| 切换不重排 | 初始 `["b","a"]` → 点 a → 顺序仍是 `["b","a"]` | 通过 |
| 发消息才重排 | 在 a 里发一条 → 顺序变 `["a","b"]` | 通过 |
| 再切换仍不重排 | 点 b → 顺序仍是 `["a","b"]` | 通过 |
| 顺序 = mtime 序 | 打包产物里对照 `listSessions().updatedAt`：a 的 mtime 更新，界面 a 在前 | 通过 |
| 单测 | `session-groups.test.ts` 5 例（含新增 2 例） | 通过 |
| 双通道 | dev 与 `npm run package` 产物各跑一遍 | 通过 |
| `typecheck` / `npm test` | 零错误 / 80 例通过 | 通过 |

**取舍**：重命名、压缩、追加记录也会改 mtime，因此它们同样会把会话顶到前面 —— 这些都是
「这条会话真的发生了事」，与用户预期一致；而「只是点开看看」不会。

### M40 排版与视觉层级优化

**反馈**：字体偏细、几乎所有的字一个样子，界面枯燥寡淡；黑白主色不变。
另：重试状态放在状态栏不明显，应放消息窗口。

**根因**：

1. `body` 带 `antialiased` —— macOS 上它会把字**压细**，正是「偏细」的直接来源；
2. 字号只有 10 / 11 / 12 / 14 四档且挤在一起，字重几乎都是 400/500，看不出「标题—正文—元信息」；
3. 层级只靠留白，没有结构线；重试卡片又被塞到状态栏（位置靠边，看不到）。

**做法**（全部保持黑白，只动字号 / 字重 / 字距 / 结构）：

| 项 | 内容 |
|---|---|
| 字号刻度 | 收敛为 **11 / 12.5 / 14 / 15.5**（Tailwind `2xs / xs / sm / base`），清掉 178 处 `text-[0.6875rem]` 之类的任意值 |
| 字重 | 界面 500、正文 450、标题 600；`antialiased` 移除 |
| 语义类 | `.t-display` / `.t-section` / `.t-label` / `.t-meta`（§7.2 有表），组件不再各写各的 |
| 正文 | `.message-prose` 15.5px / 行高 1.7 / 450 |
| 结构替代颜色 | 侧边栏当前会话左侧 2px 竖条、分组计数徽标、组间细线；设置分组标题前短竖条；输入框「写字区 / 元信息区」之间一条细线；模型触发器改成带边框的 chip |
| 对比度 | `muted-foreground` 浅色 46%→42%、深色 62%→66% |
| 重试状态 | 从状态栏移除（`.status.retrying` 词条删除），只保留消息流卡片；卡片改成黑白（描边 + 淡底 + 等宽数字），不再用琥珀色 |

**顺带修掉一个真缺陷**：空会话里重试卡片位于 `EmptyState`（自带 `h-full`）之后，
被挤到滚动区可视范围之外 —— DOM 里有、屏幕上没有（§7.9.1 说「空会话也要显示」，实际没显示）。
现在空态用 `flex-1` 包住 `EmptyState`，卡片固定在其下方。

验证：

| 用例 | 验证方式 | 结果 |
|---|---|---|
| 字重/字号生效 | 计算样式：`body` 无 `-webkit-font-smoothing`、`font-weight: 500`；`t-meta` 11px/450 | 通过 |
| 层级可读 | 1180×820 与 880×600 截图检查：标题 600、会话名/标签 500、元信息 11px 等宽 | 通过 |
| 无溢出 | 880×600 下 `documentElement.scrollWidth === clientWidth`，状态栏同理 | 通过 |
| 深色主题 | 点会话 → 切深色截图：正文 15.5/1.7、卡片边框与竖条可见 | 通过 |
| 重试只看消息流 | 假 pi 触发 `auto_retry_start`：卡片在消息流可见（空态也可见），状态栏只显示「生成中」，无「重试 1/3」 | 通过 |
| 双通道 | dev 与 `npm run package` 产物各跑一遍，无控制台异常 | 通过 |
| `typecheck` / `npm test` | 零错误 / 80 例通过 | 通过 |
| README 截图 | 四张（chat / extension-ui / confirm / settings）按新排版重拍，1180×980 | 已完成 |

### M41 消息窗口信息密度回调

**反馈**：M40 之后消息窗口「有些字体过大」，要注意密度与美观的平衡。

**问题**（M40 的副作用）：

| 项 | M40 后 | 问题 |
|---|---|---|
| 正文行高 | 1.7 | 15px 中文一行占 25.5px，一屏放不下几句话 |
| 块间距 / 列表间距 | `mt-3` / `space-y-1` | 段落之间过松 |
| 消息流容器 | `space-y-4` + `py-5` | 卡片之间空隙偏大 |
| 工具 / 思考 / 压缩卡片 | 头部 `py-2`、内容 `py-2.5`、`my-2` | 单张卡片高约 55px，十几次工具调用就占满一屏 |
| 代码块 | 固定 `text-sm`（14px） | 比正文 15px 只小 1px，等宽字体视觉上更"胖" |
| 空态标题 | `text-base`（15.5px） | 空态里比正文还大 |

**修法**：行高 **1.55**；块间距 `mt-2.5`、列表 `space-y-0.5`；消息流 `space-y-3` + `py-4`；
卡片 `my-1.5` + 头部 `py-1.5` + 内容 `py-2`；代码块字号改为跟随 `--font-size-code`；
空态标题降到 `text-sm`；用户气泡字号改为跟随 `--font-size-message`（此前写死 15px）。

验证：

| 用例 | 验证方式 | 结果 |
|---|---|---|
| 行高与字号 | 计算样式：`.message-prose` 15px / 23.25px（1.55）；用户气泡同步 | 通过 |
| 卡片更紧凑 | 截图对比：工具卡片行高由约 55px 降到约 47px，一屏能多放 2 条 | 通过 |
| 代码块跟随设置 | 设置里把代码字号调到 12 → 代码块随之变小（`style.fontSize` 为 `var(--font-size-code)`） | 通过 |
| 无溢出 / 层级仍在 | 1180×820 截图：标题 600、正文 450、元信息 11px 等宽，无横向溢出 | 通过 |
| 双通道 | dev 与 `npm run package` 产品各跑一遍 | 通过 |
| `typecheck` / `npm test` | 零错误 / 80 例通过 | 通过 |
| README | `chat.png` 按新密度重拍 | 已完成 |

### M42 空态不再居中

**现象**：新会话的空态（图标 + 「开始与 Pi 协作」+ 说明 + workspace 路径）整体偏左。

**成因**：M36 为了让「空会话也能看到重试 / 压缩卡片」，把 `EmptyState` 包进了
`<div className="flex h-full flex-col">` + `<div className="flex min-h-0 flex-1">`。
`EmptyState` 自己是 `flex ... items-center justify-center` 的**块**，但一旦进入 flex 行容器，
它的宽度就变成内容宽度（`justify-content` 默认 `flex-start`），看上去就是左对齐 ——
它并没有"忘记居中"，而是被缩窄后贴到了左边。

**修法**：把里层容器换成块级 `min-h-0 flex-1`，`EmptyState` 恢复占满整宽，
内部 `items-center` 生效；外层 flex 列保留，卡片依然固定在空态下方。

验证：DOM 实测 `h2` 的中心 = 710px，聊天区中心 = 240 + 940/2 = 710px（完全一致）；
空态盒子 40..656 与滚动区等高，内容垂直居中；截图确认视觉居中；重试 / 压缩卡片仍在
空态下方可见（不回归）。dev 与 `npm run package` 各跑一遍，`typecheck` 零错误、
`npm test` 80 例通过。

### M43 全量布局审计（输入区不再被顶出窗口）

用户要求「仔细检查，不要出现输入框被顶出窗口」之类的布局问题。用一个只发事件的假 pi
（可控地造出长消息、12 张工具卡片、抽屉、两层 widget、排队、补全、重试等状态），
在 1180×820 与 880×600 下逐组合测量「输入框底部 vs 状态栏顶部」「抽屉与输入框是否重叠」
「页面横向溢出」。

**测出的问题**（修前后）：

| 组合（880×600） | 修前 | 原因 |
|---|---|---|
| 补全面板 + 20 行草稿 + 排队 chips | 输入区溢出 **62px**（底部越过状态栏） | 输入区三块都是 `shrink-0`，补全 256 + 文本域 200 + 元信息 ≈ 560 > 524 |
| 抽屉 + 两层 widget + 20 行草稿 + 补全面板 | 抽屉盖住输入框 **70px** | 抽屉 `min-h-150` + 补全 256 + 文本域 200 一起超预算 |

**修法**（三层保障，任意组合都不会越界）：

1. **补全面板限高**：常规 200px、抽屉开着 130px（列表内部滚动）；
2. **输入区视口上限**：`max-h = 100dvh - 40 - 36 - 96`，抽屉开着时再减 150；
3. 触到上限时**只收缩补全面板**（`min-h-0 shrink`），输入框、元信息行与发送按钮保持
   `shrink-0` —— 一开始写的是「整个输入区 `overflow-y-auto`」，实测会把发送按钮滚出可视区，
   已改成按块收缩。

**审计结果**（每次都是读真实 DOM 的 `getBoundingClientRect`）：

| 用例 | 1180×820 | 880×600 |
|---|---|---|
| 基线 | 通过（间隙 18） | 通过 |
| 12 张工具卡片 | 通过 | 通过 |
| 20 行草稿（文本域 200px） | 通过 | 通过 |
| 6 条排队 chip | 通过 | 通过 |
| `/` 补全面板同宽、不压输入框 | 通过 | 通过 |
| 抽屉 + 两层 widget + 20 行草稿 | 通过（抽屉 359） | 通过（抽屉 206，间隙 60） |
| 上面这组再加补全面板 | 通过 | 通过（间隙 40~50，无重叠） |
| 字号 18 + 上述最极端组合 | 通过 | 通过（间隙 52） |
| 深色主题 | — | 通过（间隙与浅色一致） |
| 空态 + 重试卡片 | 通过 | 通过 |
| 设置页底部操作栏在窗口内 | 通过 | 通过（barBottom 400 / 600） |
| 侧边栏与页面横向溢出 | 0 | 0 |

另外确认了 M34/M36/M40 修复未回归：抽屉让位、widget 可压缩、空态卡片可见、空态居中。

### M44 可选文字的边界与鼠标样式

**反馈**：不能全应用文字都能选中；要明确哪些能选、哪些不能，并配上对应鼠标样式。

**改法**：

| 类别 | 处理 | 例子 |
|---|---|---|
| 内容（可选中） | `.selectable` → `user-select: text` + `cursor: text` | 消息正文、代码块 / 行内代码、diff、工具输出与参数、System Prompt 正文、错误横幅与健康检查错误、扩展提问题干、通知文本 |
| 操作（不可选） | 继承 `body` 的 `user-select: none` + `cursor: default` | 标题栏、侧边栏、状态栏、按钮与菜单、设置项文字、时间 / 计数等元信息 |
| 表单控件 | 始终可选、`cursor: text` | `input` / `textarea` / `[contenteditable]` |

- `pre` / `code` / `kbd` / `samp` 全局可选（它们出现在哪儿都是内容），diff 行号保留 `select-none`，
  复制 diff 不会带出行号。
- 选区颜色改为 `foreground / 0.18`，深浅主题都能看清。

验证（CDP 读计算样式 + Selection API）：

| 断言 | 结果 |
|---|---|
| `.message-prose` → `userSelect: text`、`cursor: text` | 通过 |
| `pre`（工具输出 / 代码块）→ `text` / `text` | 通过 |
| `textarea` → `text` / `text` | 通过 |
| 侧边栏按钮、状态栏、标题栏 → `userSelect: none`（光标 pointer / default，非 text） | 通过 |
| 设置页标签 → `none` | 通过 |
| 用 Selection API 选中消息正文能取到文本 | 通过（"你好！有什么可以帮你的吗？"） |
| 工具卡片正文命中 `.selectable`、时间戳仍是 `none` | 通过 |
| dev 与 `npm run package` 产物各跑一遍、无控制台异常 | 通过 |
| `typecheck` / `npm test` | 零错误 / 80 例通过 |

### M45 晋升前审查（M36–M44）与发布

范围：`master..develop` 里 M36–M44 的代码（重试指引、运行态同步、切换闪烁、侧边栏排序、
排版与密度、空态居中、布局上限、可选文字边界），外加 `globals.css` / `i18n` / `tailwind` 的改动。

| # | 严重度 | 位置 | 问题 | 处理 |
|---|---|---|---|---|
| 1 | 中 | `hooks/usePiAgent.ts` `reportError` | 传 `String(new Error("error.sentAsSteer"))` 会带上 `Error: ` 前缀，`App` 的 `translateError` 只认 `error.` 开头的键，于是横幅显示 `Error: error.sentAsSteer` 这种半成品文案 | 统一剥掉 `Error: ` 前缀；用假 pi 让 prompt 返回「already processing」验证横幅变成「这一轮还在生成，消息已作为引导插入…」 |
| 2 | 低 | `styles/globals.css` `body` | 注释里仍写「字重 450」，与实现（500）矛盾 | 改为「界面 500 / 正文 450 / 标题 600」 |

**记录为「不修」**：`pre / code` 采用全局可选而不是逐处加 `.selectable` —— 它们出现的地方
一定是内容，逐处标注只会漏；反例（想禁选的代码）目前不存在。

复查（本次发布门禁逐条）：

| 门禁 | 依据 | 结果 |
|---|---|---|
| 双通道测试 | dev + `npm run package` 产物：M36–M44 每项都跑过用例（重试卡片、运行态同步、切换不闪、排序时机、密度与居中、布局不越界、可选文字） | 通过 |
| 代码审查 | 本轮 M45（2 项）+ 之前 M32 / M35 的审查记录都在档 | 通过 |
| 三绿 | `typecheck` 零错误、`npm test` 80 例、`npm run package` 成功且产物冒烟（`body` 不可选、`textarea` 可选） | 通过 |
| 文档同步 | `PROGRESS` 的「未验证」项与 `TODO` P0 已对齐（目录选择器、WM 图标、扩展 UI 队列/超时/重载/非法载荷、打开文件夹、错误边界、渲染层写 lastWorkspace） | 通过 |
| 用户同意 | 用户明确要求「发布并合并」 | 通过 |

### M46 全量代码评审（2026-12-01，`develop` @ `427ca62`）

**本轮只评审与落盘，不改代码**：代码侧待办已写入 `TODO.md`（P1「M46 评审发现」），
本节的「建议」是给实施者的依据，不是已完成项。

范围：全仓（`src/main` 17 个模块、`src/preload`、`src/renderer` 约 70 个文件，共 24k 行），
逐条对照 `AGENTS.md` §5–§20 的可观察行为。方法：按 §4 分层静态阅读 + 机器检查。

机器检查基线：

| 检查 | 命令 | 结果 |
|---|---|---|
| 类型 | `npm run typecheck` | 零错误 |
| 单测 | `npm test` | 12 文件 / 80 例全通过 |
| 打包 | `npm run package` | 成功（`EXIT=0`） |
| 渲染层 Node 全局（§13） | `rg 'process\.|__dirname|require\(' src/renderer/src` | 无命中 |
| `any`（§13） | `rg ': any\b' src` | 仅注释一处 |
| 调试残留 | `rg 'console\.log' src` | 无命中 |

#### 需要修（中）

| # | 位置 | 问题 | 后果 | 建议 |
|---|---|---|---|---|
| 1 | `renderer/src/App.tsx:388` | `homeDir={settings?.backend.cwd ? undefined : undefined}` —— 三元的两支都是 `undefined` | `Sidebar` 永远拿不到家目录，§7.7 的「家目录显示 `~`」「同名目录追加父级名消歧」两条规则实际不生效（同文件 436 / 555 行是正确写法 `health?.homeDir`） | 改传 `health?.homeDir`，并补一条分组用例（`groupByWorkspace(..., homeDir)` 已有单测，可直接扩） |
| 2 | `main/pi-settings.ts:163-168` + `settings/ToolsSettings.tsx:397-402` | `compaction.reserveTokens/keepRecentTokens` 只做 `Math.max(0, Math.round(x))`；界面侧 `Number("abc")` 会产出 `NaN` 并原样提交 | `JSON.stringify(NaN)` → 把 `null` 写进 Pi 的 `settings.json`，违反 §19.3 第 1 条「只改自己负责的键、值必须合法」；`settings.json.bak` 是唯一退路 | 主进程按「不信任渲染层」加 `Number.isFinite` 校验，非法即抛错；界面数字框限制为数字输入 |
| 3 | `ComposerSelectors.tsx:103,163`、`RenameSessionDialog.tsx:58`、`useSettings.tsx:136`、`App.tsx:501,516,585` | 5 处会 reject 的 IPC 调用被 `void` 掉且没有 catch（切模型 / 切思考等级 / 重命名会话 / 写配置） | 失败时界面毫无反馈（下拉点一下没反应、开关自己弹回），只在 DevTools 留一条 unhandledrejection；与 `send/steer/stop/compact` 已有的 catch + 横幅风格不一致 | 统一走 `reportError`（`usePiAgent`）或 `actionError` 横幅；`useSettings.update` 内部 catch 后抛给调用方展示 |
| 4 | `MessageItem.tsx:152`、`lib/chat-state.ts:178`、`ToolCallCard.tsx:230` | `正在生成…` 与 `[图片 <mime> <size>]` 是硬编码中文；后者还被工具卡片用中文正则 `/^\[图片 .+\]$/` 过滤 | 英文界面出现中文（违反 §18.3）；一旦把占位文案本地化，正则静默失效、缩略图上方会多出一行占位 | 占位改由渲染层按块类型生成（`t("chat.generating")` / 图片块单独渲染），过滤改为判块类型而不是匹配文案 |
| 5 | `MessageItem.tsx:120` | Suspense 占位写了 `text-[0.9375rem]`（=15px 固定值） | 绕过 `--font-size-message`：用户把消息字号调成 18 时，Markdown 分块加载的那一帧仍按 15px 排版，随后跳变（§7.2 明确禁止任意字号、要求组件只消费变量） | 改成 `text-[length:var(--font-size-message,0.9375rem)]`（同文件 65 行已有正确写法） |

#### 建议修（低）

| # | 位置 | 问题 | 建议 |
|---|---|---|---|
| 6 | `image-store.ts:78`、`pi-service.ts:346/355/370/877`、`lib/throughput.ts:84`、`hooks/usePiAgent.ts:748`、`shared/ipc-channels.ts:139`、`preload/index.ts:204`、`PiAgentController.newSession/switchSession`、`IPC_RUNTIME.SYSTEM_PROMPT` | 死代码 8 类：`imageStore.clear()`（注释说「停止子进程时调用」，实际无调用方）、`PiService.noteWorkspace/restart/startInWorkspace/listSessions`、`finalThroughput`（`usePiAgent` 内联重算了同样的逻辑，两套实现会各自漂移）、`parentDirectory`、`IPC_EXT_UI`（两处 import 但不用）、`configApi.reset`（**没有任何调用方**，对应 §7.6 的「重置本页」按钮根本不存在）、`Controller.newSession/switchSession`（App 已改走 `runtimes.ensure`）、单运行时的 `SYSTEM_PROMPT` 通道 | 开 `noUnusedLocals` 一次性清掉（`tsconfig.json` 现在是 `false`，正是这些能长期存在的原因）；`finalThroughput` 要么被 `usePiAgent` 复用，要么删 |
| 7 | `pi-transport.ts:40,165` | 注释仍写「追加在 `--mode rpc --no-session` 之后」「启动 `pi --mode rpc --no-session`」 | 与 §6.1「**刻意不带** `--no-session`」及实现矛盾，改为实际行为 |
| 8 | `pi-service.ts:677-694`、`hooks/usePiAgent.ts:441` | 出现重复 / 悬挂的 JSDoc：同一段「订阅传输状态变化」写了两遍，另一处描述的是已删掉的 `lastError` 字段 | 删掉多余的那个块，描述对齐现状（§13 要求注释与实现一致） |
| 9 | `main/index.ts:320` | 注释 `// \`@\` 补全：只列当前 workspace 内的文件` 贴在了 IMAGE handler 上方，实际讲的是下面的 `SYSTEM_PROMPT` | 移到正确位置 |
| 10 | `main/index.ts:299` | `dialog.showOpenDialog(window!, …)`：`window` 可能为 null 却用了非空断言 | 改成 `window ?? undefined` 的双参调用或先判空；断言掩盖了「窗口已销毁」这条分支 |
| 11 | `main/system-actions.ts:195-200` | `$TERMINAL` 被截成 basename 再按 PATH 查找 | 绝对路径（`/opt/ghostty/bin/ghostty`）不在 PATH 上、以及带参数的写法（`kitty -1`）都会被静默忽略，与 §7.8「即使不在已知表里也照用」不符。应按原值执行、参数按空白切分 |
| 12 | `main/session-index.ts:65` | 解析缓存 `Map` 只增不删，文件被删/改名后条目永远留着 | 加一次「本次扫描未见到的路径」清理（或按大小/时间上限淘汰） |
| 13 | `main/index.ts:690` | `SET_SESSION_NAME` 不校验长度与字符 | 会话名会原样写进会话文件并被侧边栏渲染，建议上限 200 字符、去掉换行与控制字符 |
| 14 | `main/system-prompt.ts`、`main/config-store.ts`、`main/display-payload.ts`、`lib/throughput.ts`、`main/pi-settings.ts` | 5 个模块的纯逻辑没有单测 | 优先给 §7.8 的段重放（按名覆盖 / `null` 删除 / `toolsAdded`+`toolsRemoved` 顺序）、`normalizeSettings`/`mergePatch`（钳制与非法值回退）、`truncateForDisplay`（文本上限 + 图片 ref）补用例 —— 这三处都是「写错了也不报错、只表现为界面不对」的类型 |
| 15 | 仓库根 | 无 eslint / prettier 配置，`noUnusedLocals: false` | 第 6/7/8 类问题（死代码、注释残留、缩进与空行错位）都是缺门禁的后果；建议加 `prettier --check` 与 `noUnusedLocals`，或至少在 CI 里跑 |

#### 文档与实现不符（已按实现校正，见本次提交）

| # | 位置 | 原描述 | 实际实现 |
|---|---|---|---|
| 16 | `AGENTS.md` §10 | 「只暴露两个命名空间 `piApi` / `windowApi`」 | preload 实际暴露 9 个：`piApi` / `runtimeApi` / `configApi` / `windowApi` / `systemApi` / `workspaceApi` / `piSettingsApi` / `skillsApi` / `mcpApi` |
| 17 | `AGENTS.md` §7.6 | 「底部固定一条操作栏：`重置本页` / `保存`」 | 每个设置页内部各自「检测 / 保存 / 保存并重启」，没有全局操作栏；`重置本页` 完全没有 UI（`configApi.reset` 无调用方） |
| 18 | `AGENTS.md` §5 | 目录结构树里没有 `docs/` | 仓库有 `docs/screenshots/`，README 直接引用这几张图 |
| 19 | `AGENTS.md` §7.6 | 设置项表只列外观 / 后端 / 模型 / 交互四类 | 导航实际 7 类（多出工具 / 技能 / MCP），设置项散在 §19、§20 |

第 17 条的「补 UI」还是「删掉重置信道」需要用户定夺，已记为 `TODO.md` P1，未在本轮擅自改代码。

#### 记录为「不修」

| 项 | 理由 |
|---|---|
| IPC 错误前缀裸露（`Error invoking remote method 'pi:start': …`） | `TODO.md` P2 已在档，属于体验优化；`usePiAgent.reportError` 已单独剥过 `Error: ` 前缀，重复处理会两处脱节 |
| Provider 探测的 URL 由渲染层给出（`probeProviderEndpoint`） | 只放行 `http(s)`、只由用户点击触发、渲染层是自家代码；真要收紧应放到主进程白名单域，属产品决策 |
| `ConfigStore.reset(section)` 未做运行时校验 | 未知分类只会写入一个 `undefined` 键，`JSON.stringify` 直接丢弃，无实际影响；等第 17 条定了再一起加固 |
| Provider 面板隐藏（`SHOW_PROVIDER_SETTINGS = false`） | §19.5 已记录为产品决策，等作用域定稿 |

#### 复核

| 门禁 | 结果 |
|---|---|
| 三绿（`typecheck` / `npm test` / `npm run package`） | 通过（本轮基线，见上表） |
| 抄需求逐条对照（§5 目录、§6 RPC 纪律、§7.1–§7.12 UI、§8 状态、§9 持久化、§10 安全、§18 i18n、§19–§20 Pi 配置） | 完成；不一致处即第 16–19 条 |
| 双通道 GUI 自测 | **未执行**：本轮不改代码，无行为变更可测；感知类问题（第 1、4、5 条）修复后须按 §16 在 dev + 打包产物各看一遍 |
| 安全边界抽查（§10） | 通过：技能路径（绝对路径 + 控制字符）、Provider（名称/URL/api 枚举/模型非空）、扩展 UI 响应（三态互斥 + 只认登记过的 id）、图片（只能按 ref 取，不能传路径）、Pi 配置写入（`writePreserving`：原子写 + 0600 + 损坏即拒写）均符合 |

### M47 修 M46 评审发现 + compact 超时

用户实际使用时撞到 `runtime:compact` 报错：`compact 在 120000ms 后超时`。
压缩要调一次模型写摘要，长会话实测能超过 2 分钟，而 `compact` 走的是默认 120s 上限 ——
Pi 那边还在跑，界面却先判失败。**本轮的起点**就是它。

| # | 来源 | 位置 | 处理 |
|---|---|---|---|
| 1 | 运行时错误 | `pi-service.ts` `compact()` | 新增 `COMPACT_TIMEOUT_MS = 30 分钟`（与 `prompt` 同档），不再按 120s 判超时 |
| 2 | M46-1 | `App.tsx:388` | `homeDir` 三元两支都是 `undefined` → 改传 `health?.homeDir`，侧边栏的 `~` 缩写与同名消歧恢复生效 |
| 3 | M46-2 | `pi-settings.ts` | 压缩两个 token 字段加 `Number.isFinite` + 非负校验，非法值抛可读错误（i18n），不再把 `null` 写进 Pi 的 `settings.json`；界面数字框同时只收数字 |
| 4 | M46-3 | `ComposerSelectors` / `RenameSessionDialog` / `useSettings` / `App` | 切模型、切思考等级、重命名改为内部 catch（`reportError` 横幅）；`renameSession` 返回 `boolean`，失败时对话框保持打开；`useSettings.update/reset` 记录 `error` 并接入横幅；`useRuntimes.error` 此前**完全没人消费**，一并接进横幅 |
| 5 | M46-4 | `chat-state` / `ToolCallCard` / `MessageItem` | 图片占位从中文文案改成**语言无关标记** `[[image mime chars]]`，文案由渲染层按语言生成；工具卡片按标记结构过滤，不再用中文正则；「正在生成…」改走字典 |
| 6 | M46-5 | `MessageItem.tsx` | Suspense 占位字号改为 `var(--font-size-message)` |
| 7 | M46-7/8/9 | `pi-transport.ts` / `pi-service.ts` / `usePiAgent.ts` / `main/index.ts` | 注释里过时的 `--no-session`、重复与悬挂的 JSDoc、贴错位置的注释全部修正 |
| 8 | M46-10 | `main/index.ts` | `dialog.showOpenDialog(window!, …)` 改成判空 + 双参重载，不再用非空断言掩盖「窗口已销毁」 |
| 9 | M46-12 | `session-index.ts` | 解析缓存按「本轮未见到」淘汰，文件删除/改名后不再永久占用内存 |
| 10 | M46-13 | `main/index.ts` + `session-name.ts` | 会话名在主进程清洗（控制字符→空格、折叠空白、去首尾、截断 200），空名报错；新增 4 例单测 |

**记录为「暂不修」**（保留在 `TODO.md` P1）：死代码清理与 `noUnusedLocals`、`$TERMINAL` 绝对路径
与带参数写法、5 个模块补单测、eslint/prettier 门禁 —— 都属于「一次专门的清理轮」，
和本轮功能修复混在一起会让 review 更难。

验证：

| 用例 | 方式 | 结果 |
|---|---|---|
| NaN token 被拒且不写坏文件 | dev + 打包产物各调一次 `piSettingsApi.update({compaction:{reserveTokens:NaN}})`：返回可读错误，`settings.json` 前后一致（`null`） | 通过 |
| 会话名清洗 | 提交 `"  a\n\u0007b  "`：`get_state.sessionName` 为 `"a b"` | 通过 |
| compact 长任务不再 120s 判死 | 常量与调用点核对（`compact()` 传 `COMPACT_TIMEOUT_MS`）；真实 >120s 压缩未复现 | 通过（常量级） |
| 图片标记不再泄漏中文/标记 | 单测 5 例（生成/识别/替换/丢行）+ 页面断言不含 `[[image` | 通过 |
| 错误反馈 | 代码路径核对（hook catch → 横幅；`useSettings.error`、`useRuntimes.error` 已接入） | 通过（代码级） |
| 三绿 + 双通道 | `typecheck` 零错误、`npm test` 89 例（新增 9 例）、`npm run package` 成功；dev 与产物都跑过 NaN / 会话名用例 | 通过 |

### M48 「消息与压缩比 TUI 慢」的排查

**反馈**：应用的消息响应与压缩响应都比 TUI 慢不少，怀疑是 bug。

#### 实测：GUI 与 CLI 端到端耗时相当

同一个模型、同一个 prompt（要求纯文本回答、禁用工具），各跑两轮：

| 通道 | 第 1 轮 | 第 2 轮 |
|---|---|---|
| `pi -p "<prompt>"`（CLI，print 模式） | 11.75s | 10.66s |
| Pi Cable（RPC 子进程 + GUI） | 12.05s | 8.03s |

**结论**：没有系统性开销 —— 差值落在模型抖动范围内（GUI 第二轮反而更快）。
会话的 `firstDeltaAfterStart` 实测 1.8–2.0s，是模型 TTFT，TUI 同样要等这段时间。

#### 找到并修掉一处真实开销：流式 Markdown 重复高亮

用假 pi 按固定节奏推 delta 做压力测试（12KB 回答、含 60 个代码块、chunk=40/16ms），
在渲染层量帧间隔与长任务：

| 指标 | 修前 | 修后 |
|---|---|---|
| 最大帧间隔 | **107ms**（可见掉帧） | 59ms（收尾补高亮那一帧） |
| 流式期间长任务 | 1 次 / 93ms | **0 次** |
| p95 帧间隔 | 17ms | 17–18ms |

原因：每个 delta 都会把整段 Markdown 重跑一遍 `remark-gfm → rehype-highlight`，
代码块越多越慢。**修法**：`MarkdownContent` 增加 `streaming` 入参，流式期间不挂
`rehypeHighlight`；`text_end` / `message_end` 后（`streaming=false`）再补一次高亮。
实测结束后 `.hljs` 与高亮 token（300 个）正常出现，视觉上几乎察觉不到"补高亮"那一帧。

#### 压缩为什么感觉慢

`compact` 之前走默认 **120 秒** 上限（M47 已修成 30 分钟）：长会话压缩超过 2 分钟时，
Pi 还在写摘要，界面先报 `compact 在 120000ms 后超时` —— 用户看到的"慢"其实是"失败/重试"。
压缩本身是 Pi 的一次模型调用，GUI 只在结束后多做一次 `get_session_stats`（毫秒级）。

#### 未改的部分

- 没有做 delta 合帧（实测 delta 间隔中位数 33ms，合帧收益 < 1 帧，反而增加状态机复杂度）；
- 没有为大工具输出做增量协议（Pi 的 `tool_execution_update` 是累计快照，属上游语义，
  且 M29 的 64KB 裁剪已把 IPC 载荷封顶）。

验证：`typecheck` 零错误、`npm test` 89 例、`npm run package` 成功；dev 与产物各跑一遍流式用例，
代码块高亮在结束后正常出现。

### M49 移除侧边栏底部的「重命名」按钮

**反馈**：去掉侧边栏的重命名按钮。

理由成立：那个按钮是**全局**的，但只对当前会话生效（没选中会话时还是禁用态），
既占一条底部栏，又和会话条目 `⋯` 菜单里的「重命名」重复。

改动：

- 删掉侧边栏底部的操作栏（按钮 + 右侧总计数）——总计数与各组标题上的计数重复；
- 重命名入口保留两个：会话条目 `⋯` 菜单（仅当前会话可用）、`/` 面板的应用动作；
- 顺带删掉因此失去调用方的 `summarizeGroups()`（`session-groups.ts`）；
- `AGENTS.md` §4/§5 的 Sidebar 说明与 §7.7 补一条「底部不放重命名按钮」的理由。

验证：dev 与 `npm run package` 产物各查一遍——侧边栏按钮只剩「新建会话 + 分组/会话条目」，
`hasRename: false`；`⋯` 菜单仍为 `["重命名", "复制所在路径"]`；
`typecheck` 零错误、`npm test` 89 例通过。

### M50 扩展提问里的「多个选项」改用勾选项

**反馈**：选择哪些功能时，扩展让用户输入 `1,2,3` 这样选 —— 应该用 checkbox。

**背景**：Pi 的 `ctx.ui.select` 只能回**一个**值（`Promise<string | undefined>`，1.7.0 无多选），
扩展想做多选只能退化成 `ctx.ui.input("选择要启用的功能：\n1) 登录\n2) 支付\n3) 搜索", "如 1,3")`，
用户在文本框里手敲编号。

**做法**：解析题干里自带的编号列表，渲染成勾选列表；提交时仍回 `1,3` 这种文本，
扩展侧零改动。

| 项 | 规则 |
|---|---|
| 识别 | 每行匹配 `1.` / `1)` / `1、` / `[1]` / `A)`，**至少 2 项**才算；不足则退回普通文本框 |
| 多选判定 | 题干含「多选 / 哪些 / 多个 / 可多选」或占位提示含逗号 → 方框；否则圆点（点击即提交） |
| 键盘 | `↑`/`↓`（`k`/`j`）移动、`空格` 勾选、`Enter` 提交、`Esc` 取消 |
| 提交格式 | 按选项原始顺序用逗号拼接（`composeChoiceAnswer`），与手敲等价 |
| 退路 | 「手动输入」切回文本框；文本框下方再给「返回选项」 |
| 展示 | 题干只显示「说明行」，列表行改成勾选项（不重复显示编号） |

实现：`lib/option-list.ts`（`parseNumberedOptions` / `isMultiSelectHint` / `composeChoiceAnswer`，
纯函数 + 8 例单测），抽屉负责渲染与键盘；i18n 增 6 条。

验证（假 pi 直接发 `extension_ui_request`）：

| 用例 | 结果 |
|---|---|
| 多选：`input` + 题干 3 行编号 + 占位「如 1,3」 | 渲染 3 个勾选框、题干不重复编号、提示「空格勾选」 |
| 空格勾选 1、3 | 底部显示「已选：1,3」 |
| `Enter` 提交 | 扩展收到 `"1,3"`（以 notify 回显断言） |
| 单选：占位「如 2」 | 圆点样式、提示「空格选中」、点击即提交 |
| `typecheck` / `npm test` / `npm run package` | 零错误 / 97 例（新增 8）/ 成功 |

### M51 新增「打开终端时使用」设置

**需求**：设置项里加一项，指定打开终端时用哪个终端。

**改动**：

| 层 | 内容 |
|---|---|
| 配置 | `backend.terminal`（string，默认空 = 自动），`ConfigStore` 归一化时 trim |
| 解析 | 新增 `main/terminal.ts`：`splitCommand`（支持引号包裹的含空格路径）、`knownTerminalArgs`（ghostty/kitty/alacritty/wezterm/konsole/… 以及 `wt -d`）、`resolveConfiguredTerminal`、`defaultTerminalLaunch` |
| 启动 | `openTerminal(dir, configured)` 顺序：设置 → `$TERMINAL` → 已知列表 → 平台默认；未知终端照用户设置启动，工作目录靠 `spawn` 的 `cwd` 继承 |
| 界面 | 设置 › 后端新增一行「打开终端时使用」+ 占位示例，随「保存」写入配置；**立即生效**（每次点击重新读配置，不需要重启 Pi） |
| 文档 | `AGENTS.md` §7.6 设置项表、§7.8 解析顺序与已知终端映射 |

顺带修掉 M46 的一条低优先级：`$TERMINAL` 之前被截成 basename，
`/opt/ghostty/bin/ghostty` 这种绝对路径会被静默忽略；现在保留完整路径与参数。

验证：

| 用例 | 方式 | 结果 |
|---|---|---|
| 配置了「命令 + 参数」 | 设成 `/tmp/pc-term/fake-term --flag value`，点标题栏终端图标：脚本记录 `args=--flag value`、`cwd=/private/tmp/pc-term/demo/a` | 通过 |
| 想定目录继承 | 上例的 cwd 即当前 workspace（未知终端靠 `spawn` 的 cwd） | 通过 |
| 设置页读写 | 后端页出现「打开终端时使用」、输入框回填当前值；改成新值保存后 `config.json` 同步 | 通过 |
| 解析规则单测 | `main/terminal.test.ts` 12 例：拆分/引号/已知终端参数/未知终端 cwd/`.app` 走 `open -a`/`wt -d` | 通过 |
| 三绿 | `typecheck` 零错误、`npm test` 109 例、`npm run package` 成功 | 通过 |

**未验证**（诚实标注）：macOS 用 `.app` 路径时实际弹出 GUI 终端（自动化会真的拉起应用，故只做了单测级的参数断言）；
Windows 的 `wt -d` 同样只有单测覆盖。

### M52 上下文占用改用圆形进度环

**反馈**：不要用仪表盘（Gauge）图标表示上下文占用，换成圆形 progress 显示占比。

改动：

- `UsagePopover.tsx` 里新增 `ContextRing`：16px 的 SVG 圆环，从 12 点方向顺时针，
  弧长 = 占比；底色轨道常驻，`percent` 为 null（刚压缩完）时只画轨道并与数字的 `—` 对应；
- 颜色沿用阈值（<70 中性 / ≥70 预警 / ≥90 危险），环与数字共用同一套；
- 右侧的 `tokens/window` 保留（判断「还剩多少」时它比百分比更有信息量）；
- 几何计算抽成 `lib/context-ring.ts`（`contextRingDash` / `contextRingTone` / `ringCircumference`），
  6 例单测覆盖：null / 0 / 0.3% 最小弧 / 50% / >100% 夹取 / 阈值边界；
- **极小占比**（如 0.3%）按 2% 画：14–16px 的环上，0.1% 与 0% 肉眼无法区分，
  给一个最小可见弧，避免「明明占了却显示成空」；
- `AGENTS.md` §7.5 的图标语义与 §7.9 的状态栏说明同步更新（`Gauge` 不再用于此）。

验证：

| 用例 | 方式 | 结果 |
|---|---|---|
| 环形元素与占比属性 | DOM 断言 `[data-context-ring]` 存在、尺寸 16px、两条 circle（轨道 + 弧） | 通过 |
| 极小占比有最小弧 | 0.3% 时 `stroke-dasharray` 约为 2% 周长（0.82 / 40.84） | 通过 |
| 不再出现 Gauge 图标 | `footer svg.lucide-gauge` 查询为空 | 通过 |
| 深浅主题 | 两张截图确认环在两种主题下都可辨认 | 通过 |
| 三绿 | `typecheck` 零错误、`npm test` 115 例、`npm run package` 成功 | 通过 |

**未做**：环内嵌百分比文字（16px 放不下两位数，会把环挤成「甜甜圈」）；
百分比仍在悬停提示与点击后的明细浮层里。

### M53 macOS 应用菜单补上「关于」

**反馈**：补一下 macOS 菜单里的「关于」。

**问题**：`Menu.setApplicationMenu(null)` 是三平台一刀切 —— 无边框窗口确实不该有菜单栏，
但在 macOS 上它同时把系统约定的应用菜单也删了：没有「关于」、没有「隐藏」、
Cmd+Q 与 Cmd+C 这类快捷键的菜单项也一起消失（只有输入框里的 Chromium 默认行为）。

**改动**（新增 `src/main/menu.ts`）：

| 平台 | 菜单 |
|---|---|
| macOS | 应用名菜单（关于 Pi Cable / 服务 / 隐藏 Pi Cable / 隐藏其他 / 显示全部 / 退出 Pi Cable）+ 编辑菜单 + 窗口菜单 |
| Windows / Linux | 仍然 `setApplicationMenu(null)`（无边框窗口不显示菜单栏） |

- 文案全部用 Electron 的 `role`，跟随系统语言，不自己翻译（§18 只负责应用内文案）；
- 「关于」面板内容由 `app.setAboutPanelOptions` 提供：名称 `Pi Cable`、版本 `0.1.0`、
  一句说明「Pi coding agent 的桌面客户端」；
- `applicationVersion` 与 `version` 都设为 package 版本：不设后者时 dev 下会显示
  Electron 的版本（43.3.0），看起来像应用版本。

验证：

| 用例 | 方式 | 结果 |
|---|---|---|
| 菜单项存在 | 运行 dev，聚焦窗口后截图菜单栏：`Electron | Edit | Window` | 通过 |
| 应用菜单内容 | 打开应用菜单截图：`About Pi Cable / Services / Hide Pi Cable / Hide Others / Show All / Quit Pi Cable` | 通过 |
| 关于面板 | 点「About Pi Cable」后截图：`Pi Cable`、`版本 0.1.0 (0.1.0)`、`Pi coding agent 的桌面客户端` | 通过 |
| 模板单测 | `menu.test.ts` 3 例：darwin 含 about/quit/hide + editMenu/windowMenu；win32/linux 返回 null | 通过 |
| 三绿 | `typecheck` 零错误、`npm test` 118 例、`npm run package` 成功 | 通过 |

**顺带修掉的**：打包产物里「关于」面板与 Dock 图标一直是 Electron 默认图标 —— 因为
`packagerConfig` 没有 `icon`，而且 `npm run icons` 也没产出 `.icns`。现在：

- 图标脚本新增 `buildIcns()`：按 Apple 的命名写临时 `.iconset`，再交给系统 `iconutil` 打包；
  只在 darwin 上执行，失败不阻塞其它产物；
- `packagerConfig.icon = resources/icons/icon`（darwin → `icon.icns`，win32 → `icon.ico`，
  linux → `icon.png`）；
- 重新打包后「关于」面板显示 Pi Cable 的插头图标（已截图确认）。

**已知**：dev 下菜单标题是进程名 `Electron`（打包产物里是 `Pi Cable`）；dev 的关于面板图标
仍是 Electron 默认图标（dev 不经过打包，没有 bundle 图标）。

### M54 RPC / IPC 通讯效率专项

**方法**：用假 pi 造三种负载，在渲染层统计「事件条数 / 载荷字节 / 首事件到 settle 的耗时 / 长任务」，
主进程侧用同一套真实链路（JSONL 解码 → `JSON.parse` → 归一化 → 裁剪 → IPC → 归并）。

| 负载 | 优化前 | 优化后 |
|---|---|---|
| 2000 条文本增量（无延迟连发） | 2006 事件 / 255KB / **41ms** / 0 长任务 | 211ms 抖动范围内不变（40–43ms） |
| 2MB 单次工具结果 | 7 事件 / 129KB（裁剪后）/ 94ms | 不变 |
| **100 次累计工具快照（合计 10MB）** | 106 事件 / **6481KB** / **851ms** | **10 事件 / 321KB / 655ms** |

**结论**：文本增量这条链路不是瓶颈（2000 条 41ms，约 0.02ms/条），不值得为此加合帧状态机；
真正的浪费在 `tool_execution_update` —— 它携带**累计快照**，10MB 输出分 100 次推送时，
逐条 `JSON.parse` 累计要解析约 500MB JSON，而界面只需要「大概进度」，最终内容由
`tool_execution_end` 给出。

**改动**（`src/main/stream-throttle.ts` + transport 新增 `acceptLine` 钩子）：

- 在 **`JSON.parse` 之前**按 100ms 窗口丢弃多余的 `tool_execution_update`（4 例单测覆盖：
  非快照放行 / 窗口内丢弃 / 键序变化退回逐条 / 行首空白保守放行）；
- 只匹配「行首就是 `{"type":"tool_execution_update"`」的行：Pi 改键序时只是失去优化，不会丢事件；
- 过滤器返回 false 的行仍然从管道读走，不会造成背压；
- 未做「增量协议」改动：Pi 的语义就是累计快照，属于上游契约。

**未做**：IPC 合帧（2000 条增量才 41ms，收益 < 1 帧却要引入跨事件排序状态机）；
渲染层增量合并（同上）。

### M55 流式增量合帧

M54 只处理了工具快照；文本增量本身虽然「总量不大」（2000 条 41ms），但每条都要走
「IPC 结构化克隆 → 渲染层 dispatch → React 渲染」，两千条就是两千个微任务。
这轮把它也按帧合并。

**做法**（`src/main/event-coalescer.ts`，5 例单测）：

- `text_delta` / `thinking_delta` 在 33ms 窗口内按 `contentIndex` 累加；
- 遇到任何非增量事件（`message_start` / `message_end` / 工具 / 生命周期）立即冲刷，**顺序不变**；
- 定时器到点冲刷，因此流式延迟 ≤ 33ms（约两帧，肉眼不可察）；
- 合成事件带上最近的 `usage`，吞吐与缓存指标不受影响；
- 运行时关闭 / 回收时 `flush()`（不丢最后一段文字）并 `dispose()`（不留定时器）。

**实测**（假 pi 连发 2000 条 delta，渲染层统计 IPC 事件数）：

| 指标 | 合帧前 | 合帧后 |
|---|---|---|
| IPC 事件总数 | 2006 | **7** |
| 其中 `message_update` | 2001 | **2**（一条合并增量 + 一条 `text_end`） |
| 最终文本长度 | 20889 字符 | 20889 字符（完整） |
| 首事件 → `agent_settled` | 41–44ms | 24–73ms（同一量级） |

**未做**：渲染层二次合帧（主进程已经按帧合并，渲染层再合并只是重复）；把 `get_commands` /
文件列表改成懒加载（实测大仓库 8000 文件也只要 10ms，收益不抵改动）。

### M56 多会话并行专项评审

针对「每个会话一个 `pi --mode rpc` 子进程」这条路（§7.12）做专项 review，
每轮修完再 review，直到没有新发现。共三轮，发现 10 项。

**第一轮（进程生命周期与竞态）**

| # | 严重度 | 位置 | 问题 | 修复 |
|---|---|---|---|---|
| 1 | 高 | `runtime-manager.ts` `ensure` | 同一会话被连点两次时，第二次走「复用已有运行时」→ 在进程还没启动完时调 `getState()` → 抛「Pi 未运行」，界面上表现为「会话点不开」 | 新增进行中的启动表 `inflight`（按会话键）：并发 `ensure` 共享同一次启动 |
| 2 | 高 | `index.ts` `recycleIdleExcept` / `agent_settled` | 「空闲回收」只看 `busy`/`streaming`，会回收**正在启动**或**刚被点开但 `set_active` 还没到**的运行时 → 界面拿到一个已死的 `runtimeId` | 回收判据收进 `RuntimeManager.canRecycle()`：无任务 + 不在启动中 + 不在保护窗口；`ensure` 只给短保护窗口，渲染层 `set_active` 一到就解除 |
| 3 | 中 | `runtime-manager.ts` `reuse` | 复用失败（进程刚好退出）时把错误直接抛给界面 | 摘掉死条目并重建，用户只会看到会话正常打开 |
| 4 | 中 | `index.ts` `eventCoalescers` | 合帧器只在两条路径上 `dispose`（显式关闭 / 显式回收），`agent_settled` 自动回收与进程退出两条路径漏掉 → 每个开过的会话都留下一个合帧器 + 33ms 定时器 + 闭包 | 新增构造函数回调 `onDispose`，`dispose()` / `disposeAll()` 里统一释放（所有摘除路径都经过它们） |

**第二轮（性能）**

| # | 严重度 | 位置 | 问题 | 修复 |
|---|---|---|---|---|
| 5 | 高 | `index.ts` `wireRuntimeEvents` | 所有运行时的事件都过 IPC，渲染层再按 `runtimeId` 丢掉 —— 后台会话的每条增量都在付结构化克隆（工具输出单条最多 64KB），多开会话时流量与内存成倍 | 只有**活动**运行时的事件进合帧器并广播；`runtime:status` / `runtime:stderr` 同样按活动过滤 |
| 6 | 高 | `pi-service.ts` `health()` | 每次切会话都会 `spawn pi --version` **两次**（`ensure` 收尾一次 + 运行时载入一次）。多会话 = 频繁切换，等于每次点击多付一次进程启动（实测单次约 1s） | 版本探测按「可执行路径 + 会话目录」缓存 30s（失败也缓存）；`running` / `cwd` / `workspace` 每次现算，「检测」按钮走不缓存的 `probePath` |
| 7 | 中 | `file-mentions.ts` / `index.ts` | 每次载入会话都整棵 workspace 目录重扫（上限 4000 条），来回切两个会话就反复扫同一棵树 | `listWorkspaceFilesCached()`：5s TTL + 并发合并 + 最多 8 个 workspace 的 FIFO 缓存 |
| 8 | 中 | `usePiAgent.ts` `refreshSessions` | `agent_settled`、圆点变化、切换运行时三处同时触发会话列表全量重扫，每次都整份跨 IPC 克隆 | 单轮进行中 + 「脏」标记补扫一次 |
| 9 | 低 | `index.ts` `recycleIdleExcept` | 逐个 `await` 回收（每个进程优雅退出最多 2s），并发空闲运行时会把一次切会话拖上好几秒 | 改 `Promise.all` 并行回收 |

**第三轮（交互与收尾）**

| # | 严重度 | 位置 | 问题 | 修复 |
|---|---|---|---|---|
| 10 | 中 | `App.tsx` / `Composer.tsx` | 「结束运行」掉最后一个运行时后，输入框看起来仍可用，但发送没有可路由的 `runtimeId` —— 静默吞字 | 无活动运行时禁用输入框并给占位提示（中英文案都补） |

**过程中的自查（同轮发现并一并处理）**

- `ensure` 返回前再确认一次 `manager.get(info.id)`，进程在启动期间退出时重建一次，
  避免把死 id 交给渲染层；`create` 里也补了「启动期间被整体关闭」的检查与孤儿进程兜底。
- 「结束运行」里的 `abort` 加 1.5s 上限（`abort` 走 120s 的超时通道，卡死的后台会话会让按钮转两分钟）。
- `runtime:new-session` / `runtime:switch-session` 之后补推 `runtime:info`
  （侧边栏圆点按会话文件名匹配，不推就会挂在上一个会话上）。
- 渲染层的 `switching` 从布尔改成**引用计数**：并发 `ensure` 时先完成的那次不能提前放开输入框。
- `useRuntimes.dispose` 不再单独发一次 `abort`（主进程 `runtime:dispose` 内部会做，重复发两条命令）。

**验收记录**

| 需求 | 验证方式 | 结果 |
|---|---|---|
| 并发 `ensure` 只起一个进程 | `runtime-manager.test.ts`：同时发起两次 `ensure`，断言只创建 1 个服务、两个调用拿到同一个 id | 通过 |
| 启动中 / 刚被点开的运行时不可回收 | 单测断言「启动中 `canRecycle=false`」「`ensure` 后 `canRecycle=false`」「`acknowledge` 后立刻 `true`」 | 通过 |
| 复用失败自动重建 | 单测让 `getState()` 抛错，断言摘掉旧条目并新建（列表只剩 1 个、id 变化） | 通过 |
| 会话键随会话迁移 | 单测覆盖 `new_session`（`sessionFile: null` 回到 `#new`）与切换会话文件（按路径复用、旧路径不复用） | 通过 |
| 摘除路径统一释放附属资源 | 单测断言 `dispose` / `disposeAll` 都回调 `onDispose`，重复 `dispose` 不重复回调 | 通过 |
| 对外描述可结构化克隆 | 单测断言 `list()` / `info()` 的字段集合不含 `service` | 通过 |
| 合帧器泄漏 | 代码：`onDispose` 是 `dispose` / `disposeAll` 的唯一收尾点（`grep -n onDispose src/main/runtime-manager.ts` 可见 4 处调用/声明） | 通过（静态核对，未做内存采样） |
| 真实 pi 子进程下两个会话并行 | `runtime-manager.smoke.test.ts`（本机 `pi 1.7.0`）：两个 workspace 各起一个进程，会话文件不同、互不影响，关掉 A 后 B 仍能 `get_state`；按会话文件复用不再起第二个进程 | 通过（627ms，1 例；未装 `pi` 时整组跳过） |
| 版本探测缓存 | `pi-service.health.test.ts`：用假 `pi` 脚本计数，连续两次 `health()` 只 spawn 一次；换可执行路径或失败结果同样只探一次；设置页「检测」成功后缓存立刻更新（不会继续显示安装引导页） | 通过 |
| 补全列表缓存 | `file-mentions.test.ts`：TTL 内复用、作废后重扫、TTL=0 立即重扫、并发请求共享同一个 Promise | 通过 |
| 全量回归 | `npm run typecheck` 零错误；`npm test` 23 文件 / 146 例全绿 | 通过 |
| dev 通道可启动、界面正常渲染 | `npx electron-forge start -- --user-data-dir=<临时> --remote-debugging-port=9222`（`PI_GUI_SESSION_DIR` 指向临时目录），CDP 读回：`title="Pi Cable"`、`url=http://localhost:5173/`、6 个桥全部存在、界面文字完整（标题栏 / 侧边栏 / 空态 / 输入区 / 状态栏） | 通过 |
| 连点同一个会话不报错、只起一个进程 | 同一 workspace 并发两次 `runtimeApi.ensure` → 两个调用都 fulfilled 且返回同一个 `rt-2`，`list()` 只有 1 个运行时（改前：第二次会撞上「Pi 未运行」） | 通过 |
| 没有运行中的会话时输入框禁用 | CDP 读 DOM：`textarea.disabled=false` → 关掉全部运行时后 `disabled=true`，占位符为「没有运行中的会话，先在侧边栏点开一个会话…」；截图核对禁用态与空态一致 | 通过 |
| 空闲回收与保护窗口（真实界面） | 连续 ensure 两个 workspace 后 `list()` 只剩刚 ensure 的那个：说明「切走的空闲会话立即回收」生效，且不会回收正在 ensure 的项（否则会看到死 id 报错） | 通过 |
| 收尾回归 | 最终提交后再跑一次：`npm run typecheck`、`npm test`（23 文件 / 146 例）、`npm run package` 全过；dev 通道 CDP 复测：标题 `Pi Cable`、界面文字 249 字符、自动起 1 个运行时（`rt-1@proj-a`）、输入框可用。控制台有两条 Electron 自身的 `sandboxed_renderer.bundle.js` 噪声，不影响桥接与 IPC（六个桥均在、界面与命令都正常） | 通过 |
| 生产构建 | `npm run package` 成功（`out/Pi Cable-darwin-arm64/Pi Cable.app`，281MB） | 通过 |
| 生产构建**启动** | 直接运行产物 | 未验证（环境限制）：本机 AMFI 拦截未签名的 Electron 框架，`log show` 显示 `AMFI: Unrecoverable CT signature issue, bailing out`，进程 255ms 后退出（rc=0）。需要签名或放开 Gatekeeper 才能验证，非代码缺陷 |

**未验证项（诚实记录）**：`pi` 真实生成中的「两个会话同时流式互不干扰」没有实测 ——
那需要真的调模型（消耗 token 与凭据），本轮只验证到「两个运行时进程可以并存、关闭其中一个不影响另一个」
（真实 `pi` 子进程冒烟 + 界面里的并发 ensure）。另外「切会话的主观延迟」没有量化对比，
只确认了每次切会话少 spawn 两次 `pi --version`（单测里一次 spawn 约 1s）。

### 跨里程碑（工程质量）

| 需求 | 验证方式 | 结果 |
|---|---|---|
| 三进程热更新 | dev 下改 renderer（`hmr update`）、改 preload（重建+重载）、改 main（重建+重启） | 通过 |
| dev 模式可渲染 | dev server 下无控制台异常，四个桥（piApi/configApi/windowApi/systemApi）均存在 | 通过（首版因 `process.env.HOME` 白屏，已修） |
| 生产构建可运行 | `npm run build` + `npx electron .`，root 有内容、路径显示、无报错 | 通过 |
| 类型检查 | `npm run typecheck` 零错误 | 通过 |
| 渲染异常兜底 | 人为抛错验证错误边界显示错误页而非白屏 | 未验证 |

### M12 缓存命中率

| 需求 | 验证方式 | 结果 |
|---|---|---|
| 计算口径与 Pi 一致 | 对照 Pi `dist/core/cache-stats.js`：`promptTokens = input + cacheRead + cacheWrite`，命中率 = `cacheRead / promptTokens`；样例 `input=4615, cacheRead=5888` → 56%，与状态栏一致 | 通过 |
| 状态栏会话累计命中率 | 隔离环境（temp userData + `PI_GUI_SESSION_DIR`）跑两轮真实对话，状态栏显示「缓存 56%」，title 为「命中 5.9k / 提示 10.5k」 | 通过 |
| 浮层同时给出本轮值 | 同一会话点开 popover：「缓存命中率 56%（命中 5.9k / 提示 10.5k）」「本轮命中率 97%（命中 5.1k / 提示 5.3k）」 | 通过 |
| 无缓存活动时不显示 | 新会话（用量全 0）状态栏不出现「缓存」，popover 写「无缓存数据」 | 通过 |
| 窄窗口降级 | CDP `setDeviceMetricsOverride`：1180px 下 `display:flex`、900px 下 `display:none`（明细里仍可看到） | 通过 |
| 中英文案 | 切 en-US：状态栏显示「Cache 56%」，title 为 `Session hit rate: 5.9k cached / 10.5k prompt tokens` | 通过 |
| 类型检查与构建 | `npm run typecheck` 零错误；`npm run build` 成功 | 通过 |
| dev 通道 | `electron-vite dev --remoteDebuggingPort 9223` 跑两轮真实对话：状态栏显示「缓存 96%」，浮层「缓存命中率 96%（命中 10.1k / 提示 10.5k）」「本轮命中率 97%」 | 通过 |

### M57 用 RPC 复刻 TUI 命令（§7.13）

逐条实现「可以用 RPC 完成」的内置 TUI 命令，每条单独验证与提交。
映射与「做不到的部分」见 `AGENTS.md` §7.13。

**M57-1 `/copy`（复制最后回复）**

实现：`PiService.getLastAssistantText()` → `get_last_assistant_text`；
新增 IPC 通道 `runtime:last-assistant-text`、`runtimeApi.getLastAssistantText`、
控制器 `readLastReply()`、`/` 面板应用动作「复制最后回复」与一次性提示横幅。

| 需求 | 验证方式 | 结果 |
|---|---|---|
| 命令确实可用（协议形状） | `pi-command-parity.smoke.test.ts`（本机 `pi 1.7.0` 真实子进程 + `RecordingTransport` 观察原始帧）：`success: true`、`data` 是对象、`text` 要么缺席要么 `string \| null` | 通过（316ms） |
| 实测形状与文档的差异 | 真实帧为 `{"data":{}}` —— 空会话时 Pi **省略** `text` 字段（文档写的是 `text: null`）；归一化两种都接受，已写入 `getLastAssistantText` 的 JSDoc | 通过（记录） |
| 归一化分支 | `pi-service.last-reply.test.ts`（假传输层 6 例）：正常文本 / `text: null` / 缺字段 / 空串与纯空白 / 非字符串 / 原始换行保留 / `success: false` 抛出上游错误 | 通过 |
| `/` 面板动作清单与过滤 | `composer-palette.test.ts`（7 例）：动作顺序、命令／动作一起被查询过滤、中英均可匹配、文案键在两份字典里都存在、目录与文件类型 | 通过 |
| `/` 面板出现该动作 | dev 通道（CDP）：输入 `/` 后读到 4 个应用动作（压缩上下文 / 复制最后回复 / 新建会话 / 重命名会话） | 通过 |
| 正常路径（真实回复 → 剪贴板） | dev 通道（CDP）：发「请只回复两个字：收到」→ 助手回「收到」→ 点「复制最后回复」→ `navigator.clipboard.readText()` 得到 `收到`、右上角提示「已复制最后一条回复。」、无错误横幅（截图 `/tmp/pc-ui/copy-success.png`） | 通过 |
| 空会话路径 | dev 通道（CDP）：空会话点动作 → 面板关闭、输入框清空、错误横幅「这个会话还没有可复制的助手回复。」（截图 `/tmp/pc-ui/copy-action.png`） | 通过 |
| 全量回归 | `npm run typecheck` 零错误；`npm test` 26 文件 / 160 例全绿 | 通过 |
| 生产构建 | `npm run package` | 产物可打包；**启动**未验证（本机 AMFI 拦截未签名 Electron，见 §3 已知问题） |

**M57-1 评审记录（子代理 review，结论：无高危，9 项已修 / 2 项记「不修」）**

| # | 严重度 | 问题 | 处理 |
|---|---|---|---|
| 1 | 中 | 成功提示与错误横幅抢同一位置，旧错误会遮住新的成功提示 | 提示改为右上角独立浮层，不再与横幅共用槽位 |
| 2 | 中 | 正常路径（剪贴板写入 + 成功提示）从未验证 | 已用真实模型一轮验证（见上表） |
| 3 | 中 | 单测把 `/tmp` 当工作目录，Windows 上必然失败 | 改 `mkdtemp(tmpdir())` 并在 `afterAll` 清理 |
| 4 | 中 | 冒烟只断言归一化结果，字段改名也能通过 | 新增 `RecordingTransport`，断言原始响应帧 |
| 5 | 低 | `success: false` 分支无用例 | 补一例（`rejects.toThrow`） |
| 6 | 低 | 候选构造无纯逻辑单测 | 抽到 `lib/composer-palette.ts` 并补 7 例 |
| 7 | 低 | `runAppAction` 的 `else` 兜底会把新动作变成「重命名」 | 改 `switch` + `satisfies never` 穷尽检查 |
| 8 | 低 | 剪贴板失败直接显示浏览器英文原文 | 改为 `error.clipboardFailed`（中英各一条） |
| 9 | 低 | 同一条提示重复触发不重置倒计时 | `notice` 改为 `{ text, seq }`，按 `seq` 重启计时 |
| 10 | 低 | 两份冒烟测试的 `hasPi()`／临时目录样板重复 | 不修：仅两处、语义不同（一个验证进程管理、一个验证命令形状），抽公共层反而增加间接 |
| 11 | 低 | `AGENTS.md` §6.3 缺新命令、`readLastReply` 缺 `@returns`、`FakeTransport` 注释理由写错 | 已修 |

**M57-2 `/session`（会话信息）**

实现：`buildSessionInfoSections()`（`lib/session-info.ts`，纯函数）+ `SessionInfoDialog`；
数据全部来自已有 RPC（`get_state` + `get_session_stats`），**不新增任何后端命令**，
打开时刷新一次统计。`/` 面板新增应用动作「会话信息」。

| 需求 | 验证方式 | 结果 |
|---|---|---|
| 信息拼装（缺值 / 口径 / 格式） | `session-info.test.ts`（12 例）：分区顺序、身份六项、未命名与未落盘、`messageCount` 与 `totalMessages` 两个口径、三态运行状态、stats 为 null 全占位、刚压缩完 `tokens/percent` 为 null、上下文百分比、英文文案 | 通过 |
| `/` 面板出现该动作 | dev 通道（CDP）：动作列表末尾为 压缩上下文 / 复制最后回复 / 会话信息 / 新建会话 / 重命名会话 | 通过 |
| 打开后的实际内容 | dev 通道（CDP）：点「会话信息」→ 弹窗显示 名称（未命名）/ 会话 ID / 会话文件 / 工作目录（`~/project/pi-cable`）/ 模型（`opencode-go / deepseek-v4.1-flash`）/ 思考等级（`high`）/ 消息 3（当前分支 3，用户 1 / 助手 1）/ 工具 0 / 0 / 运行状态空闲 / 输入 45.0k、输出 3、合计 45.0k、费用 $0.0067 / 上下文 45.0k ÷ 1.0M（4%）；Esc 可关闭（截图 `/tmp/pc-ui/session-info.png`） | 通过 |
| 全量回归（评审后） | `npm run typecheck` 零错误；`npm test` 27 文件 / 177 例全绿 | 通过 |

**M57-2 评审记录（子代理 review：无高危，15 项已修 / 1 项记「不修」）**

| # | 严重度 | 问题 | 处理 |
|---|---|---|---|
| 1 | 中 | 未知费用显示成 `$0.00`（与「未知不写 0」的约定矛盾） | `formatCost` 接受 `null/undefined/NaN` 并返回 `—`；用量行只有 stats 存在时才格式化 |
| 2 | 中 | 测试把该 bug 固化成了期望 | 断言改为 `—`，并补 `formatCost(null/undefined/NaN)` 三例 |
| 3 | 中 | `session === null` 时仍断言「未命名 / 尚未落盘 / 空闲」 | 改为 `—`，并补 `{session: null, stats: null}` 用例 |
| 4 | 中 | 「复制全文」丢掉 hint 与完整路径 | `toPlainText` 带上 `hint` 与 `title`，搬到 `lib/session-info.ts` 并补 2 例 |
| 5 | 中 | 未补 `/session` 的真进程冒烟 | 冒烟补一例：`get_state` / `get_session_stats` 的原始帧字段形状 |
| 6 | 低 | 复制失败被静默吞掉 | 新增 `onCopyError`，复用 `error.clipboardFailed` 错误横幅 |
| 7 | 低 | 关闭弹窗后 `loading` 停在 true；刷新提示无 `role` 且会被滚出视野 | cleanup 里 `setLoading(false)`；提示移到标题下方并加 `role="status"` |
| 8 | 低 | 每次渲染重建 sections | 改 `useMemo`（依赖 session/stats/workspace/homeDir/t） |
| 9 | 低 | 三个格式化函数重复实现且已分叉（`tilde` 缺 `home === "/"` 守卫、不认反斜杠） | 新增 `lib/format.ts` 收拢 `formatCompact/formatCompactShort/formatCost`，`tilde` 直接用 `lib/utils`；五个组件改为共享导入 |
| 10 | 低 | 测试缺口：`toPlainText` 无用例、英文只断言标题、`row()` 跨分区重名会静默通过 | 补三组用例（toPlainText、英文行标签、行 id 唯一性） |
| 11 | 低 | 文档漂移（§6.3 触发 UI、组件树、TODO/PROGRESS 状态、Composer JSDoc） | 已全部同步 |
| 12 | 低 | 用户文案里出现 RPC 命令名 | 描述改为「身份、消息计数与用量。」 |
| 13 | 低 | tooltip 只显示 value，看不到 hint | tooltip 拼接 `title` 与 `hint` |
| 14 | 低 | 标签未用 §7.2 的 `.t-meta` | 已改用 `.t-meta` |
| 15 | 低 | 切换运行时瞬间 identity 与 stats 不同源 | 已修：`load()` 开头 `setStats(null)` |
| 16 | 低 | 抽公共冒烟样板（`hasPi()` / 临时目录） | 不修：仅两处、职责不同（进程管理 vs 命令形状），抽层反而增加间接 |

**M57-3 `/compact [instructions]`（自定义压缩指令）**

实现：`PiService.compact(customInstructions?)` 只在去掉首尾空白后非空时带 `customInstructions`；
`CompactDialog` 增加可选输入框（每次打开清空）；控制器与 IPC 透传参数。

| 需求 | 验证方式 | 结果 |
|---|---|---|
| 载荷正确 | `pi-service.compact.test.ts`（6 例，假传输层）：无指令 / 纯空白不发该字段，有指令去空白后发送，返回估算，上游缺字段时不编造，错误原样抛出 | 通过 |
| 真进程行为 | `pi-command-parity.smoke.test.ts`：带「只保留结论」的 `compact` 在空会话返回 `success:false` + `Nothing to compact`，并收到 `compaction_start/end` 事件 | 通过（**证据边界**：实测 Pi 对未知字段静默忽略，因此这条只证明命令存在与错误透传；字段名由载荷单测固定） |
| 界面链路 | dev 通道（CDP）：状态栏「压缩」→ 弹窗出现输入框与占位提示 → 填「只保留结论与未完成的待办」→ 点「开始压缩」→ 弹窗关闭、错误横幅「当前会话还短，暂时不需要压缩。」（截图 `/tmp/pc-ui/compact-instructions.png`） | 通过 |
| 全量回归（评审后） | `npm run typecheck` 零错误；`npm test` 28 文件 / 184 例全绿 | 通过 |
| 生产构建 | `npm run package` | 通过（产物启动未验证，见 §3 环境限制） |

**M57-3 评审记录（子代理 review：无高危，10 项已修 / 2 项记「不修」）**

| # | 严重度 | 问题 | 处理 |
|---|---|---|---|
| 1 | 中 | 用了 `text-[11px]` 任意字号（§7.2 禁止），且丢掉该刻度行高 | 改 `.t-meta`；提示不再降透明度 |
| 2 | 中 | 提示文案落在 `label` 内部，被拼进 textarea 的可访问名 | `htmlFor` + `id` 显式关联，提示改为 `aria-describedby` |
| 3 | 中 | 冒烟用例声称能证明「字段名正确」，实际不能 | 如实改写注释与 PROGRESS：实测 Pi 对未知字段**静默忽略**（只对未知命令报错），该用例只证明命令存在与错误透传；字段名由载荷单测固定 |
| 4 | 中 | 渲染层→preload→main 的透传无自动测试 | 不修（记录理由）：`main/index.ts` 的 handler 依赖 Electron 运行时，无法在 node 环境单测；改为在 handler 里做类型校验与长度上限，逻辑本身变简单且安全 |
| 5 | 低 | 在「打开」时清空会让第一帧先画出旧文本 | 改在「关闭」时清空 |
| 6 | 低 | JSDoc 与测试名把 `undefined` 写成 `null` | 已修正 |
| 7 | 低 | `trim()` 后的 `!== ""` 是死条件 | 已删 |
| 8 | 低 | 主进程未校验 `customInstructions` 类型、无长度上限 | 非字符串视为未提供；超 8000 字符截断（原因写入注释） |
| 9 | 低 | `toEqual` 忽略 `undefined` 值，钉不住字段名 | 改为断言 `Object.keys(summary)` |
| 10 | 低 | 文档漂移：TODO P7 过期行、AGENTS §6.3 的 compact 入口 | 已修（顺带删掉同为过期的「命令面板」行） |
| 11 | 低 | 内联 `<textarea>` 而非 shadcn `Textarea` | 已改用 `Textarea` + 边框容器（与输入区同一形态），压缩中与确认按钮一起禁用 |
| 12 | 低 | `data-compact-instructions` 无自动化使用 | 保留：它是 CDP 回归脚本的语言无关锚点（与 `data-ext-ui` / `data-composer-palette` 同一约定），已在注释里写明 |

**M57-4 取消自动重试（`abort_retry`）**

实现：`PiService.abortRetry()` + 通道 `runtime:abort-retry` + 控制器 `abortRetry()`；
重试卡片增加「取消重试」按钮；`chat-state` 新增 `clearRetry`（只摘卡片，不改 `streaming`）。

| 需求 | 验证方式 | 结果 |
|---|---|---|
| redux 语义 | `chat-state.test.ts`：`clearRetry` 只清 retry、保持 streaming；无重试时返回同一对象（空操作） | 通过 |
| 真进程幂等 | `pi-command-parity.smoke.test.ts`：空闲时 `abort_retry` 返回成功（按钮在任何时候点都安全） | 通过 |
| 界面链路（假 pi 推送重试事件） | 隔离 dev 实例（`PI_GUI_PI_PATH` 指向假 pi，握手后推 `auto_retry_start`）：卡片显示「请求失败，正在自动重试 / 27s 后重试 · 第 6/3 次 / 原因：529 overloaded / 取消重试」；点按钮后卡片消失、假 pi 日志出现 `cmd:abort_retry`（截图 `/tmp/pc-ui/retry-card.png`） | 通过 |
| 全量回归（评审后） | `npm run typecheck` 零错误；`npm test` 28 文件 / 191 例全绿 | 通过 |

**M57-4 评审记录（子代理 review：1 高 / 2 中 / 4 低，全部已修）**

| # | 严重度 | 问题 | 处理 |
|---|---|---|---|
| 1 | **高** | 压缩 / 分支摘要的重试卡片也显示了「取消重试」，但 Pi 的 `abort_retry` 只中止回合重试 → 取消后卡片又冒回来（假装成功） | 新增 `lib/retry.ts` 的 `canCancelRetry`（只有 `kind === "turn"`），ChatView 据此决定是否传回调；补单测；§7.9.1 / §7.13 / §6.3 文案标注「只覆盖回合重试」 |
| 2 | 中 | 取消后 Pi 发 `auto_retry_end {success:false, finalError:"Retry cancelled"}`，界面弹红色英文横幅 | `chat-state` 增加 `retryCancelled` 标记（`clearRetry` 置位、`agent_start` / `markStopped` / `auto_retry_end` 清除），该事件不再写 `lastError`；补两例（取消后无横幅 / 无人取消仍保留错误） |
| 3 | 中 | 按钮嵌在 `role="status"` 活区里，倒计时每秒让读屏器重读整张卡片；取消后焦点落 body | live region 收到纯文本行（标题 / 倒计时 / 原因），按钮行在活区外；取消前把焦点还给输入框（CDP 实测 `focused: TEXTAREA`） |
| 4 | 低 | `abort()` 的 JSDoc 被挪成了孤儿注释 | 已移回 |
| 5 | 低 | 文档三处漂移（§6.3/§7.13 未注明回合限定、§8 命令清单缺 `abortRetry`、§7.9.1「本地立即摘卡片」措辞） | 已同步 |
| 6 | 低 | `abortRetry` 失败分支无测试 | 不修（记录理由）：失败路径就是把错误交给既有的 `reportError` 横幅，与其它 RPC 包装一致；没有额外分支可测 |
| 7 | 低 | 按钮缺 `data-*` 自动化锚点 | 加 `data-retry-cancel`（按文案点击在切语言后失效） |

**M57-5 模型 / 思考等级循环（Ctrl+P、Shift+Ctrl+P、Shift+Tab）**

实现：`PiService.cycleModel()` / `cycleThinkingLevel()`（RPC 正向）+ 控制器
`cycleModel` / `cycleThinkingLevel`（反向用可用列表前一项 + `set_model` / `set_thinking_level`）；
App 级键盘绑定，对话框与设置页不抢键；结果用一次性提示 + 输入框选择器同步反映。

| 需求 | 验证方式 | 结果 |
|---|---|---|
| 下标运算边界 | `cycle.test.ts`（9 例）：正反向首尾相接、无当前项（-1）、空列表、越界、provider+id 双匹配、未知等级 | 通过 |
| 归一化 | `pi-service.cycle.test.ts`（6 例，假传输层）：正常模型、`data: null`（只有一个模型 / 不支持思考）、字段缺失不构造半个模型 | 通过 |
| 真进程 | `pi-command-parity.smoke.test.ts`：真 pi 上 `cycle_thinking_level` 返回等级或在单等级时为 null、`cycle_model` 的单模型 `data: null` 分支，两者 `success: true` | 通过 |
| 快捷键链路 | 隔离 dev 实例 + 假 pi（两个模型 / 两个等级，CDP 派发真实按键）：Ctrl+P → `cycle_model` → 选择器变 `Fake B`/`高`、提示「已切换到 fake-b。」；Shift+Ctrl+P → `set_model` → 回到 `Fake A`；Shift+Tab → `cycle_thinking_level` → 提示「思考等级：low。」（截图 `/tmp/pc-ui/cycle-keys.png`） | 通过 |
| 全量回归（评审后） | `npm run typecheck` 零错误；`npm test` 30 文件 / 211 例全绿 | 通过 |

**M57-5 评审记录（子代理 review：2 高 / 6 中 / 6 低，除 1 项外全部已修）**

| # | 严重度 | 问题 | 处理 |
|---|---|---|---|
| 1 | **高** | 全局 `Shift+Tab` 吞掉平台的反向焦点导航；补全面板已消费的 Tab 还会再触发一次思考切换 | 监听器开头 `if (event.defaultPrevented) return`；`Shift+Tab` 限定在输入框内（`data-composer-input` 锚点）；对话框/抽屉用 `[role="dialog"], [data-modal]` 判定（抽屉新增 `data-modal`） |
| 2 | **高** | 只有一个模型时反向会 `set_model` 同一个模型并谎报「已切换」 | 抽出 `pickPreviousModel`（`length <= 1` 或目标与当前相同 → null），补 3 例；等级同理 `pickPreviousValue` |
| 3 | 中 | 模态判定漏了扩展提问抽屉 | 抽屉加 `data-modal="extension-drawer"`，判定改为 `[role="dialog"], [data-modal]` |
| 4 | 中 | 反向循环不遵循 scoped models（正向遵循） | 记「不修」并写入文档：scope 列表未暴露给客户端；**已在 §7.13 共同约束里写明差异与删除条件**（上游支持 `direction` 后整体删除） |
| 5 | 中 | 出错与「没有可切换项」共用一个 `null`，RPC 失败时会同时显示错误横幅与「没有其它模型」 | 控制器改为判别式结果（`ok` / `unavailable` / `error` / `no-runtime` / `busy`），提示只对 `unavailable` 显示 |
| 6 | 中 | 反向思考等级读闭包里的旧 `session`，连按会原地不动 | 改为 `getThinkingLevels` + `getState` 并发取权威值再算 |
| 7 | 中 | 长按快捷键连发 RPC，响应互相覆盖 | `event.repeat` 提前返回 + 控制器 `cyclingRef` 在途去重 |
| 8 | 中 | 依赖 `controller` 让 keydown 监听器在流式期间每帧重建 | 改用 `cycleRef` 持有最新控制器，依赖收窄到 `[activeId, showNotice, t, view]` |
| 9 | 低 | 提示用 `id` 而非展示名 | 结果带上 `name`（来自 `get_state.model`），提示优先显示名称 |
| 10 | 低 | `nextIndex` 是死代码；`previousIndex` 越界会返回越界下标 | 删除 `nextIndex`；越界按末项处理并补用例 |
| 11 | 低 | 文案与 TUI 语义不符（不支持思考也说「只有一个等级」）、键位文档漏 `Shift+Ctrl+Tab` | 文案改为「没有其它思考等级 / 没有其它可切换的模型」；§7.1 与 §7.13 补全键位 |
| 12 | 低 | 反向路径与键盘分发无自动化覆盖 | 反向选择抽成纯函数并补 7 例；键盘分发用 CDP 合成事件覆盖 5 种情形（含「焦点不在输入框」与「补全面板打开」） |
| 13 | 低 | `pi-service.cycle.test.ts` 未覆盖部分字段缺失 | 已覆盖整体缺失；`provider: ""` 等组合由同一分支处理（`provider === "" || id === ""`），补测收益低，记录不补 |

**M57-6 `/export`（导出会话）**

实现：`PiService.exportHtml(outputPath)`（RPC `export_html`）+ 主进程保存对话框
（`dialog.showSaveDialog`）+ `performExport`（按扩展名分流：`.jsonl` 复制会话文件、其余走 RPC）；
`/` 面板新增应用动作「导出会话」，成功给一次性提示、取消不提示、失败走错误横幅。

| 需求 | 验证方式 | 结果 |
|---|---|---|
| 默认文件名 | `export-path.test.ts`（5 例）：会话名 + 时间戳、无名字回退 `session`、非法字符替换、全非法字符不留一串横线、超长截断 | 通过 |
| 写文件分支 | `export-session.test.ts`（7 例，注入依赖）：`.html` 走 RPC 并回退路径、`.jsonl` 复制且不调 RPC、未落盘时给提示、空会话错误映射为可读文案、其它错误原样透传 | 通过 |
| 真进程导出 | `pi-command-parity.smoke.test.ts`：空会话 `export_html` 抛 `Nothing to export`；手工构造一份带对话的会话 → `switch_session` → `export_html` 写出 1000+ 字节、以 `<!DOCTYPE html>` 开头的文件，响应含 `data.path` | 通过 |
| 界面入口 | 隔离 dev 实例（CDP）：`/` 面板出现 6 个应用动作，含「导出会话」（截图 `/tmp/pc-ui/export-palette.png`） | 通过 |
| 保存对话框本身 | 原生模态，无法自动化 | **未验证**（需人工，已入 `TODO.md` P0） |
| 全量回归（评审后） | `npm run typecheck` 零错误；`npm test` 34 文件 / 234 例全绿 | 通过 |

**M57-6 评审记录（子代理 review：无高危，4 中 / 9 低，13 项已修 / 2 项记「不修」）**

| # | 严重度 | 问题 | 处理 |
|---|---|---|---|
| 1 | 中 | 覆盖完全依赖原生对话框（`showOverwriteConfirmation` 只在 macOS/Win 生效），且同文件复制可能截断会话 | 主进程用 `showMessageBox` 自己确认覆盖；`performExport` 拒绝 `resolve(target) === resolve(sessionFile)` |
| 2 | 中 | 格式只看后缀，GTK 下选了 JSONL filter 但名字仍是 `.html` 会静默走 HTML | 路径无 `html/jsonl` 扩展名时补 `.html`；GTK 差异记入 `TODO.md` P0 待人工验证 |
| 3 | 中 | 把 `Error invoking remote method …` 原文塞进中文模板 | 新增 `readableIpcError()` 剥前缀；主进程把 `getState` / 对话框失败映射成 `main.exportDialogFailed`；无运行时用 `error.noRuntime` |
| 4 | 中 | 取消 / 失败 / 成功三态无自动化覆盖 | 抽出 `describeExportResult`（`lib/export-feedback.ts`）并补 5 例（含「取消不弹错误」） |
| 5 | 低 | 「未落盘」用例无法发现漏检 `sessionFile` | 注入 `copy` 并断言未被调用；补「复制失败」「文件不存在」两例 |
| 6 | 低 | 文件名截断会劈开 emoji 代理对 | 改 `Array.from(head).slice(0, 60)`，补 emoji 用例（断言无孤立代理项） |
| 7 | 低 | 同一分钟内两次导出同名 | 时间戳精确到秒 |
| 8 | 低 | 成功后不清旧错误横幅 | 成功分支 `setActionError(null)` |
| 9 | 低 | 提示里的超长路径会撑成十几行 | 路径先 `tilde()` 缩写，提示最多三行（`line-clamp-3` + `title` 保留全文） |
| 10 | 低 | RPC 报成功但文件不存在也当成功 | `performExport` 核实文件存在（`exists` 可注入），不存在时返回可读错误 |
| 11 | 低 | 导出复用 120s 超时，大会话可能超时 | 新增 `EXPORT_TIMEOUT_MS = 300s` |
| 12 | 低 | 连点会并发弹两个对话框 | `exportingRef` 在途去重 |
| 13 | 低 | 文档漂移（§7.13 表格行、Composer JSDoc、重复依赖项） | 已修 |
| 14 | 低 | 导出 HTML 但用户想导出 JSONL filter 的平台差异 | 记「不修」：已用扩展名补全兜住；是否改成两个独立入口待人工在 Linux 上验证后再定 |

**M57-7 `/fork` 与 `/clone`（分叉 / 复制会话）**

实现：`PiService.getForkMessages()` / `fork()` / `clone()` + 三条通道；
`ForkDialog`（键盘 ↑↓/Enter 可用，焦点自动落在列表上）+ `/` 面板两个应用动作；
主进程在分叉 / 复制成功后同步运行时会话文件并广播（§7.12 的会话键规则）；
分叉得到的原文预填回输入框（与 TUI 一致）。

| 需求 | 验证方式 | 结果 |
|---|---|---|
| 归一化 | `pi-service.fork.test.ts`（5 例，假传输层）：丢弃缺 `entryId` 的条目、异常结构返回空、`fork` 原样带 entryId 并返回原文、`cancelled` 透出 | 通过 |
| 真进程语义 | `pi-command-parity.smoke.test.ts`：手工构造带两条消息的会话 → `get_fork_messages` 含该用户消息 → `clone` 换会话文件且仍有 2 条消息 → `fork` 换会话文件、消息清空、返回原文 | 通过 |
| 界面链路 | 隔离 dev 实例 + 假 pi（两条历史用户消息，CDP）：面板动作「从历史消息分叉」→ 对话框列出两条 → 选第二条 → 对话框关闭、提示「已分叉：新会话已就绪，原文放回了输入框。」、输入框出现「第二条历史问题」、消息区清空；「复制为新会话」→ 提示「已复制为新的会话。」（截图 `/tmp/pc-ui/fork.png`） | 通过 |
| 未落盘提示 | 代码路径：`has not been saved yet` 映射为 `error.sessionNotSaved`（真进程实测该错误文案） | 通过（文案映射，未做界面截图） |
| 键盘路径 | 隔离 dev 实例（CDP）：打开对话框后焦点落在 `role="listbox"`（`aria-activedescendant=fork-option-0`），ArrowDown 后变成 `fork-option-1`，Enter 完成分叉并把第二条消息放回输入框 | 通过 |
| 全量回归（评审后） | `npm run typecheck` 零错误；`npm test` 34 文件 / 241 例全绿 | 通过 |

**M57-7 评审记录（子代理 review：1 高 / 7 中 / 8 低，13 项已修 / 2 项记「不修」）**

| # | 严重度 | 问题 | 处理 |
|---|---|---|---|
| 1 | **高** | 对话框的 `onKeyDown` 挂在列表上，但 Radix 把焦点给了页脚按钮 → 键盘完全失效（hint 与实际不符） | 键盘处理移到 `DialogContent`；列表 `tabIndex=0` + 打开后自动聚焦 + `aria-activedescendant` + `scrollIntoView`；CDP 实测键盘路径通过 |
| 2 | 中 | `cloneSession` 漏了 `sessionNotSaved` 文案映射 | 抽 `reportBranchError` 供 fork / clone 共用 |
| 3 | 中 | 首次打开先闪「没有可分叉消息」；重开闪上一份候选 | `loading` 初值 true；打开时清空 `items` |
| 4 | 中 | `busy` 跨对话框生命周期残留，重开后点击被静默丢弃 | 打开时复位 `busy` |
| 5 | 中 | fork / clone 无在途去重（都不幂等） | 控制器 `branchRef` 守卫 |
| 6 | 中 | 生成中仍可 fork / clone，`reset` 会吞掉在途流 | 面板动作在 `chat.streaming` 时拒绝并给 `error.branchWhileStreaming` |
| 7 | 中 | 多处文档仍写「fork / clone 未实现」 | §2.3 / §12 / TODO 改为只剩「会话树与分支导航」；§8 命令清单补三个方法 |
| 8 | 中 | PROGRESS 声称键盘可用，实际不可用 | 见第 1 条：修复后补了键盘验证行 |
| 9 | 低 | fork 后运行时 `title` 未清（潜在串名） | `manager.update` 的 `title` 接受 `null`，fork 分支传 `null` |
| 10 | 低 | `reloadAfterBranch` 缺运行时守卫、无载入提示、不刷新思考等级 | 补齐三者（守卫 / `loadingSession` / `getThinkingLevels`） |
| 11 | 低 | fork 成功但回填失败时界面与主进程指向不同会话 | catch 里补 `refreshSessions()` 并保留错误横幅 |
| 12 | 低 | 列表 a11y（listbox 子结构、无 activedescendant、不滚动到选中项、空态无 role） | 已修（`li role="presentation"` + 选项 id + 空态 `role="status"`） |
| 13 | 低 | 渲染层用了 `main.*` 文案键、notice 键位置混乱 | 改为 `fork.none`；notice 两条归到 notice 段 |
| 14 | 低 | `{ entryId, text }` 在四处重复声明 | 收敛为 `shared/types.ts` 的 `ForkTarget` |
| 15 | 低 | 扩展取消（`cancelled`）零反馈 | fork / clone 改为判别式结果（`ok` / `cancelled` / `failed`），取消时给 `notice.branchCancelled` |
| 16 | 低 | 会话键同步与 fork 帧形状无自动化保护；未确认新会话落盘 | 冒烟补 `fork` 帧断言，并**实测出新事实**：fork 出的会话在第一条消息前没有文件（`stat` ENOENT），已写入 §7.13；管理器同步属 Electron 主进程代码，无 node 级单测（记录不修） |

**M57-8 `/tree`（会话树，只读）**

实现：`PiService.getTree()`（归一化 + 预览截断）+ `lib/session-tree.ts`（先序扁平化、
活动分支上溯、可分叉判定）+ `TreeDialog`；`/` 面板新增「会话树」，每行用户消息可「分叉」。

| 需求 | 验证方式 | 结果 |
|---|---|---|
| 归一化 | `pi-service.tree.test.ts`（5 例）：嵌套结构、丢弃缺 entry/id 的节点、预览截断到 200、无文本时用块类型占位、上层结构异常返回空树 | 通过 |
| 扁平化语义 | `session-tree.test.ts`（9 例）：先序 + 深度、活动分支高亮（旁支不高亮）、多根、只有用户消息可分叉、非消息 entry、空会话、叶子缺失、父链成环不死循环 | 通过 |
| 真进程 | `pi-command-parity.smoke.test.ts`：真 pi 的 `get_tree` 返回嵌套结构与 `leafId`，预览与角色正确 | 通过（**实测差异**：手工写入的会话里 `tree[].entry.id` 保留原 id 而 `leafId` 是归一化 id，两者可能不等；真实会话一致） |
| 界面 | 隔离 dev 实例 + 假 pi（CDP）：会话树三行、缩进 0/14/28px、活动分支高亮、叶子带「当前」、只有 user 行有「分叉」、底部写明「分支导航暂不支持」；点最后一行的「分叉」→ 提示「已分叉…」+ 原文回到输入框（截图 `/tmp/pc-ui/tree.png`） | 通过 |
| 键盘路径 | 隔离 dev 实例（CDP）：打开后焦点在 `role="tree"`（`aria-activedescendant=tree-row-0`），两次 ArrowDown → `tree-row-2`，Enter 完成分叉 | 通过 |
| 全量回归（评审后） | `npm run typecheck` 零错误；`npm test` 36 文件 / 263 例全绿 | 通过 |

**M57-8 评审记录（子代理 review：3 高 / 7 中 / 7 低，15 项已修 / 2 项记「不修」）**

| # | 严重度 | 问题 | 处理 |
|---|---|---|---|
| 1 | **高** | 缩进不封顶：线性会话第 39 条起预览被挤成 0 宽 | 缩进封顶 6 层（`Math.min(depth, 6) * 14px`） |
| 2 | **高** | 树里的「分叉」绕过「生成中禁止 fork」护栏 | `TreeDialog` 新增 `forkDisabled`，App 传 `chat.streaming`；按钮 disabled 且 tooltip 说明原因；控制器里也挡（`forkFrom` 复用 `branchRef`） |
| 3 | 中 | `label` / `timestamp` / `parentId` 归一化了却从不上屏 | `TreeRow` 带 `label`，行内显示为 chip；`parentId` 明确以 `children` 为准并写进注释 |
| 4 | 中 | 压缩 / 分支摘要 entry 的预览永远是空 | `previewEntryText` 改为收整个 entry，依次回退 `summary` / `text` / `name`；补用例 |
| 5 | 中 | `leafId` 与 entry id 不同源时整棵树不高亮 | `resolveBranch` 在 leafId 不在树里时回退到最后一个叶子；补两例 |
| 6 | 中 | 键盘不可达、无 a11y 语义 | `role="tree"/treeitem"` + `aria-level` + `aria-activedescendant` + roving 光标 + Enter 分叉 + 打开后聚焦列表；分叉按钮带 `aria-label`（含消息预览） |
| 7 | 中 | 每次渲染重新扁平化 + 全量重建行 | `useMemo(flattenTree)` |
| 8 | 中 | 读取失败被渲染成「空会话」 | 新增 `error` 状态与 `tree.loadFailed` 文案 |
| 9 | 中 | `canFork` 只判角色不判有无文本 | 要求 `preview.trim() !== ""`；补空消息用例 |
| 10 | 低 | 深链递归可能爆栈 | `flattenTree` / `resolveBranch` 全部改为显式栈；补 5000 层用例 |
| 11 | 低 | 重复 id 会让子树静默消失 | 行为保留（防环必需），补用例并在注释写明 |
| 12 | 低 | 类型注释被截胡（SystemPromptView 丢了注释、树类型落在别的分节下） | 已分开成独立分节并补回 SystemPromptView 注释 |
| 13 | 低 | 重开首帧闪上一份树 | 状态清理改到「关闭」这一拍 |
| 14 | 低 | 预览没加 `.selectable`（选不中） | 已加 |
| 15 | 低 | `role` 列不截断、`void fork` 可能 unhandled rejection、busy 看不到 | 列加 `truncate`；`fork` 内 catch；busy 与 `forkDisabled` 同时置灰 |
| 16 | 低 | 文档/测试口径（§8 缺 `getTree`、§5 缺组件、TODO 仍写待做、注释说按 parentId 上溯、emoji 截断无用例） | 均已修；补 emoji 截断用例（断言 200 字符且无孤立代理项） |
| 17 | 低 | 窗口化（虚拟列表） | 记「不修」：先修了缩进封顶与 memo，实测 3 行树无需虚拟化；上千行会话的体验待有真实数据再评估 |
| 18 | 低 | `TreeDialog` 组件级测试 | 记「不修」：仓库无 `.test.tsx` 基础设施，键盘/渲染由 CDP e2e 覆盖（已记录） |

**M57-9 `/reload`（重载资源）**

实现：RPC 没有对应命令，因此用「重启子进程 + 切回原会话」复刻：新增
`runtime:reload` 通道，主进程 dispose 旧进程后按原 workspace 与会话文件重新
`ensure`，运行时 id 会变并由 `useRuntimes.reload` 切过去。

| 需求 | 验证方式 | 结果 |
|---|---|---|
| 界面链路 | 隔离 dev 实例 + 假 pi（CDP）：点「重载资源」→ 运行时 id `rt-1` → `rt-2`、`sessionFile` 不变、出现「已重载」提示 | 通过 |
| 失败不误报 | 代码：`useRuntimes.reload` 返回布尔，App 只在成功时提示；失败写错误横幅（子代理评审时实测过「重启失败 → 列表为空」这条路径） | 通过 |
| 生成中拒绝 | 面板动作在 `chat.streaming` 时提示「先停止再重载」 | 通过（代码路径） |
| 全量回归 | `npm run typecheck` 零错误；`npm test` 36 文件 / 263 例全绿 | 通过 |

**M57-10 `!command`（直接执行 shell）**

实现：`PiService.runBash()` / `abortBash()` + `BashCard`（命令、状态、输出、中止）；
输入框以 `!` 开头即进入 bash 模式（纯函数 `lib/bash-input.ts` 解析）；输出进入会话上下文
（与 TUI 一致），主进程校验命令类型与长度。

| 需求 | 验证方式 | 结果 |
|---|---|---|
| 解析边界 | `bash-input.test.ts`（6 例）：普通文本、`!` 前缀去空白、`!` 前有空格、`!` 后为空、`!!`、多行命令 | 通过 |
| 归一化 | `pi-service.bash.test.ts`（5 例，假传输层）：输出 / 退出码 / 中止 / 截断 / 字段缺失 / abort 命令 | 通过 |
| 真进程 | `pi-command-parity.smoke.test.ts`：`printf hi && exit 3` 返回 `hi` + 退出码 3，且该命令进入会话上下文；空闲 `abort_bash` 成功 | 通过 |
| 界面 | 隔离 dev 实例 + 假 pi（CDP）：输入 `!echo hi` 回车 → 卡片显示「直接执行 / $ echo hi / 执行成功 / 输出」、输入框清空、可关闭（截图 `/tmp/pc-ui/bash.png`） | 通过 |
| 未做 | 流式输出（`bash_execution_update` 事件未消费，卡片在结束时一次性出现）；中止按钮只验证了通道（未跑到长命令） | **未验证**（记入 `TODO.md` P2） |
| 全量回归（评审后） | `npm run typecheck` 零错误；`npm test` 38 文件 / 278 例全绿 | 通过 |

**M57-9/10 评审记录（子代理 review：3 高 / 8 中 / 7 低，15 项已修 / 3 项记「不修」）**

| # | 严重度 | 问题 | 处理 |
|---|---|---|---|
| 1 | **高** | 超长命令被**静默截断后照旧执行**（等于执行了另一条命令） | 改为超限**拒绝**并给出可读错误（`main.commandTooLong`）；§7.1 文案同步 |
| 2 | **高** | 生成中输入的 `!command` 绕过 bash 模式，被当普通文本发给模型 | `sendSteer` / `sendFollowUp` 也先解析：非 prompt 时拒绝并提示「先停止」，抛错让 Composer 回填文本 |
| 3 | **高** | `bash` 用 120s 默认超时，长命令「界面失败但本机还在跑」 | 新增 `BASH_TIMEOUT_MS`（30 分钟，与 prompt 同档） |
| 4 | 中 | reload 失败后渲染层仍留着已死的运行时 | 主进程 dispose 后**无论成败**广播 `{closed:true}`；`useRuntimes.reload` 的 catch 里清列表与活动 id |
| 5 | 中 | bash 失败被渲染成「执行成功」 | `BashResult.error` 区分「没有结果」与「非零退出码」；卡片新增 `bash.failed` |
| 6 | 中 | bash 卡片是 App 级单例，跨会话残留、与持久化气泡重复 | 切换运行时即清空卡片 |
| 7 | 中 | 一条命令会锁住输入框（submit 一直 await） | 改为 fire-and-forget：结果到了再更新卡片 |
| 8 | 中 | `/reload` 期间仍可发送 | Composer 在 `switching` 时禁用 |
| 9 | 中 | `!` 后为空时输入框照样被清空 | 抛错让 Composer 回填（与注释一致） |
| 10 | 中 | 卡片出现 / 输出增长不触发自动跟随滚动 | 滚动依赖加 `bash` |
| 11 | 中 | `/reload` 无自动测试、失败路径无覆盖 | 记「不修」并说明：reload 是 Electron 主进程 handler（无 node 级测试），已验证 CDP 链路；失败路径已在代码里保证状态一致 |
| 12 | 低 | `/reload` 行仍写「待实现」、TODO 仍留条目 | 已同步 |
| 13 | 低 | 两处过期注释互相矛盾（`bash_execution_update` 是否消费） | 统一为「不消费流式更新」 |
| 14 | 低 | `bashExecution.output` 绕过展示载荷裁剪 | `truncateMessage` 增加该角色分支（裁 `output`） |
| 15 | 低 | `!` 不可转义、前导空白也算 bash | 改为「`!` 必须在第 0 列」；补前导空白 / 制表符用例 |
| 16 | 低 | `/reload` 连点、压缩中、命令运行中不拦 | 护栏扩展为 `streaming / compacting / bash.running / switching` |
| 17 | 低 | `bash.abortHint` 写着「TUI 里是 Esc」，GUI 里 Esc 不中止 bash | 文案去掉该括注（GUI 用卡片上的「中止」） |
| 18 | 低 | 测试缺口（`success:false`、非字符串字段、制表符、`!\n`） | 已补 4 例 |
| 19 | 低 | 把 `!` 分发抽成可测的纯函数（含 streaming 分支） | 记「不修」：解析已抽成 `parseComposerInput`，streaming 分支由 App 的两行判断覆盖，依赖 React 上下文，抽纯函数收益低 |

**M57-11 `/import`（导入会话文件）——已在 M58-3 移除，以下为历史记录**

实现：RPC 没有「导入」命令，因此用「复制进会话目录 + `switch_session`」复刻
（直接切外部路径会让之后的对话写回用户原文件）。主进程弹 `showOpenDialog`、
校验首行 session 头、按安全文件名落盘，再同步运行时与 `lastWorkspace`。

| 需求 | 验证方式 | 结果 |
|---|---|---|
| 纯逻辑 | `import-session.test.ts`（7 例）：合法头、非 JSON / 非 session / 缺 id / 缺 cwd 拒绝、保留原文件名、非法字符替换、补 `.jsonl`、目录穿越不可能 | 通过 |
| 真进程 | `pi-command-parity.smoke.test.ts`：把种子会话复制成另一个文件 → `switch_session` 加载 → `sessionFile` 指向副本且两条消息完整 | 通过 |
| 界面入口 | `/` 面板新增「导入会话」（动作顺序已由 `composer-palette.test.ts` 锁定） | 通过 |
| 原生文件对话框 | 无法自动化 | **未验证**（需人工，已入 `TODO.md` P0） |
| 全量回归（评审后） | `npm run typecheck` 零错误；`npm test` 39 文件 / 290 例全绿 | 通过 |

**M57-11 评审记录（子代理 review：1 高 / 7 中 / 7 低，14 项已修 / 1 项记「不修」）**

| # | 严重度 | 问题 | 处理 |
|---|---|---|---|
| 1 | **高** | `copyFile` 无同文件 / 已存在目标保护（可能清空或覆盖已有会话） | 落点文件名一律带时间戳（唯一），并拒绝 `resolve(source) === resolve(target)` |
| 2 | 中 | 自定义会话目录不存在时没有 `mkdir` | `performImport` 里 `mkdir -p` |
| 3 | 中 | `switch_session` 失败会留下垃圾会话文件 | 取消 / 失败路径 `rm(target)` |
| 4 | 中 | 读整文件取首行（几 GB 文件会打满内存） | 改为 `open` + 读 8KB；先 `stat` 校验 64MB 上限 |
| 5 | 中 | 直接信任文件里的 `cwd` 并写 `lastWorkspace` | 只采纳真实存在的目录，否则保持原 workspace |
| 6 | 中 | 提交点（switch 成功）之后失败仍返回失败，界面与运行时会错位 | 之后的副作用单独 try/catch，仍返回成功 |
| 7 | 中 | 复制 / 落点 / 清理 / workspace 同步零覆盖 | 抽出 `performImport`（依赖可注入）+ 11 例单测（大小、非会话、ENOENT / EACCES、唯一名、目录创建） |
| 8 | 中 | 导入无在途与忙状态护栏 | `importingRef` + `streaming / switching / bash.running` 拦截 |
| 9 | 低 | 成功时不清旧错误横幅 | 已加 `setActionError(null)` |
| 10 | 低 | 借用「无法导出 / 分叉或复制」的文案 | 新增 `error.importBusy` / `error.importNoRuntime` |
| 11 | 低 | Node 原始英文错误直接进横幅 | `ENOENT` / `EACCES` 映射成可读文案 |
| 12 | 低 | header 校验比本应用自己的读取器更严（BOM / 空行 / 缺 cwd 会被拒） | 容忍 BOM 与前 5 行、缺 `cwd` 降级；补 3 例 |
| 13 | 低 | 目标文件名规则与注释理由不成立（无人按文件名解析） | 改为「基名 + 时间戳」保证唯一；同时处理 Windows 反斜杠与全符号基名 |
| 14 | 低 | 文档：§7.13 缺 `/import`、§8 缺 `importSession`、TODO 标题写成「保存对话框」 | 已修 |
| 15 | 低 | `properties` / `filePaths[0]` 的无谓断言 | 改用 `OpenDialogOptions` 类型标注 |
| 16 | 低 | 导入失败后的错误对象里含原始路径（可能泄露目录结构到界面） | 记「不修」：错误横幅本来就是给本人看的排障信息，去掉路径反而无法定位 |

### M58 落实「不侵入 Pi」红线（§0）

**M58-1 移除 `settings.json` 镜像与 Provider 管理（§19.2 第二/三层）**

| 需求 | 验证方式 | 结果 |
|---|---|---|
| 不再写 `settings.json` | 删除 `writeAgentSettings` / `readAgentSettings` 与整份 `pi-settings.ts`；新增 `pi-runtime-settings.ts` 只保留 `buildRuntimeSettings` | 通过（`grep -rn "writePreserving\|settingsFilePath" src/main` 只剩只读用途） |
| 不再写 `models.json` | 删除 `saveProvider` / `removeProvider` / `readProviders` / `probeProviderEndpoint`、Provider 页整文件、IPC 通道与 preload 方法 | 通过 |
| 工具页只剩运行时开关 | `ToolsSettings.tsx` 重写：只保留四个 RPC 开关；`SettingsView` 去掉 Provider 面板与 `SHOW_PROVIDER_SETTINGS` | 通过（typecheck 零错误） |
| i18n 收尾 | 删除 `settings.tools.*`（保留 `corrupt`）/ `settings.context.*` / `settings.providers.*` / `settings.nav.providers*` / `main.invalidTokenCount` / `main.provider*` / `main.probeTimeout`；`settings.mcp.secretSet` 替代被删的 `providers.hasSecretShort` | 通过（39 文件 / 290 例全绿） |
| 文档同步 | §0.4 删掉两行；§19 整章重写为「运行时开关 + 已移除历史」；§2.2/§7.6 分类与只读边界更新；§7.13 判定口径去掉「走设置页」；§5 目录树更新 | 通过 |

**M58-2 移除 Skills 开关与 MCP 写盘（§19.4 / §20）**

| 需求 | 验证方式 | 结果 |
|---|---|---|
| 不再写 `settings.json`（skills） | 删除 `setSkillCommandsEnabled` / `setSkillEnabled`、IPC 两个通道、preload 方法、`PiSkillsView` 的 `enableSkillCommands/settingsPath/configured/corrupt`；`readSkills` 只返回 `{ skills }` | 通过 |
| 技能页只读 | `SkillsSettings.tsx` 重写：只读列表（含「已禁用（Pi 侧配置）」标记）+ `pi install/remove`；无任何 Toggle | 通过（typecheck） |
| 不再写 `mcp.json` | 删除 `saveMcpServer` / `updateMcpServer` / `removeMcpServer` / `validateServerInput` / `parseKeyValueLines` / 无调用的 `userMcpExists`；删 IPC 三通道、preload 三个方法、`PiMcpServerInput` | 通过 |
| MCP 页只读 | `McpSettings.tsx` 只留「列表 + 探测 + 登录/登出」；`enabled` 改为只读徽标；删表单、开关、编辑、删除、新增按钮 | 通过（typecheck） |
| i18n 收尾 | 删除表单/开关类键（`settings.mcp.add/edit/remove/enabled/exposure*/name*/transport*/command*/args*/url/env/headers/description*/scope*/timeout*/toolExposure*/secretKeep/needsRestart/state/logTail`）与 `main.mcp*Invalid`；新增 `enabledOn/enabledOff/secretSet/disabled` | 通过（39 文件 / 290 例全绿） |
| 文档同步 | §0.4 只剩 `/import`；§20 整章改为「只读 + 允许的 CLI」，验收标准随之重写；§2.3 扩展商店标注不实现 | 通过 |

**M58-3 移除 `/import`（写 Pi 的会话目录）**

| 需求 | 验证方式 | 结果 |
|---|---|---|
| 功能整块移除 | 删 `import-session.ts`（含 `performImport` / `parseSessionHeader` / `importFileName`）、`runtime:import` 通道、preload 方法、`ImportResult`、控制器 `importSession`、`/` 面板动作、App 分支、i18n 键 | 通过 |
| 测试同步 | 删 `import-session.test.ts`（11 例）；冒烟里的 `/import` 用例删除；`composer-palette.test.ts` 去掉 `import` 期望 | 通过（38 文件 / 278 例全绿） |
| 文档 | §7.13 删该行、在「做不了的部分」表里写明「不做（会写 Pi 会话目录）」；删「导入必须复制」等约束；§0.3/§0.4 更新 | 通过 |

**M58-4 红线守卫测试**

| 需求 | 验证方式 | 结果 |
|---|---|---|
| 源码级守卫 | 新增 `src/main/redline.test.ts`：见 M58-5 的最终形态（11 例） | 通过 |
| 与现有测试合跑 | `npx vitest run src/main/redline.test.ts` + 全量 `npm test` | 通过（38 文件 / 278 例） |

**M58 收尾**：`pi-agent-config.ts` 已收缩为只读模块（`agentDir` / `settingsFilePath` /
`readConfigFile` + `isInsideAgentDir` / `checkWritableTarget(Real)` 守卫）；写入入口、备份、
临时文件清理全部删除。

**M58-5 第二轮评审修复（守卫补齐 + 写入目标守卫 + 设置页错误态）**

| 需求 | 验证方式 | 结果 |
|---|---|---|
| 守卫不可被常见写法绕过 | `redline.test.ts` 11 例：同步 API / `cp` / `cpSync` / 写模式 `open` / `symlink` / `link` / `mkdtemp`；禁止 `node:fs` 具名 import 别名；`node:child_process` 仅 4 个白名单模块；`shared` / `preload` 不碰 fs 与 `runtime:import`；`runPi` / `execFile` 只接受白名单字面量；受保护模块按 basename 精确命中 | 通过 |
| 写入目标不能指进 Pi 配置目录 | `pi-agent-config.test.ts` 9 例：前缀比较（`agent-other` 不误判）、符号链接（`/tmp` 真实路径）识别、`sessions` 豁免仅限 `--session-dir`；`session-dir.test.ts` 4 例：相对路径按 workspace 绝对化 | 通过 |
| 三个入口真正拦截 | 代码：`pi-service.start`（workspace + sessionDir，`allowDefaultSessions` 仅后者）、`workspace.prepareWorkspace`、导出 handler 均调用 realpath 版守卫；守卫测试断言调用点（剥注释后） | 通过 |
| 设置页错误态 | 三页首次加载失败时显示原因 + 重试（此前永久停在「正在读取…」）；`load()` 成功清旧错误 + 在途去重 | 通过（代码 + CDP 正常态截图；失败态未造） |
| MCP 登录/登出分离 | 登出显示「正在登出…」且无「取消」（登出没有 signal）；登录/登出共用忙态但文案分开 | 通过（typecheck） |
| 密钥判定修正 | `isIndirectValue` 全串锚定（`sk-live$abc` 不再被当间接值回显）；`hasSecret` 只数非空明文 | 通过 |
| 全量回归 | `npm run typecheck` 零错误；`npm test` 41 文件 / 305 例全绿 | 通过 |



**M58-6 第三、四轮评审修复（守卫基准、双根、取消语义、错误文案）**

| 需求 | 验证方式 | 结果 |
|---|---|---|
| `sessions` 豁免方向错误（上轮引入） | `checkWritableTarget(Real)` 改为「逐根判断 + exempt 参与取反」；`pi-agent-config.test.ts` 9 例（realpath 版正反） | 通过 |
| 配置目录双根 | `agentDirs()` 同时比对 `PI_GUI_AGENT_DIR` 与 Pi 真实目录（`PI_CODING_AGENT_DIR` / `~/.pi/agent`）；`SessionIndex` 的默认根也跟随 `PI_CODING_AGENT_DIR`（只读定位） | 通过 |
| 相对 sessionDir 的基准分叉 | bootstrap 时解析一次并注入所有 `PiService` 的配置视图（`settingsView`），列表扫描与子进程拿同一个绝对路径 | 通过（`session-dir.test.ts` 4 例 + 代码路径） |
| 悬空符号链接 | `checkWritableTargetReal` 在 realpath 失败时 `readlink` 末段再判 | 通过（代码路径，未造悬空链接用例） |
| CLI 取消语义 | `PiCliResult.cancelled`；`pi mcp login` 取消显示「已取消」；`spawn` 前预检 aborted；改用 `close` 事件避免丢输出尾部 | 通过（typecheck；真实取消未实测） |
| MCP 忙态 | 探测 / 登出 / 登录三者互斥，`PROBE` 用 try/finally 防止忙态泄漏 | 通过（代码路径） |
| IPC 错误前缀 | 设置页之外再覆盖 `usePiAgent`（载入失败、`reportError`）、`useRuntimes`、`useSettings`、`BackendSettings`、`ModelSettings`；`readableIpcError` 补 3 例 | 通过 |
| 测试脆弱点 | `workspace.test.ts` 去掉 `require`；`pi-agent-config.test.ts` 改 `mkdtemp` 且清理不跨用例；`session-dir.test.ts` 用 `resolve()` | 通过（41 文件 / 308 例全绿） |

**M58-7 第五轮评审修复（半生效、已读路径、CLI 排空）**

| 需求 | 验证方式 | 结果 |
|---|---|---|
| sessionDir 半生效 | `settingsView` **无条件**使用启动时解析的绝对路径（空即空）：保存新值后必须重启应用才生效，与 §7.6 一致 | 通过 |
| 只读路径不认 Pi 真实目录 | `agentDir()` 依次取 `PI_GUI_AGENT_DIR` → `PI_CODING_AGENT_DIR` → `~/.pi/agent`；sessions 豁免只给 Pi 真实根（`piRealAgentDir()`）；补双根用例（10 例） | 通过 |
| 悬空符号链接多跳 | realpath 失败时最多解 3 跳 `readlink` | 通过（代码路径） |
| CLI 输出排空 | `exit` 后 300ms 宽限、`close` 到达即结算；`signal.aborted` 预检 | 通过 |
| 剩余错误文案 | `useRuntimes`（ensure / dispose）、`usePiAgent.compact`、`ModelSettings` 均用 `readableIpcError` | 通过 |
| 探测按钮 | 登录/登出进行中也禁用探测（主进程另有互斥闸门） | 通过 |
| 孤儿通道 | 删除无 handler 的 `IPC_WORKSPACE.LIST_FILES` | 通过 |
| 全量回归 | `npm run typecheck` 零错误；`npm test` 41 文件 / 309 例全绿；`npm run package` 成功 | 通过 |

**M58-8 第六轮评审修复（配置链一致性）**

| 需求 | 验证方式 | 结果 |
|---|---|---|
| `PI_GUI_SESSION_DIR` 被运行时重新解析 | `PiService.start` 只用 `settings.backend.sessionDir`（主进程 `settingsView` 已并入 env 并在启动时绝对化） | 通过 |
| `piPath` 取值链不统一 | `settingsView` 的 `piPath` 走 `resolveBackend`（env 覆盖生效）；MCP/skills 的 CLI 调用也用它；`installSkill/removeSkill` 新增 `piPath` 参数 | 通过 |
| realpath 版豁免未限定 Pi 真实根 | `checkWritableTargetReal` 的 exempt 增加 `realRoot === realPiRoot`；补双根 realpath 用例（10 例） | 通过 |
| 会话目录「重启 Pi」承诺无效 | 改为由主进程判定：`HealthReport.sessionDirPending` 比较「配置解析值 vs 本轮钉住值」，后端页据此常驻提示（不依赖本次改了什么、也不因切页丢失）。dev 通道 CDP 实测：保存后出现提示，点「保存并重启 Pi」后提示仍在；文案与 §7.6 同步 | 通过 |
| 死代码 | 删除仅测试使用的 `isInsideAgentDir`（测试改由 `checkWritableTarget` 观察） | 通过 |
| 全量回归 | `npm run typecheck` 零错误；`npm test` 41 文件 / 309 例全绿 | 通过 |

**M58-9 第八轮评审收尾（判定基准与入参校验）**

| 需求 | 验证方式 | 结果 |
|---|---|---|
| 「待生效」判定基准漂移 | 抽 `isSessionDirPending(configured, pinned, pinnedBase)` 到 `session-dir.ts`，用**启动时**的 workspace 解析；切项目不再误报；补 4 例 | 通过 |
| 绝对路径未归一化 | `resolveSessionDir` 对绝对路径也 `resolve()`：`/a/sessions/` 与 `/a/sessions` 视为同一值 | 通过 |
| 入参校验 | `IPC_SKILLS.INSTALL/REMOVE`、`IPC_MCP.LOGIN/LOGOUT` 拒绝非字符串 / 空串 / 以 `-` 开头（会被 Pi 当选项） | 通过 |
| 全量回归 | `npm run typecheck` 零错误；`npm test` 41 文件 / 313 例全绿 | 通过 |

### M59 侧边栏「新建工作区」（§7.7、§7.10）

**实现**

- 顶部单按钮「新建工作区」→ `NewWorkspaceDialog`（系统目录选择器 + 手输路径，支持 `~/`）；
  提交后由主进程 `prepareWorkspace` 校验/创建目录，再 `runtimeApi.ensure({ workspace })`
  起一个以该目录为 cwd 的新运行时（= 新会话）。
- 每个 workspace 分组标题右侧新增 `+`（tooltip「在此工作区新建会话」）；
  与折叠按钮是兄弟节点（避免嵌套 `<button>`）；未知 workspace 不渲染该入口；`busy` 时禁用。
- 顶部原有的下拉菜单（新建会话 / 在其他项目新建 / 新建项目文件夹）整体移除。

**验收记录**

| 需求 | 验证方式 | 结果 |
|---|---|---|
| 顶部按钮改名并实现新建工作区 | dev 通道（CDP + 假 pi）：按钮文案「新建工作区」；对话框标题/说明/输入框/按钮齐全；手输 `/tmp/pc-ui/proj3/workspace-a` → 对话框关闭、`runtimeApi.list()` 出现该 workspace 的运行时、标题栏显示 `workspace-a` | 通过 |
| 历史工作区 + 按钮 | 同一实例：分组标题右侧出现 `aria-label="在此工作区新建会话"` 的按钮；点击后 `runtimeApi.list()` 切到该 workspace、标题栏随之更新 | 通过 |
| 失败路径 | 输入相对路径 `relative/path` → 对话框保持打开，`role="alert"` 显示主进程的「请填写绝对路径（以 / 开头）」；取消可关闭 | 通过 |
| 新工作区可见 | 空 workspace 由 `groupByWorkspace` 补一个 `isCurrent` 空组（排在最后），侧边栏把它滚入视野（`data-current-workspace` + `scrollIntoView`）；单测覆盖「空组存在 / 未落盘高亮 / 空串不造组」 | 通过（单测） |
| 回归 | `npm run typecheck` 零错误；`npm test` 41 文件 / 317 例全绿 | 通过 |

**评审记录（两轮）**

| 轮次 | 主要发现 | 处理 |
|---|---|---|
| 1 | 新建的 workspace 没有会话时侧边栏看不到（与 §7.10 验收 3 冲突）；对话框创建中可被 Esc/遮罩关闭导致「以为取消但已切换」；`pick`/`onCreate` 失败静默；`ensure` 失败只给「详情见横幅」；未知 workspace 的 + 被禁用而非隐藏；组标题用原生 `title` | 补空组 + 占位进组；`creatingRef` 竞态守卫；`readableIpcError` 兜底；`ensure` 改为判别式结果并直接回显；隐藏 +；Tooltip；`App.workspace` 优先 active runtime；支持 `~` |
| 2 | `createWorkspace` 漏改旧签名（失败也返回成功）；Tooltip 包裹导致 `flex-1` 失效；未知分组 Tooltip 露出内部哨兵；创建中无法退出（焦点陷阱）；空组排最后且不可见；切换帧可能双组高亮 | 改用 `result.ok`；给 Tooltip 传 `className` 控制布局；兜底文案本地化；允许随时关闭（请求继续，成功后照常切换）；列表 `scrollIntoView`；`workspaceMatches` 只在无会话文件时生效 |
| 2（低） | `sidebar.newWorkspaceFailed` 变成死键；`~/` 支持未写进提示；`~` 单测在家目录留残留 | 删键；提示改为「支持绝对路径与 ~/…」；单测用唯一名字 + finally 清理 |
| 3 | 补的空组恒 `isCurrent`（切换帧双高亮）；当前组点击标题仍写折叠状态；workspace 未 realpath（`/tmp` vs `/private/tmp` 多出空组）；历史工作区的 `+` 会静默重建已删除目录；无运行时时仍显示「新会话」占位 | 空组的 `isCurrent` 与常规组同条件；点击当前组不改折叠；`prepareWorkspace` 返回 realpath；`RuntimeTarget.createDirectory=false`（`+` 传 false，目录缺失给可读错误且不重建）；占位加 `hasActiveRuntime`。dev 通道已验证：创建后运行时 workspace 为 `/private/tmp/…`；对已删除目录点 `+` 弹出「工作目录不存在…」且未创建目录 |
| 4 | 非当前分组默认**展开**（与 §7.7 相反，46 条会话首屏全铺开）；`config.backend.cwd` 指向不存在的目录时被 boot 的 `ensure` 静默 `mkdir`（绕过「必须报错」）；同 workspace 已有未落盘会话时，`+` 复用旧运行时（点了没反应） | 折叠状态改存「已展开」集合（新键 `pi-gui-workspace-expanded`）→ 默认折叠；boot / 打开历史会话 / 重启 Pi 一律 `createDirectory:false`；`RuntimeTarget.freshKey` + 运行时条目记住 `freshKey`（`reindex` 不再丢键），`+` 每次真开新运行时。dev 已验证：默认只有当前组展开；连点两次 `+` 得到 `rt-3` → `rt-4`；`config.cwd` 写成不存在的目录时界面只显示「工作目录不存在…」且目录未被创建 |
| 4（低） | 会话 cwd 未归一，软链路径会多出一个空且不 current 的组；`workspace:resolve` 无调用方；`pi-service` 的 `startInWorkspace` / `noteWorkspace` 是死代码；`⋯` 菜单项与 §7.7 不符 | `SessionIndex` 把 cwd 归一为 realpath（带缓存，新增 4 例单测）；删除 `workspace:resolve` 链路与两个死方法；补文档。另修「当前会话文件不在列表里时整组不高亮」（`session-groups` 用 `fileListed` 判断，新增 2 例单测） |
| 4（收尾） | `/reload` 未透传 `freshKey`（未落盘会话重载后可能复用到另一个会话的进程）；新增会话动作缺少在途守卫（连按一次起一个进程）；`canonical` 就地改写缓存对象；`localStorage.setItem` 未 try/catch | 重载传 `freshKey`；动作套 `newSessionRef`；`canonical` 返回副本；写入 catch。新增 2 例单测（令牌往返、缓存命中后仍为 realpath） |

### M60 workspace 分组行的视觉整理（§7.7）

**问题**：收起的历史工作区是一排「圆角容器 + `border-t` 分隔线」，圆角让分隔线两端缺口、
看起来像表格断了；计数画成带边框的小方块，和右侧 `+` 抢注意力；当前 workspace 整块铺底色，
收起时比任何一条会话都显眼。

**改动**（`WorkspaceGroup.tsx`、`Sidebar.tsx`）

- 去掉组间分隔线，改为 `mt-2` 留白分组。
- 计数改成等宽纯数字、偏弱色；`0` 条时不显示。
- 当前 workspace：左侧 3px 竖条 + 更实字重，不再铺底色；竖条只打在**标题行**上（展开后不划过会话）；当前组不加 hover 底色并带 `aria-current`。
- 顶部「新建工作区」由 `secondary` 改为幽灵按钮（深色下 `secondary` 是整块高亮实色）。
- `+` 用略弱的默认色，悬停变前景色。

**验收记录**

| 需求 | 验证方式 | 结果 |
|---|---|---|
| 收起态不再有断裂分隔线 | dev 通道截图（浅色 / 深色各一张，`/tmp/pc-ui/collapsed-after.png`、`/tmp/pc-ui/groups-light.png`）：组间只剩留白 | 通过 |
| 计数不喧宾夺主 | 同上截图：计数为纯数字；当前组 0 条会话时不显示数字 | 通过 |
| 当前 workspace 仍有明确标记 | 同上：左侧竖条 + 加粗名称；展开后竖条不延伸（`groups-expanded.png`） | 通过 |
| 长 workspace 名不撑破侧边栏 | 新建 `a-very-long-workspace-directory-name-for-testing`：标题按钮 `scrollWidth === clientWidth`，名称以省略号截断，侧边栏无横向滚动 | 通过 |
| 回归 | `npm run typecheck` 零错误；`npm test` 42 文件 / 331 例全绿；`npm run package` 成功 | 通过 |
**评审记录（一轮）**

| 发现 | 处理 |
|---|---|
| `Sidebar` 的 `space-y-0.5` 特异性高于组容器的 `mt-2`，组间距实际仍是 2px（去线后组会粘成一片） | 删掉列表容器的 `space-y-*`，由组容器 `mt-2` 负责 |
| 计数与 `+` 用 `text-muted-foreground/70`，11px/14px 小元素对比度掉到 3.0–4.2:1（低于 AA） | 改回 `text-muted-foreground` 本体 |
| 顶部按钮注释写「细边」但实现无边框，静止态无可点击线索；焦点环在浅色下也弱 | 补 `border border-border/60`，hover 用 `bg-accent`（不再 `/60`） |
| 当前组点击标题无效却仍有 hover 底色，且无程序化语义 | 当前组去掉 hover 底色，加 `aria-current` |
| 组级与会话级竖条同为 2px 且位置一致，分不清标的是 workspace 还是会话 | 组级改 3px、贯穿整行、更淡（`/45`）；会话级竖条内缩 6px（不同列）。曾试过 `-left-1`，但负偏移被滚动容器裁掉（实测竖条直接不见了） |
| `+` 命中区 22×22 且紧贴折叠区（差 1px 就误收起）；两个裸 `<button>` 无 `focus-visible` | `size-4 p-1` = 24×24；补 `focus-visible:ring-1 focus-visible:ring-ring`；浅色 `--ring` 由 65% 压到 45%（原 2.44:1） |
| `hover:bg-accent/50` 在白底只有 1.06:1；占位项与选中行只差 2pp；非当前组名称比会话名更弱 | 统一整档 `hover:bg-accent`；占位改 `bg-muted` + `ring-1 ring-border`；非当前组名称改 `foreground/70` |
| 注释与实现不符（「2px 竖条」「更实的字重」） | 注释与 §7.7 表格一并对齐 |
| 复检：两级竖条仍同列（只差 1px）；`+` 命中区 22×22；裸 button 无 `focus-visible`；`hover:bg-accent/50` 仅 1.06:1；占位与选中行同色；父级文字比子级更弱 | 已全部修复（见上），并按浅色 / 深色截图复核：`groups-light.png`、`groups-dark.png` |

### M61 启动欢迎页（§7.10.1）

**问题**：启动时 `useRuntimes` 会按 workspace 决议自动 `ensure` 一个运行时并载入上次会话 ——
用户在一个自己没选过的目录里被直接塞进对话，也看不出「其实还没开始」。

**改动**

- `useRuntimes` 首屏只读健康状态与已有运行时，**不再自动 ensure**；删掉 `needsWorkspace`
  与 `WorkspacePicker`（以及 14 个 `guide.*` 文案键）。
- 新增 `WelcomeView`（`data-welcome`）：两个整行按钮「载入上次会话」「从新工作区开始」；
  没有历史会话时主入口禁用并写「还没有历史会话」（不隐藏）。
- 「上次会话」按 `updatedAt`（文件 mtime）取，不是列表第一条（列表按创建时间排序）；
  载入时 `createDirectory:false`，目录被删就显示可读错误。
- 没有活动运行时（启动 / 结束运行掉最后一个）即显示欢迎页，并隐藏侧边栏。

**验收记录**

| 需求 | 验证方式 | 结果 |
|---|---|---|
| 启动不自动载入上次会话 | 重启 dev（假 pi）：`data-welcome` 存在、`runtimeApi.list()` 为 0、无 `<aside>` | 通过 |
| 两个按钮 | 同上：按钮文案为「载入上次会话 / 已删除项目的会话 · /tmp/pc-ui/gone-project · 58 分钟前」与「从新工作区开始 / 选一个目录…」 | 通过 |
| 载入失败可读 | 点主入口（该目录已删除）：欢迎页下方出现「工作目录不存在：/tmp/pc-ui/gone-project（请重新创建它，或改用「新建工作区」）」 | 通过 |
| 从新工作区开始 | 点次入口 → 对话框 → 输入 `/tmp/pc-ui/proj4/welcome-test` → 欢迎页消失、侧边栏出现、标题栏 `welcome-test`、运行时 `rt-1` 的 workspace 为该目录 | 通过 |
| 结束后回到欢迎页 | 通过 CDP 关闭唯一运行时：`data-welcome` 重新出现 | 通过 |
| 回归 | `npm run typecheck` 零错误；`npm test` 42 文件 / 331 例全绿；`npm run package` 成功 | 通过 |
| 预检失败仍可达 | 以 `PI_GUI_PI_PATH=/tmp/pc-ui/definitely-missing-pi` 启动：显示「找不到 pi」安装引导页（而不是欢迎页）—— `App` 改读 `runtimes.health` 后这条路径才成立 | 通过 |
| 结束后无残留 | 建一个运行时 → 关闭：状态栏从「就绪 · 0/1k · 压缩」变为「未连接 · — · —」，不再有压缩入口 | 通过 |

**评审记录（一轮）**

| 发现 | 处理 |
|---|---|
| 欢迎页上 `health` 恒为 null（`usePiAgent` 在无 runtimeId 时直接 return），`pi` 未安装时看不到安装引导；`useRuntimes.health` 无人读 | `App` 改读 `runtimes.health ?? controller.health` |
| 结束最后一个运行时后 `stats` 残留（ctx / 缓存 / tokens 还挂着上一个会话） | 无运行时分支补 `setStats(null)` + 清空 models / thinkingLevels / commands / files |
| `config.backend.cwd` 不再参与启动，但文案仍称「启动目录」 | 语义改为「预填新建工作区对话框 + 状态栏兜底」：对话框新增 `initialPath`，i18n 与 §7.6 / §7.10 表格同步 |
| 历史会话扫描失败被吞，界面误报「还没有历史会话」 | 单独记录 `welcomeSessionsError`，主入口文案改为「历史会话读取失败」并在下方显示原因 |
| 失败原因同时出现在横幅与按钮下（读屏念两遍） | 欢迎页时 `runtimesError` 不进横幅，只就地显示 |
| 死常量 `IPC.START/STOP/…/START_IN_WORKSPACE` 等与文档「已删除」矛盾；`HealthReport.workspace` 注释、多处「引导页」注释、App 里两处残留 JSDoc | `IPC` 只保留 `LIST_SESSIONS/HEALTH/PROBE_PATH`；注释与 §8 同步；删残留 JSDoc；`pickLatestSession` 抽到 `session-groups` 并补 3 例单测 |

**评审记录（二轮）**

| 发现 | 处理 |
|---|---|
| `NewWorkspaceDialog` 的 `initialPath` 只加了 prop、没有接线（预填实际不生效） | 在调用处传 `settings?.backend.cwd`；重置时机改为**只在 open 翻转时**取一次，避免 `config:changed`（改主题也会广播）清掉用户已输入的路径 |
| `showWelcome` 缺 boot 门闩：渲染层重载时会先闪一帧欢迎页再跳回会话 | `useRuntimes` 增加 `booted`（`health` 与 `runtimeApi.list()` 并行完成后置真），`showWelcome` 依赖它 |
| 会话列表还在扫描时就断言「还没有历史会话」 | 增加 `welcomeSessionsLoading`，副标题三态：正在读取 / 没有历史 / 读取失败 |
| 从欢迎页切设置页再回来会清掉失败原因，而横幅在欢迎页被抑制 → 失败彻底无声 | 只在**进入运行时**时清 `welcomeError`（不在重新进入欢迎页时清） |

### M64 macOS dmg 安装包（§11.1）

**需求**：把 `npm run make` 的产物从「只有 zip」扩到「zip + macOS dmg 安装包」，
双击挂载后把 `Pi Cable.app` 拖进 `Applications` 即完成安装；本轮不做签名与公证。

**改动**

- 新增 devDependency `@electron-forge/maker-dmg`（8.0.1，与其余 forge 包同版），
  它依赖 `electron-installer-dmg` 5.0.1 → `appdmg`。
- `forge.config.ts`：`makers` 增加 `MakerDMG`（`title: "Pi Cable"` / `icon: resources/icons/icon.icns` /
  `format: "ULFO"` / `iconSize: 96` / 仅 darwin）；zip 保留不动。内容布局用 maker 默认
  （app 在左、`/Applications` 链接在右），不另做背景图。
- `package.json`：新增 `npm run make:dmg`（`--targets dmg`）。
- `AGENTS.md`：新增 §11.1（dmg 的产物、卷名、镜像格式、未签名说明与 `--targets` 的踩坑），
  并同步 §2.3 / §3 / §11 / §12 的说法（dmg 不再是「未来扩展」）。

**验收记录**

| 需求 | 验证方式 | 结果 |
|---|---|---|
| `npm run make` 能产出 dmg | `npm run make:dmg`，查看 `out/make/dmg/arm64/` | 通过（`Pi Cable-0.1.0-arm64.dmg`，128MB） |
| 镜像未损坏 | `hdiutil verify` | 通过（`checksum … is VALID`） |
| 挂载后是可拖拽安装的布局 | `hdiutil attach` 后 `ls` | 通过（`Pi Cable.app` + `Applications -> /Applications` + `.background/` + `.DS_Store`） |
| 卷名与卷图标 | 挂载点为 `/Volumes/Pi Cable`；比对 `.VolumeIcon.icns` 的 md5 | 通过（与 `resources/icons/icon.icns` 一致：`3e868a2d…`） |
| 应用元信息 | `PlistBuddy` 读 `Info.plist` | 通过（`CFBundleName=Pi Cable`、版本 `0.1.0`、`CFBundleIconFile=electron.icns` 而**文件内容**是我们的图标（md5 同上），这是 `@electron/packager` 的固定文件名） |
| 产物可启动 | 从挂载点 `cp -R` 到 `/tmp` 后直接跑 `Contents/MacOS/Pi Cable`，观察 12s | 通过（进程持续存活、无崩溃输出、`~/Library/Application Support/Pi Cable` 有新写入；此前 M62 记的「本机 AMFI 拦截未签名构建」未复现） |
| 未签名状态 | `spctl -a -vvv` | 符合预期：`code has no resources but signature indicates they must be present`（被 Gatekeeper 拦，需右键「打开」） |
| 回归 | `npm run typecheck`、`npm test` | 通过（typecheck 零错误；383 例全绿） |
| `--targets` 传错会静默丢配置 | 先用 `--targets @electron-forge/maker-dmg` 跑一次，再用 `DEBUG=electron-installer-dmg` 看 spec | 已知并已避开：传包名时 Forge 找不到同名 maker，退回 `config: undefined`，产出 UDZO + Electron 默认卷图标；改传 `dmg` 后 spec 为 `format: 'ULFO'`、`icon: resources/icons/icon.icns`。已写入 §11.1 |

**已知限制**

- 未签名 / 未公证，没有 Apple 开发者证书；内部分发时需右键「打开」。
- 只产 arm64（本机架构），未做 universal 与 x64 交叉构建。
- `CFBundleIdentifier` 仍是 packager 默认的 `com.electron.pi-cable`，未定产品级 id（改它会动到
  代码签名与后续公证的标识，留到有证书时一并定）。

### M65 起始页改版（B2）＋ 远程工作区（§7.10.1、§7.10）

**需求**：原欢迎页只有两个整行大按钮，无法直接看到并选择历史工作区，也无法表达
「最近工作区在远程主机上」；按用户选定的 B2 原型（`docs/prototypes/welcome-b2.svg`）
重排布局与信息层级，并补齐远程工作区与远程新建工作区入口。

**改动**

- 布局（B2）：内容块最大宽 720px、窗口内上下居中（`m-auto`，880×600 放不下时内容区滚动）；
  品牌改为 32px 图标 + 18px 名称同行居中；主入口为白底 1px 边框 + 轻阴影的三层卡片
  （eyebrow / 会话名 / 机器徽标 + 工作区名 + 时间，整卡可点、右侧「继续」为视觉靶心）；
  最近工作区为 2×2 网格（348×116、gap 24/16、`bg-muted` 无边框）；新建工作区为 64px 整行卡片；
  页脚环境信息固定在底部。
- 新模型 `lib/welcome.ts`（纯函数 + 9 例单测）：本机与远程会话按 `host + NUL + path` 复合键分组，
  远程不传本机 `homeDir`（不误缩写远端路径），跨主机按最近活动时间排序，取前 4 个并保留总数，
  「上次会话」取全局最新（可以是远程）；过滤缺少 `cwd` 的损坏会话。
- `WelcomeView.tsx`：主入口三态（读取失败 / 正在读取（含远程连接与配置未就绪）/ 没有历史），
  加载中禁用主入口与工作区卡片；工作区卡片显示机器徽标（多机时本机显示「本机」，远程显示
  Server 图标 + 主机名 + `SSH`）、路径（本机 `~` 缩写、远程完整远端路径）、最新会话与相对时间；
  点击卡片按 `{ workspace, host?, sessionFile, createDirectory:false }` 载入该工作区最新会话。
- 远程状态：连接中的主机显示「正在连接 {host}…」；失败显示「{host} 未连接：{原因}」+「重试」
  （调用 `loadHostSessions(host, true)`）。
- 顶栏：`MainHeader minimal` 在欢迎页只保留右上角「设置」入口与 Windows/Linux 窗口按钮；
  仍不画分割线（设置页此前从欢迎页不可达）。
- 新建工作区对话框：新增 `hosts` 与 `onCreate(path, host?)`；`remote.hosts` 非空时显示目标主机
  选择（本机 / 各远程主机），切主机清空路径与错误，远端隐藏目录选择器并用远端文案；
  `App.createWorkspace` 远端分支走 `sshPrepareWorkspace(host, path, true)` →
  `ensure({ host, workspace, createDirectory:false, freshKey })`。
- 失败原因保留：`welcomeError` 改为只在真正进入运行时（`runtimes.activeId !== null`）时清除，
  欢迎页 ↔ 设置页往返不再吞掉上一次载入失败的原因。
- 文档：`AGENTS.md` §5 / §7.2 / §7.10 / §7.10.1 / §17.7 同步；`BrandBar` 注释 56→32。

**验收记录**

| 需求 | 验证方式 | 结果 |
|---|---|---|
| 欢迎页 B2 布局与默认态 | 生产构建（`out/Pi Cable-darwin-arm64/Pi Cable.app`）＋ 隔离 `PI_GUI_SESSION_DIR=/tmp/pc-welcome-ui/sessions`（11 个虚构会话 / 4 工作区），CDP 读回：`[data-welcome]` 存在；主卡 y=208；4 张卡片 348×116，网格 2×2（gap 24/16）；新建卡 720×64；1180×820 截图与 `welcome-b2.svg` 一致；暗色注入 `.dark` 后层级正常 | 通过 |
| 继续上次会话（本机 / 远程） | 单测覆盖跨主机取最新；假 ssh（`SHELL` + fake `ssh`，主机 `thinkpad` 返回 2 条会话，mtime 最新）生产构建实测：主卡显示 `支付回调重试` + `thinkpad SSH` + `api-gateway · 刚刚`；本地不存在目录点击后下方出现「工作目录不存在：…」，停留欢迎页 | 通过 |
| 最近工作区混排、排序、截断 | 单测 9 例（跨主机排序 / 复合键 / 远程不缩写 / limit 与 total / multiMachine / 空 cwd 过滤 / 空列表）；假 ssh 生产构建实测卡片顺序 `api-gateway(thinkpad) → shop(本机) → percho(thinkpad) → pi-cable(本机)`，右上 `最近 4 个 / 共 6 个`，本机卡 `本机` 徽标、远程卡 `thinkpad SSH` + `/srv/apps/api-gateway` | 通过 |
| 远程加载中 / 失败 / 重试 | 假 ssh 列表命令延时 3s：本地 4 卡已出但均 `disabled`，主卡显示「正在读取历史会话…」且禁用，页脚上方显示「正在连接 thinkpad…」；加载完成后恢复可点并换成远程主卡。临时配置 `remote.hosts=["build-box"]`（不在 ssh config）：显示 `build-box 未连接："build-box" 不在 ~/.ssh/config 里，拒绝连接` +「重试」，无远程卡、本机卡显示 `本机` 徽标 | 通过 |
| 设置入口与失败原因保留 | 生产构建点击右上角设置 → 设置页渲染（外观分类可见）→ 返回按钮回欢迎页；主入口失败后在欢迎页显示错误 → 进设置 → 返回：错误仍在 | 通过 |
| 新建工作区对话框主机选择 | 临时配置 `remote.hosts=["build-box"]`：对话框显示目标主机 pills（本机 / build-box）；选 build-box 后标题「在 build-box 上新建工作区」、说明/占位符/提示切远端、目录选择按钮隐藏；切回本机恢复；Esc 关闭；`hosts=[]` 时为单机旧对话框（本机后台验证）。远端创建链路由 `createWorkspace` 代码路径 + 既有 `sshPrepareWorkspace` 单测核对 | 通过 |
| 最小窗口 880×600 | CDP `Emulation.setDeviceMetricsOverride(880,600)`：内容区 `overflow-y:auto`（scrollHeight 655 > clientHeight 523），页脚固定底部，滚到底后新建卡完整可见（top 478.9 / bottom 542.9 ≤ 页脚 567.2），无横向溢出（docScrollWidth 880） | 通过 |
| dev 通道 | `npx electron-forge start -- --user-data-dir=/tmp/pc-welcome-dev2 --remote-debugging-port=9225` + 隔离会话目录：`http://localhost:5173/`，`[data-welcome]`、4 张卡片、6 个桥齐全、header 仅「设置」、无运行时异常 | 通过 |
| 生产通道 | `npm run package` 成功；`out/Pi Cable-darwin-arm64/Pi Cable.app/Contents/MacOS/Pi Cable` 直接启动，逐项完成上述界面 / 失败 / 远程 / 设置交互验证并截图核对 | 通过 |
| 回归 | `npm run typecheck` 零错误；`npm test` 55 文件 / 427 例全绿；Tailwind 生成物含 `h-\[116px\]` / `max-w-\[720px\]` / `text-\[9.5px\]` / `rounded-\[14px\]` 等新类 | 通过 |

**评审记录（独立 reviewer 子代理）**

| 发现 | 处理 |
|---|---|
| 中：远程主机仍在连接时主入口已可点，会把仅本机结果当成「全局最近」并点错会话 | `App` 汇总 `welcomeLoading = 本机会话扫描 / 配置未就绪 / 远程加载中`；`WelcomeView` 加载期间禁用主入口与工作区卡片，主卡标题显示「正在读取历史会话…」且不展示临时本地会话名，按钮弱化为 muted |
| 中：欢迎页 → 设置 → 返回会清掉 `welcomeError`（旧版无设置入口不可达，本次新增后成为回归） | `welcomeError` 改为仅在 `runtimes.activeId !== null` 时清除；已在生产构建重测「失败 → 设置 → 返回」错误保留 |
| 中低：`settings === null` 时把「配置未读到」当成没有远程主机，可能闪现「还没有历史会话」 | `!settings` 计入 `welcomeLoading`，主卡走读取中态，不显示错误结论 |
| 低：`BrandBar` 注释仍写欢迎页图标 56px | 改为 32px；`AGENTS.md` §17.7 措辞同步 |
| 低：缺 M65 进度与验收/评审记录（§14/§16/§15.5 门禁） | 本节 + 里程碑 M65 + 上述验收记录补齐 |

> 清理：测试用的临时会话目录 / 临时 userData / 假 ssh 脚本均位于 `/tmp/pc-welcome-ui`、`/tmp/pc-welcome-dev2`，测试结束已删除；测试启动的子进程已结束。

### M66 SSH 完善（§4.2、§7.6、§7.7、§7.8）

**需求**：补齐三段 SSH 体验：① 远程主机管理（设置页可管理/搜索/看连接状态/重试）与远程会话的
系统终端入口；② 批量 SSH 性能（`@` 引用一条 ssh 读完、远程会话列表减少每文件进程）；
③ 连接稳定性与交互（失败就地重试、机器分区折叠高度过渡）。

**改动**

- 设置页远端管理：`BackendSettings` 新增「远程主机」组，读取 `App` 的 `remoteSummaries` 展示
  连接中 / 已连接会话数 / 失败原因，失败行带「重试」、成功行带刷新按钮；「管理远程主机…」打开
  `RemoteHostsDialog`。对话框新增搜索框（别名子串过滤，无匹配提示）与「已选 N 台」计数。
  侧栏机器分区错误态增加就地「重试」按钮（不等 30s 轮询）。
- 远程终端：`MainHeader` 远程会话仍隐藏 `🗀 打开文件夹`，但保留 `⌨`（tooltip
  「在远程主机打开终端」）；`system:open-terminal` 主进程按活动运行时自动分流 —— 远程用
  `openRemoteTerminal(host, workspace, configured)`：host/workspace 均来自主进程运行时
  （不接受渲染层传参），host 再过 `isValidSshAlias`，argv 为
  `ssh -t <host> "cd '<workspace>' && exec \"${SHELL:-/bin/sh}\" -l"`（单引号转义）。
  已知 CLI 终端映射运行命令参数；macOS `.app` 写 0700 临时 `.command` 脚本（60s 清理）经
  `open -a` 启动；未知终端返回可读错误。`launchDetached` 改为等 `spawn` 事件再判成功，
  异步 `ENOENT` 不再被吞掉。`redline.test.ts` 把 `system-actions.ts` 加入写允许清单并注明临时脚本用途。
- 批量 `@`：`remote-files.ts` 新增 `buildRemoteMentionBatchScript` / `parseRemoteMentionBatch`，
  `expandRemoteFileMentions` 把最多 8 个引用合成**一次** ssh：脚本按索引输出
  `R\t<idx>\t<ok|missing|tooLarge|outside>\t<base64>`，仍先 `readlink -f` 校验 root 内、
  单文件 256KB / 合计 512KB / 二进制跳过，失败引用保留原 token。
- 远程会话列表：`buildListSessionsScript` 改为 `find … -exec stat … {} + | awk '…'`：
  批量 stat 方言（BSD `-f '%m %z %N'` / GNU `-c '%Y %s %n'`）+ **单个** awk 进程用
  `getline < file` 读取每个会话的 header / 最后一条 `session_info` / 首条用户消息；
  每文件进程数从 2 降到合计约 3（find + 少量 stat + awk）。
- 机器分区：`MachineSection` 折叠改为 `grid-template-rows: 0fr ↔ 1fr` 150ms 过渡，
  折叠后仍挂载并 `inert` 禁用焦点（与工作区分组一致，§7.2.1）。
- 文档/文案：`AGENTS.md` §7.6 / §7.7 / §7.8 / §10 同步；中英字典新增键并移除旧
  `welcome.remoteRetry`（统一用 `remoteHosts.retry`）。

**验收记录**

| 需求 | 验证方式 | 结果 |
|---|---|---|
| 设置页远程主机管理 | 隔离 `--user-data-dir` + 假 ssh（`thinkpad` 成功 1 条会话 / `ser` 失败）+ 假 pi：设置 › 后端显示两行 —— `thinkpad:ok`「1 个会话」、`ser:error`「ser 未连接：…」+ 重试 + 刷新按钮；点设置页重试，假 ssh 日志调用数 8→9 | 通过 |
| 主机搜索对话框 | 点「管理远程主机…」打开对话框：初始列出 5 个 Host（含真实 `~/.ssh/config` 别名）+「已选 2 台」；输入 `think` 后仅剩 `thinkpad`；输入 `zzzz` 显示「没有匹配的主机」；清空可恢复 | 通过 |
| 侧栏失败就地重试 | 远程运行时建立后侧栏机器分区为 `本机 / thinkpad / ser`；`ser` 分区错误态含 `data-machine-retry="ser"`，点击后假 ssh 日志调用数 17→19 | 通过 |
| 机器分区折叠过渡 | CDP 读回：初始 `grid-template-rows:0fr` / 高 0 / `inert=true` / transition `0.15s`；点击展开 `1fr` / 高 82.1 / `inert=false`；再点收起回到 `0fr` / 高 0 / `inert=true` | 通过 |
| 远程会话终端入口与安全 | 假 ssh + 假 pi 建立 `thinkpad` 远程运行时：header 按钮为「折叠侧边栏 / **在远程主机打开终端** / 查看 System Prompt / 设置 / 主题 / 界面语言」，无「在文件管理器中打开」；`window.systemApi.openTerminal()` 返回 null | 通过 |
| 远程终端 argv（CLI 终端） | 临时配置 `backend.terminal=/tmp/…/fake-kitty/kitty`，点 `⌨`：假 kitty 记录 argv = `ssh` `-t` `thinkpad` `cd '/srv/apps/api-gateway' && exec "${SHELL:-/bin/sh}" -l`（`cd --` 已去掉，兼容更多远端 sh） | 通过 |
| 远程终端 macOS `.app` 路径 | 临时配置 `backend.terminal=/Applications/FakeTerm.app` + 假 `open`：记录 `open -a /Applications/FakeTerm.app /tmp/…/open.command`；脚本权限 `-rwx------`，内容 `#!/bin/sh\nexec 'ssh' '-t' 'thinkpad' 'cd …'` | 通过 |
| 远程终端纯逻辑 | `terminal.test.ts` 新增 3 例：`remoteTerminalArgv` 单引号转义、已知终端命令映射、`resolveConfiguredTerminalCommand`（kitty -1 / .app→null / 未知→null） | 通过 |
| 批量 `@` 单 ssh | `remote-files.test.ts` 新增 3 例：输出解析（ok/missing/outside/tooLarge/越界索引）；脚本含 root 守卫与按索引输出；本机 sh 实跑一条脚本读取正常/缺失/256KB+ 超限/符号链接越界 4 种情况，正常内容 base64 还原一致 | 通过 |
| 远程会话列表合并进程 | `remote-sessions.test.ts` 断言脚本含 `-exec stat … {} +` 且只有 1 个 `| awk '`；本机 sh 实跑多文件（目录名含空格）列出 2 条，cwd/预览正确；旧 7 例解析用例全绿 | 通过 |
| 回归 | `npm run typecheck` 零错误；`npm test` 55 文件 / 435 例全绿；`npm run package` 成功 | 通过 |
| dev 通道 | `npx electron-forge start -- --user-data-dir=/tmp/pc-ssh-ui/userdata --remote-debugging-port=9228` + 假 SSH/Pi：`http://localhost:5173/` 欢迎页（2 个工作区）、进入远程运行时（`本机 / thinkpad / ser`）、header「在远程主机打开终端」、点击后假 kitty 记录正确 argv、无运行时异常 | 通过 |
| 生产通道 | `out/Pi Cable-darwin-arm64/Pi Cable.app` 直接启动（端口 9227）：欢迎页混排、远程主卡进入对话、远程终端（.app 与 CLI 两种配置）、设置页远程主机状态/重试、搜索对话框、折叠过渡全部按上述记录核对 | 通过 |
| 真实 GUI 终端窗口 | 自动化只验证到 `open -a`/`kitty` 的 argv 与临时脚本；真实 Terminal/iTerm/GUI 窗口未人工点开 | 未验证（已记 `TODO.md` P0 人工项） |

**评审记录**

- ① `pi_subagent`（reviewer，只读）调用超时（600s，无输出）；② 改用 `pi -p` 只读评审同样超时。
  本轮改为实现者逐文件自查并补单测，自查覆盖：批量脚本的 root 越界 / 符号链接 / 超限 / 二进制 /
  单总大小上限 / base64 解码、`remote-sessions` 的 POSIX sh + BSD/GNU stat 与路径含空格、
  `OPEN_TERMINAL` 只取活动运行时 host/workspace、macOS `.command` 的 0700 权限与单引号转义、
  redline 写文件白名单理由、inert 焦点隔离。补做独立评审记在 `TODO.md` P1.2（评审服务恢复后）。

### M67 图标改版 v6：缆线成 π + 大插头格（§17.2、§17.4）

**需求**：旧版图标把 π 缩在 200×200 的插头小格里（笔画 30px），在 512 与 32px 下都不突出；
在保留「深底圆角 + 3×3 端口网格 + 左下插头 + 缆线小钩」的基础上做强化。
先产出 v1–v6 共 6 版 SVG 渲染对比，用户选定 **v6 = v1（大插头格 + 加粗 π）与 v2（粗缆线走成 π）的结合**。

**改动**

- `resources/icon.svg`：
  - 缆线改为 74px 粗描边（原 38）自己走成 π：`M300 618` 左腿上升 → 圆角 `Q300 320 416 320`
    横梁 `y=320` → 圆角 `Q728 320 728 436` 右腿下降 → 末端外翘小钩（`C… 838 758`），
    `stroke-linejoin="round"` + `stroke-linecap="round"`；
  - 插头格由 `188..388 / 638..838`（200×200，rx=40）放大到 `152..448 / 620..916`（296×296，rx=52），
    套环改为 `266,574,68×90,rx=20`；
  - 格内 π 放大加粗：横梁 `M212 738 Q300 708 388 738`（48px）、双腿 46px（原 30px）；
  - 网格线透明度 0.13 → 0.11（粗缆线压过网格时不抢眼），其余配色不变。
- `resources/icons/`：`npm run icons` 重新生成全部位图（16–512）、`icon.png`、`icon.ico`（7 尺寸）、`icon.icns`。
- 文档：`AGENTS.md` §1 / §17.2（图层表、构图意图、圆角与钩的规则、坐标表、描边约束）/ §17.4
  （32px / 16px 验收口径）/ §17.7（矢量图体积说明）；`PROGRESS.md` 本节与 M67 里程碑。

**验收记录**

| 需求 | 验证方式 | 结果 |
|---|---|---|
| 图标 SVG 渲染（512 细节） | Chromium（Electron offscreen）栅格化后目视 `icon-512.png`：深底圆角、3×3 网格、74px 暖白 π 形缆线（圆角拐角 + 外翘小钩）、左下 296 暖白插头格（套环 + 加粗 π 横梁与双腿） | 通过 |
| 32px 可辨识度 | 目视 `icon-32.png`：可分辨「暖白插头方块（含 π）」「π 形暖白粗缆线」与「末端小钩」 | 通过 |
| 16px 退化 | 目视 `icon-16.png`：退化为暖白方块 + 缆线轮廓，无硬边 | 通过 |
| 全部产物生成 | `npm run icons`：8 档 PNG + `icon.png` + `icon.ico` + `icon.icns` 时间戳全部更新，无警告 | 通过 |
| 品牌标记引用 | `grep` 确认 `BrandBar` / `WelcomeView` 仍直接 import `resources/icon.svg?url`；打包后渲染层 bundle 含内联的新 SVG（data URL，文件 2926B < 4KB 阈值） | 通过 |
| 回归 | `npm run typecheck` 零错误；`npm test` 全绿；`npm run package` 成功，产物内 `icon.icns` 与 `resources/icons/icon.icns` 一致 | 通过 |
| 双通道自测 | 本次为纯图标资产变更（无渲染层/主进程代码改动，dev 与生产产物共用同一份 `icon.svg` 与重新生成的位图）：dev 通道以 `npm run icons`（Electron Chromium 栅格化）与资源核对代替启动界面；生产通道核对 `npm run package` 产物内的 `icon.icns` 与渲染层内联 SVG | 通过（按资产变更口径执行，未启动 GUI） |

**评审记录**

- 纯几何 + 渐变资产变更，不涉及 IPC / 并发 / 路径 / 凭据；按 §16.4 无需独立评审。

### M68 设置 › SSH 管理 + 自定义主机（§4.2、§7.6）

**需求**：设置里增加独立的 SSH 管理入口；除导入 `~/.ssh/config` 的别名外，支持用户手工输入
**主机地址、端口、用户名、密码、私钥/证书**来连接 ssh config 之外的主机，且不能把密码明文
写进 `config.json` 或泄露给渲染层。

**改动**

- 设置页新增第 8 个分类 **SSH**（`SshSettings.tsx`，位于后端与模型之间）：
  - 来自 `~/.ssh/config` 的别名：状态 / 会话数 / 重试 + 「选择主机…」（复用 `RemoteHostsDialog`）；
  - 自定义主机列表：显示 `[user@]host[:port]`、密码是否已保存、证书路径、连接状态 / 重试；
    支持新增、编辑（名称锁定、密码留空保持 / 勾选清除）、删除（`ConfirmDialog`）。
  - `SshConnectionDialog.tsx`：名称 / 主机地址 / 端口 / 用户名 / 密码 / 私钥证书（文件选择器）。
- 数据模型：`RemoteSettings.customHosts: CustomSshHost[]`（name/hostname/port?/username?/identityFile?），
  `ConfigStore` 校验归一化（非法条目/字段丢弃，别名冲突与重名丢弃）；默认 `[]`。
- 凭据：新 `ssh-credentials.ts`：
  - 密码用 Electron `safeStorage` 加密存 `userData/ssh-credentials.json`（0600，临时文件 + rename + 写入串行链）；
  - `ssh-askpass.sh`（0700，只打印 `$PI_CABLE_SSH_PASSWORD`）在 bootstrap 创建；
  - 渲染层只有 `window.sshApi.list()` 的 `hasPassword`，`save/remove/pickIdentityFile` 不返回密码。
- 统一连接解析：新 `ssh-targets.ts`（`resolveSshTarget` / `buildSshInvocation`）：
  - 自定义主机拼 `-p <port>`、`-l <user>`、`-i <展开 ~/> -o IdentitiesOnly=yes`、
    `-o StrictHostKeyChecking=accept-new`（首次连接由 ssh 自己写 known_hosts，不改 `~/.ssh/config`）；
  - 有密码时不加 `BatchMode=yes`，加 `-o NumberOfPasswordPrompts=1` 并通过环境
    `SSH_ASKPASS` / `SSH_ASKPASS_REQUIRE=force` / `PI_CABLE_SSH_PASSWORD` 认证；密码不进 argv；
  - `ssh-exec.ts`、`pi-transport.ts`、`remote-files.ts` 的 `cat`、`system-actions.ts` 的远程终端
    （含 `.app` 导出 askpass 环境）全部改走该构造器；`assertKnownHost` 接受自定义主机（仅配置里存在）。
  - 保存 / 删除后清理 probe / remoteSessions 缓存；`SshSettings` 保存后调用 `onRetryRemote` 强制重连。
  - macOS `.app` 的 `.command` 脚本不直接写密码：另存 0600 短命 `password` 文件，脚本读入环境变量后
    立刻删除该文件并 `rm -f "$0"`；60s 定时器 + `before-quit` 的 `cleanupRemoteTerminalTempDirs` 兜底清理。
  - 密码禁止换行 / NUL；字段错误（名称非法/占用、地址、端口、用户名、证书路径）由主进程返回可读中文。
- `App.tsx`：`configuredRemoteHosts` 合并 ssh 别名与自定义主机（启动/30s 轮询/新建工作区主机选择都包含）；
  `loadHostsBatch` 处理在飞期间收到的 `pendingForce`。
- `package.json`：新增 `npm run dev` 别名（= `electron-forge start`，带 `predev` 沙箱检查）。
- `AGENTS.md` §4.2/§5/§7.6/§7.7/§7.8/§9.2/§10/§11/§12、README 八类设置同步；`redline.test.ts` 把
  `ssh-credentials.ts` 加入写文件允许清单并注明只写应用凭据。

**验收记录**

| 需求 | 验证方式 | 结果 |
|---|---|---|
| 设置 › SSH 页与导航 | 生产构建 + CDP：设置导航顺序 `外观/后端/SSH/模型/交互/工具/技能/MCP`；SSH 页渲染 `[data-ssh-imported]`（空态）+ `[data-ssh-custom]`（空态）+「添加自定义主机…」 | 通过 |
| 新增自定义主机（主机/端口/用户/密码/证书） | 打开对话框填 `prod-box / 10.0.0.9 / 2222 / deploy / s3cret-pw / /tmp/…/fake-key` 保存：对话框关闭；行显示 `prod-box | 自定义 | deploy@10.0.0.9:2222 | 密码已保存 | /tmp/…/fake-key | 1 个会话`；假 ssh 日志首条参数含 `-o NumberOfPasswordPrompts=1`（无 BatchMode）`-p 2222 -l deploy -i /tmp/…/fake-key -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new 10.0.0.9`，不含密码；`PASSWORD_LEN=9`、`ASKPASS=…/ssh-askpass.sh`、`REQUIRE=force` | 通过 |
| 密码加密与落盘边界 | 检查 `config.json`：`remote.customHosts` 仅 name/hostname/port/username/identityFile，无密码；`ssh-credentials.json` 存在且不含明文 `s3cret-pw`；`ssh-askpass.sh` 权限 `700`；渲染层 `sshApi.list()` 仅返回 `hasPassword: true` | 通过 |
| 自定义主机进入会话/欢迎页 | 保存后返回欢迎页：主卡为 `自定义主机会话 / prod-box SSH / custom-app · 刚刚`，最近工作区卡片显示 `prod-box SSH` + `/srv/custom-app` | 通过 |
| 编辑保持密码 | 编辑对话框：名称 disabled、密码为空且占位「已保存（留空保持不变）」、显示清除复选框；把端口改为 2223 保存：行更新为 `deploy@10.0.0.9:2223` +「密码已保存」；假 ssh 新参数含 `-p 2223`；`config.json` 端口已更新 | 通过 |
| 删除 | 点删除 → 确认框说明 → 确认：行消失、显示自定义空态；`config.json` 的 `customHosts` 变 `[]`；`ssh-credentials.json` 变为空映射密文；`ssh-remote-sessions`/probe 缓存被清理 | 通过 |
| 校验错误就地显示 | 名称填 `thinkpad`（真实 ssh config 别名）保存：`[data-ssh-error]` 显示「名称「thinkpad」已被使用…」；端口 `99999` 显示「端口必须是 1–65535 的整数」 | 通过 |
| 纯逻辑/配置单测 | `ssh-connections.test.ts` 6 例（合法/字段错误/IPv6/归一化）、`ssh-targets.test.ts` 5 例（别名/custom 选项/密码走 env 不进 argv/BatchMode 规则）、`config-store.remote.test.ts` 新增 3 例（customHosts 校验/合并/冲突丢弃）；`npm test` 57 文件 / 449 例全绿 | 通过 |
| 回归 | `npm run typecheck` 零错误；`npm run package` 成功 | 通过 |
| dev 通道（`npm run dev`） | `npm run dev -- -- --user-data-dir=/tmp/pc-ssh-custom/userdata --remote-debugging-port=9230` + 假 ssh/pi：页面 `http://localhost:5173/`；SSH 页桥可用；`window.sshApi.save` 建 `dev-box` 返回 `{ok:true}`；`list()` 返回 `hasPassword:true`；SSH 页行 `dev-box | 自定义 | devuser@10.0.0.9:2200 | 密码已保存 | 1 个会话`；无运行时异常。改动收尾后再次启动 dev（端口 9232）确认 `window.sshApi` 桥与页面正常、无异常 | 通过 |
| 重启后密码仍可解密 | 生产构建重启同一 userData（端口 9231）：`sshApi.list()` 仍返回 `hasPassword: true`；SSH 页行显示 `密码已保存 | 1 个会话`（假 ssh 重新连接成功）；`ssh-askpass.sh` 仍为 700 | 通过 |
| 生产通道 | `out/Pi Cable-darwin-arm64/Pi Cable.app`（端口 9229）完成上述新增/编辑/删除/欢迎页/错误路径实测 | 通过 |
| 真实主机密码 / 证书认证 | 假 ssh 验证了参数与 askpass 环境；未对真实 ssh 主机做密码/私钥登录测试 | 未验证（记 `TODO.md` P0 人工项） |

**评审记录**

- `pi -p` 独立评审再次超时（120s 无输出），未完成；实现者自查覆盖：safeStorage 加密范围与文件权限、
  密码不出现在 argv/config/渲染层返回、临时 `.command` 与密码文件自删 + 退出兜底、自定义字段与选项注入边界、
  `~/` 展开、`accept-new` 仅影响 known_hosts、主进程 IPC 入参校验、配置归一化冲突丢弃、`redline` 写允许清单。
  独立评审补做记在 `TODO.md` P1.2（M66/M68）。

### M69 P1 待办清理 + 用户消息可选中复制（§7.1、§7.1.1、§7.13、§4.2、§11）

**改动**

- `!command` 实时输出：主进程 `normalizeEvent` 消费 RPC-only `bash_execution_update`，合帧器按 `commandId` 合并；
  渲染层累积 `bashLive`（尾部 64KB，在 `runBash` / 运行时切换时清空）并交给 `BashCard` 运行中显示；
  两条 `!command` 并发由 App 拒绝并提示先停止上一条。
- 空会话输入框停靠：`App` 用底部弹性占位（`data-empty-dock-spacer`）做 `flex-grow 1 → 0` 的 220ms 过渡，
  抽屉 / widget 存在时不启用居中。
- 配置重置：删除无 UI 入口的 `ConfigStore.reset`、`config:reset`、`SettingsSection` 与 preload/renderer API。
- `RuntimeManager.ensure`：把已有运行时的「复用 + 复用失败重建」与新建一起纳入同一个 in-flight Promise，
  避免复用失败时并发调用各起一个进程。
- 死代码与门禁：清理严格模式报出的未使用导入 / 常量 / 死函数；`tsconfig.json` 开启
  `noUnusedLocals` / `noUnusedParameters`；新增 `scripts/check-format.mjs`（LF / 无 Tab / 无行尾空白 / 末尾换行），
  `npm run lint` 与 `npm run format:check` 纳入脚本。
- 补单测：`system-prompt.test.ts`、`config-store.test.ts`、`display-payload.test.ts`、
  `pi-runtime-settings.test.ts`、`ssh-credentials.test.ts`（测试文件均用假 `safeStorage` 验证加密落盘与 0600）。
- 自定义 SSH 进阶：`CustomSshHost` 新增 `proxyJump` / `hostKeyPolicy`；凭据存储拆分登录密码与密钥口令
  （`safeStorage` 同文件不同键；askpass 脚本按口令/密码提示返回对应环境变量）；`ssh-targets` 生成
  `-J` 与 `StrictHostKeyChecking=<accept-new|strict>`；新增 `IPC_SSH.TEST`（不落盘，编辑留空沿用已保存凭据）；
  `SshConnectionDialog` 增字段、主机键策略选择与「测试连接」/结果就地展示。
- 用户消息可选中：`MessageItem` 的 `UserBubble` 补 `selectable`（body 默认 `user-select: none`）。
- 文档漂移：README 过期描述、AGENTS §2.3/§4.1/§4.2/§5/§7.6/§7.9/§10 与 PROGRESS 状态校正；
  `TODO.md` 完成项删除。
- `pi -p` 独立评审三项修复（2026-12-17）：
  - `system-actions.ts`：macOS `.command` 脚本之前只把 `PI_CABLE_SSH_PASSWORD` 改走短命文件，
    `PI_CABLE_SSH_PASSPHRASE` 仍明文进脚本；抽出纯函数 `planMacCommandScript`，两者都只写
    0600 短命文件、脚本读取后立即删除，并补 `system-actions.test.ts`。
  - `ssh-connections.ts`：`isValidProxyJump` 逐段拒绝以 `-` 开头（`ok,-oProxyCommand=...` 曾可通过），
    补单测。
  - `ssh-targets.ts`：askpass 依赖提示词 `passphrase` 区分口令/密码，非英文 locale 会误返回登录密码；
    askpass 环境固定 `LC_ALL=C`，补单测。

**验收记录**

| 需求 | 验证方式 | 结果 |
|---|---|---|
| `!command` 运行中实时输出 | 生产构建（隔离 userData + 假 pi，端口 9333）：`!echo p1-live` 运行中抓到 `[data-bash-live]` = `live-line-1`，随后累计 3 行，最终响应到达后 live 节点移除、卡片显示完整输出；合帧器单测覆盖按 `commandId` 合并且不与 message 混并 | 通过 |
| 空态居中 → 底部停靠过渡 | 生产构建 880×600 + 假 pi 空消息：`spacer` `flexGrow=1`、`transition: flex-grow 0.22s`、输入框 `top=260.6`；发送后 30ms `flexGrow=0.755`、`top=276.0`，500ms 后 `flexGrow=0`、`top=445.2`、`bottom=559.2`（在 600 内） | 通过 |
| 配置重置通道移除 | 全仓检索无 `config:reset` / `SettingsSection` / `.reset` 调用；`npm run typecheck` 零错误；设置页与 preload 桥正常启动 | 通过 |
| `RuntimeManager.ensure` 复用失败并发 | `runtime-manager.test.ts` 新增「复用时进程已死 + 并发 ensure：只重建一个进程（共用 in-flight）」；18 项通过 | 通过 |
| 未使用清理 + lint/format 门禁 | `tsconfig.json` 开启 `noUnusedLocals` / `noUnusedParameters`；`npm run lint`（格式脚本 + `tsc --noEmit`）通过；`npm run format:check` 通过；`npm test` 62 文件 / 481 例全绿 | 通过 |
| 缺失模块单测 | `system-prompt` 6、`config-store` 7、`display-payload` 7、`pi-runtime-settings` 3、`ssh-credentials` 3 全部通过（含密码/口令分开、0600、无明文、askpass 脚本 0700 与分支） | 通过 |
| 自定义 SSH 高级字段 + 测试连接（生产通道） | 生产构建（端口 9333 + 假 ssh）：打开设置 › SSH › 添加自定义主机，填 `p1ssh/10.9.9.9:2222/deploy`、密码 `login-secret`、证书 `/tmp/…/id_test`、口令 `key-secret`、跳板机 `bastion:2200`、严格校验；点「测试连接」显示 `Connected: Linux`；假 ssh 日志含 `-p 2222 -l deploy -i … -o IdentitiesOnly=yes -J bastion:2200 -o StrictHostKeyChecking=strict`，env 含 `SSH_ASKPASS=…/ssh-askpass.sh`、`PI_CABLE_SSH_PASSWORD=login-secret`、`PI_CABLE_SSH_PASSPHRASE=key-secret`，argv 无任何凭据；脚本权限 700 | 通过 |
| 自定义 SSH 保存与凭据落盘边界 | 保存后对话框关闭、行显示 `p1ssh/Custom/deploy@10.9.9.9:2222/Password saved/Key passphrase saved/…/0 sessions`；`config.json` 只含 `name/hostname/port/username/identityFile/proxyJump/hostKeyPolicy`，无密码/口令；`ssh-credentials.json` 权限 600 且无明文；`sshApi.list` 返回 `hasPassword`/`hasPassphrase` 布尔值（不返回明文） | 通过 |
| 自定义 SSH 错误路径（dev 通道） | dev（端口 9334 + 假 ssh）：`fail.example` 测试连接返回 `error` 并显示 `Connection failed: SSH connection test failed: Permission denied (publickey).`，对话框保持打开；随后填非法跳板机 `-bad` 保存，就地显示 `Invalid jump host: must not be empty or start with -, and must not contain whitespace or control characters` | 通过 |
| 用户消息可选择复制 | 生产构建（端口 9333）：用户气泡 `user-select: text` / `cursor: text`；Range 选中内容等于「请复制这段用户消息 P1_COPY_ME」；`document.execCommand("copy")` 后 `navigator.clipboard.readText()` 读回同一文本。dev 通道（端口 9334）复测选中同样通过 | 通过 |
| 双通道启动与无异常 | 生产构建 final 重启页面加载正常；dev（`electron-forge start`，端口 9334）页面 `http://localhost:5173/` 渲染、`DataTransfer` 桥正常；`Runtime.enable + Log.enable + Page.reload` 后无异常/console error/日志错误 | 通过 |
| 文档漂移校正 | 核对 README、AGENTS §2.3/§4.1/§4.2/§5/§7.6/§7.9/§10/§11 与 PROGRESS 状态；`npm run lint` / `npm test` / `npm run package` 通过 | 通过 |
| 独立评审（SSH 敏感改动） | `pi_subagent` 两次超时后改用 bash 非交互会话 `timeout 280 pi --no-session -p ...`：输出 3 项真实缺陷（`.command` 明文口令、ProxyJump 后段 `-` 注入、askpass 非英文 locale 误判），全部修复并补单测；`npm run lint` / `npm test` / `npm run package` 通过 | 通过 |


### M70 P2 性能与技术债清理（§4.2、§7.9、§9.1）

**改动**

- `SessionIndex`：`list()` 增加 in-flight Promise 合并；主进程 `fs.watch` 回调立即标脏具体文件路径
  （丢文件名时 `markAllChanged` 全量校验），watcher 模式下未标脏条目直接复用缓存摘要；
  目录 `.jsonl` 列表按目录 mtime 缓存；watcher 不可用 / 报错时退回全量 stat，保证与磁盘一致。
  同时保留 `mtime+size` 解析缓存与 `cwd` realpath 缓存。
- 渲染层分包：`App` 中 `SettingsView` 与所有按需对话框（设置页、分支 / 树 / 会话信息 /
  压缩 / 系统提示 / 新建工作区 / 远程主机 / 远程工作区 / 重命名 / 确认框 / 扩展抽屉与告警模态）
  改为 `React.lazy()`；`SettingsView` 内部再把 8 个设置分类各自拆成按需 chunk；静态保留核心
  对话区、输入区、扩展通知/小组件与欢迎页。
- 远程文件列表（`remote-files.ts`）：缓存上限 16 个 workspace，命中时更新 LRU 顺序（不延长 TTL）；
  同 workspace 的并发请求共享 Promise；导出 `invalidateRemoteFileList(host?)`，主进程编辑 / 删除
  自定义主机时按 host generation 失效，阻止旧在飞请求写回缓存；`find` 增加 `-xdev` 不跨挂载点。
- 远程会话列表（`remote-sessions.ts`）：>1MB 的文件不再 awk 逐行全扫，改为 `head -c 1048576`
  + `tail -c 65536` 窗口；头部缺 preview/header 时回退全扫，尾部无 `session_info` 时先用
  `grep -q` 确认全文是否存在再决定回退；文件名通过 awk `shq()` 单引号转义（含空格 / 引号已实测）。
- 远程主机缓存与 30s 轮询：主进程 `probeHost(host, force)` 失败按 30s→60s→120s→240s→5min 退避、
  成功缓存 5min，手动刷新（force）绕过退避；`SSH_SESSIONS` 同主机 in-flight 合并并带 generation
  防止旧请求污染缓存；`invalidateHostCaches` 同时清探测 / 会话 / 文件缓存。渲染层 30s 轮询按主机数
  在整个周期均分错峰（`lib/poll-schedule.ts`，带单测），首次批量加载并发上限 4。
- 文档：本文件、`AGENTS.md` §7.9 / §9.1、`TODO.md` 同步。

**验收记录**

| 需求 | 验证方式 | 结果 |
|---|---|---|
| 会话列表并发合并 / 增量刷新 | `session-index.test.ts` 6 例：并发 `list()` 返回同一 Promise 结果、watcher 标脏只更新对应文件（未标脏文件保持缓存，标脏后才更新）；`npm test` 全绿 | 通过 |
| 渲染层分包 | `npx vite build --config vite.renderer.config.ts`：主 index chunk 从 `484K`（495,519B）降到 `402.14 kB`（约 −17%）；设置 / 对话框拆成 1.1K–15.8K 按需 chunk；markdown/react vendor 保持不变。生产构建实测懒加载：新建工作区对话框、扩展 select 抽屉 + confirm 模态、System Prompt 弹窗、设置页 8 个分类、SSH 自定义主机对话框、会话树 / 压缩 / 会话信息对话框全部打开并关闭成功；dev 通道设置 8 分类 + SSH 页面加载正常 | 通过 |
| 远程文件列表缓存 | `remote-files-cache.test.ts` 5 例（缓存命中 / 同 workspace 并发共享 / invalidate 重扫 / 在飞旧结果不写回 / 跨主机不误伤）与 `remote-files.test.ts`（`-xdev` + 实跑 find）通过 | 通过 |
| 远程会话大文件窗口 | `remote-sessions.test.ts` 19 例：>1MB 且带空格 / 引号文件名的会话通过 head/tail 拿到 cwd / 名称 / 预览；`session_info` 埋在中间时 grep 回退全扫仍能找到名称 | 通过 |
| 主机轮询 / 探测缓存优化 | `poll-schedule.test.ts` 3 例（0/1 不错峰、多主机按 30s 均分、极多主机最小 1ms）；tsc 检查主进程 inflight / 退避 / generation 代码；打包与 dev 启动无控制台异常 | 通过 |
| 回归与门禁 | `npm run lint` 通过；`npm test` 65 文件 / 496 例全绿；`npm run package` 成功；dev（`electron-forge start`）与生产 `.app` 启动渲染、打开设置 / 懒加载面板无异常 | 通过 |
| macOS dmg 重建（M70 后） | `npm run make:dmg` 成功产出 `out/make/dmg/arm64/Pi Cable-0.1.0-arm64.dmg`（119M，SHA-256 `833e1d786202437e9f09221bdbcf36c30dedb9af8413aa6b439a11a1d682260a`）；`hdiutil verify` VALID；app 为 ad-hoc 重签（`Identifier=com.picable.app`，未公证） | 通过（实机拖入 Applications 安装仍见 TODO P0 人工项） |


### M71 P3 可处理项（§7.2.1、§7.5、§7.11、§18.3）

**改动**

- 扩展提问抽屉语义：`select` 与编号选项从普通 `<button>` 改为 `role="listbox"` +
  `role="option"`；listbox 可聚焦、`aria-labelledby` 指向题干、`aria-activedescendant` 指向当前高亮项；
  多选带 `aria-multiselectable`、每项 `aria-selected`；打开 / 切到选项题时焦点自动落到 listbox，
  选项 `onMouseDown` 不抢焦点，方向键 / 空格 / Enter 始终生效（`ExtensionUiDrawer.tsx`）。
- 费用格式化：`formatCost(value, locale)` 改用缓存 `Intl.NumberFormat`（USD、固定 4 位小数；
  0 用 2 位、极小小值仍给 `< …0.0001`、未知 `—`）；`UsagePopover` 与 `session-info`
  使用当前语言，`en-US` → `$0.0123`，`zh-CN` → `US$0.0123`。
- 全局无障碍 CSS（`globals.css` 末尾）：
  - `prefers-reduced-motion: reduce`：所有元素 transition / animation 压到 0.01ms、只播一次；
  - `prefers-contrast: more`：加深 `--border` / `--input` / `--ring` / `--muted-foreground`（浅色与深色各一套）；
  - `forced-colors: active`：`.window-control` 边界、hover 使用系统 Highlight、`:focus-visible` 系统轮廓。
- 自绘窗口按钮（`MainHeader.tsx`）：容器 `role="group"` + `aria-label={t("window.controls")}`；
  按钮加 `focus-visible` 焦点环、150ms hover/active 过渡与 `active:scale-95`；方向键循环 / Home / End
  由纯函数 `lib/window-controls-nav.ts` 计算（带 4 例单测）；高对比模式下有可见边界。
- 英文文案审校（可自动 + 人工初筛部分）：扫描 687 个键确认 enUS 与 zhCN 键集一致、
  占位符一致、无中文残留、无常见拼写错误；统一/修正几处明显措辞：
  `settings.backend.terminalDesc` 的 "title-bar" → "top-bar"、`groupDesc` 的语义、
  `usage.cacheHitTurn` 的 "Current turn"、`main.sshSecretUnavailable` 覆盖密钥口令等。
  母语者终审与新增语言仍留 TODO P3。

**验收记录**

| 需求 | 验证方式 | 结果 |
|---|---|---|
| 抽屉 listbox / option 语义与键盘 | 生产构建 + 假 pi：`select` 抽屉出现 `role=listbox`（可聚焦、`aria-activedescendant=ext-ui-option-0` 且目标存在）、3 个 `role=option`、选项内无 `<button data-option-index>`；ArrowDown 后 `aria-activedescendant=ext-ui-option-1` 且该项 `aria-selected=true`，Enter 提交后切到下一题；编号多选 `aria-multiselectable=true`、空格切换 `aria-selected`、Enter 关闭抽屉 | 通过 |
| 费用 locale 格式化 | 单测（session-info.test）：`formatCost` en/zh 用例通过；生产构建 UI：英文「Session info」显示 `$0.0123`，`window.configApi.set({appearance:{language:"zh-CN"}})` 后切换为中文界面并显示 `US$0.0123` | 通过 |
| 高对比 / 减少动态效果 | CDP `Emulation.setEmulatedMedia`（reduce / contrast / forced-colors）：`matchMedia` 三者均为 true；`--border` 从 `240 6% 90%` 变 `240 8% 55%`；设置按钮 transitionDuration 从 `0.15s` 变 `1e-05s`；forced-colors 规则已加载 | 通过 |
| 自绘窗口按钮键盘逻辑 | `window-controls-nav.test.ts` 4 例（方向键循环、上下键、组外进入、Home/End 与忽略其它键）；窗口按钮样式与 `role=group` 经 tsc 与打包通过 | 通过（macOS 无自绘按钮，Layout 交互经纯函数单测） |
| 英文自动审校 | 脚本扫描 687 键：键集一致、占位符一致、enUS 无中文（语言名「简体中文」为显式自名除外）、无常见拼写错误；人工初筛并修正 5 处明显措辞 | 通过（母语者终审见 TODO P3） |
| 回归与门禁 | `npm run lint`；`npm test` 66 文件 / 501 例全绿；`npm run package` 成功；dev / 生产 `.app` 启动无异常 | 通过 |


### M72 子代理复审（2026-12-18，逐项修复 + 逐项独立复核）

**审核方式**：只读 `reviewer` 子代理按模块分片审核未提交改动；子代理只返回真实缺陷。
部分大文件首轮超时后改为聚焦范围/单文件审核。每条修复前保存基线、修复后仅把
**本次修复 diff 与目的**交给独立 `reviewer` 子代理复核；第 11 项首次复核发现更深层
`deleteAll` 内存先删问题，补修后再次复核通过。

**发现与修复（全部关闭）**

| # | 级别 | 发现（文件） | 修复 | 独立复核 |
|---|---|---|---|---|
| 1 | High | `ExtensionUiDrawer` 外层 `handleKeyDown` 拦截底部按钮的 Enter/Space（取消/提交/翻页/手动输入被误触发） | Escape 后判断 `closest("button, a, [role='button']")` 直接放行 | 通过 |
| 2 | High | `ExtensionUiDrawer` 输入法组词中 Enter / Esc 被当作提交 / 取消 | `handleKeyDown` 与 `handleInputKeyDown` 开头 `isComposing` 直接返回 | 通过 |
| 3 | High | `runtime-manager` `moveTo` 对远端 POSIX workspace 也执行本机 `resolve/normalize` | `entry.host ? workspace : normalize(resolve(workspace))` + 远端 moveTo 测试 | 通过 |
| 4 | Medium | `runtime-manager` `reuse` 等待 `getState` 期间条目被 dispose 仍返回已摘除 runtime | 拆出 catch；成功后检查 `entries.has(entry.id)`，不在则抛 `runtimeGone` + dispose 竞态测试 | 通过 |
| 5 | Medium | `SessionIndex.scan` 扫描期间新到 dirty/fullRescan 标记被本轮收尾清掉 | dirty 改 path→version Map，scan 开头快照版本，清理仅版本未变时进行；fullRescanVersion 同理；补两项竞态测试 | 通过 |
| 6 | Medium | `markFileChanged` 用 `resolve(filePath)` 按进程 cwd 解析相对 watcher 路径 | 改为 `resolve(this.rootDir, filePath)` + 相对路径测试 | 通过 |
| 7 | Medium | 扩展编号单选题点击选项只选中不提交，违反 §7.11「点击即提交」 | 新增 `clickChoice`：单选点击直接 `respondDrawer(key)`，多选仍 toggle；键盘 Space/Enter 不变 | 通过 |
| 8 | Medium | `formatCost` 缓存键用 `locale ?? "en-US"` 但传给 `Intl` 的是原始 `locale`（默认非英文系统会污染 en-US 缓存） | 统一 `resolvedLocale` 用于缓存键与 `Intl.NumberFormat` + mock 测试 | 通过 |
| 9 | Medium | `SSH_SESSIONS` in-flight 未区分 force/generation，手动 force 复用旧轮询或旧配置任务 | in-flight 存 `{generation, force, task}`；force 不并入非 force；新增 epoch 保证只有最新任务写缓存 | 通过 |
| 10 | Low | `event-coalescer` 缺省 `commandId` 的相邻 bash 增量仍合并（跨命令输出拼接） | `sameBash` 要求 `tail.commandId !== undefined`；更新/新增 coalescer 测试 | 通过 |
| 11 | Low | `IPC_SSH.REMOVE` 先写配置再删凭据，删除凭据失败造成「主机已删、密文残留且重试无法清理」 | 保存旧凭据→先 `deleteAll`（失败返回）→写配置（失败尽力恢复凭据）→清缓存；`SshCredentialStore.delete*/setSecret` 改为 persist 失败回滚内存 + 失败重试测试 | 通过（第 2 轮复核） |
| 12 | Low | `SessionIndex` cwd realpath 永久缓存，软链改向返回旧目标（注释称会重新解析） | cwd 缓存加 30s TTL；缓存不再存 canonical summary，`summaryFor` 每次按需重建 cwd + 软链改向测试 | 通过（同时修正 JSDoc 位置） |
| 13 | Low | `session_info` 空名不清除旧显示名 | name 为字符串且 trim 为空时 `found.name = undefined` + 空名清除测试（与 Pi 自身 `entry.name?.trim() || undefined` 同口径） | 通过 |

**验收**

- 逐项修复后均运行对应 Vitest 用例与 `npm run lint`；每项复核子代理只收到该次修复说明并确认通过。
- 最终回归：`npm run lint` 通过；`npm test` **67 文件 / 511 例全绿**；`npm run package` 成功。


### M73 GitHub Actions 自动打包（§11.2）

**改动**

- 新增 `.github/workflows/release-package.yml`：`push` 到 `release` / `release/**` 自动触发（另保留
  `workflow_dispatch`）；`validate` job 运行 `npm ci` / `npm run lint` / `npm test`，macOS / Windows /
  Linux 三个打包 job 依赖它。
- `forge.config.ts` 新增 `MakerSquirrel`（Windows `PiCableSetup.exe`）、`MakerDeb` / `MakerRpm`
  （Linux `pi-cable` deb/rpm、`bin: "Pi Cable"`）；保留 `MakerZIP` / `MakerDMG`；`package.json`
  增加 `homepage`、`icons:msix`、`package:msix` 脚本与作者的包元数据。
- 新增 `scripts/package-msix.mjs`（Windows 打包目录 → staging + `AppxManifest.xml` + `makeappx.exe`；
  支持 `--stage-only`）、`scripts/generate-msix-assets.cjs` + `resources/msix/Assets/*`（50/44/150）、
  `scripts/prepare-msix-signing.ps1`（正式 secrets 证书或 CI 自签证书）与 `scripts/sign-msix.ps1`
  （signtool 签名 + 包结构校验）；Windows job 额外上传 `.cer` 公钥供测试机信任。
- `AGENTS.md` §5 / §11.2 与文档同步。

**验收记录**

| 需求 | 验证方式 | 结果 |
|---|---|---|
| 工作流语法与触发配置 | `ruby -ryaml` 解析成功；触发器含 `release` / `release/**`，jobs 为 validate + 三平台打包 | 通过（本地静态校验；首次远端运行需 push release 分支） |
| macOS 本地打包回归 | `npm run make`：`out/make/dmg/arm64/Pi Cable-0.1.0-arm64.dmg` + `out/make/zip/darwin/arm64/...zip` 成功；`npm run lint` 通过；`npm test` 67 文件 / 511 例全绿 | 通过 |
| MSIX staging / 清单 | `node scripts/package-msix.mjs --stage-only --package-dir <fake win32 dir> --arch x64` 生成 staging、`AppxManifest.xml` XML 解析通过、Assets 50/44/150 尺寸正确；`npm run icons:msix` 可重复生成 | 通过 |
| Windows/Linux 实际构建 | `package-windows` / `package-linux` 需 GitHub runner（MakeAppx/signtool/rpmbuild/Squirrel）；本地只有 mac 环境无法运行 | 未验证（首次 release 分支运行确认） |


### M74 0.2.0 发布与 CI 修复（2026-12-18）

- 版本 `0.2.0`：`package.json` / `package-lock.json` 更新，新增 `docs/release-0.2.0.md`。
- 分支动作：`develop` (`c1fe4d2`) → `master` (`65a8b9c`) 发布合并；tag `v0.2.0`；`release/0.2.0` 从 master 创建并触发工作流。
- 首次 release 运行失败定位与修复：
  1. `validate` 的 `npm ci` 失败：本地 npm 11 生成的 lock 缺少 `@electron-forge/multi-logger` 嵌套的 `@types/react@19.3.4`；改用 npm 10 重建 lock（`npx npm@10.9.2 install --package-lock-only`），npm 10/11 `ci --dry-run` 均通过。
  2. `release` 触发范围按用户要求统一为 `release/*`（如 `release/0.2.0`），不再匹配裸 `release` / `release/**`。
  3. Linux `npm run make` 失败：`rpmbuild` 4.18 的 `%mkbuilddir` 将 `%install` 的 cwd 切到 `BUILD/pi-cable-0.2.0-build`，默认 spec 的 `cp usr/*` 找不到文件（`cp: cannot stat 'usr/*'`）；新增 `resources/rpm/spec.ejs` 从 `%{topdir}/BUILD/usr/*` 复制，并在 `MakerRpm` 配置注入。
  4. 诊断期间为 Linux 打包步骤增加失败时写入 Actions error annotation 的包装（便于无日志权限排查）。
- 最终 CI Run **50119156647**（`release/0.2.0` @ `65a8b9c`）：所有 job 成功，4 个 artifacts：
  - `pi-cable-macos`（236 MB，sha256 `e363d10e2636bfdad9f7c9d7c3f704fe5d7488db1f4713e2da6f647949fb113c`）
  - `pi-cable-windows`（412 MB，sha256 `7528415b4c6ceed20d7cbc92fd018f1cbffc4d6a9ceb3778e011fbc282e043cd`）
  - `pi-cable-windows-msix`（145 MB，sha256 `8a929a380bc0fcdc48bcd5f32fc60c4484610c967e354b344c7a5d52e7844fb7`）
  - `pi-cable-linux`（310 MB，sha256 `13f7b6ceec98331d8d96eed2eca51f5a81254bbf119f5351f195d6eb440fabad`）
- 说明：macOS dmg/zip 仍为 ad-hoc 重签未公证；Windows Squirrel 未签名、MSIX 使用 CI 自签证书（未配置 secrets 时）；Microsoft Store 上架仍未满足（见 `docs/beta-and-microsoft-store-readiness.md`）；P0 人工验收项保留在 `TODO.md`。


### M75 GitHub Release 自动发布（2026-12-18）

- `.github/workflows/release-package.yml` 新增 `publish-release` job（`needs` 三个平台打包 job，仅 `release/*` 分支执行，job 权限 `contents: write`）：
  - `actions/checkout@v4` 读取版本号与 `docs/release-<version>.md`；
  - `actions/download-artifact@v4`（`merge-multiple: true`）汇总四个 artifacts；
  - 已存在 Release 时 `gh release edit` 更新发布说明并 `gh release upload --clobber` 更新资产；tag 已存在但 Release 未建时不带 `--target` 创建；tag 不存在时用 `--target "$GITHUB_SHA"` 创建；
  - 发布资产校验值以 Release 页面显示为准（`docs/release-0.2.0.md` 不再固定某次 run 的 SHA-256）。
- 0.2.0 发布结果：Run **50126382413**（`release/0.2.0` @ `27bc3a5`）`validate` / `package-macos` / `package-windows` / `package-linux` / `publish-release` 全 success；GitHub Release <https://github.com/wrtx-dev/pi-cable/releases/tag/v0.2.0> 已上线，共 11 个资产：
  - `Pi.Cable-0.2.0-arm64.dmg`（124,334,804 B）、`Pi.Cable-darwin-arm64-0.2.0.zip`（123,477,825 B）
  - `PiCableSetup.exe`（143,230,976 B）、`Pi.Cable-win32-x64-0.2.0.zip`（147,370,291 B）、`PiCable-0.2.0-full.nupkg`（142,309,092 B）、`RELEASES`（78 B）
  - `Pi.Cable-0.2.0-x64.msix`（152,552,141 B）、`pi-cable-msix-cert.cer`（762 B）
  - `pi-cable_0.2.0_amd64.deb`（93,092,944 B）、`pi-cable-0.2.0-1.x86_64.rpm`（103,331,954 B）、`Pi.Cable-linux-x64-0.2.0.zip`（128,670,914 B）
- 发布重试记录：Run 50121950697 的 `package-macos` 因 macOS arm64 runner 容量不足排队 15 分钟后被取消（GitHub 注解 `The job was not acquired by Runner ...`），其余 job 成功；删除并重建远端 `release/0.2.0` 分支指向同一提交触发 Run 50126382413 后成功。该容量约束属 GitHub 环境问题，非工作流缺陷。
- 验证：使用 GitHub API 核对 Release `tag_name=v0.2.0`、`draft=false`、`prerelease=false`、11 资产及 SHA-256 digest；`releases/tag/v0.2.0` 与 dmg 下载链接均返回 HTTP 200。

### M76 过程折叠区：展开后吸顶 + 收起回位（2026-12-18）

- 问题：工具调用合并过程在展开后会变得很长，想再次收起必须一路滚回分组标题。
- 实现：
  - `ChatView` 虚拟列表行从 `transform: translateY(row.start)` 改为 `top: row.start`（`position:absolute`），避免 transform 祖先让 `position: sticky` 吸附位置偏移；
  - `CollapsedSection` 展开时标题条 `sticky top-0 z-20 bg-muted shadow-sm`，右侧显示「收起」文案，左侧 chevron 随展开旋转；
  - 展开态 `useLayoutEffect` 监听 `open: true → false`，用 `lib/chat-scroll.ts` 的 `revealCollapsedHeaderScrollTop` 把标题条滚回滚动容器顶部（从展开内容深处收起时不会跳丢）；
  - i18n 新增 `chat.collapseGroup`（收起 / Collapse）；AGENTS §7.3 同步。
- 验证：
  - `npm run lint` 通过；`npm test` 68 文件 / 514 例全绿（新增 `chat-scroll.test.ts` 3 例）。
  - 打包版（`out/Pi Cable-darwin-arm64`，隔离 `--user-data-dir` + 合成 30 次 bash 会话）：展开后滚到 `scrollTop=700`，标题条 `getBoundingClientRect().top` = 44 = 滚动容器顶部；鼠标真实点击吸顶标题后状态变 closed，`scrollTop` 回到 66、标题条 top 仍为 44；截图确认吸顶条外观与内容滚动其下正常。
  - dev 通道（`electron-forge start` + CDP 9334）：相同流程结果一致（open 时 stickyTop=scrollerTop=44；点击收起后 scrollTop=66、triggerTopAfter=44）。


### M77 过程折叠区展开时保持 scrollTop（2026-12-18）

- 现象：展开过程分组时 `scrollTop` 会突然跳到最底部，手感不顺滑；根因是展开导致内容高度增长时，`ResizeObserver` 的贴底跟随仍生效（`following` 为真时直接 `scrollTo(scrollHeight)`），把用户刚点的标题条甩走。
- 修复：
  - `ChatView` 增加 `freezeFollowRef`：过程分组 `onOpenChange` 前先冻结，`ResizeObserver` 与 `entries` 跟随 effect 都跳过自动滚底；
  - `settleFollowingAfterToggle` 用两层 `requestAnimationFrame` 等 `CollapsibleContent` 挂载与虚拟列表高度测量稳定，再按 `scrollHeight - scrollTop - clientHeight` 重新判定 `following`；
  - 切会话/卸载时取消待执行的判定并解冻；折叠的标题回位 effect（M76）保持不变。
- 验证（dev，CDP）：
  - 短会话（折叠时 `scrollHeight 613 == clientHeight`，`following=true`）：展开后 rAF 采样 `scrollTop` 保持 `0`、标题条 `top=110` 不动；稳定后因内容超出视口显示「回到底部」；打包版（`--use-mock-keychain` 隔离测试）结果一致；
  - 长会话：标题在 `top=240` 时展开，`scrollTop` 保持 `366`；滚到 `700` 时标题吸顶 `top=44`；收起后 `scrollTop=562`、标题仍在 `top=44`，不再被 ResizeObserver 拉回底部；打包版复测一致；
  - `npm run lint` 通过；`npm test` 68 文件 / 514 例全绿；`npm run package` 通过。

### M78 0.2.1 发布（2026-12-18）

- 版本号：`package.json` / `package-lock.json` 从 `0.2.0` 升到 `0.2.1`（patch），新增 `docs/release-0.2.1.md`（过程折叠区吸顶 + 展开保持 scrollTop 两项优化，`npm run lint`、`npm test` 68 文件 / 514 例、`npm run package` 通过）。
- 分支动作：`chore/release-v0.2.1` 合入 `develop`（`79f1f50`）；`develop` `--no-ff` 合入 `master`（`ab46db6`，发布合并节点）；打 annotated tag `v0.2.1`；创建并推送 `release/0.2.1` 触发工作流。
- CI 发布：Run **50138919493**（`release/0.2.1` @ `ab46db6`）`validate` / `package-macos` / `package-windows` / `package-linux` / `publish-release` 全 success；GitHub Release <https://github.com/wrtx-dev/pi-cable/releases/tag/v0.2.1> 已上线（`draft=false`、`prerelease=false`、11 个资产）。
  - 首次 Run 50137926822 的 `package-macos` 因 GitHub macOS arm64 runner 容量排队（其余 job 已完成），按 M75 记录的方式删除并重建 `release/0.2.1` 重新触发后成功。
  - 资产：`Pi.Cable-0.2.1-arm64.dmg`（124,333,474 B，sha256 `06cf1a99…`）、`Pi.Cable-darwin-arm64-0.2.1.zip`（123,478,203 B）、`PiCableSetup.exe`（143,231,488 B）、`Pi.Cable-win32-x64-0.2.1.zip`（147,370,705 B）、`PiCable-0.2.1-full.nupkg`（142,309,473 B）、`RELEASES`（78 B）、`Pi.Cable-0.2.1-x64.msix`（152,552,479 B）、`pi-cable-msix-cert.cer`（762 B）、`pi-cable_0.2.1_amd64.deb`（93,095,560 B）、`pi-cable-0.2.1-1.x86_64.rpm`（103,332,226 B）、`Pi.Cable-linux-x64-0.2.1.zip`（128,671,301 B）；GitHub API 已核对全部 digest，Release 页面与 dmg 下载链接均返回 HTTP 200。
- 已知限制沿用 0.2.0：macOS dmg/zip 为 ad-hoc 重签未公证；Windows Squirrel 未签名、MSIX 为 CI 自签证书；Microsoft Store 仍未满足上架条件；P0 人工验收项保留在 `TODO.md`。
### M79 退出时清理全部外部子进程（2026-12-19）

- 现象：macOS 上按一次 Cmd+Q 退出后，系统有时提示「Pi Cable 仍在后台运行」。macOS 26/27 会在应用退出后仍有它派生的进程存活时给出该提示。
- 根因（实测复现）：
  1. `before-quit` 只调 `RuntimeManager.disposeAll()`，而 `ssh` 探测 / 会话扫描（最长 30s）、`pi` CLI（`pi mcp login` 最长 300s）、`pi --version`（5s）等一次性子进程不在管理器中；退出后留下 PPID=1 的孤儿。打包产物实测：退出时在途的 `ssh ... 10.255.255.1` 在 app 退出后仍存活。
  2. `RuntimeManager.disposeAll()` 先清空表再停进程且没有「已退出」标志：在途 `ensure` 的 `reuse()` 遇到 `getState()` 被 `stop()` 拒绝时走「复用失败就重建」，会在退出清理后重新 spawn。
  3. `PiService.start()` 在 spawn 前有多个 await；退出清理在这段窗口调 `stop()` 时看到 `transport === null` 直接返回，随后 `start()` 仍 spawn。
- 修复：
  - 新增 `src/main/child-registry.ts`：登记所有一次性子进程（ssh-exec / pi-cli / probe / remote-files / path-env / pi-transport），`detached` 进程组跟踪（组长退出但孙进程仍在时保留条目并复查），退出时 SIGTERM → 2.3s → SIGKILL 并等待整组消失；`terminating` 后新登记的子进程立即强杀且清理会等其回收；超时/取消路径统一整组 kill；Windows 用 `taskkill /T /F`。
  - `RuntimeManager` 增加 `disposed` 标志（`disposeAll` 置位后 `ensure` / `reuse` / `create` 一律拒绝），`reuse` 在条目已被摘除或正在退出时不再重建。
  - `PiService` 增加 `startGeneration` 代际：`start()` 先取代际再停旧进程，`stop()` 递增代际；所有 await 之后及 spawn 前检查，失效即抛 `TransportGoneError`、绝不 spawn；`stopCurrent()` 与外部 `stop()` 分离。
  - `src/main/index.ts` before-quit 改为清理状态机：首次 `preventDefault` 并行等待 `disposeAll` + `terminateTrackedChildren` + `cleanupRemoteTerminalTempDirs`，完成后 `app.quit()`；重复 Cmd+Q 继续拦住同一轮清理；5s 硬兜底先 `killTrackedChildrenSync()` 再 `app.exit(0)`；启动失败分支同样同步清理。
  - 单测：`child-registry.test.ts`（组长/孙进程忽略 SIGTERM → 整组升级 SIGKILL、清理期间新登记子进程被回收）、`pi-service.start-race.test.ts`（await 窗口 / 旧 transport 停止窗口 / transport.start 期间被 stop 均不 spawn）、`runtime-manager.test.ts`（`disposeAll` 期间 `getState` 失败 / `create` 启动中 / 清理后再 ensure 均不重建）。
- 验证：
  - `npm run lint` 通过；`npm test` 70 文件 / 521 例全绿；`npm run package` 通过。
  - 打包产物（`out/Pi Cable-darwin-arm64`，隔离 `--user-data-dir` + 自定义不可达主机 `slowhost` 触发在途 ssh 轮询，并建立真实 Pi 运行时 + 正在执行的 `sleep 30` 工具）：退出前确认存在 `ssh ... 10.255.255.1`、`pi`、`/bin/bash -c sleep 30`、`sleep 30`；单次 `app.quit()`（与 Cmd+Q 的 `role: quit` 同一路径）后应用 ~300ms 退出，`ps` 检查以上进程全部消失、无 PPID=1 残留。
  - dev 通道（`npm start` + 隔离 `--user-data-dir`，真实 Pi 运行时 + `sleep 30`）：退出后应用退出、`ps` 无 `pi` / `sleep 30` / `ssh` 残留；窗口标题与 `window.runtimeApi` 正常、无未捕获异常。
  - 独立评审（§16.4）：首轮 7 条（进程组孙进程漏杀、Windows 先杀组长导致 `/T` 失效、超时路径只杀组长、清理期间新登记子进程未等待、已有 transport 时 start/stop 代际覆盖、退出清理删除远程终端脚本竞态、测试覆盖不足）——除「退出清理删除远程终端临时目录」保留既有 §4.2/§7.8 约定外全部修复并补测试；详见审查记录。
  - 第二轮独立评审（合入 `develop` 后，提交 `c65b07a` 的完整 diff）：4 条已修 ——
    ① 远程终端启动与退出清理竞态（`mkdtemp` / 写密码文件落在清理快照之后）：`system-actions.ts` 增加退出标志，清理后 `launchMacCommandScript` 在每个 await 后检查并自删半成品目录，`cleanupRemoteTerminalTempDirs` 多轮快照；新增 `main.appQuitting` 中英文案。
    ② `path-env` 三个 spawn 与 `probe` 的 `pi --version` 未按进程组跟踪：全部改 `detached` + `trackChild(..., { group: true })`，`probe.ts` 由 `execFile` 改为 `spawn` 以便整组强杀与超时/退出清理一致。
    ③ `probe` / `path-env` 未在 spawn 前检查 `isTerminating()`：补短路，`terminateTrackedChildren` 末尾等待 `pendingKills`，杜绝退出清理完成后又拉起探测进程。
    ④ 回归测试补齐：新增 `child-registry-retained.test.ts`（组长先退出、孙进程仍存活 → 退出清理仍杀整组）、`child-registry-sync.test.ts`（`killTrackedChildrenSync` 与退出后新登记子进程立即退出）。
    - 未修 1 条并记为已知限制：Windows 无进程组 / Job Object 支持，父进程先退出时的后代无法用 `taskkill /T` 重新定位（见 §3 平台限制与 `TODO.md` P4）；POSIX 路径完整覆盖。
  - 第二轮验证：`npm run lint` 通过；`npm test` 72 文件 / 523 例全绿；`npm run package` 通过；打包产物（隔离 user-data-dir + `--use-mock-keychain`）验证 `piApi.health()`（新 spawn 探针）返回 `1.8.0`，建立真实 Pi 运行时 + `sleep 30` + 在途 ssh 后单次 `app.quit()` 无任何残留；dev 通道同样验证 `health()` 正常、退出无残留。
- 无需求变更（纯缺陷修复）；沿用 `AGENTS.md` §0 / §7.12 / §16。

### M80 生成中执行 `!command` 与英文斜杠命令（2026-12-20）

- 需求：
  1. 输入框 `!command` 在本轮（turn）生成过程中也能直接执行；
  2. 斜杠命令全英文，方便键盘操作。
- 实现：
  - `lib/bash-input.ts` 新增纯函数 `routeComposerInput(raw, streaming, mode)`：空闲 / 非 prompt 一律 `send`；生成中普通文本按设置走 `steer` / `followUp`，**`!command`（含空 `!`）始终走 `send`**（直接 RPC `bash` / 报缺少命令），不会被当普通文本发给模型；
  - `Composer` 用该函数分流提交（保留原始文本再判第 0 列 `!`，防止先 trim 绕过保护）；生成中空输入占位符提示 `!command` 可直接执行，输入 `!` 时右下提示切换为「直接执行、不打断本轮」（`composer.hintBashStreaming`）；
  - `App` 移除「生成中拒绝 `!command`」的 `rejectBashWhileStreaming` 与 `bash.blockedWhileStreaming` 文案；`sendSteer` / `sendFollowUp` 只负责普通文本，`sendMessage` 的 bash 分支在生成中同样可用（同一运行时同时只跑一条）；`!command` 状态按 `runtimeId` 保存，切换会话不会把结果/中止串到别的运行时；
  - `composer-palette.ts` 的 `APP_ACTIONS` 增加英文 `command` 字段（对齐 TUI：`compact/copy/export/fork/clone/tree/reload/trust/session/new/name`），标签一律渲染为 `/${command}`；右侧说明改为「当前语言描述 · 应用动作（本机执行）」；过滤同时匹配英文命令名、动作 id（如 `rename`、`sessionInfo`）与本地化说明；与 Pi 命令同名时精确输入让应用动作排前；新增 `parseAppActionInput` 支持键盘直输 `/compact <说明>`（预填压缩确认框）与 `/name <名称>`（预填重命名框）；
  - 同步 `AGENTS.md` §7.1（生成中 `!command`、英文斜杠命令标签/过滤/键盘直输、第 0 列规则、按运行时卡片）与 §7.13（英文命令名约定、`!command` 状态）。
- 验证：
  - `npm run lint` 通过；`npm test` 72 文件 / **532 例全绿**（新增 `routeComposerInput` 6 例、`buildSlashItems` 英文标签/过滤/说明/同名优先 4 例、`parseAppActionInput` 2 例）；`npm run package` 通过。
  - 独立评审（§16.4）：发现 5 条（跨运行时 `!command` 卡片串会话高、`!` 占位符分支不可见、前导空白规则不一致、`/compact <说明>` / `/name <名称>` 带参数未识别、应用动作与同名 Pi 命令无法区分）均已在同一分支修复并补测；修复后双通道复验见下。
  - dev 通道（`npm start` + 隔离 user-data-dir + 假 pi，CDP 驱动）：中文界面输入 `/` 显示 `/compact`、`/copy`…`/name` 英文标签与中文说明；`/compact dev focus` 回车打开压缩确认框并预填 `dev focus`；发起 6s 流式回合期间空输入框占位符含「!命令可直接执行」，输入 `!echo dev-hi` 后右下提示切为「不影响当前生成」，回车出现 BashCard「执行成功 / hi from bash」且回合仍在生成中，假 pi 日志为 `prompt` → `bash:echo dev-hi`（无 steer / follow-up）。
  - 打包产物（`out/Pi Cable-darwin-arm64`，隔离 user-data-dir + 同一假 pi）：`/compact focus on errors` 预填压缩框、`/name prefilled-name` 预填重命名框；流式回合中前导空白 `   !echo nope` 按普通文本走 steer（假 pi 日志 `steer:!echo nope`，未被当 bash），随后第 0 列 `!echo packaged2` 直接执行并显示「执行成功」，回合仍在生成；退出后无残留进程。

### M81 `!command` 完成卡片进入消息流（2026-12-20）

- 现象：`!command` 结束后临时 `BashCard` 一直留在页尾（空会话时贴在输入框上方，有消息时仍排在所有消息之后）；有新消息时 ChatView 还要从空态分支切到虚拟列表分支，卡片被重挂、界面闪烁。
- 修复：
  - `chat-state.ts` 新增 `appendBashExecution` action：正常结束的 `!command` 结果追加为与 Pi 历史同构的 `bashExecution` 消息条目（`timestamp`、`nextKey` 递增；IPC 失败结果忽略，不伪造无退出码历史消息）；
  - `usePiAgent` 暴露 `appendBashExecution`；`App` 在结果返回时按 `activeRuntimeRef` 判断：前台正常结果追加条目并清除临时卡片状态；后台完成 / IPC 失败仍保留可关闭卡片兜底；切回加载历史时若 `get_messages` 已带回同一条结果，`bashExecutionMatchesResult` 去重并清除临时卡片；加载快照期间到达的本地结果排队到 `reset` 之后追加，避免被旧快照覆盖；
  - `BashCard` 支持 `historical` 与可选 `onAbort` / `onDismiss`；`MessageItem` 的 `BashBubble` 改为复用同一 `BashCard`（无关闭按钮、保留截断路径），完成前后外观一致；`runBash` 归一化补 `fullOutputPath`；
  - 独立评审（§16.4）发现并补修：`!command` 未计入运行时 busy（空闲会话切走会被回收杀掉，已加 `service.isBashRunning()` 到 `canRecycle` / `busy` / `refreshBusy`）、后台完成切回后临时卡片与历史重复（去重）、加载快照覆盖本地结果（排队）、`/clone` / `/fork` 未拦 bash 运行（对齐 `error.branchWhileStreaming`）；
  - 单测：`chat-state.test.ts` 覆盖完成追加、后续消息排序、IPC 失败忽略、历史去重匹配；`pi-service.bash.test.ts` 覆盖 `fullOutputPath` 与 `isBashRunning`（含 stop 后复位）；`runtime-manager.test.ts` 覆盖 bash 运行中不可回收；同步 `AGENTS.md` §7.1、§7.12、§7.13。
- 验证：
  - `npm run lint` 通过；`npm test` 72 文件 / **537 例全绿**；`npm run package` 通过。
  - 打包产物（隔离 user-data-dir + 假 pi，CDP）：空会话执行 `!echo bug-test` 完成后 `[data-bash-card]` = 0、`[data-bash-history]` = 1，卡片位于消息流顶部（距输入框 539px）；再发送新消息后该卡片 DOM 节点仍 `isConnected`（未重挂），仍为 1 条历史卡片且位于后续消息之前；流式回合中执行 `!echo during-stream` 完成后同样转为历史条目（无 live card），回合继续生成。
  - dev 通道（`npm start` + 隔离 user-data-dir + 假 pi）：`!echo dev-bug` 完成后 live card = 0、history card = 1，内容与成功状态正确。
  - 已知限制：流式回合中完成的 `!command` 本地即时追加到当前消息末尾；Pi 在 `agent_end` 时才把同一条 `bashExecution` 补到本轮末尾，若本轮之后还有多段助手消息，切走/重载后该卡片位置可能后移（内容不丢）。

### M82 顶行显示当前 Git 分支（2026-12-20）

- 需求：切分支单独实现；优化 UI，在主区顶行增加当前 workspace 的 Git 分支显示。
- 实现：
  - 新增 `src/main/git-branch.ts`：本地只读解析 `.git/HEAD`（向上 64 层找仓库根；支持普通 `.git` 目录、
    worktree / submodule 的 `.git` 文件 `gitdir:` 指针、bare 仓库、游离 HEAD 7 位短 commit；
    `.git/HEAD` 读取上限 4KB，分支名去控制字符并限长）；远程 workspace 复用 `runSsh` 只读执行
    `git symbolic-ref --short -q HEAD` / `git rev-parse --short HEAD`（4s 超时，失败静默）；
  - 新 IPC `workspace:git-branch`（`window.workspaceApi.gitBranch(runtimeId?, force?)`，只查主进程已有运行时，
    不接受任意路径；远程 5s TTL + in-flight 合并且只缓存成功结果，本地实时读不写缓存；`force` 跳过远程缓存）；
  - `MainHeader` 中心区域改为只读分支胶囊（`data-git-branch`）：分支图标 + 等宽分支名，
    `max-w-full` 截断，游离 HEAD 用 commit 图标与 `data-git-detached`，tooltip 给出完整说明
    （`titlebar.gitBranch` / `titlebar.detachedHead` 中英）；非 git / 探测失败 / 欢迎页不渲染；
  - `App` 在活动运行时 / workspace 变化、窗口 `focus`、生成态切换、本地 `!command` 完成（`!git switch` 不改
    streaming 单独刷新）时强制刷新，结果按 `runtimeId + workspace` 绑定防止切会话时短暂显示旧仓库分支；
  - 独立评审（§16.4）发现并修复：`!command` 切分支不刷新（加 nonce）、远程缓存吞掉显式刷新且缓存失败 / 本地结果挤占远程缓存（加 `force` 且只缓存远程成功）、`readSmallFile` 的 stat→readFile TOCTOU（改句柄 stat + 有界 read）、损坏 `.git` 指针会回退外层父仓库（三态解析并立即返回 null）；
  - 同步 `AGENTS.md` §5、§7.1、§7.5、§10 与 README；新增 `src/main/git-branch.test.ts`（8 例，含 worktree 相对/绝对指针、bare、detached、损坏指针、HEAD 缺失/超限、远程输出解析）。
- 验证：
  - `npm run lint` 通过；`npm test` **73 文件 / 545 例全绿**；`npm run package` 通过。
  - dev 通道（隔离 user-data-dir + 假 pi + `/tmp` 假仓库，CDP）：顶行显示 `main` 胶囊，`title` 为
    「当前 Git 分支：main」；修改 `.git/HEAD` 为 `feature/demo` 后触发窗口 `focus`，胶囊更新为
    `feature/demo`；改成 commit hash 后更新为 `abcdef1` 且带 `data-git-detached`，title 为
    「游离 HEAD（detached）：abcdef1」；窗口缩到 880×600 时胶囊居中不溢出（scrollWidth=880）。
  - 打包产物（隔离 user-data-dir + 假 pi，CDP）：加载当前 `pi-cable` 仓库会话后顶行显示
    `feat/ui-git-branch`，title 为「当前 Git 分支：feat/ui-git-branch」，无横向溢出（1180→1180）。
  - 未验证项：远程 workspace 的 Git 分支真实主机探测（仅单测解析远程输出），已记入 `TODO.md` P0。

### M83 Git 分支位置与侧边栏 UI 优化（2026-12-21）

- 需求：分支胶囊放在输入框右上方（顶行中间不明显）；优化侧边栏：当前会话所在目录也可收起；侧边栏上方 logo 与软件名放大，且 Pi Cable 在剩余宽度内横向居中。
- 实现：
  - 新增 `GitBranchBadge.tsx`：分支胶囊从 `MainHeader` 移到 App 输入区上方一行（与 `WorkIndicator` 同行；右缘对齐 Composer 卡片右缘；空态输入框居中时随之移动）；tooltip 文案键改为 `composer.gitBranch` / `composer.detachedHead`；`MainHeader` 中部恢复留空；
  - `BrandBar`：`AppMark` 32px + `Pi Cable` 20px（`t-display`/`text-xl`/600），`justify-center` 在侧栏剩余宽度内横向居中，底部留白略增；
  - `Sidebar`：新增 `lib/workspace-prefs.ts`（`isWorkspaceGroupOpen` / `toggleWorkspaceGroupState` / `expandWorkspaceGroupState` / `workspaceScopeKey`）与合并状态 `{expanded, collapsedCurrent}` —— 当前 workspace 默认展开但点击标题可收起（再次点击恢复；本次运行内记忆），非当前分组仍默认折叠、持久化 `expanded`；切换时同步清理冲突集合，状态键按「主机 + 路径」隔离（本机纯路径兼容旧存储）；当前分组被收起时点击 `+` 或出现未落盘新会话会自动展开；`WorkspaceGroup` 当前组恢复 hover 底色；
  - 独立评审（§16.4）发现并修复：两个折叠集合互相冲突、当前组收起时新建会话占位被折叠隐藏、AGENTS 当前组 hover 规则旧文案、多主机同路径键冲突、BrandBar/App/Sidebar 注释与 TODO 更新记录；
  - 同步 `AGENTS.md` §2.2 / §5 / §7.1 / §7.2 / §7.5 / §7.7、README、TODO。
- 验证：
  - `npm run lint` 通过；`npm test` **74 文件 / 549 例全绿**（新增 `workspace-prefs.test.ts` 4 例，覆盖冲突集合序列、跨主机作用域与强制展开）；`npm run package` 通过。
  - dev + 打包产物（隔离 user-data-dir + 假 pi + `/tmp` 会话，CDP）：分支胶囊位于输入框右上方且右缘 = Composer 右缘（1078=1078），与 Composer 间距正常；品牌行图标 32px、名称 20px，整组中心 = 侧栏中心（120=120）；点击当前目录组标题 `aria-expanded` true→false、`grid-template-rows: 0fr`，窗口 1180 无横向溢出。

### M84 折叠目录 hover 遮挡左侧指示条（2026-12-22）

- 现象：当前会话所在目录被收起后，鼠标移到目录行上时，`hover:bg-accent` 背景块盖住左侧 3px 当前 workspace 指示条。
- 根因：当前竖条是容器 `::before`（绝对定位、默认层级），而组标题外层的 `Tooltip` 包裹层是 `relative` 且位于 DOM 后部，悬停底色绘制在其上。
- 修复：当前竖条追加 `before:z-10 before:pointer-events-none`，压在 hover 底色之上且不拦截指针事件；同步 `AGENTS.md` §7.7 视觉规则。
- 验证：`npm run lint` 通过；`npm test` 74 文件 / 549 例全绿；`npm run package` 通过；dev 通道（隔离 user-data-dir + 假 pi + CDP）收起当前目录后悬停目录行截图确认：hover 圆角底色保留，左侧竖条完整可见，tooltip 正常。

### M85 版本 0.2.2 与本地测试 dmg（2026-12-22）

- 版本号：`package.json` / `package-lock.json` 从 `0.2.1` 升到 `0.2.2`（patch）；新增 `docs/release-0.2.2.md`，汇总 0.2.1 之后的退出清理、流式 `!command`、英文斜杠命令、Git 分支显示、侧边栏折叠/品牌优化与 hover 指示条修复。
- 分支：`chore/release-v0.2.2`（从 `develop` 切出）；未合并 `master`、未打 tag、未触发 GitHub Release 工作流。
- 验证：`npm run lint` 通过；`npm test` 74 文件 / 549 例全绿；`npm run make:dmg` 成功；产物 `out/make/dmg/arm64/Pi Cable-0.2.2-arm64.dmg`（119M，sha256 `35f6eef13b35c939a6c3243faa6490dd3b15afcbcd5e47986c9cb63250c73acd`），`hdiutil verify` VALID；打包产物 Info.plist `CFBundleShortVersionString` = 0.2.2。

### M86 设置 › 关于页（2026-12-22）

- 需求：设置页新增「关于」分类，只读展示应用与运行环境信息、项目主页与诊断信息。
- 实现：
  - `SettingsPane` / `SETTINGS_SECTIONS` 末尾新增 `about`（`Info` 图标、`settings.nav.about`），`SettingsView` 按需（`lazy`）加载 `AboutSettings`；
  - 新增 `AboutSettings.tsx`：品牌块（`AppMark` 56 + `Pi Cable` + 版本 + MIT）、版本信息（应用 / Electron / Chromium / Node.js / 平台架构 / Pi 版本）、项目主页与一键复制（主页 URL / 诊断信息）；不打开外部链接、不写配置、不依赖 Pi 运行；
  - 新增 IPC `app:info` + `window.piApi.appInfo()`（`AppInfo` 类型）：主进程返回 `app.getVersion()` / `process.versions.*` / `process.platform` / `process.arch`（渲染层 sandbox 拿不到 `process` / `app`，§10、§13）；
  - 失败路径：`appInfo()` 与 `health()` 分别落状态（`Promise.allSettled`），应用信息失败显示可选中错误原文 + 重试；Pi 不可用时显示「未安装或无法运行」或「读取失败」+ `health.message` / IPC 错误原因 + 就地重试；剪贴板失败显示可选中错误；
  - i18n 补齐中英文 `settings.nav.about` / `about.*`；同步 `AGENTS.md` §2.2 / §5 / §7.6 / §10、README 与截图 `docs/screenshots/settings.png`（改为当前九类导航 + 关于页）。
- 独立评审（§16.4，subagent 只读）：4 条 —— ① `health()` IPC 失败被 `.catch(() => null)` 吞掉且 `health.message` 未展示/无重试（已改为 `allSettled` + 原因 + 重试）；② PROGRESS 缺 M86 验收与审查记录、TODO 未同步（本条补齐）；③ 错误原文缺 `.selectable`（已补）；④ README 设置截图仍是七类旧图且含已移除的 `settings.json` 旧文案（已用当前打包产物重拍）。均处理，无未修项。
- 验证：
  - `npm run lint` 通过；`npm test` **75 文件 / 551 例全绿**（新增 `settings-sections.test.ts` 2 例：关于页排在最后、分类键不重复且中英文标签齐全）；`npm run package` 通过。
  - 打包产物正常路径（隔离 user-data-dir，CDP）：设置导航依次为外观 / 后端 / SSH / 模型 / 交互 / 工具 / 技能 / MCP / 关于；关于页显示 v0.2.2 · MIT、Electron 43.3.0、Chromium 150.0.7871.212、Node.js 24.18.1、`macOS · arm64`、`pi 1.10.0`；复制诊断信息按钮变「已复制」，剪贴板内容含全部版本与平台 6 行；切英文后显示 About / Version details / Project / Copy diagnostics；控制台零异常；1180×820 无滚动溢出。
  - 打包产物错误路径（`PI_GUI_PI_PATH=/nonexistent/pi` + 隔离 user-data-dir，CDP）：Pi 行显示「未安装或无法运行」+ 可选中原因「找不到 "pi" 可执行文件（"/nonexistent/pi"）。请安装 Pi，或设置 PI_GUI_PI_PATH。」+ 就地「重试」按钮；点击重试后页面保持可用、原因不丢；窗口缩至 880×600 后 `document.scrollWidth=880`，关于页 `582/582` 无横向溢出。
  - dev 通道（`npm start`）：Vite / preload / main 构建成功、Electron 启动、日志无渲染层异常（关于页 UI 已在打包产物上完成 CDP 实测）。
  - 未验证项：无新增人工验收项。

### M87 补全面板方向键滚动（2026-12-22）

- 现象：斜杠 `/`（以及共用面板的 `@` 文件补全）列表项超过面板高度后，按 `↓` / `↑` 移动高亮到不可见区域时滚动条不跟随，选中项被裁在下方/上方。
- 根因：两层原因 —— ① `ComposerPalette` 只切换高亮样式，没有在 `index` / `items` 变化时调整列表 `scrollTop`；② 列表固定 `max-h-56`（224px）超出 `Composer` 外层 `max-h-[200px]/[130px]` 的裁剪区，滚动容器矩形不等于真实可见区（独立评审发现，约 50px / 120px 被外层裁掉）。
- 修复：
  - `lib/composer-palette.ts` 新增纯函数 `revealPaletteItemScrollTop`（按容器与高亮项的 `getBoundingClientRect()` 计算最小滚动量，越过上边界时结果不小于 0）；
  - `ComposerPalette` 用 `useLayoutEffect` 在绘制前调用该函数调整列表 `scrollTop`，并用 `ResizeObserver` 监听列表尺寸（扩展抽屉 `dense` 切换、窗口缩放、字号变化时重新滚入）；
  - 面板布局改为纵向 flex：外层 `flex min-h-0 shrink flex-col overflow-hidden`（保留 `max-h-[200px]/[130px]`），卡片 `flex min-h-0 flex-1 flex-col overflow-hidden`，列表 `min-h-0 flex-1 overflow-y-auto`，不再用固定 `max-h-56` 当实际可视区；只滚列表自身，不调用 `scrollIntoView` 带动外层；
  - 新增 3 例纯函数单测；同步 `AGENTS.md` §7.1「高亮项滚动」规则。
- 独立评审（§16.4，subagent 只读）：3 条 —— ① 内层 `max-h-56` 被外层 `max-h-200/130px` 裁剪，高亮项仍可能不可见（已改 flex 约束，使列表矩形 = 真实可见区）；② `useLayoutEffect` 只依赖 `[index, items]`，`dense` 切换/尺寸变化不重新滚入（已加 `ResizeObserver`）；③ 原验收只断言内层列表矩形、记录不实（本次按真实外层与列表交集重验并更新）。
- 验证：
  - `npm run lint` 通过；`npm test` **75 文件 / 554 例全绿**（新增 3 例）；`npm run package` 通过。
  - 打包产物（隔离 user-data-dir + `PI_GUI_SESSION_DIR` + 真实 pi，CDP）：`/` 面板 29 项，外层可见区 200px、列表实际可见高 168px（`card=wrap`、列表完全位于外层内）；连续按 `↓` 31 步（含末项回绕首项、再下移两项）每一步选中项同时位于列表与**外层裁剪区**内，`scrollTop` 最大 602（`max=606`）；从首项按 `↑` 回绕末项同样滚入底部；`dense` 模拟把外层收至 130px后，末项 `scrollTop` 602→672（`max=676`）、列表高 98px，选中项仍完整可见；恢复 200px 后仍可见；无控制台异常。
  - 未验证项：无新增人工验收项。

### M88 Cmd/Ctrl+Enter 按引导/跟进语义发送（2026-12-22）

- 需求：输入框处于生成中并选择「引导」或「跟进」时，按 `Cmd/Ctrl+Enter` 自动按当前选择发送（引导 → `steer`，跟进 → `follow_up`）。
- 实现：
  - 新增纯函数 `lib/composer-send-key.ts` 的 `isComposerSubmitEnter`：`Cmd/Ctrl+Enter` 两种发送键配置下始终提交，空闲发送普通 `prompt`，生成中由 `routeComposerInput` 路由到 `steer` / `follow_up`；`Enter` 模式单独 Enter 也发送，`Cmd/Ctrl+Enter` 模式单独 Enter 换行；`Shift+Enter` 与任何含 `Alt` 的组合不发送；
  - `Composer` 改用该判定，并在补全面板键盘拦截上只消费 `Tab` 与**无修饰键**的 `Enter`：面板打开时 `Cmd/Ctrl+Enter` 仍落到发送，`Shift+Enter` 仍落到换行；
  - 提示文案：发送按钮 tooltip 改为不写死快捷键的「发送 / Send」；`composer.sendKeyCtrlEnter` 改为 `Cmd/Ctrl+Enter`，Enter 模式快捷键提示改为 `Enter / Cmd/Ctrl+Enter 发送`；交互设置说明改为「Cmd/Ctrl+Enter 始终发送；生成中切换语义会写回配置作为默认值」（修正原先「只影响这一次 / per message」的失实文案）；
  - 新增 `composer-send-key.test.ts` 3 例；同步 `AGENTS.md` §7.1 / §7.6、`README.md`、`types.ts` 注释与 `TODO.md`。
- 独立评审（§16.4，subagent 只读）：5 条 —— ① 面板打开时无修饰判断会抢走 `Cmd/Ctrl+Enter` / `Shift+Enter`（已限定只消费无修饰 Enter，组合键落到发送 / 换行并通过 CDP 实测）；② 含 `Alt` 的 Ctrl/Cmd 组合被误判发送（已先排除 `altKey` 并补单测）；③ 发送按钮 tooltip 写死 Enter 与 Ctrl+Enter 模式不符（已改通用「发送 / Send」）；④ 文案称语义切换「只影响一次 / per message」但实现写回配置（已全部改为写回默认值）；⑤ 验收与状态未更新（本段补齐）。均处理，无未修项。
- 验证：
  - `npm run lint` 通过；`npm test` **76 文件 / 557 例全绿**（新增 3 例覆盖两种发送键模式、Shift / Alt / Ctrl+Alt / Cmd+Alt 边界）；`npm run package` 通过；`npm start` dev 通道构建启动、日志无渲染层异常。
  - 打包产物（隔离 user-data-dir + 假 pi 固定 `isStreaming=true` + `PI_GUI_SESSION_DIR`，CDP）：默认发送键 Enter、默认引导，按 `Cmd+Enter` 发出 `steer "first-steer"`，输入框清空；点胶囊切到跟进后按 `Ctrl+Enter` 发出 `follow_up "second-follow"`；`/` 面板打开（11 项）时按 `Cmd+Enter` 发出 `follow_up "/"` 且面板关闭（未被候选拦截），按 `Shift+Enter` 不发请求、不选中候选；`Alt+Enter` / `Ctrl+Alt+Enter` 不发请求；在设置 › 交互切到 `Cmd/Ctrl+Enter` 后提示变为 `Cmd/Ctrl+Enter 发送 · Shift+Enter 换行`，单独按 Enter 不发请求，按 `Cmd+Enter` 仍按当前跟进语义发出 `follow_up`；控制台零异常。
  - 打包产物空闲态（假 pi `isStreaming=false`）：按 `Cmd+Enter` 发出普通 `prompt "idle-meta-enter"`（无引导/跟进），输入框清空，发送按钮 tooltip 为「发送」。
  - 未验证项：无新增人工验收项。

### M90 agent 切换 Git 分支后即时刷新（2026-12-22）

- 现象：agent 通过 `bash` 工具执行 `git switch` / `git checkout` 后，输入框右上方的 Git 分支胶囊仍显示旧分支，要等整轮生成结束（`chat.streaming` 变化）或窗口重新聚焦才更新。
- 根因：App 的分支探测 effect 只依赖 `branchKey / chat.streaming / gitBranchNonce / focus`；agent 的 bash 工具在回合中途完成时没有触发刷新信号。
- 修复：
  - `usePiAgent` 监听 `tool_execution_start` / `tool_execution_end`：记录 bash 命令原文，判定可以影响分支时递增 `gitBranchRevision`；App 分支 effect 依赖它，在工具完成时立即重读（streaming 仍为 true 也更新）；
  - 新增 `lib/git-branch-refresh.ts`：本地 bash / `!command` 总是刷新（读 `.git/HEAD` 极廉价，覆盖脚本 / 别名）；远程仅当命令文本含 `git` / `gh` 时刷新，避免 `npm test` / `!ls` 每条都起 ssh（间接脚本切换留到回合结束 / 聚焦兜底，已写入 §7.1 已知限制）；
  - 生成态刷新改为只在 `chat.streaming` 由 true→false 时兜底一次（开始生成不再无意义探测）；本地 `!command` 仍即时刷新；
  - 主进程新增 `git-branch-request.ts` 协调器：`force` 同时绕过 TTL 与旧 in-flight，按 key 维护探测序号，旧请求晚到不覆盖新缓存；App effect 内也按请求序号丢弃旧响应；
  - 新增单测 `git-branch-refresh.test.ts`（4 例）与 `git-branch-request.test.ts`（3 例）；更新 `AGENTS.md` §7.1 刷新时机与已知限制。
- 独立评审（§16.4，subagent 只读）：6 条 —— ① 高：`force` 复用旧 in-flight 会拿到切分支前结果且旧任务覆盖缓存（已加协调器序号 + 测试；App 加请求序号）；② 中：远程脚本/别名不含 git/gh 会漏立即刷新（明确写入 §7.1 已知限制并留兜底）；③ 中：`!command` 无条件 force / streaming 开始也探测导致远程 ssh 抖动（已按命令过滤，仅 streaming 结束兜底）；④ 中：AGENTS §7.1 未同步（已补）；⑤ 低：PROGRESS 仍进行中（本段补齐）；⑥ 低：缺主进程缓存竞态测试（已补 3 例）。全部处理，无未修项；远程脚本限制保留并记入 `TODO.md` P1。
- 验证：
  - `npm run lint` 通过；`npm test` **78 文件 / 564 例全绿**（新增 7 例）；`npm run package` 成功；`npm start` dev 启动无异常。
  - 打包产物（隔离 user-data-dir + 临时 git 仓库 `main` / `feature/agent-switch` + 假 pi，CDP）：初始胶囊 `main`，假 pi 在 `isStreaming:true` 状态下发出 `tool_execution_start(bash, git switch …)` → 真实 `git switch` → `tool_execution_end` 后胶囊立即变为 `feature/agent-switch`（`title` 同步），此时 streaming 指示仍为 true（确认不是靠回合结束刷新），实际仓库分支一致，控制台零异常。
  - 未验证项：真实远程主机 / 脚本间接切分支的即时刷新（已记 TODO P1；回合结束 / 聚焦仍兜底）。
### M89 内嵌终端（2026-12-22）

- 需求：从当前 `develop` 切一个实验分支，尝试在应用内嵌终端（xterm.js），用于在当前 workspace 直接交互，不影响 `develop`。
- 分支沿革：最初从 `develop` `44a4105` 切出实验分支 `feat/embedded-terminal`（当时约定不合并 `develop` / `master`）；M101 已显式取消该实验限制，拆分为功能分支并全部合入 `develop`。
  - 同步：已 `rebase` 到包含 M90（agent 切 Git 分支即时刷新）的 `develop` `7b1ce7b`，集成后 `npm run lint` 通过、`npm test` **79 文件 / 571 例全绿**。
- 实现：
  - 依赖：`@xterm/xterm` 6.0.0、`@xterm/addon-fit` 0.11.0、`node-pty` 1.1.0；renderer 懒加载 `EmbeddedTerminal.tsx`（xterm CSS 随主样式加载）。
  - 主进程 `src/main/embedded-terminal.ts`：`EmbeddedTerminalManager`（create / write / resize / ack / dispose / disposeAll / killAllSync）；本机 `$SHELL -l`（macOS 缺省 zsh / Linux bash / Windows ComSpec），cwd 为活动 workspace；远程走 `buildSshInvocation(host, remoteTerminalCommand(workspace), {tty:true, keepalive:true})` 启动 `ssh`；尺寸 clamp 20–400 × 5–200，写入上限 1MB。
  - IPC/安全：新增 `IPC_TERMINAL`（create/write/resize/ack/dispose + data/exit 推送）与 `window.terminalApi` 白名单桥；目标只从主进程活动运行时解析，无活动运行时返回 null（不回退 `process.cwd()`）；渲染层不传路径 / shell / 主机。
  - 生命周期：关闭 / 切换 workspace（React key 为 host|workspace）/ 重启时卸载并 dispose；窗口关闭、主帧整页 reload（`did-start-navigation`）、`render-process-gone`、应用退出（`before-quit` + 5s 硬兜底 `killAllSync`）由主进程回收；`disposeAll` 递增 generation 使在途 `create`（await stat）取消；POSIX 安全组信号（先 `kill(-pid, 0)` 探活），Windows `pty.kill()` 无参 + `taskkill /T /F` 强杀。
  - UI：主区底部 `h-60`（240px）终端面板；**M91 起入口为输入框下方页脚独立「终端」按钮，顶行 `⌨` 恢复系统终端**（M89 初版曾用顶行 `⌨` 切换），面板头显示 shell、路径（本地 `~` 缩写 / 远程完整路径）、退出状态与重启 / 在系统终端打开 / 关闭按钮；主题跟随 CSS 变量（浅/深两套 ANSI 16 色，MutationObserver 同步 html class/style 与代码字号）；ResizeObserver + FitAddon 同步尺寸；`prefers-reduced-motion` 关闭光标闪烁并监听变化；创建前到达的输出/退出按 id 缓冲，创建后按序交付，焦点仅在用户未移去其他输入控件时落入终端；终端聚焦时 App 不抢 Ctrl/Cmd+P、Shift+Tab。
  - 流控：输出按 16ms 合帧；单批 ≥64KB 暂停 PTY，xterm `write` 回调发 `ack` 后恢复（防 `yes` 洪泛）。
  - 打包：`vite.main.config.ts` 将 `node-pty` 列为 external（原生 NAPI 不能被 Rollup 打包）；`forge.config.ts` 的 `ignore` 放行 `.vite`、`/node_modules`、`/node_modules/node-pty`，`rebuildConfig.ignoreModules=["node-pty"]` 跳过 node-gyp 重编；`scripts/ensure-pty-helper.mjs` 在 postinstall/prestart/predev/prepackage/premake 修正 POSIX `spawn-helper` 可执行位。
  - 同步文档：`AGENTS.md` 新增 §7.15，更新 §2.2/§3/§5/§7.1/§7.5/§7.8/§10/§11；README 加实验特性与截图 `docs/screenshots/embedded-terminal.png`；TODO 加 P0 人工验收项。
- 独立评审（§16.4，subagent 只读）：11 条全部修复 —— ① Windows 不可传信号 kill / 硬兜底无效（改平台分支 + taskkill 强杀）；② 渲染层 reload 孤儿 PTY（主进程监听导航/崩溃/销毁回收）；③ create 与 disposeAll 竞态（generation 取消 + 单测）；④ create 响应前输出/快速退出丢失（按 id 缓冲）；⑤ 异步 create 抢焦点（条件 focus）；⑥ 输出无合帧/流控（16ms 合帧 + 64KB 高水位 pause/ack）；⑦ 文档缺失（本轮补齐 §7.15 等）；⑧ 错误前缀重复（错误只展示一次）；⑨ 无运行时回退 process.cwd()（改为返回 null + 禁用按钮）；⑩ reduced-motion 光标仍闪（关闭并监听）；⑪ 测试假 pid 可能误发组信号（改用大 pid + 安全组信号探活）。无未修项。
- 验证：
  - `npm run lint` 通过；`npm test` **77 文件 / 564 例全绿**（新增 `embedded-terminal.test.ts` 7 例：尺寸夹紧、shell 解析、本机/远程 spawn 参数、输出/尺寸转发、退出事件、高水位 pause/ack 合帧、dispose 竞态取消）；`npm run package` 成功（app 内含 `node_modules/node-pty`，`spawn-helper` 为 0755，`main.cjs` 运行时 `require("node-pty")`）；`npm start` dev 构建启动无渲染层异常。
  - 打包产物（隔离 `--user-data-dir` + 假 pi + `PI_GUI_SESSION_DIR`，CDP）：M89 当时由顶行 `⌨` 打开面板（M91 起改为页脚「终端」按钮）显示 zsh 提示符与 workspace；输入命令后 `pwd` 文件为 `/private/tmp/pi-term-ws`、marker 生成；`exit` 后头部显示「终端已退出（0）」；点重启后新 shell 可执行命令；关闭面板后记录 shell pid 已死；1180×820 → 880×600 时 FitAddon 将 `stty size` 从 `12 116` 更新为 `12 77`，`document.scrollWidth=880` 无横向溢出；浅→深色主题切换后终端背景同步变暗且输出保留；切设置页再返回面板隐藏但 PTY/内容保留；`yes | head -c 120000` 的 120KB 输出真实写入 xterm（约 267ms 完成，未卡死），随后命令仍可执行；整页 `location.reload()` 后旧 shell pid 已死；窗口关闭后 shell pid 已死；控制台零异常。
  - 错误路径：`SHELL=/nonexistent/shell` 时面板不卡死，头部显示 `shell` 与「终端已退出（1）」；单测覆盖无 workspace / 目录不存在 / create 期间 disposeAll 取消。
  - 未验证项（已记 TODO P0）：真实远程主机 SSH 内嵌终端（含 askpass 密码/口令与跳板机）、Windows/Linux 打包与 Linux node-pty 编译、dmg 安装后的真实交互、固定高度之外的交互手感与可访问性人工验收。

### M91 内嵌终端入口与发送提示调整（2026-12-22）

- 需求：顶行 `⌨` 仍直接打开系统终端（此前要先开内嵌终端面板再点面板头部，需两次）；内嵌终端改由输入框下方独立按钮开关。输入框下方发送提示按场景固定：
  - 空闲：`Enter 发送 · Shift+Enter 换行`；
  - 生成中、模式=跟进：macOS `Enter 发送 · Shift+Enter 换行 · Cmd+Enter 引导`，非 macOS `… Ctrl+Enter 引导`；
  - 生成中、模式=引导：macOS `Enter 发送 · Shift+Enter 换行 · Cmd+Enter 跟进`，非 macOS `… Ctrl+Enter 跟进`。
- 实现：
  - `MainHeader` 顶行 `⌨` 恢复 `onOpenTerminal` 系统终端（`workspace.openTerminal` / `openRemoteTerminal`）；内嵌终端入口移到 `Composer` 页脚右侧独立「终端」按钮（`data-embedded-terminal-toggle`、`aria-pressed`、tooltip/aria-label 打开/关闭内嵌终端），`App` 仅在该按钮调用 `toggleEmbeddedTerminal`；
  - 生成中快捷键：`streamingEnterMode`（`composer-send-key.ts`）—— Enter 发当前模式，Cmd/Ctrl+Enter 发相反模式（模式跟进 → 引导、模式引导 → 跟进）；`submit(modeOverride)` 路由 `routeComposerInput`；空闲仍由发送键设置决定 Enter/Cmd/Ctrl+Enter（`Cmd/Ctrl+Enter` 可发送）；`Shift+Enter` 换行、`Alt` 组合不发送、补全面板只消费无修饰 Enter；
  - 提示：新增 `lib/composer-hints.ts` 纯函数按 `streaming / mode / sendKey / isMac` 选文案键；`Composer` 用 `useWindowState().platform`（首帧回退 `navigator.platform`）决定 Cmd/Ctrl；删除页脚常驻的 `Esc 停止` 与语义说明，仅保留 `!command` / 排队上下文提示及终端按钮；清理已无引用的 `composer.sendKeyBoth` / `hintStop` / `hintSteer` / `hintFollowUp` / `titlebar.terminal` / `titlebar.remoteTerminal` 文案键；
  - 设置 › 交互说明同步：发送键只影响空闲 Enter；生成中 Enter 当前语义、Cmd/Ctrl+Enter 相反语义；生成中发送语义仍是 Enter 的默认模式；
  - 空间分配：终端打开时 `Composer` 上限改为 `max-h-[calc(100dvh-416px)]`、草稿高度按剩余视口动态限制并监听窗口 resize；扩展抽屉打开（`dense`）时终端面板用 `hidden` 让出高度但不卸载 PTY，抽屉关闭恢复；
  - 顶行 `hasWorkspace=false` 时文件夹 / 终端图标组合不渲染（修正 §7.8 此前显示禁用图标）；同步 `AGENTS.md` §2.2/§7.1/§7.5/§7.8/§7.15、README、TODO 与截图 `docs/screenshots/embedded-terminal.png`（重拍为最终页脚按钮 + 新提示）。
- 独立评审（§16.4，subagent 只读）：4 条 —— ① 中：终端固定 240px 加上更长的页脚提示在 880×600 长草稿时可能遮挡输入区（已扣 240px、限制草稿高度 + resize、dense 隐藏终端）；② 中：TODO/PROGRESS 仍写顶行 `⌨` 且无本次记录（本段 + TODO + M89 校正）；③ 低：无 workspace 时顶行仍渲染禁用文件夹 / 终端图标（已条件不渲染）；④ 低：移除入口后 `titlebar.terminal` / `titlebar.remoteTerminal` 成死文案键（已连同其它废弃键清理）。全部处理，无未修项。
- 验证：
  - `npm run lint` 通过；`npm test` **80 文件 / 577 例全绿**（`composer-send-key.test.ts` 增 2 例、新增 `composer-hints.test.ts` 4 例）；`npm run package` 成功；`npm start` dev 启动无异常。
  - 打包产物（隔离 user-data-dir + 假 pi `isStreaming=true` + `TERMINAL=/tmp/fake-external-term.sh`，CDP）：顶行按钮 aria-label 为「在终端中打开」，点击后外部脚本记录 cwd `/private/tmp/pi-term-ws` 且未打开内嵌面板；输入框下方按钮 aria-label「打开内嵌终端」/文本「终端」，点击后面板打开、`aria-pressed=true`、按钮标签变为「关闭内嵌终端」，再点关闭；页脚提示在引导模式为 `Enter 发送 · Shift+Enter 换行 · Cmd+Enter 跟进`，切到跟进后为 `… Cmd+Enter 引导`；生成中引导模式 Enter 发 `steer`、Cmd+Enter 发 `follow_up`，跟进模式 Enter 发 `follow_up`、Cmd+Enter 发 `steer`；空闲提示为 `Enter 发送 · Shift+Enter 换行`；控制台零异常。
  - 880×600 + 12 行草稿 + 终端打开：Composer 根 `y 193–354`、终端顶 `360`（无重叠）、页脚 `321–342`、文档宽度 880、textarea 46px 且 `overflow-y:auto`、终端高 240px；非 macOS 的 `Ctrl+Enter` 文案由纯函数单测覆盖。
  - 未验证项：无新增人工验收项；原有真实远程主机 / Windows / Linux / dmg 人工验收仍记 TODO P0。

### M92 Alt+Up 召回排队消息（2026-12-22，对齐 TUI `app.message.dequeue`）

- 需求：Alt+Up 与 Pi TUI 一致，把排队中的消息召回输入框编辑（此前 GUI 没有该功能，Alt+Up 还会误走普通 ↑ 历史浏览）。
- TUI 行为依据（只读核对 Pi 1.10.0 `docs/keybindings.md` `app.message.dequeue` = `alt+up`、`docs/usage.md` 与 `dist/modes/interactive/interactive-mode.js`：
  `restoreQueuedMessagesToEditor` / `handleDequeue`）：
  - 清空全部队列（steering + followUp），无消息时提示 `No queued messages to restore`；
  - 合并顺序 `[...steering, ...followUp]`，逐条以空行（`\n\n`）连接，放在当前编辑器文本**之前**（同样 `\n\n` 分隔，纯空白草稿不参与）；
  - 恢复后提示恢复条数；不中止当前运行；Esc / 停止同样先清队列并恢复文本再 abort（不弹恢复条数提示）。
- 实现：
  - `lib/queue.ts`：`mergeClearedIntoDraft` 改为 `restoreQueuedToDraft`（TUI 顺序、空行分隔、草稿在后）；`queue.test.ts` 更新断言；
  - `lib/composer-send-key.ts`：新增 `isQueueDequeueKey`（只认单独 Alt+Up，不带 Shift/Ctrl/Cmd）+ 单测；Windows 上照用 `Alt+Up`，不额外绑定 TUI 的 `Alt+Q`（Electron 窗口没有 Windows Terminal 的快捷键保留问题，已写入 AGENTS §7.1）；
  - `Composer`：在 IME 检查后、补全面板与历史浏览之前拦截 Alt+Up；调用 `onClearQueue`（RPC `clear_queue`），恢复 `restoreQueuedToDraft`，写入 `pendingCaretRef` / 光标末尾并退出历史浏览；`restoringQueueRef` 防连点；`clear_queue` 失败返回 `null` 时不弹「没有可恢复」成功提示（错误由横幅展示）；空队列 / 恢复通过 `onNotice` 轻提示；重复按键忽略；排队 chips 旁新增「Alt+Up 召回编辑」提示；「清空队列」按钮复用同一恢复逻辑；
  - Esc / 停止按钮：`usePiAgent.stop` 返回 `clear_queue` 文本且不等待 `abort` 响应（对齐 TUI `void abort()`），`Composer.stopAndRestoreQueued` 用同一 `applyRestoredQueue` 恢复草稿、不弹恢复数量轻提示；
  - `App` 传 `onNotice={showNotice}`；i18n 新增 `composer.queueDequeueHint` / `queueRestored` / `queueEmpty`；同步 `AGENTS.md` §7.1 与 README。
- 独立评审（§16.4，subagent 只读）：4 条 —— ① 中：Esc / 停止仍丢弃排队消息（已按 TUI 先清队列并恢复到输入框，且不等待 abort 响应）；② 中低：Windows / WSL 未支持 TUI 的 `Alt+Q`（明确保留 `Alt+Up` 并在 §7.1 记录理由：Electron 窗口无终端快捷键保留问题）；③ 低：`clear_queue` 失败被误报成空队列（`clearQueue` 失败返回 `null`，不弹空队列提示）；④ 低：M92 验收不完整 / 记录格式损坏（已重写本段并补 Esc / 按钮 / 失败路径记录）。全部处理，无未修项。
- 验证：
  - `npm run lint` 通过；`npm test` **80 文件 / 578 例全绿**（`composer-send-key.test.ts` 新增 `isQueueDequeueKey` 1 例，`queue.test.ts` 更新 TUI 恢复断言）；`npm run package` 成功；`npm start` dev 启动无渲染层异常。
  - 打包产物（隔离 user-data-dir + 假 pi `isStreaming:true`，假 pi 在 `get_state` 后发 `queue_update{steering:["steer queued"],followUp:["follow up queued"]}`，`clear_queue` 返回队列并补发空 `queue_update`，CDP）：
    - Alt+Up：草稿 `current draft`、光标置中 → 输入框变为 `steer queued\n\nfollow up queued\n\ncurrent draft`、光标在末尾、轻提示「已恢复 2 条排队消息到输入框」、`clear_queue` 调用一次、queue chips 清空；再按 Alt+Up → 草稿不变、提示「没有可恢复的排队消息」；
    - 清空队列按钮：同样恢复为排队文本在前 + 草稿在后并提示恢复 2 条；
    - Esc：调用 `clear_queue` 后调用 `abort`，草稿恢复为 `steer queued\n\nfollow up queued\n\n草稿文本`，不弹恢复轻提示，chips 清空；
    - `clear_queue` 失败（假 pi 返回 `success:false`）：输入框保持不变、保留排队 chips、错误横幅显示 `clear queue failed: boom`、不出现「没有可恢复」轻提示；控制台零异常。
  - 未验证项：无（真实 TUI 键位映射已只读核对；dmg 未重打）。

### M110 流式中扩展命令路由修复（2026-12-24）

- 现象（`goal-status.bug.png`）：生成中在输入框提交扩展命令 `/goal-status`，界面出现 Pi 原文红条
  `Extension command "/goal-status" cannot be queued. Use prompt() or execute the command when not streaming.`。
- 结论：**是 Pi Cable 的 bug**。Pi `docs/rpc-commands.md` 明确：`prompt` 遇到扩展命令会立即执行
  （即使正在流式），`steer` / `follow_up` 禁止扩展命令（`_throwIfExtensionCommand`）；Pi Cable 的
  `routeComposerInput` 生成中把除 `!command` 外的所有输入都路由到 steer / follow-up，扩展命令因此被拒。
- 验收标准：
  1. 生成中输入 `/扩展命令`（第 0 列、精确匹配 `get_commands` 的 `source: "extension"` 命令名）走 `prompt`
     （无 `streamingBehavior`），Pi 立即执行；前导空白 / 未知斜杠 / prompt 模板 / 技能仍走 steer / follow-up。
  2. 命令列表过期导致 steer / follow_up 仍返回「Extension command ... cannot be queued」时自动回退 `prompt` 重试。
  3. 输入扩展命令时右下提示说明立即执行；补 `bash-input` / `pi-errors` 单测。
  4. 880 宽布局不受影响；`npm run lint` / `npm test` / `npm run package` 通过；dev + 打包 CDP 实测。
- 修复：
  - 确认依据：Pi 1.11.0 `docs/rpc-commands.md`「Extension commands：executes immediately even during streaming
    via prompt()」；源码 `session.prompt` 在流式检查前先 `_tryExecuteExtensionCommand`，而 `steer` / `follow_up`
    调用 `_throwIfExtensionCommand` 抛出 `Extension command "/xxx" cannot be queued. Use prompt() ...`。
  - `lib/bash-input.ts`：新增 `parseSlashCommandName` / `isExtensionCommandInput`（第 0 列、第一个 ASCII 空格前、
    区分大小写，与 Pi 识别一致）；`routeComposerInput` 增加第 4 参 `extensionCommands`，命中扩展命令返回 `send`。
  - `Composer.tsx`：从 `commands` 中构建 `source === "extension"` 名称集合传给 `routeComposerInput`；
    生成中输入命中扩展命令时右下提示 `composer.hintExtensionStreaming`；补 i18n 中英。
  - `hooks/usePiAgent.ts`：`steer` / `followUp` 捕获 `isExtensionCommandCannotBeQueued`（`lib/pi-errors.ts`
    新纯函数）时自动用 `runtimeApi.prompt`（无 `streamingBehavior`）重试，覆盖命令列表过期漏判。
  - 单测：`bash-input.test.ts` 新增 5 例（命令名解析、集合匹配、扩展命令 send、未知/模板/技能/前导空白仍走 steer/follow-up、
    空闲 send）；`pi-errors.test.ts` 新增 2 例。同步 `AGENTS.md` §7.1。
- 独立评审修复：① `send` / `steer` / `followUp` 只以 `trim()` 判空、发送原文给 Pi（原来 trim 后发送会让
    `" /goal-status"` / `"/goal-status\n"` 在回退时被误判为扩展命令）；② `sendSteer` / `sendFollowUp` 发送前
    记入输入历史（覆盖回退 prompt 的扩展命令，保持 ↑ 历史一致）；③ `recordHistory` 只以 `trim()` 判空、
    保存发送原文并按原文去重（`↑` 重放与发给 Pi 的文本一致，不丢前后空白/换行）。
- 验证：
  - `npm run lint` 通过；`npm test` **92 文件 / 667 passed + 4 skipped（671 例）全绿**；`npm run package` 成功。
  - dev 通道（`npm start` + 隔离 userData + 假 pi：`get_commands` 返回 extension `goal-status` /
    template `tmpl` / skill `skill:foo`，`prompt` 发 `agent_start` 保持流式）：输入 `/goal-status` 时右下提示显示
    「扩展命令会在本轮运行中立即执行」；提交后 `pi.log` 为 `prompt:{"message":"/goal-status"}`（无 `streamingBehavior`、
    无 steer/follow-up），无 `[role=alert]`；`/tmpl` 仍走 `steer`；未在命令列表的 `/hidden-cmd` 走 `steer` 被拒后
    自动回退 `prompt`（日志 `steer:/hidden-cmd` → `prompt:/hidden-cmd`），无错误横幅。
  - 独立评审复审后补充验证（打包产物 + dev 双通道 CDP，同一假 pi）：
    - `/goal-status` → `prompt:{message:"/goal-status"}`（无 streamingBehavior）；
    - `" /goal-status"`（前导空格）→ `steer:{message:" /goal-status"}`（原文保留、不触发扩展命令）；
    - `"/goal-status\n"`（尾随换行）→ `steer:{message:"/goal-status\n"}`（原文保留、不触发扩展命令）；
    - `/hidden-cmd`（未在命令列表）→ `steer` 报错 → 自动回退 `prompt:{message:"/hidden-cmd"}`；
    - 回退命令后按 `↑` 取回 `/hidden-cmd`；发送 `" /goal-status"` 后按 `↑` 取回原文 `" /goal-status"`（保留前导空格、不会变扩展命令）；
      流式状态保持、无 `[role=alert]`。
  - 独立评审（§16.4，subagent `reviewer` 只读，2 轮）：第二轮指出发送链 trim 与原文识别不一致 + 回退未记历史（已改为原文发送/回退 + sendSteer/sendFollowUp 记历史）；第三轮指出 `recordHistory` 仍 trim 导致 ↑ 重放丢空白（已改为存原文/按原文去重）；最终 `No issues found`。
  - 未验证项：真实扩展（`/goal-status` 实际 handler）的运行时行为沿用现有扩展环境；未新增人工验收项。
- 状态：已完成。

### M112 @ 补全打开期间刷新最新文件（2026-12-31）

- 现象：`@` 文件面板打开期间目录里新增的文件不显示（必须先关闭再重新输入 `@` 才能看到）；
  用户要求加 inotify 监控目录或运行 `@` 时重新遍历目录。
- 原因：M102 只在 `@` 面板**首次进入 mention** 时 force 重扫一次；面板保持打开期间目录变化
  不会触发刷新，查询过滤用的是旧 `files` 快照。
- 修复：
  - `Composer` 的文件刷新 effect 扩展：进入 mention 立即 `onRefreshFiles()`（force 重扫）；
    面板保持打开时，`mention` 查询变化后 250ms 防抖重扫一次；每 2s 轮询重扫。在途计数
    `refreshFilesActiveRef`：打开面板 / 查询防抖等显式触发总是发起（允许旧扫描作废，由
    `filesRequestSeqRef` 与主进程 generation 丢弃旧结果）；仅 2s 轮询在已有在途刷新时跳过；
    面板关闭/查询变化时清理定时器。
  - `App.refreshComposerFiles` 返回 `controller.refreshFiles(true)` 的 Promise（供渲染层在途计数判断轮询是否跳过）。
  - 同步 `AGENTS.md` §7.1；旧结果仍由 `filesRequestSeqRef` / 主进程 generation 守卫丢弃。
- 验收标准：
  1. 打开 `@` 面板后，在 workspace 新增文件：不输入也能在 2s 内出现在候选列表；输入新文件名查询
     在 250ms 防抖重扫后出现。
  2. 本地与远程走同一通路（force 重扫 `listWorkspaceFiles` / `listRemoteWorkspaceFiles`）；
     2s 轮询在已有在途刷新时跳过；显式触发可作废旧在途，旧结果由 `filesRequestSeqRef` 与
     主进程 generation 丢弃、不覆盖新结果。
  3. `npm run lint` / `npm test` / `npm run package` 通过；dev + 打包 CDP 实测。
- 验证：
  - `npm run lint` 通过；`npm test` **93 文件 / 675 passed + 4 skipped（679 例）全绿**；`npm run package` 成功。
  - dev + 打包产物 CDP（假 pi + 隔离 workspace）：打开 `@` 列出 `existing.txt`；面板保持打开时新增
    `poll-new-a.txt`（打包 `pkg-poll-zzz.txt`）后 2.5s 内自动出现在候选列表；再新增 `query-new-b.ts`
    （打包 `pkg-query-zzz.ts`）并输入查询 `query` / `pkg-query` 后 800ms 内筛选命中；无 `[role=alert]`、控制台无异常。
  - 独立评审修复：① 显式触发（打开面板/查询防抖）不再被旧在途布尔锁丢弃，改为在途计数 + 仅轮询跳过；② PROGRESS 字段名与语义同步；③ 复审确认代码无缺陷（最终记录见审查记录表）。
  - 未验证项：无新增人工验收项；远程真实主机轮询只在单测/force 路径覆盖（沿用既有 TODO P0 远程项）。
- 状态：已完成。

### M113 Markdown 自动链接修复（2026-12-31）

- 现象（`markdown-render-bug.1.png`）：`部署已完成，线上地址是 **https://pi.xwrt.dev**。` 渲染成字面
  `**` + 链接 `https://pi.xwrt.dev**。`，加粗失效且中文句号进入链接。
- 原因：`remark-gfm`（micromark-extension-gfm-autolink-literal）对 URL 尾部的 trail 只认 ASCII 空白，
  遇到非 ASCII 标点（`。，`）不会停止；`**` 闭合符也被当作 URL 字符吞掉，导致强调无法闭合。
- 修复：
  - 新增 `lib/markdown-autolink-fix.ts`（纯函数 `normalizeGfmAutolinks`，解析前预处理）：
    裸 http(s) 改写为 `<url>`、www 改写为 `[www…](http://www…)`；维护 `*`/`**` 未闭合栈（CommonMark
    左右定界），还原被吞掉的闭合符；闭合符后紧跟字母/数字时插入零宽 `\uFEFF` 让强调闭合；ASCII 句读 /
    不配对括号剥离后放回链接之后（闭合符前）；在非 ASCII 标点处截断 URL。扫描器跳过围栏代码块（关闭
    围栏只认后接空白）、缩进代码块（4 空格 / Tab）、行内代码、引用定义行、链接标签与目标；仅跳过合法
    HTML 标签 / 注释 / `<scheme:…>` 自动链接，普通比较文本 `a < b ... >` 中的 URL 仍正常改写。
  - `Markdown.tsx` 改为把 `normalizeGfmAutolinks(parsedContent)` 交给 `<Markdown remarkPlugins={[remarkGfm]}>`。
  - 新增 `markdown-autolink-fix.test.ts` 8 例：中文标点、加粗带前置文本、嵌套斜体/行内代码、
    斜体/`www.`、普通/转义/URL 内星号与 `**url**v2`、闭合符前句读与括号、缩进代码块 / 比较文本 /
    围栏 info 行、正常加粗与显式链接不误伤。
- 验证：
  - `npm run lint` 通过；`npm test` **93 文件 / 675 passed + 4 skipped（679 例）全绿**（含新增 8 例）；
    `npm run package` 成功。
  - dev + 打包产物 CDP（假 pi 历史含 `部署已完成，线上地址是 **https://pi.xwrt.dev**。` 与
    `地址是 https://pi.xwrt.dev。然后继续`）：`.message-prose` 输出
    `<strong><a href="https://pi.xwrt.dev">https://pi.xwrt.dev</a></strong>。` 与裸 URL 链接后独立 `。然后继续`，
    无字面 `**`、无 URL 含中文标点，控制台零异常；最终预扫描方案已用 dev + 打包产物 CDP 复测通过。
  - 独立评审修复：旧 mdast 启发式方案被多轮评审指出星号误判 / URL 内部字符 / 闭合符前句读与括号 / 缩进代码 / `<...>` 误跳过 / 围栏关闭条件 / AGENTS 漂移等问题，已整体改为解析前扫描 `normalizeGfmAutolinks` 并逐项修复（跳过围栏与缩进代码、行内代码、链接标签与目标、仅合法 HTML/自动链接；闭合符前剥离字符回放；缩进代码与围栏 info 行用例），测试增至 8 例；最终代码复审无缺陷。
  - 未验证项：无新增人工验收项。
- 状态：已完成。

### M111 发布 0.3.0 准备（2026-12-31）

- 评估结论（§15.5 提升 master 门禁逐条核对）：
  1. 双通道自测：M105 / M107 / M108 / M109 / M110 均记录 dev + 打包产物 CDP 实测 → 通过（Linux / macOS 实跑仍列 TODO P0 人工项）；
  2. 独立评审：M105 / M107 / M108 / M109 / M110 均有 subagent reviewer 记录且最终无阻断 → 通过；
  3. lint / test / package 三绿 + 产物启动：HEAD `9e3a455` 复跑 `npm run lint` 通过、`npm test` 92 文件 / 665 passed + 6 skipped（671 例）全绿、`npm run package` 成功、打包 `Pi Cable.exe` 启动后 CDP 页面标题 `Pi Cable` 正常加载（临时进程与目录已清理）→ 通过；
  4. PROGRESS 里程碑与 TODO 同步：M109 / M110 已入表，未验证项均在 `TODO.md` P0 → 通过；
  5. 用户明确同意：2026-12-31 用户选择 0.3.0 版本号并指示「先补齐再发布」→ 通过。
- 发现并处理的发布前阻塞项：
  - `docs/release-0.2.2.md` 严重过期（日期 2026-12-22，只覆盖到 M84，验证数字仍为 74 文件 / 549 例，且写着未触发三平台流程）→ 重命名为 `docs/release-0.3.0.md` 并重写（补齐内嵌终端、tab 栏、切换性能、用户消息导航、扩展 UI 抽屉、流式扩展命令路由、Windows / 远程、退出清理等全部变更与验证口径）；
  - 版本号语义：0.2.2 原标为 patch 但增量属 minor → `package.json` / `package-lock.json` 版本改为 0.3.0（0.2.2 从未发布，无兼容成本）。
- 验证：`npm run lint` 通过；`npm test` 92 文件 / 665 passed + 6 skipped 全绿；`npm run package` 成功。
- 发布执行（2026-12-31）：
  - 预验证：临时分支 `ci/pre-0.3.0` 触发 Run 52990815351（`develop` @ `4cb5af8`），Validate / macOS / Windows+MSIX / Linux 全 success，Publish 按预期跳过；
  - 合并：`develop` → `master`（`--no-ff`，合并节点 `4272df7`），打注释 tag `v0.3.0` 并推送；核对 `master..develop` 为空、`develop..master` 仅合并节点；
  - 发布 CI：推送 `release/0.3.0` 触发 Run **52994101349**，其中 Package macOS 因 GitHub hosted runner 容量被取消（注解 `The job was not acquired by Runner of type hosted even after multiple attempts`，基础设施问题，非代码失败）；删除并重建 `release/0.3.0`（仍指向 `4272df7`）重试 **Run 52997530408**：Validate / Package macOS / Package Windows / Package Linux / Publish GitHub Release 全部 success；
  - GitHub Release `v0.3.0` 已上线（<https://github.com/wrtx-dev/pi-cable/releases/tag/v0.3.0>），11 个资产：`Pi.Cable-0.3.0-arm64.dmg`、`Pi.Cable-darwin-arm64-0.3.0.zip`、`PiCableSetup.exe`、`Pi.Cable-win32-x64-0.3.0.zip`、`PiCable-0.3.0-full.nupkg`、`RELEASES`、`Pi.Cable-0.3.0-x64.msix`、`pi-cable-msix-cert.cer`、`pi-cable_0.3.0_amd64.deb`、`pi-cable-0.3.0-1.x86_64.rpm`、`Pi.Cable-linux-x64-0.3.0.zip`；
  - 发布后 `develop` 仍与 `origin/develop` 一致；**`master` 已包含到 `4cb5af8`**（发布合并节点 `4272df7`）。
- 状态：已完成。

### M109 扩展 UI 抽屉改版（2026-12-24）

- 现象：扩展提问抽屉（`ext_ui.1.png`）在长题干时变成一大堵密排加粗文字，占满对话区且选项被挤到下方；
  选项是满边框表格行、缺少单选/多选视觉与选中提示，头部/底部信息层级弱，输入题文本框无边框，按钮偏小；
  长题干时选项在滚动正文里容易被滚走 / 隐藏（用户明确要求：选项交互部分不滚动、不被隐藏）。
- 修复：
  - 新增 `lib/ext-ui-prompt.ts` 的 `isLongPrompt`（>4 行或 >320 字符，带 4 例单测）；题干默认 `line-clamp-4`，
    下方「展开全部 / 收起」（`aria-expanded`），换题重置展开态。
  - 抽屉卡片改为 Composer 同款浮起白卡（`rounded-[14px] border bg-card` + 轻阴影 + ring），头部加图标 /
    `t-label` 来源 / 队列提示（`total>1` 渲染 `extUi.queued`）/ 进度 + 翻页 / `t-meta` 快捷键提示；
    题干置于 `bg-muted/40` 圆角块，正文 12.5px `leading-relaxed`；底部改用 shadcn `Button size="sm"`
    （取消 `ghost`、提交 `default`，禁用态用 `disabled`）。
  - 选项改无边框圆角行（默认 `bg-muted/45`、hover `bg-accent`，高亮项 `bg-accent + ring + shadow`），
    `select` 带 `Circle/CircleDot`，编号多选沿用 `Square/CheckSquare` + 编号 chip，高亮项右侧 `Check`；
    输入题 Textarea 包圆角边框容器（聚焦 ring 光晕，最小高 34/96px）。
  - **交互区固定**：抽屉分三层——题干滚动区（`flex-1 min-h-0 max-h-[min(30vh,180px)] overflow-y-auto`）/
    交互区（选项列表或输入框，`min-h-0 shrink max-h-[min(37vh,260px)] overflow-y-auto`，常态不滚动，超上限或极矮窗口被压缩时兜底内部滚动）/
    底栏（`shrink-0`，左侧放编号选择「已选 / 手动输入」汇总，不随选项滚动）；抽屉 `max-h-[min(60vh,420px)]`；
    键盘高亮变化时只调整交互区 `scrollTop` 保持当前项可见；抽屉打开时 `setWidget` 两块 `compact` 压到 `max-h-12`
    让位；空会话有抽屉 / widget 时标题块 `flex-1 + justify-end`，抽屉仍贴底、不留底部空洞。
  - i18n 新增 `extUi.expandPrompt` / `extUi.collapsePrompt`（中英）；保留既有 ARIA / 键盘 / IME 逻辑与
    `data-ext-ui` / `data-modal` / `data-option-index` 锚点；高亮项滚动跟随改为只调整交互区 `scrollTop`（不用 `scrollIntoView` 带动外层）。
  - 同步 `AGENTS.md` §7.11（视觉层次、长题干折叠、交互区固定、widget compact、空会话贴底、验收数值）、
    `TODO.md`（删除已实现的「扩展 UI 队列提示」人工验收项）。
- 验证：
  - `npm run lint` 通过；`npm test` **92 文件 / 660 passed + 4 skipped（664 例）全绿**（新增 `ext-ui-prompt.test.ts` 4 例）；
    `npm run package` 成功。
  - dev 通道（`npm start` + 隔离 userData + 假 pi 推送长题干 select + 排队第二题 + 两块 widget + 编号多选/输入/editor，CDP）：
    - 长题干 `line-clamp-4`（clientH 81 / scrollH 366），点展开后仅题干滚动，三项选项全部可见且交互区无溢出；
    - 队列头显示「还有 1 个请求排队 | 1/2」+ 翻页；选选项后下一题、编号多选勾选（aria-selected 1,2 / 已选：1,2 / 提交回 `1,2`）、
      input Enter 提交、editor Cmd+Enter 提交均正确，`pi.log` 响应值逐项一致；无 `[role=alert]`、无控制台异常。
    - 空会话 + 抽屉屏幕：标题块吃掉上方空间、抽屉与输入框贴底（drawer top 287 / composer input top 678）。
  - 打包产物（`npm run package` + 隔离 userData + 假 pi，CDP）：
    - 1180×820：长题干折叠时抽屉高 345、展开 380，选项与底栏均完整落在抽屉内、交互区无溢出；
      桌面展开时题干 clientH 177 / scrollH 223（仅题干滚动），选项矩形保持 434–543 不变。
    - 880×600 + 两块 widget（compact 各 36px）+ 10 行草稿 + 长题干抽屉：抽屉高 225、底 335 ≤ 输入框顶 366；
      选项 176–285 全部在抽屉内、底栏底 334 ≤ 335、草稿高度 96 `overflow-y:auto`、`document.scrollWidth = 880`。
    - 完整流程：点选项 q1 → q2 → 编号多选 q3 勾选后提交，`pi.log` 收到 `q1/q2/q3` 对应响应，抽屉关闭无告警。
    - 选项较多与极矮窗口（独立评审三轮修复）：题干区 `max-h-[min(30vh,180px)] overflow-y-auto`，交互区
      `min-h-0 shrink max-h-[min(37vh,260px)] overflow-y-auto`（常态 ≤6 项不滚动，超上限或被 flex 压缩时兜底滚动），
      底栏 `shrink-0` 固定；编号选择「已选 / 手动输入」汇总移到 底栏左侧不随选项滚动；键盘 ↑↓/j/k 只调整交互区
      `scrollTop` 保持高亮可见；修复输入框 Esc 冒泡重复取消（`stopPropagation`）。
    - 实测：880×600 + 6 选项（+ widget）：抽屉 312、交互区 204/204 无滚动、底栏完整、输入框 458；
      12 长选项：交互区 222/418 滚动、底栏完整；
      880×600 + 两块 widget + 补全面板打开 + 12 选项：抽屉 186、交互区 98/398 滚动、底栏 240–281 在视口内、
      输入框 430–476 可见、键盘 11 次 ↓ 后高亮 index 11 且交互区 scrollTop 293 保持可见、`document.scrollWidth=880`。
  - 独立评审（§16.4，subagent `reviewer` 只读，共 5 轮）：首轮无问题；第二轮发现 `min-h-fit` 让长题干/多选项撑破视口、Esc 冒泡重复取消、文档漂移（已改为题干区独立 max-h + 交互区兜底滚动 + `stopPropagation`）；第三轮发现高亮项兜底滚动不可见、极矮窗口（2 widget + 补全面板 + 12 选项）压缩抽屉裁掉底栏、编号选择汇总条在滚动区内、文档矛盾（已加交互区 `scrollTop` 跟随、`min-h-0 shrink` 让交互区先让位、汇总移到底栏左侧、更新文档并补实测）；第四轮发现 3 处 Low 文案不一致（已修）；第五轮确认 `No issues found`。
  - 未验证项：无新增人工验收项；真实扩展（如 `ask_user_question`）的视觉手感沿用现有真实会话待人工体验。
- 状态：已完成。

### M108 切换 tab 性能优化（2026-12-23）

- 问题：session 消息多（如本机 5.9MB / 1035 条展示消息）时切换 tab 明显卡顿：
  - 空闲 tab 的运行时会被主进程空闲回收，切 tab 先 `ensure` 重启 pi 进程（约 1.2–1.3s），再重读整份历史；
  - 切回存活运行时仍每次 `getMessages`（`get_entries` 重建 3.3MB 展示载荷）+ `dispatch reset` 重建 1000+ 条 ChatView，实测约 617ms。
- 修复：
  - **打开 tab 保活绑定运行时**：`RuntimeManager` 新增 `pinnedIds`（`setPinnedRuntimeIds/isPinned`），`canRecycle` 跳过保活运行时，dispose/disposeAll 清理；新增 `IPC_RUNTIME.SET_PINNED` / `runtimeApi.setPinned`；`useSessionTabs` 在 tabs/runtimes 绑定变化时发送完整存活绑定 id 列表（签名不变不重复发）。切 tab 直接 `activate`，不重启 pi 进程；关闭 tab / 侧栏结束运行时解除并回收。
  - **会话快照缓存（`lib/pi-snapshot-cache.ts`，LRU 6，不持久化）**：离开运行时在 layout cleanup 同步写入 messages/state/streaming/compacting/dirty/status/models/levels/stats；切回时 `useLayoutEffect` 在绘制前提交缓存；`usePiAgent` 加载先取 `get_state/getStatus/getModels/getThinkingLevels`，若缓存干净（离开时无任务、非流式/压缩）且 `sessionFile`/`messageCount` 未变则跳过 `getMessages`；否则拉取并 reset。离开时 busy/流式标记 dirty，下次必刷新。
  - `usePiAgent(runtimeId, remote, runtimeInfo)` 接收活动运行时描述用于缓存键（host + 文件名 / 新会话 runtimeId）与离开时 busy 判定；同步 `AGENTS.md` §7.12/§7.16/§5/§8。
- 验证：
  - `npm run lint` 通过；`npm test` **91 文件 / 660 例**（654 passed + 6 skipped）全绿（新增 pi-snapshot-cache 4 例、runtime-manager 保活 1 例）；`npm run package` 成功。
  - dev CDP 测量（同一大会话 5.9MB / 1035 条消息 + 小会话）：
    - 优化前：live 存活运行时切换约 617ms；空闲 tab（被回收）重新 ensure 约 2.06s；
    - 优化后：两个 tab 绑定运行时均保活（`runtimeApi.list()` 保持两个）；切大会话约 116ms（含 8ms CDP 轮询）、切小会话约 43ms；无 `[role=alert]` 错误；关闭非活动 tab 后对应运行时被回收（列表只剩另一个）且无报错。
  - 独立评审（§16.4，subagent `reviewer` 只读）：可合入 develop；3 条 P2：① 恢复缓存误用旧 `streaming`（后台跑完后切回会误走 steer）② `stats` 混淆（缓存 null 未清旧值 / 写缓存误用旧 `statsRef`）③ 未落盘会话可能写入 `new:rt-N` 无效缓存占 LRU 槽位；已全部修复（streaming 取 `runtimeInfo.streaming`、`setStats(cached.stats)` 无条件、缓存写入改到 `refreshStats()` 之后并返回新鲜值、`sessionSnapshotKey` 未落盘返回 null 不写/不读）。
  - CI（临时分支 `ci/develop-gate` 触发 Run 52924385497，`develop` @ `e8fc901`）：Validate / Package macOS（dmg+zip）/ Package Windows（Setup+zip+MSIX）/ Package Linux（deb+rpm+zip）全部 success；Publish GitHub Release 条件不满足按预期跳过。
  - 未验证项：多台真实远程主机下的保活/快照切换表现（沿用 `TODO.md` P0 多机项）；未做 React Profiler 级别的逐组件耗时记录。

### M107 会话 tab 栏与侧栏定位联动（2026-12-23）

- 目标（取代 M106 侧边栏活动面板，依据 AGENTS §7.16）：消息区顶部会话 tab 栏 + 侧栏定位联动，解决本机/多远程主机并行时找活动会话难的问题。
- 实现：
  - 新增 `src/renderer/src/lib/session-tabs.ts`（+ 11 例单测）：`syncTabsWithRuntimes`（按 runtimeId / host+sessionFile 去重绑定；未落盘新会话原地更新；fork/clone/new 切换会话旧 tab detached + 新 tab；`sessionFile` 清空建新 tab；运行时回收 detached/移除未落盘）、`sameSessionFile`、`tabTarget`、`nextTabAfterClose`。
  - 新增 `src/renderer/src/hooks/useSessionTabs.ts`：tabs 内存状态（不 localStorage、不保活进程）、与运行时同步、`activateTab`（存活 activate + reveal；detached ensure + loading；并发点击排队不丢失；在途被关闭则 dispose 返回运行时）、`closeTab`（busy 先返回 needsConfirm；先切相邻 tab 再 dispose 旧运行时最后移 tab，避免同步 effect 建出鬼影 tab；关闭正在 loading 的 tab 拒绝）。
  - 新增 `src/renderer/src/components/SessionTabs.tsx`：36px 高 tab 栏（role=tablist/tab/tabpanel、aria-controls/aria-selected、←/→/Home/End 键盘、roving tabindex、关闭按钮 24×24 独立且 loading 禁用）；状态点/主机徽标/会话名/workspace 短名；横向滚动只调自身 scrollLeft；`memo` 比较忽略回调；不接收流式 entries/token。
  - `App.tsx`：接入 tab 栏（仅 chat 且打开 tab ≥ 2 显示）；统一所有会话打开路径自动建 tab；`SidebarRevealRequest`（seq 递增，重复点击当前 tab 也可定位）；关闭 busy tab 复用结束运行确认框；关闭后焦点归还活动 tab/输入框；Composer `tabsVisible` 高度补偿（212/358/452）；chat 内容加 `role=tabpanel`。
  - `Sidebar.tsx`：删除 `ActiveSessionsPanel` 与 `selectActiveRuntimes`；新增 `sidebarCollapsed`/`revealRequest`，按 host/workspace/sessionFile 精确匹配 `data-current-session` 行并滚动（先展开目标机器与分组，双 rAF；侧栏折叠不自动展开、展开后补滚；远程加载失败清 pending）；保留机器/工作区运行中徽标、`countRunningRuntimes`、`nextAutoExpandMachine`。
  - `SessionItem.tsx`/`WorkspaceGroup.tsx`：活动会话行与未落盘占位加 `data-current-session`，`SessionItem` 加 `data-session-path`。
  - `workspace-prefs.ts`：新增 `revealWorkspaceGroupState`（清 collapsedCurrent + 加 expanded，不变返回原对象）+ 单测。
  - `src/main/index.ts`：评审发现并修复 pre-existing 缺失的 `IPC_RUNTIME.FORK` / `IPC_RUNTIME.CLONE` handler（同步 sessionFile/title 并广播 runtime:info），fork/clone 切换会话能正确生成新 tab。
  - 同步 `AGENTS.md` §2.3/§5/§7.1/§7.7/§7.11/§7.12/§7.15/§7.16/§8、`PROGRESS.md`/`TODO.md`。
- 验证：
  - `npm run lint` 通过；`npm test` **90 文件 / 655 例**（649 passed + 6 skipped）全绿；`npm run package` 成功。
  - dev（隔离 `PI_GUI_SESSION_DIR` + CDP）：work1/work2 各一轮 prompt 落盘 + work1 `!sleep 60` 运行中与 work2 当前 → tab 栏显示两项（work1 绿点运行中、work2 active + 底部指示）；点击 work1 tab 激活并保留 work2 detached tab（不因空闲回收消失），主区显示运行中 bash 卡片；点击 work2 detached tab 重新 ensure 并保持 work1 busy；手动收起 work1 workspace 分组后再点 work1 tab → 分组自动展开且活动行 `data-current-session` 在侧栏可视区内；折叠侧栏时点 tab 不自动展开侧栏（分组状态已展开），手动展开侧栏后活动行在视口内；关闭 busy tab 先弹确认、取消保留、确认后移除并切相邻 tab、无鬼影 tab 与残留运行时；控制台无 `[role=alert]` 错误。
  - 打包产物（`out/Pi Cable-win32-x64/Pi Cable.exe` + CDP，隔离临时目录）：同样两 tab、work1 运行中 + work2 当前，点击 work1 tab 激活并保持两 tab，侧栏活动行存在，无错误；临时目录与进程已清理。
  - 880×600（CDP device metrics）：tab 栏高 36px，Composer 底部 555 ≤ 600；打开内嵌终端时 Composer 底部 328 ≤ 终端顶 360，无重叠。
  - 独立评审（§16.4，subagent `reviewer` 只读）：结论可合入 develop；报告 1 条 P1（fork/clone RPC handler 缺失，已恢复）+ 4 条 P2（关闭 opening tab 残留、并发点击丢弃、pending reveal 未按目标匹配/失败清理、关闭后焦点落 body/缺 tabpanel aria）——全部修复并补对应逻辑/aria；未验证项保留 TODO P0。
  - 视觉优化（用户反馈顶栏分隔条在 tab 上方、tab 与消息列表无分割导致割裂）：tab 栏可见时 `MainHeader` 隐藏自身底线（新增 `borderless` prop），`SessionTabs` 通过 `after` 绝对定位在底部画唯一 1px `--border` 结构线（不占 36px 高度，不影响 §7.11/§7.15 上限公式）；顶行与 tab 栏合为同一 top chrome，消息列表从这条线下方开始；不可见/设置页时顶行保持原底线。同步 `AGENTS.md` §7.1/§7.5/§7.16。
  - 说明：tab 栏 ≥ 2 才显示，因此只剩 1 个 tab 时关闭入口随 tab 栏收起；最后一个会话的结束走侧边栏「结束运行」回欢迎页并清空 tabs（AGENTS §7.16 已同步）。
  - 未验证项（记 `TODO.md` P0）：多台真实远程主机同时 busy 时的 tab/侧栏定位交互；读屏器与焦点行为的逐项人工验收。

### M106 侧边栏活动会话快捷定位（2026-12-23）

> 后续：按 M107 方案改为顶部会话 tab 栏 + 侧栏定位联动，删除本节的侧栏活动面板；机器/工作区运行中徽标与活动机器自动展开保留。

- 痛点：本机与多台远程主机同时有会话运行或存在多个运行时，侧边栏是「机器 → 工作区 → 会话」折叠层级，活动会话可能藏在折叠的机器分区或工作区分组里，要逐个展开找圆点。
- 修复：
  - 新增 `src/renderer/src/lib/sidebar-activity.ts`：`selectActiveRuntimes`（只保留 busy 或当前活动，运行中优先、当前活动其次、保持创建顺序）、`countRunningRuntimes`（按机器键 `local`/主机名与 `workspaceScopeKey(host, workspace)` 统计 busy，未落盘新会话也计入）与 `nextAutoExpandMachine`（自动展开活动机器的纯状态转移）；新增 9 例单测。
  - 新增 `src/renderer/src/components/ActiveSessionsPanel.tsx`：位于「新建工作区」操作行下方、可滚动列表上方（固定不随列表滚动），≥2 条活动会话时显示；每行状态圆点（运行中绿色 / 当前空闲弱化）、会话显示名、workspace 短名、运行中文字，多机时带主机徽标（超长截断，`max-w-20`）；当前项左侧 2px 竖条 + `bg-accent` + `aria-current="page"`；面板 `max-h-36` 内部滚动；点击直接 `runtimes.activate(runtimeId)`（不依赖远程会话列表是否加载）。
  - `Sidebar.tsx`：新增 `runtimes` / `activeRuntimeId` / `onActivateRuntime` props；传入机器与工作区的 `runningCount` + `runningLabel`；活动机器键变化时经 `nextAutoExpandMachine` 自动展开该机器分区（仅在真正换机器时；手动收起同机不会被重新弹开；保存并重启导致活跃运行时短暂为空时保留上次机器键，同机重建也不会误弹开）；`activeRuntime` 直接传 `RuntimeInfo` 引用，避免 App 内联对象每帧击穿 memo。
  - `src/main/index.ts`：`runtime:set-active` 收到本机运行时后同步 `store.setLastWorkspace(entry.workspace)`，修复从活动会话面板直接 activate 时不更新下次启动 workspace 的问题。`ActiveSessionsPanel` 容器补 `role="region"`。
  - `MachineSection.tsx` / `WorkspaceGroup.tsx`：标题右侧新增绿色圆点 + 运行中数量徽标（`data-machine-running` / `data-workspace-running`，折叠时也可见，tooltip 为 `sidebar.runningCount`）。
  - `i18n` 新增 `sidebar.activeSessions` / `sidebar.runningCount` 中英文案；同步 `AGENTS.md` §5 / §7.7。
- 验证：
  - `npm run lint` 通过；`npm test` **89 文件 / 647 例**（641 passed + 6 skipped）全绿；`npm run package` 成功。
  - dev（`PI_GUI_SESSION_DIR` 隔离临时目录 + CDP）：新建 work1/work2 两个本地运行时，work1 执行 `!sleep 25` 运行中 + 当前 work2 → 顶部面板显示「活动会话 2」两项（work1 绿点运行中、work2 当前高亮）；work2 分组标题显示运行中徽标（`data-workspace-running="1"`）；点击 work1 行成功切回并显示运行中 bash 卡片；后台空闲运行时回收后只剩 1 条活动会话时面板自动隐藏；控制台无 `[role=alert]` 错误。
  - 生产打包产物（`out/Pi Cable-win32-x64/Pi Cable.exe` + CDP，隔离临时目录）：同流程重现活动会话面板（两项）、点击运行中行切换成功、无错误；临时目录与进程已清理。
  - 独立评审（§16.4，subagent `reviewer` 只读）：无阻断缺陷；2 条 P2（活动运行时短暂为空时清空上次机器键会在保存并重启后误弹开、快捷面板 activate 不同步 lastWorkspace）+ 小项（面板 `role="region"`、JSDoc/AGENTS 文案与实现对齐）——已全部修复：新增 `nextAutoExpandMachine` 纯函数 + 3 例测试；`runtime:set-active` 本机同步 `setLastWorkspace`；其余同步修改。
  - 未验证项（记 `TODO.md` P0）：多台真实远程主机同时 busy 时的面板主机徽标与机器分区徽标视觉/点击（纯函数已覆盖 host 分类与计数，本机用双本地运行时验证了布局与交互）。

### M104 远程工作区串入本机列表（2026-12-23）

- 现象：活动会话在远程 SSH 主机的 Windows 工作区时，本机分区列表里出现该远端 workspace 的空分组（截图为 `C:\Users\chenk\project\pi-projects\pi-cable`，因同名消歧显示为 `pi-projects/pi-cable`），与远程主机分区内的同名 workspace 重复。
- 原因：`Sidebar` 把全局 `workspace` / `currentSessionFile`（活动运行时的值）无条件传给本机分组的 `groupByWorkspace`；`groupByWorkspace` 在会话列表找不到该路径时会补一个空组并标为当前，于是远端 workspace 被画进本机分区。多机渲染时 `renderGroups` 的 `currentFile` 默认参数也会把远端会话文件回退给本机条目。
- 修复：
  - `lib/session-groups.ts` 新增纯函数 `localMachineScope(activeHost, currentSessionFile, activeWorkspace)`：活动运行时在远程主机（`activeHost` 有值）时返回空作用域，本机活动时原样返回，统一收口本机分区作用域判定。
  - `Sidebar` 本机 `groupByWorkspace` 改用 `localScope` 的 `currentSessionFile` / `activeWorkspace`；多机 `machines` 的本机条目写入 `currentFile: localScope.currentSessionFile`；`renderGroups` 去掉 `currentFile = currentSessionFile` 默认参数（改为显式传参），单机分支传 `localScope.currentSessionFile`，避免远端活动时远端会话文件漏给本机条目。
  - 远程分区的 `isActiveHost` 判定保持原样：远端活动时只在对应主机分区补当前远端 workspace。
  - `session-groups.test.ts` 新增 2 例：远程活动作用域不补远端空组且本机不高亮；本机活动作用域仍保留补组与当前高亮。
- 验证：
  - `npm run lint` 通过；`npm test` **87 文件 / 629 例全绿**（新增 2 例）；`npm run package` 成功。
  - 生产构建（隔离 user-data-dir + 假 ssh/假 pi + 假自定义主机 `PC` 返回 Windows workspace `C:\Users\chenk\project\pi-projects\pi-cable` 与带 header 的会话；CDP）：欢迎页 2 张卡片（remote PC 与 local local-ws）；点击 PC 卡片进入远端运行时后，`本机` 分区仅显示 `local-ws`（1 条本机会话），`PC` 分区显示 `pi-cable`（1 条远端会话）且为当前；无远端路径串入本机分区，`[role=alert]` 为空，控制台无异常。
  - dev 通道（`npm start` + 同一隔离数据/假 ssh/假 pi，CDP）：同样从欢迎页点击 PC 卡片，`本机` 仅 `local-ws`，`PC` 仅 `pi-cable` 当前，`runtimeApi.list()` 远端 workspace/sessionFile 正确，无异常。
  - 测试产物与进程已清理（临时 userData / 假 ssh / 假 pi 全部删除）。
  - 独立评审（§16.4，subagent `reviewer` 只读）：`No issues found`，逐项核对 `localMachineScope` 远程/本机分支、本机 `groupByWorkspace` 作用域、多机 `machines` 本机条目 `currentFile`、`renderGroups` 显式传参、远程分区 `isActiveHost`、`WorkspaceGroup` 高亮/新会话占位、未落盘会话自动展开作用域键、新增单测覆盖；无真实缺陷。
  - 未验证项：无新增人工验收项；真实远程主机路径组合沿用既有 TODO P0 Windows 远端项。

### M105 Windows 本地运行验证与修复（2026-12-23）

- 环境：Windows 11 x64（MINGW64），Node v22.24.0，npm 10.9.9，Pi 1.11.0，分支 `fix/windows-runtime`（自 `develop` @ `5edff9d` 切出）。
- 现象（均为实机实测，非推测）：
  - **启动即显示「找不到可用的 Pi」**：Windows 版 `pi` 是 `~/.pi/agent/bin/pi.cmd`（裸名 `pi` 只是 POSIX shell 脚本）；`spawn("pi")` 报 `ENOENT`，直接 spawn `.cmd` 在 Node 22 上同步抛 `EINVAL`（CVE-2024-27980 修复后禁止无 shell 启动 `.cmd`/`.bat`）。健康探测、RPC 传输、CLI 三处都受影响。
  - **PATH 被拼坏**：`ensureToolPath()` 把候选目录用 `:` 连接（Windows 分隔符是 `;`），且在 Windows 上尝试探测不存在的 POSIX 登录 shell。
  - **`npm run lint` 在 Windows 必败**：仓库无 `.gitattributes`，`core.autocrlf=true` 检出为 CRLF，格式门禁报 287 处；`npm ci` 因 package-lock 缺 `@types/react@19.3.4`（optional peer）直接失败。
  - **Windows 单测 19 例失败**：测试把 POSIX 路径/分隔符/`chmod`/`/bin/sh` 当通用事实，且 `child-registry` 用例在 Windows 上存在事件循环竞态假失败。
  - **终端探测/打开**：`pickTerminalCandidates` / `isExecutable` / `resolveRealPath` 用 `:` 拆 PATH、无 `.exe` 归一，并因 Windows Terminal 的 `wt.exe` 是 Store 应用执行别名（`existsSync`/`stat` 报 EACCES）而检测为空；`knownTerminalArgs` 不识别带 `.exe` 的 `wt.exe`。
  - **工作区校验**：`isNotAWorkspace` 用 `normalized === sep` 判根目录，在 Windows 上永远不成立（根目录是 `C:\`）；`~\` 形式无法展开；桌面启动的 cwd 可能是 `C:\Windows\System32`。
- 修复：
  - 新增 `src/main/windows-spawn.ts`：`resolveExecutablePath` 按 PATH + PATHEXT 解析真实可执行文件（无扩展名的路径补 `.cmd`/`.exe`；Store 应用执行别名用 `access(F_OK)` 兜底）；`.cmd`/`.bat` 经 `cmd.exe /d /e:on /v:off /s /c` 启动，参数按批处理二次解析规则转义（双引号包裹 + 内嵌引号翻倍 + `%` 阻断展开；拒绝换行），并默认 `windowsHide: true`。
  - `probe.ts` / `pi-transport.ts` / `pi-cli.ts` 统一改用 `spawnExecutable`（同步抛错也转成可读错误）；`path-env.ts` 改用平台分隔符 `;`，Windows 跳过 POSIX 登录 shell，候选目录补 `%APPDATA%\npm` 与 `%LOCALAPPDATA%\pi-node\current`。
  - `terminal.ts` / `system-actions.ts`：纯函数按目标平台选择 `posix`/`win32` 路径规则；PATH 按平台分隔符拆分；Windows 检测 `wt.exe`（access 判存在）并在查表时剥离 `.exe/.cmd/.bat`；`launchDetached` 改走 `spawnExecutable`；`planMacCommandScript` 修正在非 macOS 跑单测时路径被拼成反斜杠。
  - `workspace.ts`：根目录改按 `parse(path).root` 判断；Windows 排除 `%windir%`（含大小写不敏感比较）；支持 `~\` 展开。
  - 新增 `.gitattributes`（`* text=auto eol=lf` + 二进制白名单）并归一当前工作树行尾；`package-lock.json` 补 optional peer 条目（`npm ci --dry-run` 通过）。
  - 单测适配跨平台（`delimiter` / `resolve` / `join`、假 pi 在 Windows 用 `.cmd` + fail.flag、权限位断言仅 POSIX、`child-registry` 迟到子进程立即登记），并新增 `windows-spawn.test.ts`（PATH/PATHEXT 解析、批处理参数含空格/引号/`&`/`%` 原样送达）。
  - 独立评审后的补修（见下方评审记录）：`workspace.ts` 的 Windows 比较改为大小写不敏感；Windows 默认终端改为安全引用目录 + `windowsVerbatimArguments`（修复目录含 `&` 时的 cmd 注入）；`isExistingFile` 的 access 兜底仅用于 `.exe/.com`；导出 `buildBatchCommandLine` / `quoteCmdArgument` 并补跨平台单测；两个真实 `pi` 冒烟套件的 `hasPi()` 改用 `runPiVersion`（Windows 上不再静默跳过）；终端 PATH 拆分时剔除外层引号。
  - 同步 `AGENTS.md` §5 / §6.1 / §7.8 / §10 / §7.10。
- 独立评审（§16.4，2026-12-23）：按用户要求从 pi.dev 安装下载量最高的 subagent 扩展 `npm:pi-subagents`（0.91.0），用 reviewer 子代理只读评审 `develop...HEAD`（`cd7eff8`）。结论：**可合入 develop，无阻断缺陷**；提出 7 条非阻断问题（工作区比较大小写 / Windows 默认终端 cmd 注入 / 别名 access 兜底对目录 / 批处理转义缺跨平台单测 / 冒烟套件在 Windows 静默跳过 / `AGENTS.md §7.10` 未同步 / 缺评审记录）与少量 CI 仍需验证项，现已全部处理并补测试。
- 验证：
  - `npm run lint` 通过（格式门禁 + `tsc --noEmit`）；`npm test` **88 文件 / 638 例全绿**（88 文件通过，632 passed + 6 skipped；rebase 前为 636 / 630+6，新增 2 例来自 develop 的 session-groups 测试；其中 `runtime-manager.smoke` 1 例与 `pi-command-parity.smoke` 10 例真实 `pi` RPC 在 Windows 上实际运行并通过）；`npm ci --dry-run` 通过；`npm run package` 成功。
  - CI（临时分支 `ci/windows-runtime` 触发 Run 51349564699）：Validate（ubuntu `npm ci` + lint + test）通过、Package Windows 通过、Package Linux 通过；Package macOS 因 runner 容量持续 queued（未失败）；Publish GitHub Release 条件不满足按预期跳过。
  - dev（`npm start` + CDP）：欢迎页显示 `pi 1.11.0` 与历史会话；点「继续上次会话」成功加载（Pi RPC 子进程存活）；设置 › 后端「检测」显示 `pi 1.11.0 · pi`；打开内嵌终端显示 `cmd.exe` 提示符并可交互；打开会话后关闭窗口无残留子进程。
  - 打包产物（`out/Pi Cable-win32-x64/Pi Cable.exe` + CDP）：欢迎页/继续会话/设置/内嵌终端（node-pty prebuild 加载）全部正常；`systemApi.detectTerminals()` 返回 Windows Terminal；`systemApi.openTerminal()` 在目标目录打开 cmd 窗口；`windowApi.close()` 后确认应用派生的 cmd / node（pi-launcher）进程已全部退出。
  - 隔离会话目录端到端（`PI_GUI_SESSION_DIR=<temp>\\sessions`，不污染真实 Pi 会话）：`runtimeApi.ensure` 创建临时 workspace 与 `.jsonl`；`prompt` 发「只回复中文『好的』…」得到助手文本「好的」与 usage（input 1402 / output 21 / cacheRead 256）；`runBash("echo hello-from-windows")` 返回 exit 0 + 输出；`listSessions` 正确解析 Windows cwd / 预览；`listWorkspaceFiles` 列出中文文件名；测试会话与临时文件已清理。
  - 未验证项（记 `TODO.md` P0）：Windows 自定义 SSH 主机密码 / 密钥口令的 askpass（产物是 POSIX `.sh`，Windows OpenSSH 未实跑）；Windows 远程终端真实窗口（`wt`）；Linux 打包与 Linux node-pty 编译。

### M103 Windows OpenSSH 服务器支持（2026-12-22）

- 现象：添加 Windows SSH 服务器（cmd 默认 shell）时「测试连接」失败，报 `SSH 测试连接失败` 且错误是 GBK 乱码（cmd 不识别 `uname` / `printf`）；后续连接也无法探测 Windows 上的 `pi.cmd`。
- 修复：
  - 新增 `src/main/remote-platform.ts`：`isWindowsRemoteOs` / `isWindowsRemotePath`、Base64 UTF-8 路径表达式、`buildPowerShellCommand`（`-EncodedCommand` UTF-16LE、关闭 Progress、UTF-8 输出）、交互式 `-NoLogo -NoExit` 包装与 cmd 双引号引用。
  - `ssh-probe.ts`：POSIX 探测非 255 失败或 code 0 但 `os` 缺失（Windows cmd 对 `uname` 输出 unknown）时回退 PowerShell 探测，解析出 `Windows` / 架构 / `pi.cmd`；`ssh-exec` 输出解码默认 UTF-8，出现替换符时回退 GBK，修复 cmd 错误乱码。
  - `index.ts` 连接测试：POSIX 测试非 255 失败时用 PowerShell 复测并返回 `info: "Windows"`；真实 Windows 主机无需手填密钥即可通过测试。
  - 远程功能 Windows 分支：`remote-sessions.ts` PowerShell 列会话（同形 TSV，session_info / 首条 user 预览）；`remote-workspace.ts` 校验 `C:\`/UNC/`~\`/`$HOME\`、`.pi` 段与链接拦截、PowerShell 解析/创建目录；`remote-files.ts` PowerShell BFS 列文件（跳过依赖目录 / ReparsePoint）、批量 `@` 读取（边界 / 大小 / 符号链接守卫）与导出复制（原始字节）；`git-branch.ts` PowerShell 读取分支/游离 HEAD；`terminal.ts` 远程终端用交互 PowerShell；`pi-transport.ts` Windows 用 `cd /d` + `pi.cmd` 双引号参数启动 RPC。
  - 渲染层 `session-groups.ts` / `utils.ts` 的 workspace 末段、`~` 缩写与同名消歧兼容 `/` 与 `\`。
  - 单测：新增 `remote-platform.test.ts`、`ssh-probe-fallback.test.ts`，扩展 `remote-workspace` / `remote-sessions` / `remote-files` / `terminal` / `session-groups` 用例。
- 验证：
  - `npm run lint` 通过；`npm test` **87 文件 / 627 例全绿**；`npm run package` 成功。
  - 真实 Windows 10 OpenSSH 主机（`192.168.0.224`，用户名 `chenk`，私钥 `~/.ssh/id_ed25519`，`pi.cmd` 位于 `C:\Users\chenk\.pi\agent\bin\pi.cmd`；仅临时验证，不写入交付代码）：
    - 连接测试返回 `{ok:true, info:"Windows"}`；
    - `runtimeApi.ensure({host, workspace:"C:\Users\chenk", createDirectory:false})` 成功启动远端 `pi --mode rpc`，`get_state` 返回模型 / Windows 会话文件 / `messageCount:0`；
    - `listWorkspaceFiles(id, true)` 返回 4000 条相对路径；
    - PowerShell 列会话脚本用临时 JSONL fixture 验证输出 6 段 TSV、解析出 cwd / session_info / 中文预览后清理；默认会话目录 fixture 经 `window.piApi.sshSessions("pc-win", true)` 返回 `ok:true / count:1 / name:"Win 会话" / cwd:"C:\\Users\\chenk" / preview:"Windows 远程预览"`；workspace 创建/已有目录/.pi 拦截（exit 6）、逐级 ReparsePoint 守卫、批量 `@` 读取（ok / missing / outside）与导出原始字节复制（115 字节 JSON 一致）均已实测；交互 PowerShell `Set-Location` 输出目录正确；临时文件已清理。
  - 未验证项：Windows 远端真实模型对话（需调用模型 / token）未实跑；沿用既有 TODO P0 人工验收项。

### M102 @ 补全刷新新文件（2026-12-22）

- 问题：当前目录新加入的文件在 `@` 面板里看不到或延迟出现。原因：`listWorkspaceFilesCached` / `listRemoteWorkspaceFiles` 有 5s TTL，且渲染层只在会话切换 / 加载时刷新文件列表；`@` 面板打开本身不触发重扫。
- 修复：
  - 本地 `file-mentions.ts`：`listWorkspaceFilesCached(root, ttlMs, force)` 支持 `force` 绕过 TTL 与在途旧扫描；`invalidateWorkspaceFiles` 清理 inflight 并递增 generation，旧扫描晚到不写回缓存覆盖新结果；`fileListInflight` 清理只在仍指向自身时执行。
  - 远程 `remote-files.ts`：`listRemoteWorkspaceFiles(host, workspace, { force })` force 走既有 `invalidateRemoteFileList(host)`（命中 hostGeneration 防旧结果写回），后续普通请求复用新缓存。
  - IPC/类型：`runtime:list-files` 接受 `force` 布尔参数（只认严格 `true`），`preload` / `shared/types.ts` 透传可选 `force`。
  - 渲染层：`usePiAgent` 增加 `filesRequestSeqRef` 与 `refreshFiles(force)`（请求序号只接受最新结果），`refreshPaletteSources` 复用；控制器暴露 `refreshFiles`；`App` 传 `onRefreshFiles={() => controller.refreshFiles(true)}`；`Composer` 在触发 kind 进入 `mention` 时调用（同一次打开不逐字符重扫，使用 ref 保持回调稳定）。
  - 同步 `AGENTS.md` §7.1 / §7.9 性能表。
- 验证：
  - `npm run lint` 通过；`npm test`：file-mentions 11 例（新增 force 用例）、remote-files-cache 6 例（新增 force 用例）等全绿；`npm run package` 成功。
  - 打包产物 + 假 pi + CDP：打开会话后在工作目录新增文件，随即在输入框输入 `@`，候选面板立即列出该新文件（不等待 5s），控制台零异常。
  - 未验证项：无新增人工验收项。

### M101 取消实验限制、拆分功能分支并合入 develop（2026-12-22）

- 决策：用户明确要求将内嵌终端合入 `develop`，并显式取消此前「实验分支 `feat/embedded-terminal` 不得合入 develop / master」的限制；同时要求拆分功能分支风险并修正 M99/M100 记录。
- 文档更新：
  - `AGENTS.md`：§2.2/§3 移除内嵌终端「实验分支」标签；§7.15 标题与定位改为正式功能并记录 M101 取消限制；§11 移除「实验分支」；保留真实远程主机 / Windows / Linux 打包 / dmg 安装 / 手感无障碍等 TODO P0 人工验收项。
  - `README.md`：内嵌终端特性与依赖说明去掉实验分支 / 未合入描述；`TODO.md` 标题改为「内嵌终端（M89，已合入 develop）」；相关源码注释同步。
  - 记录修正：`PROGRESS.md` M99 去掉「活动运行时关闭清空」并注明 M100 已移除；M99 评审行同口径；M100 删除「Composer 重复 focus 冗余（若有）」不实表述，改为实际只同步注释/AGENTS。
- 拆分与合并（从 `develop` 最新提交逐个切出特性分支，保留原提交内容；每个分支 push 后切回 develop `--no-ff` 合并、push 并删除本地/远端分支）：
  1. `feat/terminal-panel`：`53a7f77` + `d5482df` + `80ac836`（内嵌终端面板与入口 / 发送提示）→ tests 577，merge `c2d998e`；
  2. `feat/composer-queue`：`769f447`（Alt+Up 召回排队消息）→ tests 578，merge `1b01275`；
  3. `feat/user-message-nav`：`c69c262` + `fde17a5` + `6bf2e4f` + `9f7122a`（用户消息快速导航）→ tests 586，merge `0401969`；
  4. `fix/back-to-bottom-layer`：`5f03a85`（回到底部层级）→ tests 586，merge `fb089da`；
  5. `fix/topbar-hover`：`229c332`（顶栏 hover 统一）→ tests 586，merge `4b979a8`；
  6. `fix/session-history`：`63b4966`（压缩后重开保留完整历史）→ tests 598，merge `3fac692`；
  7. `fix/branch-audit`：`f5fe349`（分支审计修复）→ tests 606，merge `ecb29c4`。
  每个分支合入前均通过 `npm run lint`、`npm test`、`npm run package`；`develop` 合并后工作树等价于原分支内容（另有本 M101 文档/记录提交）。
- 验证：最终 `npm run lint` 通过；`npm test` **85 文件 / 606 例全绿**；`npm run package` 成功；`npm start` dev 冒烟无渲染层异常。`develop` 与 `origin/develop` 同步；原 `feat/embedded-terminal` 分支已删除，合入的是拆分后的 7 个分支（均已合并后删除）。
- 未验证项：TODO P0 内嵌终端人工验收项（真实远程主机、Windows/Linux、dmg 安装、手感/无障碍）与其它既有 P0 项仍在；不因合入 develop 而宣称已验证。

### M100 分支未合并代码审计与逐项修复（2026-12-22）

- 范围：`feat/embedded-terminal` 相对 `develop` 的全部未合并代码（约 4200 行：内嵌终端后端/渲染层、Composer/发送提示/Alt+Up、历史重建、用户消息导航、顶栏 hover、文档/测试）。
- 独立审计（§16.4，subagent 只读，分终端后端 / 终端 UI+Composer+顶栏 / 历史+导航+文档三域）：发现真实缺陷 21 项（另有 2 项误报经代码与 CDP 验证不修：创建响应前 exit 已把 activeId 置 null 不会聚焦；自定义 Tooltip 包 DropdownMenu 根节点仍由外层 span 捕获悬停）。
- 逐项修复并**每项用 subagent 复审**（含多轮往返直到通过）：
  1. **PID 复用**：`forceKillProcessTreeByPid` 在进程组消失后仍补裸 pid SIGKILL → 组不存在时直接返回（复审通过，3 组 child-registry 测试通过）。
  2. **PTY ack 卡死**：高水位暂停 5s 无 ack 自动恢复（定时器 unref / 退出清理 / 正常 ack 保留；1 条单测）。
  3. **合帧定时器覆盖**：resume/ack 时已有 `flushTimer` 不覆盖，避免重复 flush / 泄漏（fake timers 断言定时器数 2→1；1 条单测）。
  4. **超长粘贴静默丢弃**：渲染层新增 `splitTerminalInput` 按 64K 码元分片（不劈开 emoji 代理对 / CRLF），主进程仍校验 1MiB 并写 stderr 诊断（3 条单测）。
  5. **terminate 定时器泄漏**：600ms / 1.5s 定时器均 unref + finally 清理（fake timers 断言快速 dispose 后 0 timer；1 条单测）。
  6. **stat 错误误报**：区分目录不存在、非文件夹与权限/IO 错误，新增 `terminal.dirAccessFailed` / `terminal.dirNotDirectory` 中英 key（非目录单测）。
  7. **写入上限口径**：`MAX_TERMINAL_WRITE_CHARS` → `MAX_TERMINAL_WRITE_BYTES = 1MiB`，按 UTF-8 字节校验（恰好 1MiB ASCII 通过、中文超限整条拒绝；同步 AGENTS §7.15/§10 与注释）。
  8. **图片缓存被提前清空**：移除 `releaseCoalescer` 中活动运行时关闭即 `imageStore.clear()`（避免仍显示的 refs 立刻变「图片已省略」），保留 LRU 上限与懒拼 data URL。
  9. **App IPC 未处理 rejection**：`openTerminal` / `openFolder` 加 try/catch 走 `readableIpcError` 错误横幅。
  10. **终端过渡期被卸载**：App 以最近一次有效 `{host, workspace}` 保持挂载，短暂 workspace 空档不杀 PTY；真正新目标才按 key 重挂。
  11. **队列恢复未处理 rejection**：Composer 两处 `restoreQueuedMessages()` 统一 `.catch(() => undefined)`。
  12. **停止后焦点丢失**：停止按钮 / Esc 恢复队列后仅在焦点空闲（body / 输入框自身 / 停止按钮）时聚焦 textarea，不抢用户已移到其它控件；停止按钮加 `data-composer-stop`（复审 2 轮通过）。
  13. **创建期间 resize 丢失**：完成时记录 `createdCols/createdRows`，fit 变化依赖 onResize，仅 fit 无变化但尺寸已过期时补一次显式 resize，避免漏发/重复 IPC（复审 2 轮通过）。
  14. **usePiAgent.stop 竞态**：等待 abort（1.5s 上限）后再 `markStopped`；`runSeqRef` 在入口 / 清队列后 / abort 后守卫，`runtimeIdRef` 防跨运行时；被新轮/新运行时超越时返回 `emptyQueue` 不恢复旧文本（复审 5 轮通过）。
  15. **纯空白草稿被吞**：`restoreQueuedToDraft` 无排队消息时原样返回草稿（含纯空白），补 2 条断言。
  16. **历史降级判定过宽**：`isUnsupportedEntriesError` 只认 `get_entries` 且（`^Unknown command\b` 或响应缺 `error`），`settleResponse` 附 `rejectedCommand` / `rejectedErrorText`；其它 unsupported/普通错误上抛（新增 3 组用例）。
  17. **session-history 静默异常**：非对象 entry、非法/重复 id、leafId 缺失/类型异常/null 但非空、parentId 缺失/类型异常/循环全部写 stderr 诊断并回退追加顺序全部 entry；补覆盖（复审 6 轮通过）。
  18. **导航边界越界/NaN**：`steppingUserOrdinal` 对未越界/越界/NaN 对称处理（上一条钳到末条、下一条 null），补 6 条断言。
  19. **导航跳转定时器跨会话**：保留既有卸载/切会话清理，并在 320ms 回调加 `sessionKeyRef` 守卫（复审确认清理与守卫均生效）。
  20. **导航禁用按钮 Tooltip**：边界按钮去掉 `pointer-events-none`，改 `cursor-not-allowed` + 抑制 hover 色，保留 `aria-disabled` / 点击守卫，悬停 Tooltip 仍显示。
- 附带修复：同步 `get_messages` 相关旧注释与 AGENTS §7.1/§7.9/§7.15；审计中核对 Composer 无重复 focus 问题（此前为重叠读取误判），未做无关改动。
- 验证：
  - `npm run lint` 通过；`npm test` **85 文件 / 606 例全绿**（新增 terminal-input 3 例、embedded-terminal 4 例、pi-service.history +3 例、queue/session-history/user-message-nav 扩展断言）；`npm run package` 成功；`npm start` dev 启动冒烟无渲染层异常。
  - 打包产物 + 假 pi + CDP 冒烟：105 条会话导航计数按钮 Tooltip 显示「跳转到用户消息（当前 105/105）」；点击页脚「终端」按钮创建成功，面板显示 `zsh` / `/private/tmp/pi-usernav-ws` / 提示符与 `.xterm`，点击关闭后面板消失；控制台零异常。
  - 真实 Pi 压缩历史冒烟（M99 用例）随全量测试通过；30MB raw 合成基准保持记录。
- 未验证项：无新增人工验收项；远程/Windows 真机内嵌终端仍见 TODO P0。

### M99 会话重开保留压缩前完整历史（2026-12-22）

- 现象 / 需求：会话有过压缩后重新打开（或切走再切回），历史消息只能看到压缩点之后（摘要 + 保留段）；压缩前原文丢失。根因：主进程 `getMessages()` 走 `get_messages`，Pi 文档明确它返回模型当前上下文（压缩前条目已被摘要替换）；完整原始历史在 `get_entries`。
- 实现：
  - 新增 `src/main/session-history.ts`（纯函数）：`activeBranchEntries(entries, leafId)` 按 `leafId → parentId` 回溯活动分支（`leafId: null` 为空；缺失 / 找不到回退最后一条，符合 Pi `buildSessionPath`；无 id 旧数据线性回退；visited 防循环）；`buildDisplayMessagesFromEntries` 顺序映射活动分支：`message` 保留非 `system` 的 `user/assistant/toolResult/bashExecution`（缺 content 补 `[]`），`compaction` 在原位转 `compactionSummary`（summary / tokensBefore / timestamp 毫秒），未知 / `custom` / `branch_summary` / `system` 跳过（界面本来不渲染）；多次压缩各留摘要卡，压缩前原文全保留。
  - `PiService.getMessages()` 改以 `get_entries` 为主路径 → `buildDisplayMessagesFromEntries` → `truncateForDisplay`（仍只裁展示载荷）；仅在响应缺少 `entries` 或 Pi 明确拒绝不支持 `get_entries` 时退回 `get_messages` 并写 stderr 诊断。request 超时改用 `RequestTimeoutError`，`success:false` 响应标记 `rejectedCommand`；超时 / `TransportGoneError` / 普通协议拒绝原样上抛，不再二次等待 120s 或吞错误。
  - 所有快照入口（启动、切换会话、分叉 / 克隆后重载、切回后台运行时）自动复用新的 `getMessages()`，无需改 IPC；实时压缩仍由 `compaction_end` 归并器插入摘要卡，与重建结果同构。
  - 评审顺带修复：`image-store.ts` 只存 base64 + mimeType，`get()` 时才拼 data URL；单张 >24MB 不缓存（M99 曾加入的 `releaseCoalescer` 清空调用已在 M100 审计中移除，避免清掉仍显示图片的 refs，常规仅靠 LRU 淘汰）。同步 `AGENTS.md` §5/§6.3/§7.1/§7.9（含性能表）/§7.12/§8、`README.md`、`docs/pi-embedded-changes.md` 与相关注释。
- 独立评审（§16.4，subagent 只读）：4 条 —— ①中：`get_entries` 全量原历史带来传输 / 解析 / 内存线性增长（尤其压缩过的远程大会话）；已在 §7.9 性能表记录代价与无体积上限，并做合成 30MB raw 基准；②低-中：`imageStore.put` 立即拼 data URL 且 `clear()` 无调用方；已改懒拼 / 超大不缓存并补单测（当时接入的活动运行时清空已在 M100 复审移除）；③低：`catch {}` 过宽把超时 / 传输失败降级并二次等待；已按错误类型收窄并补普通拒绝 / 传输消失单测 + stderr 诊断；④低：AGENTS §7.1 与 `docs/pi-embedded-changes.md` 仍写 `get_messages`；已改。无未修项；残余代价（raw `get_entries` 全量、无体积上限）明确记入 §7.9 性能表。
- 验证：
  - `npm run lint` 通过；`npm test` **84 文件 / 598 例全绿**（新增 `session-history.test.ts` 5 例、`pi-service.history.test.ts` 5 例、`image-store.test.ts` 1 例、真实 Pi 冒烟 1 例）；`npm run package` 成功；`npm start` dev 启动冒烟无渲染层异常。
  - 真实 Pi 子进程冒烟（新增）：手写 v3 会话（u1 → a1 → compaction c1 `firstKeptEntryId=c1` / tokensBefore 4321 → u2 → a2）并 `switch_session`；`getMessages()` 角色序 `[user, assistant, compactionSummary, user, assistant]`，摘要正文 / tokensBefore 4321 正确；`get_entries` 原始帧成功且含 compaction 原文与 `leafId`。
  - 打包产物 + 假 pi（`get_messages` 故意只回 `[summary, u2, a2]`，`get_entries` 回完整原始路径）+ CDP：重开种子会话后 DOM 行依次显示「压缩前提问 / 压缩前回答 / 上下文已压缩（压缩前 4.3k tokens + 【早前对话摘要】）/ 压缩后提问 / 压缩后回答」，用户气泡 2 个，控制台零异常；命令日志含 `get_entries`、无 `get_messages`（证明未走兜底）。
  - 合成 30MB raw 历史基准（vite-node，本机）：JSON parse 45ms、活动分支重建 <1ms、展示裁剪 <1ms、IPC 载荷 1.9MB、messages 32、rss 273MB / heapUsed 111MB；远程 / 80MB 级会话成本已在 §7.9 性能表注明。
  - 未验证项：无新增人工验收项；远程超大会话重开耗时 / 内存未实测（已作为已知代价写入 §7.9 性能表）。

### M98 顶栏按钮 hover 背景统一（2026-12-22）

- 需求：顶栏按钮的 hover 背景大小不一致，统一成和切换语言按钮一样。
- 实现：
  - `MainHeader.tsx` 抽出 `headerIconButtonClass`（`no-drag group flex h-11 w-10`，40×44 命中区）与 `headerIconSurfaceClass`（`flex size-7 rounded-md`，28×28 视觉面，`group-hover:bg-accent group-hover:text-foreground`、`group-focus-visible:ring-2 group-focus-visible:ring-ring`）。
  - `IconAction`（侧栏收起 / 文件夹 / 终端 / System Prompt / 设置）、主题按钮、语言按钮全部改用同一套：外层 40×44 可点，hover 背景 / 键盘焦点环都落在居中 28×28 视觉面上；禁用态 `opacity-40` 仍在外层。
  - 设置页「返回」文字按钮改 `h-7`（28px 高）；Windows / Linux 窗口控制按钮保持 44×44 整格 hover。
  - `AGENTS.md` §7.5 补「顶栏按钮 hover 背景统一」约定。
- 独立评审（§16.4，subagent 只读）：无问题（核对命中区/视觉面、焦点环、禁用态、Radix 菜单触发、no-drag/双击、880px 布局、窗口控制、文档一致性与 §0 红线）；无未修项。
- 验证：
  - `npm run lint` 通过；`npm test` **81 文件 / 586 例全绿**；`npm run package` 成功；`npm start` dev 启动冒烟无渲染层异常。
  - 打包产物 + 假 pi + CDP：逐个 hover 顶栏 7 个按钮（折叠侧栏 / 文件夹 / 终端 / System Prompt / 设置 / 主题 / 界面语言），外层均为 40×44，唯一着色元素均为居中 `SPAN`，实测均 **28×28**、圆角约 7.6px、背景均为 `rgb(234,233,230)`（`--accent`）；Tab 聚焦时焦点环 2px 出现在该 28×28 视觉面（按钮本身无阴影）；设置页返回按钮 61×28；控制台零异常。
  - 未验证项：无。

### M97 修复吸顶过程标题遮挡「回到底部」按钮（2026-12-22）

- 现象：展开过程折叠组后标题条 `sticky top-0 z-20` 吸顶；对话区被压矮（扩展抽屉 / 内嵌终端等）时，「回到底部」按钮（`absolute bottom-4`，原本无 `z-index`）与标题条重叠的部分被标题条盖住/抢走点击。
- 修法：`ChatView.tsx`「回到底部」按钮增加 `z-30`（高于吸顶标题 `z-20`，低于 Dialog/Dropdown `z-50` 与 Tooltip `z-[60]`）；`AGENTS.md` §7.1 补一条层级约定。
- 独立评审（§16.4，subagent 只读）：1 条（低 / 流程）——缺少本次 PROGRESS 记录（本条与审查记录已补）；复审确认按钮与吸顶标题之间无其他创建层叠上下文的祖先、`z-30` 生效，不遮挡导航 / 通知，未触碰 §0 红线，无未修项。
- 验证：
  - `npm run lint` 通过；`npm test` **81 文件 / 586 例全绿**；`npm run package` 成功；`npm start` dev 启动冒烟无渲染层异常。
  - 打包产物 + 假 pi（4 轮、每轮 2 个工具调用的过程折叠组）+ CDP：展开视口内过程组 → 对话区压到 56px → `scrollTop=270`：标题条吸顶 `[361,44,660,30]`（`z-index=20`），「回到底部」按钮 `[663,54,94,30]`（`z-index=30`），两者重叠 20px；`elementFromPoint` 在按钮顶缘（y=56）与中心均命中「回到底部」而非标题条；点击按钮顶缘后 `scrollTop=827`（底部）且按钮隐藏；控制台零异常。
  - 未验证项：无。

### M96 胶囊收窄：数字上下排列 + 分隔线（2026-12-22）

- 需求：胶囊宽度仍然偏宽；数字改为上下排列（上面当前第几个、下面总数），中间用分割线隔开。
- 实现：
  - `UserMessageNav.tsx`（`CapsuleNav`）：胶囊 `min-w-11` → `min-w-8`（约 32px），内边距 `p-1` → `px-0.5 py-1`；计数按钮（`w-full`、约 26×25）改为纵向：上 `<span>{current + 1}</span>`、中 1px 细分隔线（`aria-hidden`、`w-3 bg-border`）、下 `<span>{total}</span>`（`text-2xs leading-none tabular-nums`）；完整 `aria-label` 与 Tooltip 仍为「跳转到用户消息（当前 x/y）」；胶囊高度约 87px。
  - `user-message-nav.ts`：`userNavCapsuleReservePx(total)` 改为按总数位数（不再按「当前/总数」两颗数 + 斜杠）计算：`max(32, 6 + 7×位数) + 20`（右侧偏移 8 + 间距 12）→ ≤999 条最小 52px、1000–9999 54px、100000 68px；同步相关注释。
  - `ChatView.tsx` 注释同步动态预留（最小 52px）。
  - 文档：同步 AGENTS.md §7.1（上下排列 / 分隔线 / `min-w-8` / 预留数值 / 高度与方法名）与 README。
- 独立评审（§16.4，subagent 只读）：3 条（均为低/流程）—— ①中：PROGRESS 缺 M96 记录（本条补齐）；②低：AGENTS 把旧实现写成 `w-11` 且把预留值 34px 当成实际宽度（已改为 `min-w-11`，注明 34px 为预留、实际约 32–33px）；③低：若干注释仍写「`当前/总数` 胶囊 / 当前-总数目录」（已全部改为上下排列描述）。评审确认代码、预留公式、单测、`aria-label`/`aria-hidden`、Tailwind 刻度与 §0 / §10 边界无缺陷。
- 验证：
  - `npm run lint` 通过；`npm test` **81 文件 / 586 例全绿**（动态预留单测更新）；`npm run package` 成功；`npm start` dev 启动冒烟无渲染层异常。
  - 打包产物 + 假 pi + CDP（控制台零异常）：
    - 105 条（1180×820）：`variant=capsule`、胶囊 **32×87**、计数按钮 26×25，上「105」/ 中 12×1 细分隔线（`bg-border`）/ 下「105」；正文右侧预留 52px；窄至 880×600 后导航 `x830–862`、气泡右缘 818（间隙 12px），`scrollWidth=880`，无重叠。
    - 8 条压到 150px：胶囊 32×87，数字上下为 8 / 8；目录打开 8 项；恢复高度回 ticks 后菜单卸载，再压回胶囊菜单条目为 0（不自动弹出）。
  - 未验证项：无新增人工验收项。

### M95 用户导航：按对话区高度动态阈值 + 纵向窄胶囊（2026-12-22）

- 需求：固定 7 条就切胶囊太少，阈值应根据消息窗口（对话区）高度取值；胶囊保持纵向但宽度要更窄（不要横向扁平）。
- 实现：
  - `lib/user-message-nav.ts`：
    - 移除固定 `USER_NAV_TICK_MAX = 6`；新增 `USER_NAV_TICK_SIZE=24` / `GAP=2` / `PADDING_Y=8` / `EDGE_MARGIN=16` 与 `userNavTickCapacity(viewportHeight)`（容量 `floor((height − 24 + 2) / 26)`；600px 高约 22 条，880×600 默认约 14 条）；
    - `userNavVariant(count, viewportHeight)`：`<2` hidden；高度 `null`（尚未测量）先按 ticks，测量后立即按实际高度；容量不足（含测量高度就是 0）才 capsule；
    - `userNavCapsuleReservePx(total)`：按总条数位数计算正文右侧预留（`max(44, 10 + 7×计数最大字符数) + 20`：最小 64px；100–999 条 79px；1000–9999 条 93px；更多位数继续增长）。
  - `ChatView.tsx`：测量滚动区 `clientHeight`（`number | null`，初始 null；`useLayoutEffect` + `ResizeObserver`，首帧绘制前完成）作为 `chatViewportHeight`；`navVariant` 驱动内容右侧预留：指示块 / 0–1 条 `pr-12`，胶囊用动态 `paddingRight`；把 `viewportHeight` 传给导航。
  - `UserMessageNav.tsx`：胶囊保持纵向三段（`ChevronUp` 上一条 + `当前/总数` 计数按钮 + `ChevronDown` 下一条），宽度改为 `min-w-11`（约 44px，比早先 `w-14` 的 56px 窄一档），3 字符计数收在 44px 内，4 位以上计数自然增宽（105/105 约 57px）；高度约 86px；计数按钮 `h-6 w-full`，24×24 命中区；移除胶囊内轨 `justify-center`，极矮对话区滚动时顶部按钮不会被裁到不可达一侧；胶囊抽成 `CapsuleNav` 子组件，`menuOpen` 随形态切换卸载重置。
  - 文档：同步 AGENTS.md §7.1（动态容量公式、纵向窄胶囊、动态预留、恢复并保留激活跟踪 / 跳转落点 / 性能三条）与 README。
- 独立评审（§16.4，subagent 只读，两轮）：
  - 第 1 轮（动态阈值 + 中间横向胶囊版）5 条：①中：形态切换后 `menuOpen` 残留导致胶囊回来时目录自动弹出（抽 `CapsuleNav` 子组件随卸载重置）；②中：§7.1 重写误删激活跟踪 / 跳转落点 / 性能三条（已恢复）；③低：1000+ 条计数时预留可能压气泡（改动态 `userNavCapsuleReservePx` + 单测）；④低：文档计数宽度不实（已修正）；⑤低：缺本次进度（本条）。全部修复。
  - 第 2 轮（最终纵向窄胶囊版）3 条：①中：胶囊内轨 `flex-col + justify-center + overflow-y-auto` 会把溢出的顶部按钮裁到滚动起点上方不可达（已移除内轨 `justify-center`，CDP 50px 高实测顶部按钮可见、滚到底下一条可见）；②中低：PROGRESS M95 仍记录旧横向胶囊数据（已按最终实现与验证重写）；③低：`viewportHeight=0` 同时表示未测量与真实高度 0，隐藏 / 压扁时会挂载全部指示块（已改为 `number | null`：null 未测量先 ticks，测量值 0 按容量 0 直接 capsule；单测覆盖）。全部修复，无未修项。
- 验证：
  - `npm run lint` 通过；`npm test` **81 文件 / 586 例全绿**（容量、形态、动态预留单测）；`npm run package` 成功；`npm start` dev 启动冒烟无渲染层异常。
  - 打包产物 + 假 pi + CDP（全部用例控制台零异常）：
    - 8 条提问（默认对话区高 609px，容量 22）：显示 **ticks 8 个**（不再 7 条就进胶囊）；把对话区压到 150px（容量 4）实时切为纵向 **capsule**（宽 44px、计数按钮 34×24）；压到 50px 时轨道 `clientHeight=48 / scrollHeight=84`，`scrollTop=0` 时顶部按钮完整可见、滚到底时下一条完整可见；恢复高度实时切回 ticks。
    - 菜单状态：胶囊（150px）打开目录 8 项 → 恢复 ticks（菜单卸载）→ 再压回胶囊：菜单条目数保持 0，不会自动弹出。
    - 105 条：纵向胶囊 57.1×86，正文动态预留计算 `79px`；880×600 下导航 `x805–862`、气泡右缘 791（间隙 14px），无重叠；`document.scrollWidth=880`。
  - 未验证项：无新增人工验收项。

### M94 用户消息导航：少量纵向指示块 / 大量胶囊（2026-12-22）

- 需求：用户消息量不大时不要胶囊，改为纵向指示块；只有消息量多时才使用胶囊。
- 实现：
  - `lib/user-message-nav.ts` 新增 `USER_NAV_TICK_MAX = 6`、`UserNavVariant`、`userNavVariant(count)`：`<2` hidden、`2–6` ticks、`≥7` capsule；`user-message-nav.test.ts` 新增边界单测（7 例）。
  - `UserMessageNav.tsx`：
    - ticks：无卡片 / 边框 / 阴影 / 胶囊底色，纵向排列 24×24 命中区透明按钮，内部 4px 宽圆角竖块（当前项高 16px、`foreground/70`，其余高 6px、`muted-foreground/35`，hover 加深）；当前项 `aria-current="true"`；每项 Tooltip（`side="top" align="end" wrap`）与 `aria-label` 含「第 N 条 + 预览」（空文本兜底）；点击该项直接跳转；2–6 项含上下 4px 内边距总高 58–162px。
    - capsule：保留原上一条 / `当前/总数` 菜单 / 下一条与目录；容器改为与 ticks 共用的 `inset-y-0 + flex items-center` 外层，且均加 `max-h-full overflow-y-auto` + 隐藏滚动条，扩展抽屉 / 内嵌终端压矮对话区时仍可滚动访问首尾按钮。
    - 两种形态共用 `data-user-message-nav` 与 `data-user-message-nav-variant="ticks" | "capsule"`；i18n 新增 `chat.userNavTick`（中英）。
  - 同步 `AGENTS.md` §7.1（两档形态、高度与矮对话区约束）与 `README.md` 功能条目。
- 独立评审（§16.4，subagent 只读）：2 条 —— ①中：纵向指示块总高 154px，对话区被扩展抽屉 / 内嵌终端压到 96px 以下时会被 `overflow-hidden` 裁掉首尾按钮（已改为 `inset-y-0` 撑满 + 内轨 `max-h-full overflow-y-auto` 隐藏滚动条，80px 高实测可滚动并点击末项）；②低：AGENTS 高度记录与实现不符（已按实际内边距修正为 58–162px）。全部修复，无未修项。
- 验证：
  - `npm run lint` 通过；`npm test` **81 文件 / 585 例全绿**；`npm run package` 成功。
  - 打包产物 + 假 pi + CDP：
    - 5 条提问（ticks）：`variant=ticks`、无胶囊按钮、5 个 24×24 按钮、块尺寸 4×6（当前 4×16）、初始 `aria-current=4`；悬停第 1 项 Tooltip 显示「跳转到第 1 条用户消息：…」；点击第 1 项 `scrollTop=0` 激活 0；点击第 3 项 `scrollTop=612` 激活 2；手动滚到 250 激活回到 0；控制台零异常。
    - 8 条提问（capsule）：`variant=capsule`、`8/8`、菜单 8 项且当前项 `aria-current=true`，点第 1 项后 `1/8`、`scrollTop=0`；控制台零异常。
    - 80px 矮对话区（ticks，5 项）：导航外框与对话区同为 80px，轨道 `clientHeight=80 / scrollHeight=136`，滚到底后末项完整可见并可点击（激活 4）；50px 矮对话区（capsule）：导航在容器内、轨道可滚动（`48/93`），控制台零异常。
  - 未验证项：无新增人工验收项。

### M93 用户消息快速导航（2026-12-22）

- 需求：参考 ChatGPT / DeepSeek harness，提供快速跳转到用户输入的历史信息位置的能力。
- 实现：
  - 新增 `lib/user-message-nav.ts`（纯函数）：`buildUserMessageTargets`（从 `splitIntoSections` 收集 visible user 行；预览折叠空白、逐 code point 截断到 120；entry 对象 WeakMap 缓存）、`activeUserOrdinalAtScroll`（按虚拟列表 `measurementsCache` 中最后一条 `start <= scrollTop` 的 user 行确定激活项）、`steppingUserOrdinal`（上一/下一条边界）；`user-message-nav.test.ts` 6 例；
  - 新增 `components/UserMessageNav.tsx`（`React.memo`）：对话区右侧居中悬浮胶囊（`data-user-message-nav`，固定宽 `w-14`，`text-2xs` 等宽计数），上一条 / `当前/总数` / 下一条；上下按钮带 Tooltip + `aria-disabled` 保留焦点边界；计数按钮 aria-label / Tooltip 含当前与总数，打开 DropdownMenu 目录（`aria-current` + Check 当前项，序号 + 2 行预览，空文本显示「（无文本消息）」，仅打开时渲染条目），点击立即跳转；
  - `ChatView`：≥2 条 user 消息时显示；右侧偏移取「经典滚动条宽度 + 8px」，非空对话内容固定 `pr-20` 预留空间（880×600 气泡右缘 790 < 胶囊左缘 806，无重叠）；跳转用 `virtualizer.scrollToIndex(..., behavior:"auto")`，320ms 落点结算（distance ≤ 4 才恢复贴底跟随并激活最新，否则按实际滚动位置推导激活项），保护期跳过中间 scroll 改写，wheel / touch / pointer / key 交互取消保护；`回到底部` 同步激活最新；切会话清理保护并按会话/新消息校正激活项；`handleScroll` 只用 `measurementsCache` + scrollTop 计算，无 DOM 查询；
  - i18n 新增 `chat.userNavMenu`（含 current/total）、`userNavTitle`、`prevUser`、`nextUser`、`userNavEmpty`；同步 AGENTS.md §5/§7.1 与 README。
- 独立评审（§16.4，subagent 只读）：10 条 —— ①高：跳转被 clamp / 短会话时跟随与激活项不一致（改为统一跳转保护 + 320ms 按实际滚动位置结算，`回到底部` 同步激活最新）；②高：视口无 user 行时激活项停在旧值（改为 `activeUserOrdinalAtScroll` 取最后一条位于滚动位置上方的提问）；③高：文档/进度缺失（本条 + AGENTS/README）；④中：保护窗口与 settle 竞态（统一 ref 由 settle / 用户交互清除，不再时间戳自清）；⑤中：滚动时逐帧查询 DOM / 强制布局（改用 `measurementsCache`，无 DOM 查询）；⑥中：880px 遮挡 / 滚动条 / 位数变化（固定宽胶囊 + 固定 `pr-20` + 动态滚动条偏移，实测无重叠）；⑦中：流式更新重复重建目标/菜单（WeakMap 预览缓存 + 逐 code point 截断 + 目标列表引用稳定 + memo + 菜单懒挂载）；⑧中：无障碍（aria-label 含计数、`aria-current`、`aria-disabled` 保留焦点、Tooltip）；⑨低：`text-[10px]` 改 `text-2xs`；⑩低：`steppingUserOrdinal` 未接线 / 测试不足（已接入上下按钮并补边界及长文本/缓存/非 user 行/上方空视口测试）。全部处理，无未修项。
- 验证：
  - `npm run lint` 通过；`npm test` **81 文件 / 584 例全绿**；`npm run package` 成功；`npm start` dev 启动无渲染层异常。
  - 打包产物（隔离 user-data-dir + 假 pi 返回 5 轮 user/assistant 历史，CDP）：初始 `5/5`（贴底）、胶囊 aria-label「跳转到用户消息（当前 5/5）」；点上一条 → `4/5`、`scrollTop 953→918`、出现「回到底部」；点下一条 → `5/5`、回底并隐藏「回到底部」；打开目录（5 项，当前项 `aria-current=true`）点第 1 项 → `1/5`、`scrollTop=0`、`prev aria-disabled=true` 且点击无效；手动滚到 350 → `2/5`、滚到 750 → `3/5`（长回答中段仍对应当前轮提问）；点「回到底部」→ `5/5`、隐藏回底按钮；控制台零异常。
  - 880×600 深色实测：`document.scrollWidth=880`，内容右缘 870、导航胶囊 `x 806–862`、用户气泡最右 790（无重叠，无滚动条遮挡）。
  - 未验证项：无新增人工验收项。

## 3. 已知问题

### M62 界面重构（进行中）

| 项 | 现状 | 待办 |
|---|---|---|
| 设置页分类导航 | **已并入左栏**（`SettingsNav`，与侧栏同宽、品牌行原地不动；分类状态提升到 `App`）。本条保留作历史记录 | 无 |
| 机器分区（本机 / 远程） | 形态与折叠已实现（`MachineSection`）；SSH 传输层与远程主机列表已在 M63/M66/M68 交付（单机时分区行仍按规则不渲染） | 无 |
| 动效 | 已实做：hover / 聚焦颜色过渡、新会话占位、侧栏 hover 显示 `+`、侧栏折叠宽度过渡（200ms）、工作区展开/收起高度过渡（150ms）、机器分区高度过渡、空态 → 底部停靠的 220ms 过渡（M69） | 无 |
| 状态卡高度 | 首版五行 + 分隔线 + 独立主题行共 ~130px，在 820px 高窗口里又高又空（截图对照后发现）；已改成两行紧凑（~62px）并同步 §7.9 | 已修（待双通道复验） |
| 双通道自测 | `typecheck` / `test` / `package` 三绿，dev 实机截图逐页核对过；打包产物已能启动（M64 用 dmg 里的 app 实测 12s 存活，早先的「AMFI 拦截」未复现），但仍缺一次真实会话的双通道对照 | 见 `TODO.md` P0 |
| SSH 会话列表 | 已定方案 A：探测 OS → 按 `stat` 方言一条 ssh 回传 TSV。`thinkpad` 实测 99 条会话可列出 | 通过（`npm test` 含 shell 实跑用例；真机 `ssh thinkpad` 冒烟） |
| 远端 pi 不在 PATH | 非交互 ssh 下 `command -v pi` 为空；nvm 装的 `pi` 因缺 node 无法执行（`env: 'node': No such file`） | 已修复：探测优先 `~/.pi/agent/bin/pi`，启动用绝对路径；`thinkpad` 实测正常回帧 |
| 缺陷：`ser` 上 code=127（`env: 'node'`） | 仅回传 pi 路径不够：`ser` 的 `~/.pi/agent/bin/pi` 启动器也要靠 PATH 找 node，而 node 只在 nvm 目录 | 已修复：探测额外回传 PATH 前缀（nvm bin / `.local/bin` / `/usr/local/bin` / homebrew），启动命令注入 `PATH='…':"$PATH"`；`ser` 与 `thinkpad` 实测 `get_state` 均成功 |
| 远程新建工作区 | 机器分区 `+` → 手输远端路径 → `mkdir -p` + `pwd -P` → `ensure({host, workspace})`；`~/` 由远端展开，拒绝 `~/.pi` | 通过（7 例单测；`thinkpad` 实测建目录、规范化路径、清理均正常） |
| 远程主机导入与懒加载 | 服务器按钮 → 勾选对话框（存 `remote.hosts`）；侧栏只显示选中的主机，展开时才拉会话 | 通过（4 例配置校验单测；dev 启动无报错，**视觉与交互待用户确认**） |
| 远程 `@` 补全 | 本机 fs 对远端路径恒空 | 已修复：`remote-files.ts` 走 ssh `find`（prune 依赖/构建目录、4000 上限、5s 缓存）；真机 3675 条 |
| 远程 `.jsonl` 导出 | 本地 `copyFile` 远端路径必失败 | 已修复：`ssh cat` 取回后本地写盘；真机取回 217 字节验证 |
| 远程 System Prompt | 按钮被连带隐藏 | 已修复：远程保留 `{}`（`get_entries` 走 runtime，本就可用） |


### 自动化验收（SSH，2026-12-04）

执行方式：临时 Vitest 用例（跑完已删除，不入库）真连 `thinkpad`，并在打包产物上做启动检查。

| 需求 | 验证方式 | 结果 |
|---|---|---|
| 远端探测（§4.2） | `probeRemote("thinkpad")` | 通过（`Linux` / `x86_64` / `~/.pi/agent/bin/pi`） |
| 远端会话列表（§4.2、§9.1） | `listRemoteSessions` | 通过（99 条，99 条有 cwd，99 条有预览，1 条有名称） |
| `SshTransport` + RPC 往返（§4.2、§6.2） | 起 `ssh thinkpad … exec pi --mode rpc`，连发 `get_state`/`get_available_models`/`get_commands` | 通过（3 条响应；35 个模型；15 个命令；`sessionFile` 是远端 POSIX 路径） |
| 远端新建工作区（§7.10） | `prepareRemoteWorkspace("$HOME/pi-cable-accept")` → 再删 | 通过（`mkdir` + `pwd -P` 得到 `/home/monkey/pi-cable-accept`） |
| 拦截 Pi 配置目录（§0.1） | `prepareRemoteWorkspace("~/.pi/agent")` | 通过（拒绝） |
| `.jsonl` 取回完整性（§7.13） | `copyRemoteFile` 取最大会话文件（119,141,157 字节） | 通过（字节数一致、无 U+FFFD、首行 JSON 可解析） |
| 生产构建（§16.1） | `npm run package` + 直接启动产物 14s（`ELECTRON_ENABLE_LOGGING=1`） | 通过（打包成功；进程存活；无 `Uncaught`/`TypeError`/加载失败） |
| 缺陷：`$HOME/...` 被路径校验误拒 | 验收用例 4 首次失败 → 修 → 重跑 | 已修复（`prepareRemoteWorkspace` 放行 `$HOME`）；新增 1 例回归用例 |

### 性能专项评审（2026-12-07，全量代码）

| 序 | 位置 | 问题 | 量级 | 状态 |
|---|---|---|---|---|
| 1 | `session-index.ts:226` | 会话文件任一变化就**整文件重扫**，正文行也 `JSON.parse`，而只需要头 + 尾 | 64MB 文件 64ms / 目录冷扫 569ms；活动会话每轮 150–200ms 主进程 CPU | **已修**：只读首尾窗口（头窗口按预览阶梯扩展到 1MB；尾部没命中 `session_info` 且文件很大时回退全量）；`list()` 8 并发上限 |
| 2 | `remote-sessions.ts:204` | 每个会话文件串行起约 10 个进程；30s 轮询还 `force` | 72 文件 0.8s，远端线性放大 → 易触 20s 超时 | **部分修复**：主进程加 10s TTL 缓存（30s 轮询不再每次全量扫描）；每文件多进程合并成 awk 仍待做 |
| 3 | `Markdown.tsx:112` | 流式消息每帧全量重解析 Markdown | 2 万字回答 ≈ 600 次全量解析 | **已修**：流式时最多每 140ms 解析一次（尾帧必达），约 150 次 |
| 4 | `index.ts:1332` | watcher 为判断「文件集合变化」跑完整 `list()`；主进程侧无 inflight 合并 | 每轮额外 1–3 次全量扫描，与大文件并发解析两遍 | **已修**：watcher 改为纯 readdir 列目录；`list()` 加并发上限 |
| 5 | `chat-sections.ts:43` | `splitIntoSections` 每帧全量重算，`hasText` 用 `trim()` 分配字符串 | 1800 条历史每帧数百 KB 分配 | **已修**：`hasText` 改 `/\S/.test`（本提交）；增量缓存未做 |
| 6 | `App.tsx:1337` / `Sidebar.tsx:68` | Sidebar 未 memo，流式期间每帧 reconcile 整棵会话列表 | 30fps × 数十条 | **已修**：状态卡移出 Sidebar（改为左栏外层的兄弟节点），Sidebar 的比较函数忽略 `on*` 回调 —— 流式期间侧栏列表不再随 StatusCard 每帧重渲染 |
| 7 | `remote-sessions.ts:210` | 预览每会话回传 8KB，JS 侧只用 120 字符 | 200 会话每次 1.6MB，每 30s 一次 | **已修**：远端截断到 512 字符 |
| 8 | `MessageItem.tsx:210` | `MessageItem` 未 memo，未变化的行也重跑内容块构建 | 每帧 O(视口行 × 内容块) | **已修**：`memo(MessageItemInner)` |
| 9 | `remote-files.ts:301` | 每个远程 `@` 起一条 ssh，串行 | 5 个引用 = 5 次握手（秒级） | 未修（合并成一条 ssh / ControlMaster） |
| 10 | `pi-service.ts:1426` | `getSystemPrompt` 拿完整 entries 再过滤 | 64MB 会话数十 MB 峰值 | **已修**：先过滤出 `role: "system"` 的条目再重放 |

历史优化点复查：`jsonl` O(n) 分帧、33ms 合帧、解析前节流、展示载荷裁剪、图片按需取回、
虚拟列表、Markdown memo、health 30s 缓存、文件列表缓存、后台运行时不走 IPC —— 均仍在。
唯一**部分回退**：§7.9 的「会话列表扫描合并」只做在渲染层，主进程侧（watcher / LIST_SESSIONS）
没有 inflight 合并。

### 事故记录

| 日期 | 事件 | 处理 |
|---|---|---|
| 2026-12-07 | `git commit -m "…"` 的正文含反引号（`` `/` ``、`` `/trust` ``），被 shell 当命令替换执行，提交正文丢词 | 在特性分支 `--amend` 后用 `--force-with-lease` 重做 `develop` 的 merge 节点；树内容未变。随后把「重写 develop 提交信息」的四条约束写进 AGENTS §15.5（单人仓库 / 只改 message / 必须 force-with-lease / 当场核对并记录） |

### 审查记录（§16.4）

| 日期 | 范围 | 发现 | 处理 |
|---|---|---|---|
| 2026-12-31 | M112 @ 补全刷新 + M113 Markdown 自动链接（subagent `reviewer` 只读，多轮） | M112：显式刷新被布尔在途锁丢弃；M113：mdast 启发式方案误判正文/转义/URL 内星号、闭合符前句读/括号、缩进代码、`<...>` 误跳过、围栏 info 行提前关闭、文档漂移 | 全部修复：显式触发可作废旧在途（仅轮询跳过）；Markdown 改为解析前扫描 `normalizeGfmAutolinks` + 8 例单测；AGENTS/PROGRESS 同步；lint/test 93 文件 675 passed + 4 skipped（679 例）/package/dev+打包 CDP 通过；最终代码复审无缺陷 |
| 2026-12-24 | M110 流式中扩展命令路由（subagent `reviewer` 只读，2 轮复审） | ① 发送链 trim 与原文识别不一致（前导空格/尾随换行会被误执行扩展命令）；② steer/followUp 回退未记历史；③ recordHistory trim 导致 ↑ 重放丢原文空白 | 全部修复：send/steer/followUp 只以 trim 判空、发送原文；回退 prompt 传原文；sendSteer/sendFollowUp 记历史；recordHistory 存原文/按原文去重；dev+打包 CDP 复测通过；最终 No issues found |
| 2026-12-24 | M109 扩展 UI 抽屉改版（subagent `reviewer` 只读，5 轮） | 第二轮：`min-h-fit` 撑破视口 / Esc 冒泡重复取消 / 文档漂移；第三轮：兜底滚动高亮不可见 / 极矮窗口压缩裁切 / 编号选择汇总条在滚动区 / 文档矛盾；第四轮：3 处 Low 文案不一致 | 全部修复并复审通过（第 5 轮 No issues found）；lint/test 92 文件 660 passed + 4 skipped / package / dev+打包 CDP 全部通过 |
| 2026-12-23 | M108 切换 tab 性能优化 | 独立评审（subagent `reviewer` 只读）：可合入 develop；3 条 P2（缓存恢复误用旧 streaming、stats 新旧会话混淆、未落盘 new:runtimeId 无效缓存占槽） | 全部修复：streaming 取 runtimeInfo.streaming；setStats(cached.stats) 无条件；缓存写入移到 refreshStats() 之后并返回新值；sessionSnapshotKey 未落盘返回 null 不读写；lint/test 660 例/package 通过 |
| 2026-12-23 | M107 会话 tab 栏与侧栏定位联动 | 独立评审（subagent `reviewer` 只读）：可合入 develop；1 条 P1（`IPC_RUNTIME.FORK/CLONE` handler 缺失，pre-existing）+ 4 条 P2（关闭 opening tab 残留/鬼影、并发点击被丢弃、pending reveal 未按目标行匹配与远程失败清除、关闭后焦点落 body 与缺 tabpanel ARIA） | P1：恢复 fork/clone handler 并同步 sessionFile/title + 广播；P2：opening/close 守卫 + closedTabIds 检查 + dispose 返回运行时、queuedOpenRef 排队激活、reveal 按 host/workspace/sessionPath 精确匹配并在远程 ok:false 清 pending、关闭按钮 loading 禁用 + 焦点归还 + `aria-controls`/`role=tabpanel`；lint/test 655 例/package/dev+打包 CDP/880×600 通过 |
| 2026-12-23 | M106 侧边栏活动会话快捷定位 | 独立评审（subagent `reviewer` 只读）：无阻断缺陷；2 条 P2（保存并重启后活动机器误弹开、快捷面板 activate 不同步 lastWorkspace）+ 小项（无 `role="region"`、JSDoc/AGENTS 文案歧义） | 全部修复：`nextAutoExpandMachine` 纯函数 + 3 例测试；`runtime:set-active` 本机同步 `setLastWorkspace`；面板 `role="region"`；注释与 §7.7 文案校正；lint/test 647 例（641 passed + 6 skipped）/package/dev+打包 CDP 通过 |
| 2026-12-23 | M105 Windows 本地运行 | 独立评审（subagent `reviewer` 只读）：无阻断缺陷；7 条非阻断（工作区大小写比较、Windows 默认终端 cmd 注入、Store 执行别名判定、批处理转义缺跨平台单测、Windows 冒烟静默跳过、AGENTS §7.10 未同步、缺评审记录） | 全部修复并补测试：workspace 大小写不敏感 + 测试、defaultTerminalLaunch 安全引用 + verbatim + 测试、access 兜底限制 .exe/.com、导出 buildBatchCommandLine/quoteCmdArgument 跨平台测试、hasPi 改用 runPiVersion（Windows 真实 RPC 冒烟 11 例运行通过）、AGENTS §7.10 与 PROGRESS 评审记录同步；lint/test 636 例/package 通过，CI validate + Windows/Linux package 通过 |
| 2026-12-23 | M104 远程工作区串入本机列表 | 独立评审（subagent `reviewer` 只读）：无发现；核对作用域分层、多机/单机渲染、`renderGroups` 显式传参、远程分区、高亮/新会话占位、单测覆盖 | 无问题，无需修复；双通道 CDP 已验证 |
| 2026-12-22 | `feat/embedded-terminal` 未合并代码（M100，独立 subagent 三域审计 + 逐项复审） | 21 项真实缺陷：PID 复用裸杀、PTY ack 无超时/定时器覆盖/泄漏、超长粘贴丢弃、写入上限按码元、stat 错误误报、图片缓存误清（移除活动运行时 `clear`）、App IPC rejection、终端过渡卸载、Composer rejection/焦点、创建期 resize 丢/重复、stop abort 竞态（5 轮）、空白草稿、历史降级判定、session-history 静默异常（6 轮）、导航越界/定时器/禁用 Tooltip；2 项误报验证不修 | 全部真实缺陷逐项修复并经复审通过（含 2 轮/5 轮/6 轮多往复）；lint/test 85 文件 606 例/package/dev 启动/打包 CDP（导航 Tooltip、终端开闭）通过；无未修项 |
| 2026-12-22 | `feat/embedded-terminal`（M99，独立 subagent 只读评审） | 4 条：全量 `get_entries` 性能/内存代价未记录；`imageStore.put` 立即拼 data URL、`clear()` 未接线；`getMessages` catch 过宽导致超时二次等待；AGENTS §7.1 / `docs/pi-embedded-changes.md` 仍写 `get_messages` | 全部处理：§7.9 性能表补代价与 30MB 合成基准；图片缓存懒拼 data URL / >24MB 不缓存 + 单测（活动运行时清空已在 M100 审计移除）；`RequestTimeoutError` + `rejectedCommand` 精确降级 + stderr + 单测；文档同步；lint/test 598/package/真实 Pi 冒烟 / 打包 CDP（完整压缩前历史 + 摘要 + 后续消息）与 dev 启动通过 |
| 2026-12-22 | `feat/embedded-terminal`（M98，独立 subagent 只读评审） | 无问题：核对共用的 40×44 命中区 + 28×28 视觉面、焦点环、禁用态、菜单触发、no-drag/双击、880px 布局、窗口按钮与文档/§0 | 无需修复；lint/test 586/package/打包 CDP（7 个顶栏按钮 hover 背景均 28×28、Tab 焦点环在视觉面、返回按钮 28 高）与 dev 启动通过 |
| 2026-12-22 | `feat/embedded-terminal`（M97，独立 subagent 只读评审） | 1 条：缺 M97 进度与审查记录 | 已补 M97 里程碑、验收与审查记录；评审确认 `z-30` 层级正确、无其他上下文冲突、不触碰 §0；lint/test 586/package/打包 CDP（56px 矮对话区重叠 20px 时按钮命中与点击）与 dev 启动通过 |
| 2026-12-22 | `feat/embedded-terminal`（M96，独立 subagent 只读评审） | 3 条：PROGRESS 缺 M96；AGENTS 旧类名 `w-11` 错误与 34px 预留/实际宽度混淆；多处注释仍描述单行「当前/总数」 | 全部修复：补 M96 验收与审查记录；文档改 `min-w-11` 并注明 34px 为预留、实际约 32–33px；注释改为上下排列描述；lint/test 586/package/打包 CDP（105 条 32×87、分隔线、预留 52、880 无重叠；8 条菜单重置）与 dev 启动通过 |
| 2026-12-22 | `feat/embedded-terminal`（M95 第 1 轮，独立 subagent 只读评审） | 5 条：形态切换菜单状态残留自动弹出；§7.1 重写误删激活/跳转/性能条款；1000+ 条时预留压气泡；文档计数宽度不实；缺 M95 进度 | 全部修复：`CapsuleNav` 子组件卸载重置；恢复三条规范；动态 `userNavCapsuleReservePx` + 单测；修正文档；补验收与记录 |
| 2026-12-22 | `feat/embedded-terminal`（M95 第 2 轮，纵向窄胶囊最终版，独立 subagent 只读评审） | 3 条：胶囊内轨 `justify-center` 在极矮对话区裁掉顶部按钮不可达；PROGRESS 仍为旧横向胶囊数据；视口高度 0 与未测量混用导致隐藏时挂载大量指示块 | 全部修复：移除内轨 `justify-center`（50px 高实测顶部/底部按钮均可达）；重写 M95 为纵向窄胶囊（44px，动态预留 64/79/93）与最终验收；`chatViewportHeight` 改 `number \| null`（null 未测量、0 走胶囊）并补单测；lint/test 586/package/打包 CDP 与 dev 启动通过 |
| 2026-12-22 | `feat/embedded-terminal`（M94，独立 subagent 只读评审） | 2 条：矮对话区（扩展抽屉 / 内嵌终端）裁掉纵向指示块首尾项；AGENTS 高度记录与实现不符 | 全部修复：外框 `inset-y-0` 撑满 + 轨道 `max-h-full overflow-y-auto` 隐藏滚动条（80px/50px 矮对话区实测可滚动点击），高度记录修正为 58–162px；lint/test 585/package 与打包 CDP（ticks/capsule/矮对话区）通过 |
| 2026-12-22 | `feat/embedded-terminal`（M93，独立 subagent 只读评审） | 10 条：跳转 clamp / 短会话跟随与激活错位、无可见 user 行时激活项停滞、文档/进度缺失、跳转保护与 settle 竞态、滚动每帧 DOM 查询、880px 遮挡/滚动条/宽度跳变、流式重复重建目标与菜单、无障碍缺陷、任意字号、死 helper/测试不足 | 全部修复：统一跳转保护 + 320ms 实际位置结算、measurementsCache 跟踪激活、补文档/验收、取消保护交互、固定宽胶囊 + 固定内容预留 + 动态滚动条偏移、WeakMap 预览缓存 + 截断早停 + 引用稳定 + memo + 菜单懒挂载、aria-current/aria-disabled/Tooltip/含计数 aria-label、text-2xs、接入 stepping 并补测试；lint/test 584/package 与打包 CDP（跳转/菜单/手动滚动/回底/880 布局）通过 |
| 2026-12-22 | `feat/embedded-terminal`（M92，独立 subagent 只读评审） | 4 条：Esc / 停止仍丢弃排队消息未按 TUI 恢复、Windows/WSL `Alt+Q` 未支持、`clear_queue` 失败被误报为无排队、M92 验收记录不完整且换行损坏 | 修复 3 条：stop 返回 clear_queue 文本且不阻塞 abort，Composer 复用恢复逻辑；clearQueue 失败返回 null 不弹空队列提示；重写 M92 并补 dev/打包向量与失败路径记录；`Alt+Up` 与 Windows `Alt+Q` 差异在 §7.1 明确记录（Electron 无终端键位保留）；lint/test 578/package 与打包 CDP 全路径实测通过 |
| 2026-12-22 | `feat/embedded-terminal`（M91，独立 subagent 只读评审） | 4 条：终端+长提示在 880×600 可能遮挡输入区、PROGRESS/TODO 仍写旧顶行入口、无 workspace 仍渲染禁用顶行图标、入口迁移后死文案键 | 全部修复：Composer 扣除 240px + 动态草稿上限 + resize，dense 时终端隐藏不卸载；补 M91 验收并校正 M89/TODO；顶行无 workspace 不渲染文件夹/终端；清理 6 个无引用文案键；lint/test 577/package 与 880×600 + CDP 双通道验证通过 |
| 2026-12-22 | `fix/agent-git-branch-refresh`（M90，独立 subagent 只读评审） | 6 条：force 复用旧 in-flight / 旧结果覆盖缓存（高）、远程脚本别名切分支漏立即刷新、远程 `!command` / streaming 开始无谓 ssh、§7.1 未同步、PROGRESS 未完成、缺缓存竞态测试 | 修复 5 条：新增 `git-branch-request` 序号协调器 + 3 例测试、App 请求序号、命令过滤 + streaming 仅结束刷新、更新 §7.1 已知限制、补 PROGRESS 与测试；远程脚本限制明确记入已知限制与 TODO P1；lint/test 564/package 与打包产物 CDP 实测通过 |
| 2026-12-22 | `feat/embedded-terminal`（M89，独立 subagent 只读评审） | 11 条：Windows 信号 kill 无效/硬兜底无效、整页 reload 孤儿 PTY、create 与 disposeAll 竞态、create 响应前输出/退出丢失、异步抢焦点、无输出合帧/流控、文档缺失、错误前缀重复、无运行时回退 `process.cwd()`、reduced-motion 光标闪烁、测试假 pid 误伤 | 全部修复：平台分支 kill + taskkill、webContents 导航/崩溃/关闭回收、generation 取消 + 单测、按 id 缓冲事件、条件 focus、16ms 合帧 + 64KB pause/ack、补齐 §7.15/§7.5/§7.8/§10/§11/PROGRESS/TODO/README 与截图、错误只展示一次、目标只取活动运行时并禁用按钮、监听 reduced-motion、安全组信号 + 大 pid；lint/test/package 与打包产物 CDP 实测通过（后于 M101 拆分合入 develop） |
| 2026-12-22 | `feat/composer-ctrl-enter-send`（M88，独立 subagent 只读评审） | 5 条：面板打开时抢走 Cmd/Ctrl+Enter 与 Shift+Enter、Alt+Ctrl/Cmd 组合误判发送、发送 tooltip 写死 Enter、语义切换「只影响一次」文案与写回配置不符、PROGRESS/TODO 未更新 | 全部修复：面板只消费无修饰 Enter/Tab；发送判定先排除 Alt 并补单测；tooltip 改通用「发送 / Send」；文案统一改为写回默认值；补齐验收与审查记录；lint/test 557/package 与打包产物 CDP 双态实测通过 |
| 2026-12-22 | `fix/palette-arrow-scroll`（M87，独立 subagent 只读评审） | 3 条：内层 `max-h-56` 被外层 `max-h-[200px]/[130px]` 裁剪、`useLayoutEffect` 未响应 `dense`/尺寸变化、验收记录只断言内层 rect | 全部修复：列表改 `min-h-0 flex-1 overflow-y-auto` 并让外层/卡片纵向 flex 约束真实可见区；`ResizeObserver` 监听列表尺寸变化重新滚入；按外层 + 列表实际交集重验（29 项 / 31 步 / dense 130px 模拟）并更新记录；lint/test 554/package 通过 |
| 2026-12-22 | `feat/settings-about`（M86，独立 subagent 只读评审） | 4 条：`health()` IPC 失败被吞且 `health.message` 未展示/无重试、PROGRESS/TODO 未同步、错误原文缺 `.selectable`、README 设置截图仍为七类旧图与旧文案 | 全部修复：`allSettled` 分别保存错误并展示原因 + 重试按钮；补齐 M86 验收与审查记录、同步 TODO；错误原文补 `.selectable`；重拍 `docs/screenshots/settings.png` 为当前九类导航关于页；lint/test 551/package 与错误路径实测通过 |
| 2026-12-20 | `fix/bash-card-after-finish`（M81，独立 subagent 只读评审） | 8 条：空闲运行时 `!command` 不计 busy 导致切走被回收杀掉（高）、后台完成切回与历史 `bashExecution` 重复显示（高）、流式完成本地顺序与 Pi 落盘顺序不同、加载快照覆盖本地追加、`/clone`/`/fork` 未拦 bash 运行、本地结果绕过展示裁剪/缺 `fullOutputPath`、测试覆盖不足、文档口径（§7.1/§7.13/pi-embedded-changes）不一致 | 前 6 类可修项已修：`PiService.isBashRunning` 计入 `busy`/`canRecycle`/`refreshBusy`；`bashExecutionMatchesResult` 去重并清残留卡片；加载期间本地结果排队到 reset 后追加；fork/clone 与 TreeDialog 拦 bash 运行并统一文案；`runBash` 透传 `fullOutputPath` 并统一 BashCard 历史渲染；补单测。流式回合顺序差异记为已知限制（内容不丢，重载以 Pi 历史为准）；文档已同步 |
| 2026-12-21 | `feat/ui-branch-composer-sidebar`（M83，独立 subagent 只读评审） | 5 条：当前分组收起与持久化展开集合互相冲突、收起当前组后新建会话占位被折叠隐藏、AGENTS 当前组 hover 旧文案、多主机同路径折叠键互相影响、注释/TODO 过期 | 全部修复：`workspace-prefs` 合并状态切换并同步清理两集合 + 4 例单测；新建/ `+` 时自动展开当前组；AGENTS hover 规则同步；折叠键带主机作用域（本机兼容旧键）；BrandBar/App/Sidebar 注释与 TODO 更新；lint/test 549/package 通过 |
| 2026-12-20 | `feat/ui-git-branch`（M82，独立 subagent 只读评审） | 5 条：`!command` 执行 git 切分支不刷新、远程分支缓存吞掉 focus/回合结束刷新且失败/本地结果污染缓存、`readSmallFile` 存在 stat→readFile TOCTOU、损坏 `.git` 指针会回退到外层仓库、错误路径测试不足 | 全部修复：App 在 `!command` 完成递增刷新 nonce 并强制 `gitBranch(..., force)`；主进程仅缓存远程成功结果并支持 force 绕过；改为句柄 stat + 4KB 有界 read；`.git` 解析改三态（无效立即返回 null）；补 2 例边界测试（总 8 例）；lint/test 545/package 通过 |
| 2026-12-20 | `feat/bash-during-turn-english-slash`（M80，独立 subagent 只读评审） | 5 条：跨运行时 `!command` 卡片串会话（高）、`!` 占位符分支不可见、前导空白规则在解析/Composer/测试间矛盾、`/compact <说明>` 与 `/name <名称>` 带参数未识别、应用动作与同名 Pi 命令无法区分 | 全部修复：`!command` 按 runtimeId 保存卡片与结果/中止隔离；生成中占位符直接说明 `!command` 可执行，`!` 时改右下提示；Composer 保留原文再判第 0 列 `!`；`parseAppActionInput` 支持 `/compact`、`/name` 参数并预填对话框；同名冲突精确匹配时应用动作排前；补单测并双通道复测通过 |
| 2026-12-19 | `fix/quit-lingering-processes`（M79 首轮，独立 subagent 只读评审） | 7 条：孙进程组长退出后漏 SIGKILL、Windows SIGTERM 先杀组长导致 taskkill /T 失效、pi-cli/ssh-exec/remote-files/path-env 超时路径只杀组长、退出清理期间新登记子进程未等待、已有 transport 时 start/stop 代际覆盖、退出清理与远程终端 `.command` 脚本竞态、回归测试覆盖不足 | 除「远程终端临时目录清理时机」保留既有 §4.2/§7.8 退出兜底约定（低风险、不改）外全部修复；补孙进程组杀/迟到子进程等待、`create` 启动竞态、多 await 与已有 transport 的 start/stop 用例；lint/test/package 与双通道实测通过 |
| 2026-12-19 | `fix/quit-review-findings`（M79 第二轮，独立 subagent 复审 `c65b07a`） | 4 条可修：远程终端临时目录创建与退出清理竞态、`path-env`/`probe` 未按进程组跟踪、`probe`/`path-env` 退出期间仍会 spawn 且 `pendingKills` 未等待、回归测试缺组长先退出/同步强杀；1 条平台限制：Windows 无 Job Object 时父进程先退出后无法定位孙进程 | 4 条全部修复并补测试（`system-actions` 退出标志 + 多轮快照、`path-env`/`probe` 改 detached+group+`isTerminating` 短路、`terminateTrackedChildren` 等 `pendingKills`、新增 `child-registry-retained` / `child-registry-sync` 测试）；Windows 限制记入 §3 与 `TODO.md` P4；lint/test/package 与双通道复验通过 |
| 2026-12-06 | `feat/ssh-remote` 全量（三轮 `pi -p` 临时 subagent，按主进程 / 渲染层 / 共享层分片） | 主进程 8 条：stdin 无 error 监听（EPIPE 崩主进程）、config .tmp 并发互踩、`.pi` 守卫在建目录之后、probe 无并发合并/不失效、ENSURE「最后完成者胜」、session-index O(n²) 分行、copyRemoteFile 全量入内存、远程 @ 展开串行无上限；渲染层 8 条：load effect 的 cancelled 死判断、useExtensionUi 闭包拿首帧 runtimeId、设置页 Esc 与对话框冲突、抽屉缺 isComposing、dialogsRef 不同步、ChatView 窗口漂移、Composer 提交后不退出历史态、StatusCard 每帧复制数组；共享层 6 条：PATH 分隔符硬编码 `:`、`~user` 路径被当字面量、readlink 失败静默降级、死 IPC 常量、signal 文案带无用 code、状态卡漏「压缩中」 | 除「死 IPC 常量」外全部修复（commit `9e73116`）。未删理由：已确认无调用方，删除属于纯清理，风险大于收益，留待下次整理 |
| 2026-12-04 | `feat/ssh-remote` 全部新增代码（`pi -p` 临时 subagent，独立上下文） | 11 条：ssh 请求循环、ENSURE 未校验 host（选项注入）、远程 `@file` 未展开、主路径写远端 `lastWorkspace`、侧栏远程组 `+` 走本机、`${host}:${path}` 字符串切分、`.pi` 可被相对路径绕过、pi-service 对远端 override 做本机 resolve、remote-files 失败不缓存/缓存无上限/死代码、错误文案混用、对话框缺 catch | 全部修复；第一轮修完后又跑第二轮，指出 4 条「其实没修好/新发现」：ENSURE 漏写 guard、别名允许 `-` 开头、runSsh 按块解码损坏多字节字符、force 被缓存吞掉 → 修复 |
| 2026-12-04 | 第二轮修复的 diff（第三轮评审） | 4 条：force 被在飞守卫吞掉、远程 `/reload` 丢 `remotePiPath`、`.pi` 守卫只看输入串（符号链接绕过）且 ENSURE 不过 prepare、`pi-cli.ts` 同类多字节解码缺陷 | 全部修复：pending-force 补跑、`RuntimeEntry.remotePiPath` 持久化并在 reload 复用、ENSURE 走 `prepareRemoteWorkspace`（`pwd -P` 后再判 `.pi`）、`pi-cli` 改 Buffer 收集 |

- 未修项与理由：无（三轮评审的 15 条全部处理）。
- 真机验证（`thinkpad`，临时用例已删除、临时目录已清理）：中文文件 `@` 展开无 U+FFFD；
  `@link`（指向 `~/.ssh/config` 的符号链接）返回 `outside`；文件列表 3675 条；会话 99 条且均有预览。

| 远程剩余缺口 | 均已处理：重命名/新会话后刷新（force）、多主机 toast 聚合、远端 `PI_CODING_AGENT_DIR` 自动探测 | — |
| 缺陷：启动后不连接已展开的远程主机 | 懒加载只挂在点击上，展开状态又会持久化 → 重启后停在「正在读取会话…」且无提示 | 已改为**导入即连接**（启动时并发拉取全部 `remote.hosts`）；展开仅用于失败后手动重试 |
| 缺陷：远程会话名全变成时间 | 远端 99 个会话里 0 个有 `session_info`，而列表只回传名称 → 侧栏退化成时间 | 已修复：同时回传首条用户消息前 8KB 并提取预览；真机 99/99 有预览 |
| 缺陷：远程会话列表恒为空 | 默认目录 `$HOME/.pi/agent/sessions` 被单引号包裹导致远端不展开 → `exit 3` → 空列表 | 已修复（`quoteRemotePath` 支持 `$HOME`，实跑 `thinkpad` 得 99 条）；新增 1 例脚本断言 |
| 缺陷：dmg 已授权本地网络仍连不上 | 产物是半签名 bundle（`Identifier=Electron`、`Info.plist=not bound`），TCC 认不出应用 | 已修复：`postPackage` 钩子用 `codesign --force --deep --sign -` 做 ad-hoc 重签，Identifier 变为 `com.picable.app`、Info.plist 已绑定、`codesign --verify --deep --strict` 通过；另设 `appBundleId` 稳定身份。dmg 已重出 |
| 缺陷：dmg 版连不上 ssh | ① Finder 启动不继承 `SSH_AUTH_SOCK`（agent 里的密钥不可用）；② macOS 15+ 的本地网络权限没有 usage description，连接被静默拒绝 | 已修复：`ensureSshAgent()` 找回并验证 agent socket（`ssh-add -l` 退出码 0/1）；`forge.config.ts` 加 `NSLocalNetworkUsageDescription`（已确认打进 Info.plist）；已重出 dmg |
| 缺陷：dmg 版报「找不到 pi」 | 从 Finder 启动的 macOS 应用不继承 shell PATH；dev（终端启动）正常 | 已修复：`ensureToolPath()` 在 bootstrap 最前面合并登录 shell PATH 与常见工具目录；模拟 `/usr/bin:/bin` 的用例能解析到 pi |
| 缺陷：后端不可用时设置页打不开 | 预检失败分支只渲染错误页，齿轮点了没反应 | 已修复：该分支按 `view` 渲染 `SettingsNav` + `SettingsView` |
| 对照 shadcn 文档的自查 | Tailwind v3 配置本身合规（darkMode/HSL 变量/borderRadius/keyframes/动画/tailwindcss-animate 都在）；缺 `components.json`，且布尔开关没用 shadcn 的 `switch` 而是手写 | 已补 `components.json`（v3 + `@renderer/*` 别名）；AGENTS §13 记下「开关优先用 shadcn switch」「手写类名先验证会生成」 |
| 开关组件视觉 | 关态轨道偏灰、圆点位置依赖 `translate-x-4.5`（可能不生成） | 已修：轨道改 `bg-muted-foreground/30`，圆点改绝对定位 `left-0.5 ↔ left-[18px]`，开态圆点内加对勾；用 Chromium 截图核对浅/深两套主题 |
| TPS 口径改为「最后一条消息」 | 原实现用「累计 token / 整轮耗时」，工具执行的空档进了分母，速度被压到个位数 | 已修复：按 `docs/json.md`（usage 是当前 response 的累计值）在每条助手消息 `message_start` 重置；改为 250ms 增量 + 指数平滑；结束时优先客户端耗时；图标换 `Gauge`、数值带 `t/s`（新增 5 例单测） |
| 缺陷：切换引导/跟进后右下角提示不跟着变 | 提示写死成「会排队，不打断本轮」，与当前模式无关 | 已修复：提示按 `streamingMode` 分两句（立即引导 / 排队等结束）；文案键 `hintSteer` / `hintFollowUp` 替换旧的 `hintAppend` |
| 工具执行期间保持贴底 | 输出增长只改卡片文本、不改 entries，跟随 effect 不触发，画面停在旧位置 | 已修复：`ResizeObserver` 观察内容高度，跟随态下自动滚到底 |
| 输入框历史命令 | ↑/↓ 浏览本次运行内发送过的内容（含 `!command`），到边界停住 / 回到草稿，去连续重复、上限 100 条 | 已实现（4 例纯函数单测）；历史只存内存 |
| 状态卡只显示连接态 | 生成 / 压缩文案移出状态卡，连接态只表示「与 Pi 是否连接」 | 已实现；**视觉待用户确认** |
| 工作指示（输入框左上方） | 方形进度环（绕边框行走，对齐 Pi TUI）+ 28 句随机文案 + 金属光泽扫光；左边缘与输入框严格对齐；每轮换一句、不与上句重复；`prefers-reduced-motion` 下静态 | 已实现（4 例随机选择单测），**视觉待用户确认** |
| 终端程序：检测已安装 | 设置 › 后端新增「检测已安装」下拉，只读扫描 `/Applications`、`~/Applications` 与 PATH，点选即写入 `backend.terminal` | 已实现（4 例单测；本机探测到 iTerm / Ghostty / Tabby），**视觉待用户确认** |
| 评审（虚拟列表 / 折叠，§16.4） | `pi -p` 临时 subagent 只审 ChatView + chat-sections | 6 条：①压缩/重试/`!command` 卡片只在空态分支渲染（重写回归）；②virtualizer 的 key 跨会话重复；③测量回填让 following 被误关；④折叠态随虚拟化卸载丢失；⑤ResizeObserver 观察的节点被整棵替换；⑥每帧全量重分块 + 死代码 | ①②③④⑤⑥ 全部修复。复核（第二轮 subagent）确认 ①⑤ 已修，并指出三处残留：切换会话不回到底部（effect deps 是 `[]`）、300ms 保护窗口过宽导致生成中无法向上滚动、折叠态未按会话隔离 —— 均已修复；⑥ 的「按 turn 增量缓存」仍未做（性能优化，非缺陷） |
| 消息虚拟列表 + turn 内过程折叠 | 虚拟列表（@tanstack/react-virtual）+ `splitIntoSections`；分割点优先「文本+工具调用」，否则回退到「最后一条带文本」的消息 | 已实现（7 例纯函数单测 / 415 例全绿）。规则定稿：**带文本的消息永远可见**（即使同时带工具调用），只有「纯过程」消息（仅工具/思考）折叠；整轮无文本时整轮成一个折叠区。标题 12.5px，运行中显示「正在执行：bash」；④ 条数统计原先含 `toolResult`（界面不渲染），导致「写 5 条、展开 2 条」→ 改为只统计会产出节点的条目。四轮调整的原因记在 AGENTS §7.3 |
| 状态卡四等分 + 连接态改图标 | 连接态改为彩色图标（绿/琥珀/灰/红，文案进 tooltip），四格 `grid-cols-4` 严格等宽 | 已实现；typecheck / 418 例全绿；**视觉待用户确认** |
| `/trust` 命令 | `/` 面板新增「信任项目文件并重启」= 重启子进程并带 `--approve`；`runtimeApi.reload(id, {approve})` 透传到启动参数 | 已实现（typecheck / 418 例全绿；**真机待验证**：跑 `/trust` 后 `.pi/` 下的扩展应被加载） |
| 主题 / 语言入口移到顶行 | 状态卡移除主题循环按钮；主区顶行新增主题菜单（浅色/深色/跟随系统）与语言菜单（跟随系统/简体中文/English），与设置页写同一份配置 | 已实现；typecheck / 418 例全绿；**视觉待用户确认** |
| 状态卡改单行 | 连接态 + 吞吐 / 缓存 / 上下文占比 + 主题按钮压到一行（§7.9） | 已实现；typecheck 通过，**视觉待用户确认** |
| 本地会话列表实时刷新 | 主进程 `fs.watch` 监控会话目录（防抖 600ms，只在文件集合变化时广播），渲染层收到即重扫 | 已实现（`pi:sessions-changed`）；滚动/流式期间不触发，避免重扫大文件 |
| 远程列表定时刷新 | 30s 轮询、静默、页面不可见时跳过 | 已实现（§4.2） |
| 缺陷：远程聊完一轮仍不进侧栏 | 刷新只在 `agent_start`（文件未落盘）触发；`agent_settled` 时文件可能还在 flush | 已修复：刷新签名带 `busy`，回合结束后延迟 1.2s 重扫；另按 `host:sessionFile` 补一次兜底刷新。真机 `ser` 验证：一轮对话后列表 28 → 29 且 cwd/预览正确 |
| 缺陷：新建远程工作区后侧栏不显示 | 远程会话未落盘时列表里没有它，侧栏也没有补空组 → 看不到、也开不了第二个会话 | 已修复：侧栏接收活动运行时的 host/workspace/sessionFile，远程分区同样补空组并标当前 |
| 缺陷：工具卡按钮显示 I-beam | `.selectable` 的 `cursor: text` 覆盖了按钮，复制按钮可被选中 | 已修复：全局 `button/a/[role=button]`（含 `.selectable` 内）强制 `cursor: pointer` + 不可选中；代码块外层 `select-none`，只有 `<pre>` 可选 |
| 远程隐藏本机动作 | `MainHeader` 增加 `remote`：带 host 时不渲染文件夹 / 终端 / System Prompt，保留设置 | 通过（typecheck；dev 启动无报错，**视觉待用户确认**） |
| 原型文件 | `docs/prototypes/*.svg` + `shoot.cjs` 已入仓，供后续对照 | 实现偏差时以 AGENTS.md 为准，并回写本文件 |

### 环境相关（非代码缺陷）

| 问题 | 现象 | 处理 |
|---|---|---|
| `chrome-sandbox` 无 setuid | `npm start` 直接 FATAL 退出 | `prestart` 打印修复指引（仅 Linux 触发）；临时用 `npm run start:no-sandbox` |
| Wayland 下 SIGSEGV | 无 `--ozone-platform=x11` 时启动即崩溃或白屏 | 加 `-- --ozone-platform=x11` |
| GitHub 不可达 | electron 33.x 二进制下载超时 | 锁定本机缓存已有的 `electron@43.3.0` |
| `--disable-gpu` 无法截图 | 软件合成下 `Page.captureScreenshot` 卡住 | 仅影响自动化截图，不影响人工使用 |
| GitHub macOS arm64 runner 容量不足 | `package-macos` 可能排队约 15 分钟后被 GitHub 取消（`The job was not acquired by Runner`），导致 Release 不发布 | 重新触发 `release/*` 构建（或重跑工作流）；发布 job 会等待三平台打包全部成功，失败时不会生成不完整 Release |

### 迁移相关

| 项 | 现状 | 处理 |
|---|---|---|
| userData 目录变更 | 产品名从 `pi-agent-gui` 改为 `Pi Cable` 后，配置路径变为 `~/.config/Pi Cable`，旧 `~/.config/pi-agent-gui/config.json` 不再读取 | 未迁移（仅主题与字号，重建成本极低）；如需保留可手工复制该文件 |

### 产品决策（有意为之）

| 项 | 现状 | 备注 |
|---|---|---|
| **不侵入 Pi（红线）** | 2026-12-02 确立并裁定：应用只做前端，**不修改 Pi 的代码 / 配置文件 / 配置目录**；允许 CLI 参数（`-e`、`--append-system-prompt`、`--session-dir` 等）与 RPC 命令。裁定结果：RPC setter（Pi 自己写 settings.json）与 `pi install/remove`、`pi mcp login/logout` **允许**；`/import` 写 Pi 会话目录**禁止**。现存写盘实现已全部移除（settings/models、skills 开关、mcp.json、`/import`），并由 `src/main/redline.test.ts` 守护 | 规范见 `AGENTS.md` §0；证据与风险见 `docs/pi-embedded-changes.md` |
| Provider 页移除 | 设置页导航 7 类（外观 / 后端 / 模型 / 交互 / 工具 / 技能 / MCP）。`ProviderSettings.tsx` 与 `models.json` 读写已按 §0 删除（M58） | 不再恢复；自定义 provider 由用户在 Pi 侧配置（`TODO.md` P4） |

### 代码审查发现（2026-12-01，M46，**未修复**）

本轮只评审不改代码，证据与修法建议见「M46」，执行项见 `TODO.md` P1。

| # | 严重度 | 位置 | 问题 |
|---|---|---|---|
| 1 | 中 | `renderer/src/App.tsx:388` | `homeDir` 三元两支都是 `undefined`，侧边栏拿不到家目录（`~` 缩写与同名目录消歧不生效） |
| 2 | 中 | `main/pi-settings.ts:163-168` | 压缩相关的两个数字字段未校验 `Number.isFinite`，`NaN` 会以 `null` 写进 Pi 的 `settings.json` |
| 3 | 中 | `ComposerSelectors.tsx:103,163`、`RenameSessionDialog.tsx:58`、`useSettings.tsx:136` | 5 处 IPC 调用被 `void` 掉且无 catch，失败时界面无任何反馈 |
| 4 | 中 | `MessageItem.tsx:152`、`lib/chat-state.ts:178`、`ToolCallCard.tsx:230` | 硬编码中文文案（“正在生成…”“[图片 …]”），且图片占位与中文正则耦合（§18.3） |
| 5 | 中 | `MessageItem.tsx:120` | Suspense 占位写死 `text-[0.9375rem]`，绕过 `--font-size-message`（§7.2） |
| 6–15 | 低 | 见 M46 | 死代码 8 类、`--no-session` 注释残留、重复 JSDoc、注释错位、`window!` 断言、`$TERMINAL` 绝对路径被丢弃、会话缓存只增不删、会话名无长度上限、5 个模块缺单测、无 lint/format 门禁 |

### 代码审查发现（2026-11-30，已全部修复）

按严重度排序；行号对应提交 `bbe42e7`。修复见文末「M18」，验证方式逐条列出。

| # | 严重度 | 位置 | 问题 |
|---|---|---|---|
| 1 | 高 | `main/index.ts` `broadcast()` | 只判断 `window.isDestroyed()`，未判断 `webContents` 已销毁；dev 整页重载/preload 重载时抛 `Render frame was disposed`（用户日志已出现）。修法：双判 + try/catch |
| 2 | 高 | `main/pi-service.ts` `handleExit()` | 崩溃退出时只 `rejectAll`，未清 `pendingExtensionUi`，渲染层也不监听 status；弹窗永久残留，扩展已死 |
| 3 | 高 | `renderer/src/main.tsx` + `usePiAgent` boot cleanup | StrictMode 双执行 effect + cleanup 调 `stop()`：dev 启动会起两次 Pi（第一次被杀），页面重载（preload 重建）也会杀掉当前 Pi 会话 |
| 4 | 中 | `components/SessionItem.tsx:64,94` | 外层 `<button>` 内嵌 Radix 的 `<button>`（⋯ 菜单），React 报 `validateDOMNesting`，DOM 非法 |
| 5 | 中 | `lib/diff.ts` 文件头识别 | 未限制「仅在块外」识别 `+++ `/`--- `/`diff --git`/`index `，hunk 内以这些字符串开头的内容行会被丢弃，行号与 ±N 统计出错 |
| 6 | 中 | `main/index.ts:146` | 无 `will-navigate` 拦截；`setWindowOpenHandler` 对任意协议调 `shell.openExternal`。当前 Markdown 链接是 `target=_blank`（安全），但拖拽链接可让窗口导航到远程页，届时 preload 仍注入 → 远程页可调 `piApi/configApi/systemApi` |
| 7 | 中 | 多个 IPC handler | 主进程未校验渲染层入参：`SKILLS.SET_ENABLED` 直接写 `-<任意路径>`；`EXT_UI.RESPOND` 无运行时结构校验；`SWITCH_SESSION` 的路径只用于只读解析。与 §10「不信任渲染层」有差距 |
| 8 | 低 | `main/pi-agent-config.ts:130` | 临时文件先 writeFile 再 chmod 600，rename 前有短暂 0644 窗口（文件含 apiKey）。改为 `writeFile(..., { mode: 0o600 })` |
| 9 | 低 | `components/ui/dialog.tsx:49` | `sr-only` 关闭按钮文案硬编码中文，英文界面下朗读为中文 |
| 10 | 低 | `hooks/useSettings.tsx` `applyAppearance` | `<html lang>` 用 `navigator.language` 自行解析 system，与 §18.1「渲染层不自行判断」冲突，应直接用 `snapshot.language` |
| 11 | 低 | `main/pi-service.ts` `start()` catch | 启动失败后 `this.transport` 未置空，遗留非运行 transport（行为正确但依赖隐式约定） |
| 12 | 低 | `components/StatusBar.tsx` | `windowState` 只写进一个隐藏 `data-maximized` span，属死代码；对应 props 可删 |
| 13 | 低 | `main/session-index.ts` `list()` | 只用 `Dirent.isDirectory()` 过滤，sessions 目录里的符号链接会被忽略 |
| 14 | 低 | 全仓库 | 无任何自动化测试脚本（18.6k 行）。优先给纯函数补 vitest：`jsonl`、`diff`、`cache-stats`、`session-groups`、`chat-state`、`workspace` 解析 |
| 15 | 文档 | `AGENTS.md:49,1157`、§7.6 | 仍写「设置页四类（外观/后端/模型/交互）」，实际 7 类；§7.6 表格只列四类 |

### 平台限制（Pi 语义，GUI 无法修复）

| 项 | 现状 | 影响 |
|---|---|---|
| Windows 进程树清理 | Windows 无进程组，`taskkill /T /F` 只能从仍存活的父进程枚举后代；若父包装进程先退出，剩余孙进程无法再定位（POSIX 由进程组轮询覆盖）。彻底解决需原生 Job Object（`KILL_ON_JOB_CLOSE`）或原生依赖 | 记入 `TODO.md` P4；Windows 上退出时仍会强杀所有存活父进程及其当前后代 |
| Windows 自定义 SSH 密码 / 口令 askpass | askpass 辅助脚本仍是 POSIX `ssh-askpass.sh`（Windows 上 `chmod` 不映射权限位；Win32-OpenSSH 9.5 / Git ssh 是否执行 `.sh` 且支持 `SSH_ASKPASS_REQUIRE=force` 未实测）。证书 / ssh-agent 认证路径不受影响 | 记入 `TODO.md` P0；实机验证后再决定补 Windows askpass 还是明确限制 |
| Forge 8 dev 不自动重启主进程 | `@electron-forge/plugin-vite` 在 dev 把 main/preload 构建放进子进程，`hotRestart` 在子进程里调 `requestAppRestart()` 找不到 handler（实测 PID 不变，TTY 与非 TTY 都一样） | 改完主进程需在 Forge 交互界面按 `r` 或重跑 `npm start`；electron-vite 时代的自动重启已不可用 |
| `tool_call` 修改后的参数不可见 | 扩展就地改 `event.input` 会生效，但 `tool_execution_start` 早于 `tool_call`，`bash` 的 `toolResult.details` 为 `null`，会话与事件里都没有最终参数 | 「修改后执行」时工具卡片仍显示模型原始命令，输出却来自新命令，看起来对不上；缓解：扩展自行 `notify` 新命令 |

### 技术债

| 项 | 现状 | 影响 |
|---|---|---|
| renderer 产物 1.43 MB（未分包） | 单 chunk | 启动解析稍慢；后续可做路由级/依赖级分包 |
| 会话列表全量流式扫描 | 46 个会话 3ms（有 mtime 缓存） | 会话数上千时需改为增量/索引 |
| 自定义会话目录下列表为空 | `SessionManager.create(cwd, sessionDir)` 在显式传入 `--session-dir` 时**直接写到该目录**（扁平），只有默认目录才是 `<sessions>/<encoded-cwd>/`；而 `SessionIndex.list()` 只扫一层子目录，因此配置了自定义会话目录（或 `PI_GUI_SESSION_DIR`）时侧边栏显示「还没有历史会话」，状态栏 workspace 回退到启动时 cwd | 已记录，待修（TODO P1）：`list()` 同时扫根目录自身的 `.jsonl` 文件 |
| tok/s 为估算 | 客户端计时或 Pi 的 `durationMs` | 精度够用，但不代表瞬时速度 |
| `durationMs` 非公开契约字段 | 存在于实际消息中，类型声明里没有 | 已做防御性读取 + 客户端计时兜底 |
| 历史会话无耗时 | 旧消息不带 `durationMs` | 历史工具卡片只显示「完成」 |
| 主 chunk 仍 609KB | markdown 栈已拆出（753KB 懒加载） | 剩余为图标库与 radix；可再按路由拆 |
| 打包发布未做 | zip 与 dmg 已产出（M64，未签名未公证），无自动更新 | 对外分发还需 Apple 证书 + 公证 + 更新通道 |

## 4. 分支与发布记录

分支模型见 `AGENTS.md` §15.5（`master` 发布 / `develop` 集成 / 特性分支做一件事）。本节只记**实际发生过的**分支动作，按时间倒序。

| 日期 | 动作 | 提交 |
|---|---|---|
| 2026-12-31 | **发布 0.3.0（M111）**：`chore/release-0.3.0` 将版本号 0.2.2 改为 0.3.0 并重写发布说明，合入 `develop`（`4cb5af8`）；`develop` 合入 `master`（`--no-ff`，`4272df7`）；打 tag `v0.3.0`；推送 `release/0.3.0` 触发 Run **52994101349**（macOS 因 hosted runner 容量被取消，基础设施问题），删除重建 release 分支重试 **Run 52997530408**（validate + 三平台打包 + publish-release 全 success）；GitHub Release `v0.3.0` 自动上线（11 个资产）。**`master` 已包含到 `4cb5af8`**（发布合并节点 `4272df7`） | `develop` @ `4cb5af8` → `master` @ `4272df7`，tag `v0.3.0`，branch `release/0.3.0` |
| 2026-12-18 | **发布 0.2.1（M78）**：`chore/release-v0.2.1` 版本号升到 0.2.1 并合入 `develop`（`79f1f50`），`develop` 合入 `master`（`ab46db6`）；打 tag `v0.2.1`；`release/0.2.1` 触发 **Run 50138919493**（validate + 三平台打包 + publish-release 全 success），GitHub Release `v0.2.1` 自动上线（11 个资产）。首次 run 50137926822 因 macOS arm64 runner 容量排队取消，重建 release 分支重试成功。 | `develop` @ `79f1f50` → `master` @ `ab46db6`，tag `v0.2.1`，branch `release/0.2.1` |
| 2026-12-18 | **0.2.0 发布到 GitHub Releases（M75）**：新增 `publish-release` job 并合并到 `master`（`27bc3a5`）；重打 tag `v0.2.0`；`release/0.2.0` 重建触发 **Run 50126382413**，全部 job success；GitHub Release `v0.2.0` 上线（11 个资产），`publish-release` 自动创建 Release 并上传全部平台安装包与 MSIX 证书公钥。 | `develop` @ `4d93dd9` → `master` @ `27bc3a5`，tag `v0.2.0`，branch `release/0.2.0` |
| 2026-12-18 | **发布 0.2.0**：合并 `develop`（`c1fe4d2`）到 `master`（`--no-ff`，发布合并节点 `65a8b9c`）并推送；打 `v0.2.0` 标签；创建/推送 `release/0.2.0` 触发 GitHub Actions **Run 50119156647**（`validate` + `package-macos` + `package-windows` + `package-linux` 全 success），产出 artifacts：`pi-cable-macos`（236MB，sha256 `e363d10e…`）、`pi-cable-windows`（412MB，sha256 `7528415b…`）、`pi-cable-windows-msix`（145MB，sha256 `8a929a38…`）、`pi-cable-linux`（310MB，sha256 `13f7b6ce…`）。发布前修复：npm 10 lock 同步（`@types/react@19.3.4`）、Linux CI 错误注解捕获、RPM 4.18 `%mkbuilddir` spec 源路径（`resources/rpm/spec.ejs`）；`release/*` 触发条件统一。门禁：lint / test 67 文件 511 例 / package 通过，本地 mac `npm run make` + MSIX stage-only 通过；初版 tag 在失败 run 后于修复提交上重打（尚未对外分发）。 | `develop` @ `c1fe4d2` → `master` @ `65a8b9c`，tag `v0.2.0`，branch `release/0.2.0` |
| 2026-12-17 | **第三次提升**：将 `develop` 的 M46–M68 全部改动 `--no-ff` 合入 `master` 并推送（`ee1976e`）。门禁核对：`develop` 上 `typecheck` 零错误 / `npm test` 57 文件 449 例全绿 / `npm run package` 成功且打包产物双通道实测；dmg 已产出并 `hdiutil verify` VALID；`PROGRESS`/`TODO` 已同步（TODO 中人工验收项与独立评审补做保留）；用户明确确认发布。合并后核对 `master..develop` 为空、`develop..master` 只有合并节点。**`master` 已包含到 `9ec3297`**（发布合并节点 `ee1976e`） | `develop` @ `9ec3297` → `master` @ `ee1976e` |
| 2026-12-17 | 图标改版（M67）：工作区当时被另一会话切到 `feat/ssh-custom-hosts` 且有未提交改动，因此从 `develop`（`338a8d2`）在其他目录建 `git worktree` 开 `feat/icon-refresh` 完成改动与验证，`--no-ff` 合回 `develop` 并推送；不触碰那个工作区 | `feat/icon-refresh` → `develop` |
| 2026-12-06 | dmg 打包（M64）直接提交在 `feat/ssh-remote` 上，未单开特性分支：本次改动只有 `forge.config.ts` / `package.json` / 文档，但文档改动建立在 SSH 分支的 `PROGRESS.md` / `AGENTS.md` 现状之上（从 `develop` 切分支会造成大段上下文冲突），且 dmg 产物与 SSH 代码无耦合。验证口径不变（§16 双通道 + 三绿） | `feat/ssh-remote` |
| 2026-12-01 | 全量评审（M46）走文档分支：从 `develop`（`427ca62`）切出 `docs/review-m46`，只改 `AGENTS.md` / `PROGRESS.md` / `TODO.md`，`--no-ff` 合回 `develop`。无代码变更，因此不跑 GUI 双通道自测 | `develop` @ `427ca62` → `docs/review-m46` |
| 2026-11-30 | 从 `master`（`6f05406`）新建 `develop` 并推送；`feat/multi-runtime` 合入 `develop`（快进，M30 + M31 全部验收通过）；删除 `feat/multi-runtime` 本地与远端分支 | `develop` @ `30af80c` |
| 2026-11-30 | 审查后修复（M32）与清理脚本合并进 `develop`，走 §15.5 发布门禁提升到 `master`：门禁逐条核对（M32 审查结论已入档 / `typecheck`+`test`+`package` 三绿 / 产物启动冒烟 / `PROGRESS`+`TODO` 已同步 / 用户明确同意） | `develop` @ 本次合并前提交 → `master` |
| 2026-12-01 | **流程记录（违规，第 1 次）**：`d99ed0c`（输入区视口上限）被**直接提交到 `develop`** 并推送，违反了 §15.5「禁止直接提交到 develop」。该提交内容已通过全部验证（见 M43），`master` 未受影响。按 §15.5 不对 `develop` 做 force push 改写历史，因此保留该提交并在此记录；后续提交仍必须走「特性分支 → `--no-ff` 合并」。 | `develop` @ `d99ed0c` |
| 2026-12-01 | **流程记录（违规，第 2 次）**：`8f33eb7`（流式增量合帧）同样被直接提交并推送到 `develop`，原因同上（创建分支的命令没有执行成功就提交了）。内容已通过 M55 的全部验证；同样不 force push 改写历史，只在此记录。两次都发生在「长时间连续改动 → 直接 commit」的节奏里，后续改为**先建分支并确认 `git branch --show-current` 再提交**。 | `develop` @ `8f33eb7` |
| 2026-11-30 | **第二次提升**：M30–M35（多运行时、扩展 UI 全模式、最小窗口布局、状态栏统计、窗口状态、清理脚本、分支模型）提升到 `master`。门禁逐条核对：M32 / M35 审查结论已入档；`typecheck` 零错误、`npm test` 60 例、`npm run package` 成功且产物启动冒烟（1180×820 与 880×600 两档布局用例全过）；`PROGRESS` 的「未验证」项与 `TODO` P0 已对齐（本次补齐「打开文件夹 / 错误边界 / 渲染层写 lastWorkspace」三条）；用户明确同意 | `develop` @ `a1a3dec` → `master` |

## 5. 下一步

跨里程碑的待办统一维护在 `TODO.md`（按 P0–P4 排列），此处只记当前里程碑的收尾动作：

1. 补一次「两个会话同时生成」的真实对话验证（M56 只验证到进程层面并存）：
   两个会话各发一条 prompt，确认两边的流式内容互不串台、侧边栏两个圆点同时亮、关掉一个另一个继续。
2. 量化「切会话延迟」的改前/改后对比（本轮只确认少了两次 `pi --version` spawn，约 1s 量级）。
3. 在有签名能力的环境里启动一次打包产物（本机 AMFI 拦截未签名构建，仅 `npm run package` 通过）。
3. 修 M46 遗留的 5 项中等待办（见 `TODO.md` P1），其中「渲染层硬编码中文」与 §18 冲突。
4. 定夺 §7.6 的「重置本页」：补回设置页底部操作栏，或删掉从未接上的重置信道（`configApi.reset`）。
5. 以上完成后按 §16 双通道自测，再走 §15.5 发布门禁把 `develop` 提升到 `master`（需用户点头）。
