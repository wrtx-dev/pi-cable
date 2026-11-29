/**
 * 多语言支持（AGENTS.md §18）。
 *
 * 设计取舍：
 * - **不引入 i18n 库**：本项目只有两种语言、且是桌面端单窗口，字典 + 纯函数足够；
 *   避免为了插值和复数规则引入几十 KB 运行时。
 * - **字典与类型同源**：`zhCN` 是唯一真源，`MessageKey` 由它推导，
 *   `enUS` 必须满足 `Record<MessageKey, string>`，漏翻会直接编译失败。
 * - **主进程与渲染进程共用同一份字典**：主进程产生的错误文案（路径非法、找不到 pi）
 *   也会显示在界面上，必须一起翻译，否则会出现「界面英文、报错中文」。
 */

/** 支持的语言标识。 */
export type Language = "zh-CN" | "en-US";

/** 语言设置的三种取值：固定语言或跟随系统。 */
export type LanguageSetting = Language | "system";

/** 中文文案（唯一真源）。 */
const zhCN = {
  // ---- 通用 ----
  "common.close": "关闭",
  "common.cancel": "取消",
  "common.save": "保存",
  "common.copy": "复制",
  "common.copied": "已复制",
  "common.loading": "正在读取…",
  "common.unknown": "未知",
  "common.retry": "重试",
  "common.none": "不指定",
  "common.decrease": "减小",
  "common.increase": "增大",

  // ---- 标题栏 ----
  "titlebar.collapseSidebar": "折叠侧边栏",
  "titlebar.expandSidebar": "展开侧边栏",
  "titlebar.back": "返回",
  "titlebar.backTooltip": "返回对话（Esc）",
  "titlebar.inspectPrompt": "查看 System Prompt",
  "titlebar.settings": "设置",
  "titlebar.openFolder": "打开文件夹",
  "titlebar.openFolderTooltip": "在文件管理器中打开",
  "titlebar.generating": "正在生成",
  "window.minimize": "最小化",
  "window.maximize": "最大化",
  "window.restore": "还原",
  "window.close": "关闭",

  // ---- 工作区菜单 ----
  "workspace.openTerminal": "在终端中打开",
  "workspace.openFolder": "在文件管理器中打开",
  "workspace.copyPath": "复制路径",
  "workspace.copiedPath": "已复制路径",

  // ---- 侧边栏 ----
  "sidebar.newSession": "新建会话",
  "sidebar.newSessionInCurrent": "在当前项目新建",
  "sidebar.newSessionInOther": "在其他项目新建",
  "sidebar.newSessionInNewFolder": "新建项目文件夹…",
  "sidebar.noOtherProjects": "还没有其他项目",
  "sidebar.noProjects": "未选择项目",
  "sidebar.rename": "重命名",
  "sidebar.renameTitle": "重命名会话",
  "sidebar.renameDesc": "名称会写入会话文件，并在列表里替代首条消息预览。",
  "sidebar.renamePlaceholder": "例如：重构鉴权模块",
  "sidebar.emptyTitle": "还没有历史会话",
  "sidebar.emptyHint": "发送第一条消息后会出现在这里",
  "sidebar.untitled": "未命名会话",
  "sidebar.unknownWorkspace": "未知 workspace",
  "sidebar.newSessionBadge": "新会话",

  // ---- 对话区 ----
  "chat.emptyTitle": "开始与 Pi 协作",
  "chat.emptyDesc":
    "描述你想完成的任务，Pi 会读取文件、执行命令并给出改动。工具调用与文件差异都会实时展示在对话中。",
  "chat.backToBottom": "回到底部",
  "chat.switchingWorkspace": "正在切换项目…",

  // ---- 输入区 ----
  "composer.placeholder": "向 Pi 描述你的任务…",
  "composer.placeholderStreaming": "输入跟进消息，本轮结束后处理…",
  "composer.send": "发送",
  "composer.sendTooltip": "发送（Enter）",
  "composer.stop": "停止生成",
  "composer.stopTooltip": "停止生成（Esc）",
  "composer.sendKeyEnter": "Enter",
  "composer.sendKeyCtrlEnter": "Ctrl+Enter",
  "composer.hintSend": "{key} 发送 · Shift+Enter 换行",
  "composer.hintStop": "Esc 停止",
  "composer.queued": "排队中：{text}",

  // ---- 状态栏 ----
  "status.starting": "启动中",
  "status.ready": "就绪",
  "status.exited": "已退出",
  "status.error": "异常",
  "status.disconnected": "未连接",
  "status.generating": "生成中",
  "status.compacting": "压缩中",
  "status.throughputTitleLive": "本轮实时估算",
  "status.throughputTitleFinal": "上一轮平均值（含 Pi 记录的耗时）",
  "status.ctx": "ctx",
  "status.ctxTitle": "查看 token 与费用明细",
  "status.model": "模型",
  "status.noModel": "未选择模型",
  "status.contextWindow": "{size} 上下文",
  "status.reasoningSupported": " · 支持思考",
  "status.thinking": "思考",
  "status.thinkingLevels": "思考等级",
  "status.themeLight": "浅色",
  "status.themeDark": "深色",
  "status.themeSystem": "跟随系统",
  "thinking.off": "关闭",
  "thinking.minimal": "极低",
  "thinking.low": "低",
  "thinking.medium": "中",
  "thinking.high": "高",
  "thinking.xhigh": "极高",
  "thinking.max": "最大",

  // ---- 用量明细 ----
  "usage.title": "本会话用量",
  "usage.input": "输入",
  "usage.output": "输出",
  "usage.cacheRead": "缓存读取",
  "usage.cacheWrite": "缓存写入",
  "usage.total": "合计 token",
  "usage.cost": "费用",
  "usage.messages": "消息",
  "usage.asks": "{n} 问",
  "usage.toolCalls": "工具调用",
  "usage.results": "{n} 结果",
  "usage.context": "上下文",
  "usage.notReady": "统计尚未就绪",

  // ---- 思考块 / 工具卡 / 差异 ----
  "thinking.streaming": "思考中…",
  "thinking.title": "思考过程",
  "thinking.chars": "{n} 字",
  "tool.params": "参数",
  "tool.output": "输出",
  "tool.changes": "改动",
  "tool.written": "写入内容",
  "tool.lines": "{n} 行",
  "tool.truncated": "输出已截断",
  "tool.running": "运行中",
  "tool.failed": "失败",
  "tool.done": "完成",
  "tool.paramCount": "{n} 个参数",
  "diff.created": "新建",
  "diff.title": "差异",

  // ---- System Prompt 弹窗 ----
  "prompt.title": "System Prompt",
  "prompt.desc":
    "由会话内 system 消息重放得到的生效内容。按 `sections` 覆盖规则合并，因此这里显示的就是模型实际看到的提示词。",
  "prompt.copyAll": "复制全文",
  "prompt.loading": "正在读取…",
  "prompt.emptyTitle": "本会话还没有 System Prompt。",
  "prompt.emptyHint": "发送第一条消息后生成，再回来看这里。",
  "prompt.tools": "生效工具",
  "prompt.summary": "共 {sections} 段 · {chars} 字符",
  "prompt.addendumSource": "来自设置页的附加指令：",
  "prompt.section.preamble": "基础设定",
  "prompt.section.tools": "工具清单",
  "prompt.section.rules": "行为规则",
  "prompt.section.docs": "文档说明",
  "prompt.section.addendum": "附加指令",
  "prompt.section.project_context": "项目上下文",
  "prompt.section.skills": "技能",
  "prompt.section.cwd": "工作目录",

  // ---- 选择项目引导页 ----
  "guide.title": "先选一个项目",
  "guide.desc":
    "Pi Cable 需要知道在哪个目录工作。会话、文件读写与命令执行都发生在这个目录里，所以第一次使用要指定一次。",
  "guide.pick": "选择项目文件夹…",
  "guide.manual": "手动输入路径",
  "guide.confirm": "确定",
  "guide.recent": "最近的项目",
  "guide.manualPlaceholder": "/home/you/projects/my-app",

  // ---- 设置页 ----
  "settings.nav.appearance": "外观",
  "settings.nav.appearanceHint": "主题 · 字号 · 语言",
  "settings.nav.backend": "后端",
  "settings.nav.backendHint": "Pi 路径与会话目录",
  "settings.nav.model": "模型",
  "settings.nav.modelHint": "默认模型与附加指令",
  "settings.nav.interaction": "交互",
  "settings.nav.interactionHint": "发送键与默认展开",

  "settings.appearance.themeGroup": "主题",
  "settings.appearance.themeGroupDesc": "默认跟随系统；状态栏也提供同一开关。",
  "settings.appearance.theme": "配色",
  "settings.appearance.themeDesc": "深色适合长时间阅读，浅色适合明亮环境。",
  "settings.appearance.themeLight": "浅色",
  "settings.appearance.themeDark": "深色",
  "settings.appearance.themeSystem": "跟随系统",

  "settings.appearance.language": "界面语言",
  "settings.appearance.languageDesc": "立即生效，无需重启。",
  "settings.appearance.languageSystem": "跟随系统",
  "settings.appearance.languageZh": "简体中文",
  "settings.appearance.languageEn": "English",

  "settings.appearance.fontGroup": "字号",
  "settings.appearance.fontGroupDesc": "只影响阅读区，不改变界面控件大小。",
  "settings.appearance.fontMessage": "消息正文",
  "settings.appearance.fontMessageDesc": "Markdown 正文与列表的行内字号。",
  "settings.appearance.fontCode": "代码块",
  "settings.appearance.fontCodeDesc": "代码块与工具输出的等宽字号。",

  "settings.backend.group": "Pi 进程",
  "settings.backend.groupDesc": "这三项只在启动子进程时读取，改动后需要重启 Pi 才会生效。",
  "settings.backend.piPath": "可执行文件路径",
  "settings.backend.piPathDesc": "留空表示使用 PATH 上的 pi。",
  "settings.backend.piPathPlaceholder": "留空使用 PATH",
  "settings.backend.sessionDir": "会话目录",
  "settings.backend.sessionDirDesc": "留空表示 ~/.pi/agent/sessions。用于列出历史会话。",
  "settings.backend.sessionDirPlaceholder": "留空使用默认目录",
  "settings.backend.cwd": "工作目录",
  "settings.backend.cwdDesc": "agent 读写文件的根目录。留空表示应用启动时的目录。",
  "settings.backend.cwdPlaceholder": "留空使用启动目录",
  "settings.backend.save": "保存",
  "settings.backend.probe": "检测",
  "settings.backend.saveAndRestart": "保存并重启 Pi",
  "settings.backend.needsRestart": "配置已保存。改动将在重启 Pi 后生效 —— 重启会中断当前对话。",
  "settings.backend.overridden": "已被环境变量 {envVar} 覆盖，此处的设置不生效",

  "settings.model.group": "默认模型",
  "settings.model.groupDesc": "仅在启动或新建会话后应用；手动切换过的会话不会被覆盖。",
  "settings.model.model": "模型",
  "settings.model.current": "当前生效：{value}",
  "settings.model.notSpecified": "不指定（用 Pi 当前选择）",
  "settings.model.thinking": "思考等级",
  "settings.model.thinkingCurrent": "当前生效：{value}",
  "settings.model.promptGroup": "附加系统指令",
  "settings.model.promptGroupDesc":
    "追加到 Pi 原生提示词之后（落在 addendum 段），不会影响工具声明与行为规则。",
  "settings.model.promptPlaceholder": "例如：回答使用中文；改动前先读现有实现。",
  "settings.model.savePrompt": "保存指令",
  "settings.model.chars": "{n} 字符",
  "settings.model.softLimit": " / 建议 ≤ {limit}",
  "settings.model.tooLong": "偏长，会持续占用每次请求的上下文",
  "settings.model.savedHint": "已保存。重启 Pi 后生效（到「后端」页点「保存并重启 Pi」）。",

  "settings.interaction.inputGroup": "输入",
  "settings.interaction.inputGroupDesc": "输入框中 Shift+Enter 始终是换行。",
  "settings.interaction.sendKey": "发送键",
  "settings.interaction.sendKeyDesc": "Ctrl+Enter 适合习惯 Markdown 编辑器换行的用户。",
  "settings.interaction.escStops": "Esc 中止生成",
  "settings.interaction.escStopsDesc": "关闭后 Esc 不再打断正在进行的回答。",
  "settings.interaction.expandGroup": "默认展开",
  "settings.interaction.expandGroupDesc": "只影响新出现的卡片；手动展开/收起始终优先。",
  "settings.interaction.tools": "工具卡片默认展开",
  "settings.interaction.toolsDesc": "开启后自动展示参数与输出，信息密度更高。",
  "settings.interaction.thinking": "思考过程默认展开",
  "settings.interaction.thinkingDesc": "推理内容较长，默认收起更省空间。",

  // ---- 错误与提示 ----
  "error.renderTitle": "界面渲染出错",
  "error.renderDesc":
    "这是前端异常，不是 Pi 后端的问题。可以先重载界面；若持续出现，请把下面的信息附在问题里。",
  "error.reload": "重载界面",
  "error.retryRender": "重试渲染",
  "error.close": "关闭提示",
  "error.exitedBanner": "Pi 进程已退出。可在设置 › 后端点「保存并重启 Pi」恢复。",
  "error.compactionFailed": "上下文压缩失败，详情见 stderr 诊断。",
  "error.retryFailed": "自动重试失败。",

  "health.title": "找不到可用的 Pi",
  "health.fallback": "无法执行 pi 命令。",
  "health.install": "安装 Pi",
  "health.pathHint": "或在设置页指定路径",
  "health.pathHintValue": "设置 › 后端 › 可执行文件路径",
  "health.sessionDir": "会话目录：",
  "boot.connecting": "正在连接 Pi…",
  "boot.noWorkspace": "还没有历史会话",

  // ---- 主进程产生的错误（会显示在界面上）----
  "main.piPathMissing": '找不到 "pi" 可执行文件（"{exe}"）。请安装 Pi，或设置 PI_GUI_PI_PATH。',
  "main.piVersionFailed": '"{exe} --version" 执行失败：{detail}',
  "main.piStartFailed": "启动 Pi 失败：{detail}",
  "main.piStartNotFound":
    '无法启动 "pi"（{exe}）：可执行文件不在 PATH 上，或工作目录不存在。请检查安装，或在「设置 › 后端」核对可执行文件路径与工作目录。',
  "main.piExitedDuringStartup": "Pi 在启动阶段退出（code={code}）。{exe} 是可用的 Pi 安装吗？{stderr}",
  "main.piExitedDuringStartupSignal": "Pi 在启动阶段退出（code={code}，signal={signal}）。{stderr}",
  "main.transportAlreadyStarted": "传输层已经启动",
  "main.transportNotRunning": "Pi 进程未运行。",
  "main.cannotSend": "无法发送命令：Pi 进程未运行。",
  "main.unsupportedTarget": '不支持的传输目标 "{kind}"：本阶段仅实现 "local"。',
  "main.cwdMissing": "工作目录不存在：{path}（可在「设置 › 后端」修改）",
  "main.serviceNotReady": "主进程服务尚未初始化",
  "main.commandFailed": "{command} 执行失败",
  "main.commandTimeout": "{command} 在 {ms}ms 后超时",
  "main.commandRejected": "{command}：{detail}",
  "main.dialogPickFolder": "选择项目文件夹",
  "main.providerNameInvalid": "名称只能包含小写字母、数字与连字符",
  "main.providerBaseUrlInvalid": "Base URL 必须以 http:// 或 https:// 开头",
  "main.providerApiInvalid": "API 协议不在 Pi 支持的列表里",
  "main.providerModelsRequired": "至少填写一个模型 id",
  "main.notConnected": "Pi 进程未运行，无法修改运行时设置",
  "main.dialogPickButton": "选择",

  "main.wsEmptyPath": "路径不能为空",
  "main.wsNotAbsolute": "请填写绝对路径（以 / 开头）",
  "main.wsMkdirFailed": "无法创建目录：{detail}",
  "main.wsNotDirectory": "该路径不是目录",
  "main.wsCreateFailed": "目录不存在且无法创建",
  "main.wsNotWritable": "该目录不可写",

  "main.termDirMissing": "目录不存在：{path}",
  "main.termLaunchFailed": "启动 {bin} 失败：{detail}",
  "main.termNotFound": "未找到可用的终端模拟器（可设置 $TERMINAL 指定）",

  "main.appendPromptSaveFailed": "保存附加系统指令失败：{detail}",
  "main.defaultModelFailed": "应用默认模型失败：{detail}",
  "main.defaultThinkingFailed": "应用默认思考等级失败：{detail}",

  // ---- Pi 自身设置（§19）----
  "settings.nav.tools": "工具",
  "settings.nav.toolsHint": "工具集与运行时开关",
  "settings.nav.providers": "Provider",
  "settings.nav.providersHint": "自定义 endpoint 与密钥",

  "settings.tools.group": "工具集",
  "settings.tools.groupDesc": "勾选 agent 可用的工具，写入 Pi 的 defaultTools；改动需重启 Pi。",
  "settings.tools.builtin": "内置工具",
  "settings.tools.extension": "扩展工具",
  "settings.tools.extensionHint": "由已加载的扩展提供，不能在这里关闭。",
  "settings.tools.needsRestart": "工具集已保存，重启 Pi 后生效。",
  "settings.tools.corrupt": "配置文件损坏，已禁止写入：{path}（{error}）",

  "settings.runtime.group": "运行时开关",
  "settings.runtime.groupDesc": "通过 RPC 修改，立即生效，不写入配置文件。",
  "settings.runtime.steering": "引导消息投递",
  "settings.runtime.steeringDesc": "运行中插入的指令，是逐条投递还是一次性全部投递。",
  "settings.runtime.followUp": "跟进消息投递",
  "settings.runtime.followUpDesc": "本轮结束后追加的消息投递方式。",
  "settings.runtime.oneAtATime": "逐条",
  "settings.runtime.all": "全部",
  "settings.runtime.autoCompaction": "自动压缩上下文",
  "settings.runtime.autoCompactionDesc": "接近上下文上限时自动摘要压缩。",
  "settings.runtime.autoRetry": "自动重试",
  "settings.runtime.autoRetryDesc": "遇到限流或临时错误时自动重试。",

  "settings.providers.group": "自定义 Provider",
  "settings.providers.groupDesc":
    "接入 Pi 已支持的 API 协议（Ollama / vLLM / LM Studio / 代理）。写入 models.json 的 providers。",
  "settings.providers.empty": "还没有自定义 provider。",
  "settings.providers.add": "新增 Provider",
  "settings.providers.addTitle": "新增 Provider",
  "settings.providers.editTitle": "编辑 {name}",
  "settings.providers.edit": "编辑",
  "settings.providers.remove": "删除",
  "settings.providers.name": "名称",
  "settings.providers.nameDesc": "小写字母、数字与连字符；作为配置键，创建后不可改名。",
  "settings.providers.baseUrl": "Base URL",
  "settings.providers.baseUrlDesc": "兼容 endpoint 的地址，例如 http://localhost:11434/v1。",
  "settings.providers.api": "API 协议",
  "settings.providers.apiDesc": "Pi 需要知道用哪种协议与它对话。",
  "settings.providers.models": "模型 ID",
  "settings.providers.modelsDesc": "逗号或换行分隔，例如 qwen2.5-coder:7b。",
  "settings.providers.apiKey": "API Key",
  "settings.providers.apiKeyDesc": "推荐填 $ENV_NAME，从环境变量读取。",
  "settings.providers.apiKeyKeep": "留空表示保持现有密钥不变。",
  "settings.providers.clearKey": "清除现有密钥",
  "settings.providers.hasSecret": "已设置密钥",
  "settings.providers.hasSecretShort": "密钥",
  "settings.providers.plainKeyWarning":
    "明文密钥会以明文写入 models.json。更安全的做法是填 $ENV_NAME，把密钥放在环境变量里。",
  "settings.providers.plainKeyAck": "我知道这是明文，仍然保存",
  "settings.providers.needsRestart": "已保存，重启 Pi 后生效（模型会出现在模型列表里）。",
  "settings.providers.oauthGroup": "OAuth 登录",
  "settings.providers.oauthDesc": "OAuth 需要浏览器回调，请在终端执行下面命令（点击复制）。",

  // ---- 相对时间 ----
  "time.justNow": "刚刚",
  "time.minutesAgo": "{n} 分钟前",
  "time.hoursAgo": "{n} 小时前",
  "time.daysAgo": "{n} 天前",
} as const;

/** 由中文文案推导出的键集合；en-US 必须完整覆盖。 */
export type MessageKey = keyof typeof zhCN;

/** 英文文案。 */
const enUS: Record<MessageKey, string> = {
  "common.close": "Close",
  "common.cancel": "Cancel",
  "common.save": "Save",
  "common.copy": "Copy",
  "common.copied": "Copied",
  "common.loading": "Loading…",
  "common.unknown": "Unknown",
  "common.retry": "Retry",
  "common.none": "Not set",
  "common.decrease": "Decrease",
  "common.increase": "Increase",

  "titlebar.collapseSidebar": "Collapse sidebar",
  "titlebar.expandSidebar": "Expand sidebar",
  "titlebar.back": "Back",
  "titlebar.backTooltip": "Back to chat (Esc)",
  "titlebar.inspectPrompt": "View system prompt",
  "titlebar.settings": "Settings",
  "titlebar.openFolder": "Open folder",
  "titlebar.openFolderTooltip": "Show in file manager",
  "titlebar.generating": "Generating",
  "window.minimize": "Minimize",
  "window.maximize": "Maximize",
  "window.restore": "Restore",
  "window.close": "Close",

  "workspace.openTerminal": "Open in terminal",
  "workspace.openFolder": "Open in file manager",
  "workspace.copyPath": "Copy path",
  "workspace.copiedPath": "Path copied",

  "sidebar.newSession": "New session",
  "sidebar.newSessionInCurrent": "In current project",
  "sidebar.newSessionInOther": "In another project",
  "sidebar.newSessionInNewFolder": "New project folder…",
  "sidebar.noOtherProjects": "No other projects yet",
  "sidebar.noProjects": "No project selected",
  "sidebar.rename": "Rename",
  "sidebar.renameTitle": "Rename session",
  "sidebar.renameDesc": "The name is written to the session file and replaces the first-message preview.",
  "sidebar.renamePlaceholder": "e.g. Refactor auth module",
  "sidebar.emptyTitle": "No sessions yet",
  "sidebar.emptyHint": "Your first message will appear here",
  "sidebar.untitled": "Untitled session",
  "sidebar.unknownWorkspace": "Unknown workspace",
  "sidebar.newSessionBadge": "New session",

  "chat.emptyTitle": "Start working with Pi",
  "chat.emptyDesc":
    "Describe what you want done. Pi reads files, runs commands and proposes changes — tool calls and diffs stream into the conversation.",
  "chat.backToBottom": "Back to bottom",
  "chat.switchingWorkspace": "Switching project…",

  "composer.placeholder": "Tell Pi what to do…",
  "composer.placeholderStreaming": "Type a follow-up, handled after this run…",
  "composer.send": "Send",
  "composer.sendTooltip": "Send (Enter)",
  "composer.stop": "Stop generating",
  "composer.stopTooltip": "Stop generating (Esc)",
  "composer.sendKeyEnter": "Enter",
  "composer.sendKeyCtrlEnter": "Ctrl+Enter",
  "composer.hintSend": "{key} to send · Shift+Enter for newline",
  "composer.hintStop": "Esc to stop",
  "composer.queued": "Queued: {text}",

  "status.starting": "Starting",
  "status.ready": "Ready",
  "status.exited": "Exited",
  "status.error": "Error",
  "status.disconnected": "Disconnected",
  "status.generating": "Generating",
  "status.compacting": "Compacting",
  "status.throughputTitleLive": "Live estimate for the current run",
  "status.throughputTitleFinal": "Average of the last run (using Pi's timing)",
  "status.ctx": "ctx",
  "status.ctxTitle": "View token and cost breakdown",
  "status.model": "Model",
  "status.noModel": "No model",
  "status.contextWindow": "{size} context",
  "status.reasoningSupported": " · reasoning",
  "status.thinking": "Thinking",
  "status.thinkingLevels": "Thinking level",
  "status.themeLight": "Light",
  "status.themeDark": "Dark",
  "status.themeSystem": "System",
  "thinking.off": "Off",
  "thinking.minimal": "Minimal",
  "thinking.low": "Low",
  "thinking.medium": "Medium",
  "thinking.high": "High",
  "thinking.xhigh": "X-High",
  "thinking.max": "Max",

  "usage.title": "Session usage",
  "usage.input": "Input",
  "usage.output": "Output",
  "usage.cacheRead": "Cache read",
  "usage.cacheWrite": "Cache write",
  "usage.total": "Total tokens",
  "usage.cost": "Cost",
  "usage.messages": "Messages",
  "usage.asks": "{n} prompts",
  "usage.toolCalls": "Tool calls",
  "usage.results": "{n} results",
  "usage.context": "Context",
  "usage.notReady": "Usage not available yet",

  "thinking.streaming": "Thinking…",
  "thinking.title": "Thinking",
  "thinking.chars": "{n} chars",
  "tool.params": "Params",
  "tool.output": "Output",
  "tool.changes": "Changes",
  "tool.written": "Written content",
  "tool.lines": "{n} lines",
  "tool.truncated": "Output truncated",
  "tool.running": "Running",
  "tool.failed": "Failed",
  "tool.done": "Done",
  "tool.paramCount": "{n} params",
  "diff.created": "Created",
  "diff.title": "Diff",

  "prompt.title": "System prompt",
  "prompt.desc":
    "Effective content after replaying the session's system messages. Sections are merged by name, so this is exactly what the model sees.",
  "prompt.copyAll": "Copy all",
  "prompt.loading": "Loading…",
  "prompt.emptyTitle": "This session has no system prompt yet.",
  "prompt.emptyHint": "It is created after the first message — come back then.",
  "prompt.tools": "Active tools",
  "prompt.summary": "{sections} sections · {chars} characters",
  "prompt.addendumSource": "From Settings:",
  "prompt.section.preamble": "Base",
  "prompt.section.tools": "Tools",
  "prompt.section.rules": "Rules",
  "prompt.section.docs": "Docs",
  "prompt.section.addendum": "Addendum",
  "prompt.section.project_context": "Project context",
  "prompt.section.skills": "Skills",
  "prompt.section.cwd": "Working directory",

  "guide.title": "Pick a project first",
  "guide.desc":
    "Pi Cable needs to know which directory to work in. Sessions, file access and command execution all happen there, so this is a one-time setup.",
  "guide.pick": "Choose project folder…",
  "guide.manual": "Enter a path manually",
  "guide.confirm": "OK",
  "guide.recent": "Recent projects",
  "guide.manualPlaceholder": "/home/you/projects/my-app",

  "settings.nav.appearance": "Appearance",
  "settings.nav.appearanceHint": "Theme · text size · language",
  "settings.nav.backend": "Backend",
  "settings.nav.backendHint": "Pi path and session dir",
  "settings.nav.model": "Model",
  "settings.nav.modelHint": "Defaults and system prompt",
  "settings.nav.interaction": "Interaction",
  "settings.nav.interactionHint": "Send key and expansion",

  "settings.appearance.themeGroup": "Theme",
  "settings.appearance.themeGroupDesc": "Follows the system by default; the status bar has the same switch.",
  "settings.appearance.theme": "Palette",
  "settings.appearance.themeDesc": "Dark suits long sessions, light suits bright rooms.",
  "settings.appearance.themeLight": "Light",
  "settings.appearance.themeDark": "Dark",
  "settings.appearance.themeSystem": "System",

  "settings.appearance.language": "Language",
  "settings.appearance.languageDesc": "Applies immediately, no restart needed.",
  "settings.appearance.languageSystem": "System",
  "settings.appearance.languageZh": "简体中文",
  "settings.appearance.languageEn": "English",

  "settings.appearance.fontGroup": "Text size",
  "settings.appearance.fontGroupDesc": "Only affects the reading area, not controls.",
  "settings.appearance.fontMessage": "Message body",
  "settings.appearance.fontMessageDesc": "Inline size for Markdown body and lists.",
  "settings.appearance.fontCode": "Code blocks",
  "settings.appearance.fontCodeDesc": "Monospace size for code and tool output.",

  "settings.backend.group": "Pi process",
  "settings.backend.groupDesc": "Read only when the process starts — restart Pi after changing these.",
  "settings.backend.piPath": "Executable path",
  "settings.backend.piPathDesc": "Leave empty to use `pi` from PATH.",
  "settings.backend.piPathPlaceholder": "Empty = use PATH",
  "settings.backend.sessionDir": "Session directory",
  "settings.backend.sessionDirDesc": "Empty = ~/.pi/agent/sessions. Used to list past sessions.",
  "settings.backend.sessionDirPlaceholder": "Empty = default directory",
  "settings.backend.cwd": "Working directory",
  "settings.backend.cwdDesc": "Root for the agent's file access. Empty = the app's launch directory.",
  "settings.backend.cwdPlaceholder": "Empty = launch directory",
  "settings.backend.save": "Save",
  "settings.backend.probe": "Test",
  "settings.backend.saveAndRestart": "Save and restart Pi",
  "settings.backend.needsRestart":
    "Saved. Changes take effect after restarting Pi — restarting interrupts the current conversation.",
  "settings.backend.overridden": "Overridden by {envVar}; this value is ignored",

  "settings.model.group": "Default model",
  "settings.model.groupDesc": "Applied on start or new session only; manual choices are never overridden.",
  "settings.model.model": "Model",
  "settings.model.current": "Active: {value}",
  "settings.model.notSpecified": "Not set (use Pi's current)",
  "settings.model.thinking": "Thinking level",
  "settings.model.thinkingCurrent": "Active: {value}",
  "settings.model.promptGroup": "Additional system prompt",
  "settings.model.promptGroupDesc":
    "Appended after Pi's own prompt (the addendum section). Tool declarations and rules are untouched.",
  "settings.model.promptPlaceholder": "e.g. Answer in Chinese; read the existing code before editing.",
  "settings.model.savePrompt": "Save prompt",
  "settings.model.chars": "{n} characters",
  "settings.model.softLimit": " / suggested ≤ {limit}",
  "settings.model.tooLong": "Long — it consumes context on every request",
  "settings.model.savedHint": "Saved. Restart Pi to apply (Settings › Backend › Save and restart Pi).",

  "settings.interaction.inputGroup": "Input",
  "settings.interaction.inputGroupDesc": "Shift+Enter always inserts a newline.",
  "settings.interaction.sendKey": "Send key",
  "settings.interaction.sendKeyDesc": "Ctrl+Enter suits people used to Markdown editors.",
  "settings.interaction.escStops": "Esc stops generation",
  "settings.interaction.escStopsDesc": "When off, Esc no longer interrupts an answer.",
  "settings.interaction.expandGroup": "Expanded by default",
  "settings.interaction.expandGroupDesc": "Only affects new cards; manual toggles always win.",
  "settings.interaction.tools": "Tool cards expanded",
  "settings.interaction.toolsDesc": "Shows params and output automatically — denser but noisier.",
  "settings.interaction.thinking": "Thinking blocks expanded",
  "settings.interaction.thinkingDesc": "Reasoning is long; collapsed saves space.",

  "error.renderTitle": "UI failed to render",
  "error.renderDesc":
    "This is a frontend error, not a Pi backend problem. Try reloading; if it persists, include the details below in a report.",
  "error.reload": "Reload UI",
  "error.retryRender": "Retry render",
  "error.close": "Dismiss",
  "error.exitedBanner": "The Pi process exited. Use Settings › Backend › Save and restart Pi.",
  "error.compactionFailed": "Context compaction failed — see the stderr diagnostics.",
  "error.retryFailed": "Automatic retry failed.",

  "health.title": "No working Pi found",
  "health.fallback": "Could not run the pi command.",
  "health.install": "Install Pi",
  "health.pathHint": "Or set the path in Settings",
  "health.pathHintValue": "Settings › Backend › Executable path",
  "health.sessionDir": "Session directory:",
  "boot.connecting": "Connecting to Pi…",
  "boot.noWorkspace": "No sessions yet",

  "main.piPathMissing": 'Could not find the "pi" executable ("{exe}"). Install Pi or set PI_GUI_PI_PATH.',
  "main.piVersionFailed": '"{exe} --version" failed: {detail}',
  "main.piStartFailed": "Failed to start Pi: {detail}",
  "main.piStartNotFound":
    'Could not start "pi" ({exe}): the executable is not on PATH, or the working directory does not exist. Check the install, or verify both paths in Settings › Backend.',
  "main.piExitedDuringStartup": "Pi exited during startup (code={code}). Is {exe} a working Pi install? {stderr}",
  "main.piExitedDuringStartupSignal": "Pi exited during startup (code={code}, signal={signal}). {stderr}",
  "main.transportAlreadyStarted": "Transport already started",
  "main.transportNotRunning": "The Pi process is not running.",
  "main.cannotSend": "Cannot send a command: the Pi process is not running.",
  "main.unsupportedTarget": 'Unsupported transport target "{kind}". Only "local" is implemented in this milestone.',
  "main.cwdMissing": "Working directory does not exist: {path} (change it in Settings › Backend)",
  "main.serviceNotReady": "Main-process services are not initialized",
  "main.commandFailed": "{command} failed",
  "main.commandTimeout": "{command} timed out after {ms}ms",
  "main.commandRejected": "{command}: {detail}",
  "main.dialogPickFolder": "Choose a project folder",
  "main.providerNameInvalid": "Name may only contain lowercase letters, digits and hyphens",
  "main.providerBaseUrlInvalid": "Base URL must start with http:// or https://",
  "main.providerApiInvalid": "That API protocol is not supported by Pi",
  "main.providerModelsRequired": "Add at least one model id",
  "main.notConnected": "Pi is not running, cannot change runtime settings",
  "main.dialogPickButton": "Choose",

  "main.wsEmptyPath": "Path cannot be empty",
  "main.wsNotAbsolute": "Please provide an absolute path (starting with /)",
  "main.wsMkdirFailed": "Could not create the directory: {detail}",
  "main.wsNotDirectory": "That path is not a directory",
  "main.wsCreateFailed": "The directory does not exist and could not be created",
  "main.wsNotWritable": "That directory is not writable",

  "main.termDirMissing": "Directory does not exist: {path}",
  "main.termLaunchFailed": "Failed to launch {bin}: {detail}",
  "main.termNotFound": "No terminal emulator found (set $TERMINAL to choose one)",

  "main.appendPromptSaveFailed": "Failed to save the additional system prompt: {detail}",
  "main.defaultModelFailed": "Failed to apply the default model: {detail}",
  "main.defaultThinkingFailed": "Failed to apply the default thinking level: {detail}",

  // ---- Pi's own settings (§19) ----
  "settings.nav.tools": "Tools",
  "settings.nav.toolsHint": "Tools and runtime switches",
  "settings.nav.providers": "Providers",
  "settings.nav.providersHint": "Custom endpoints and keys",

  "settings.tools.group": "Tool set",
  "settings.tools.groupDesc":
    "Choose which tools the agent may use; written to Pi's defaultTools. Restart Pi to apply.",
  "settings.tools.builtin": "Built-in tools",
  "settings.tools.extension": "Extension tools",
  "settings.tools.extensionHint": "Provided by loaded extensions; cannot be disabled here.",
  "settings.tools.needsRestart": "Tool set saved. Restart Pi to apply.",
  "settings.tools.corrupt": "Config file is corrupt; writing is disabled: {path} ({error})",

  "settings.runtime.group": "Runtime switches",
  "settings.runtime.groupDesc": "Changed over RPC — effective immediately, not persisted.",
  "settings.runtime.steering": "Steering delivery",
  "settings.runtime.steeringDesc": "Whether mid-run instructions are delivered one at a time or all at once.",
  "settings.runtime.followUp": "Follow-up delivery",
  "settings.runtime.followUpDesc": "How messages queued after this run are delivered.",
  "settings.runtime.oneAtATime": "One at a time",
  "settings.runtime.all": "All",
  "settings.runtime.autoCompaction": "Auto-compact context",
  "settings.runtime.autoCompactionDesc": "Summarize history when the context window fills up.",
  "settings.runtime.autoRetry": "Auto-retry",
  "settings.runtime.autoRetryDesc": "Retry automatically on rate limits and transient errors.",

  "settings.providers.group": "Custom providers",
  "settings.providers.groupDesc":
    "Connect endpoints that speak a protocol Pi supports (Ollama / vLLM / LM Studio / proxies). Written to models.json.",
  "settings.providers.empty": "No custom provider yet.",
  "settings.providers.add": "Add provider",
  "settings.providers.addTitle": "Add provider",
  "settings.providers.editTitle": "Edit {name}",
  "settings.providers.edit": "Edit",
  "settings.providers.remove": "Remove",
  "settings.providers.name": "Name",
  "settings.providers.nameDesc": "Lowercase letters, digits and hyphens; used as the config key and cannot be renamed.",
  "settings.providers.baseUrl": "Base URL",
  "settings.providers.baseUrlDesc": "Endpoint address, e.g. http://localhost:11434/v1.",
  "settings.providers.api": "API protocol",
  "settings.providers.apiDesc": "Pi needs to know which protocol to speak.",
  "settings.providers.models": "Model IDs",
  "settings.providers.modelsDesc": "Comma or newline separated, e.g. qwen2.5-coder:7b.",
  "settings.providers.apiKey": "API key",
  "settings.providers.apiKeyDesc": "Prefer $ENV_NAME to read the key from the environment.",
  "settings.providers.apiKeyKeep": "Leave empty to keep the current key.",
  "settings.providers.clearKey": "Clear the existing key",
  "settings.providers.hasSecret": "Key is set",
  "settings.providers.hasSecretShort": "key",
  "settings.providers.plainKeyWarning":
    "A plaintext key is written to models.json in the clear. Safer: use $ENV_NAME and keep the key in the environment.",
  "settings.providers.plainKeyAck": "I understand it is plaintext; save anyway",
  "settings.providers.needsRestart": "Saved. Restart Pi to apply (models appear in the model list).",
  "settings.providers.oauthGroup": "OAuth sign-in",
  "settings.providers.oauthDesc":
    "OAuth needs a browser callback, so run the command in a terminal (click to copy).",

  "time.justNow": "just now",
  "time.minutesAgo": "{n} min ago",
  "time.hoursAgo": "{n} h ago",
  "time.daysAgo": "{n} d ago",
};

/** 语言 → 字典。 */
const DICTIONARIES: Record<Language, Record<MessageKey, string>> = {
  "zh-CN": zhCN,
  "en-US": enUS,
};

/** 插值参数：`{name}` 形式的占位符。 */
export type MessageParams = Record<string, string | number>;

/**
 * 翻译一条文案。
 *
 * 占位符用 `{name}`；未提供的参数保持原样（便于发现漏传，而不是显示 undefined）。
 *
 * @param language 目标语言。
 * @param key 文案键。
 * @param params 插值参数。
 * @returns 已翻译并插值的文本。
 */
export function translate(language: Language, key: MessageKey, params?: MessageParams): string {
  const template = DICTIONARIES[language][key] ?? DICTIONARIES["zh-CN"][key] ?? key;
  if (!params) return template;

  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = params[name];
    return value === undefined ? match : String(value);
  });
}

/**
 * 把语言设置解析为具体语言。
 *
 * `system` 时按系统语言判断：以 `zh` 开头用简体中文，其余一律英文
 * （英文是国际默认，比猜测其他语种更稳）。
 *
 * @param setting 配置中的语言设置。
 * @param systemLocale 系统 locale，例如 `app.getLocale()` 或 `navigator.language`。
 * @returns 实际使用的语言。
 */
export function resolveLanguage(setting: LanguageSetting, systemLocale: string): Language {
  if (setting === "zh-CN" || setting === "en-US") return setting;
  return systemLocale.toLowerCase().startsWith("zh") ? "zh-CN" : "en-US";
}

/** 供设置页展示的语言选项。 */
export const LANGUAGE_OPTIONS: LanguageSetting[] = ["system", "zh-CN", "en-US"];
