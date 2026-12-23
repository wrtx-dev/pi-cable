# Pi Cable 对 Pi 的嵌入型更改（审核用）

> 目的：把「本应用在 Pi 自己的配置、运行时行为与工具上做的所有改动」集中成一份可核对的清单，
> 供决策「哪些保留、哪些收紧、哪些要写进文档」。
>
> 范围：只统计**会影响 Pi** 的更改。应用自己的 `config.json`（主题、字号、`piPath` 等）
> 不在本清单内，但两者交叉处（`piPath` / `sessionDir` / 模型覆盖）会标注出来。
>
> 证据约定：每条都给出 `文件:行号`，行号对应提交 `7038e3d`。代码是唯一真源；
> 若本文与 `AGENTS.md` 冲突，本文在「不一致清单」里点名。
>
> **红线条目（2026-12-02 收尾状态）**：`AGENTS.md` §0 的红线已落地 ——
> 应用**不再写** Pi 的任何配置文件与配置目录。
> - **已移除（本文记录的是移除前的现状，作为历史证据）**：§1–§4 的全部配置文件写入
>   （`settings.json` / `models.json` / `mcp.json`），以及 §11 例外里的 `/import`
>   （复制进 `<agentDir>/sessions`）。
> - **保留且允许**：§5 启动参数、§6 的只读与内存型 RPC、§6 的四个 RPC setter
>   （落盘方是 Pi，§0.2 第 6 条）、§10 的 `pi install/remove` 与 `pi mcp login/logout`
>   （用户显式触发，§0.2 第 5 条）。
> - 现状由 `src/main/redline.test.ts` 守护（源码扫描：禁止写入口、限制 `pi` 子命令白名单）。
>
> 文中的风险清单（§12）保留，用于说明「为什么当时要移除」；对应待办（若有）见 `TODO.md`。

> 检索基线：`grep -rn "writeFile\|rename\|copyFile" src/main` 全仓只有
> `pi-agent-config.ts`（Pi 配置）、`config-store.ts`（应用配置）、`system-prompt.ts`（userData）、
> `export-session.ts` / `index.ts`（会话文件）的写入点。`import-session.ts` 已随 M58 删除。

---

## 0. 结论摘要（三类嵌入 + 一个前提）

| 类别 | 嵌入方式 | 是否改变 Pi 的持久状态 | 代表性位置 |
|---|---|---|---|
| A. 直接写 Pi 配置文件 | `writePreserving`（读改写、原子写、0600、首次备份） | **是**：`settings.json` / `models.json` / `mcp.json`（用户级与项目级） | `pi-agent-config.ts:110-139` |
| B. 启动参数 | `spawn("pi", ["--mode","rpc", "--session-dir", …, "--append-system-prompt", …])` | **是（间接）**：决定 Pi 读写哪个会话目录、prompt 里多出 `addendum` 段 | `pi-service.ts:250-255`、`pi-transport.ts:205` |
| C. 运行时 RPC / CLI | `set_steering_mode` 等 setter、`compact`、`set_session_name`、`bash`、`pi install/remove`、`pi mcp login/logout` | **部分是**：其中四个开关由 **Pi 自己**落盘；`install/remove` 改 Pi 的 `packages`；登录改 Pi 的凭据存储 | `pi-service.ts:1261-1275`、`pi-skills.ts:288-335`、`pi-mcp.ts:409-452` |

> **前提（必须先认可）**：只要通过 `pi --mode rpc` 起子进程并在同一 agent 目录下工作，
> 「改 Pi 的 settings.json」就是 Pi 与 GUI 共享的唯一契约面。应用能做的只有
> **只改自己负责的键、保留其余、原子写、失败不写**——这四条已经实现（见 §1），
> 但**没有自动化测试**（见 §12）。

---

## 1. 唯一写入口与写入纪律

| 纪律 | 实现 | 说明 |
|---|---|---|
| 唯一写入口 | `pi-agent-config.ts:110-139` `writePreserving()` | 全仓对 Pi 配置的写入只有 7 处调用，全部走它 |
| 损坏即拒写 | `pi-agent-config.ts:114-119` | `JSON` 解析失败 / 顶层不是对象 → 抛「配置文件损坏，已拒绝写入」，原文件不动 |
| 保留未知字段 | `pi-agent-config.ts:121-122` + 各调用方 `{ ...current }` | 只增删自己负责的键 |
| 建父目录 | `pi-agent-config.ts:126` | 项目级 `.pi/` 不存在时会创建 |
| 备份 | `pi-agent-config.ts:84-100`，调用 `:127` | `<name>.bak`，**只在首次写入时创建**，之后不再刷新；备份失败不阻断写入 |
| 原子写 | `pi-agent-config.ts:130-133` | 临时文件 `<path>.tmp-<pid>` → `rename` |
| 权限 | `:132` 创建即 `0600`，`:136` rename 后再 `chmod 0600` | 因为 `models.json` 可能含明文 `apiKey` |
| 副作用 | `:132` | `JSON.stringify(…, 2)` + 尾随换行：**会重排键顺序、丢注释、统一缩进**；并把 Pi 创建的 `0644` 改成 `0600` |

**已知缺口（未修）**：`fileExists()`（`:147`）与 `cleanupTempFiles()`（`:159`）**全仓无调用** →
进程被强杀时残留的 `settings.json.tmp-<pid>` 不会被清理。

---

## 2. `<agentDir>/settings.json`：应用写的键

`agentDir` = `PI_GUI_AGENT_DIR` 或 `~/.pi/agent`（`pi-agent-config.ts:36-39`）。

| 写入键 | 写入位置 | 界面入口 | 校验 / 取值 | 删除语义 | 生效 |
|---|---|---|---|---|---|
| `defaultTools` | `pi-settings.ts:154-158` | 设置 › 工具 › 内置工具勾选 + 保存 | `string[]`；`trim` → 去重 → **排序**（`toDefaultTools`，`pi-settings.ts:124-127`）；**不校验工具名** | 空数组 → `delete draft.defaultTools`（回落到 Pi 默认集 `read/bash/edit/write`） | 重启 Pi |
| `compaction.reserveTokens` | `pi-settings.ts:175-176` | 设置 › 工具 › 上下文 › 输入框 | 必须 `Number.isFinite && >= 0`，否则抛 `main.invalidTokenCount`；`Math.round` | 不提交该键（`ToolsSettings.tsx:404-407`） | 重启 Pi |
| `compaction.keepRecentTokens` | `pi-settings.ts:177-178` | 同上 | 同上 | 同上 | 重启 Pi |
| `compaction.enabled` | `pi-settings.ts:161-162` | **无界面入口**（grep 只命中 reserve/keepRecent） | `boolean` 原样写 | 无删除路径 | 重启 Pi |
| `enabledModels` | `pi-settings.ts:182-186` | 设置 › 工具 › 上下文 › 逗号分隔文本框 | 逐项 `trim` + 过滤空串；**无 glob / 格式校验** | 空数组 → `delete` | 重启 Pi |
| `notices.cacheMisses` | `pi-settings.ts:188-193` | 设置 › 工具 › 上下文 › 三个 Toggle | 仅接受 `boolean`，非布尔静默丢弃；**`notices` 的键名无白名单** | 无 | 重启 Pi |
| `notices.cacheWarming` | 同上 | 同上 | 同上 | 无 | 重启 Pi |
| `notices.compactionCosts` | 同上 | 同上 | 同上 | 无 | 重启 Pi |
| `enableSkillCommands` | `pi-skills.ts:239-242` | 设置 › 技能 › 总开关 | `boolean` 原样写 | 无 | 重启 Pi |
| `skills` | `pi-skills.ts:257-274` | 设置 › 技能 › 逐项 Toggle | 禁用 = 追加 `-<绝对路径>`；启用 = 过滤该条目；其余条目原样保留；路径经 IPC 校验（`index.ts:425-430`） | 结果为空 → `delete draft.skills` | 重启 Pi |

IPC 入口：`index.ts:395-398`（GET/UPDATE）、`:422-430`（skills）；preload 不额外校验。

### 2.1 只读展示的键（不写）

`defaultProvider` / `defaultModel` / `defaultThinkingLevel`（`pi-settings.ts:84-89`）、
`compaction.*` / `notices.*` / `defaultTools` / `enabledModels` 的读取视图（`:62-95`）、
损坏态（`:102-116`，界面据此禁用写入）。

### 2.2 **Pi 写、应用不写**的键（边界）

| 键 | 谁写 | 证据 |
|---|---|---|
| `steeringMode` / `followUpMode` / `retry.enabled` / `compaction.enabled` | **Pi**（由 RPC setter 触发） | `pi-service.ts:1261-1275`；UI 提示 `i18n.ts:704` |
| `packages` | **Pi**（`pi install/remove`） | `pi-skills.ts:282` 注释「不自己维护」 |
| `lastChangelogVersion` / `extensionChangelogVersions` | Pi | 应用只用 `{ ...current }` 透传 |

> 风险：`compaction.enabled` 在应用侧**存在可写路径**（`pi-settings.ts:162`）而**无 UI 调用**。
> 一旦将来接线，就会与 Pi 的 `set_auto_compaction` 写同名键（§19.2 明令禁止）。

---

## 3. `<agentDir>/models.json`：`providers` 段

| 项 | 位置 | 说明 |
|---|---|---|
| 写入函数 | `pi-settings.ts:330-360`（新增/更新）、`:365-374`（删除） | 经 `writePreserving` |
| 写入字段 | `pi-settings.ts:336-350` | `{ ...existing, baseUrl, models }`；`api` 仅非空时写；`apiKey` 三态（`undefined` 保留 / `""` 清除 / 其它明文写） |
| 校验 | `:305-318` | `name` `^[a-z0-9][a-z0-9-]*$`；`baseUrl` `^https?://.+`；`api` 白名单；`models` 非空且无空项 |
| 保留未知字段 | `:336`、`:337` + 视图里的 `unknownKeys`（`:267-271`） | provider 级未知键（`headers`/`compat` 等）保留 |
| apiKey 不回显 | `:223-227`（`$VAR` / `${VAR}` / `!cmd` 视为可回显）、`:258-262` | 界面 `type=password`；编辑留空 = 保持原样；明文写入前必须勾选确认（`ProviderSettings.tsx:374-388`） |
| 生效 | 重启 Pi | `ProviderSettings.tsx:160` |
| 当前可见性 | `SettingsView.tsx:42` `SHOW_PROVIDER_SETTINGS = false` | 面板从导航隐藏，IPC 仍在 |

> **风险（配置丢失）**：`models: input.models.map((id) => ({ id }))`（`:339`）会**整体替换**
> models 数组，而视图只提取 `id`（`:249-257`）。因此 provider 条目内**模型级字段**
> （`name` / `contextWindow` / `maxTokens` / `cost` / `thinkingLevelMap` 等）在界面保存后会被丢弃。
> 这与 §19.3「未知嵌套结构一律保留」相违，是目前最实质的一处写入风险。

---

## 4. `mcp.json`（用户级与项目级）

| 操作 | 位置 | 目标文件 | 写入内容 |
|---|---|---|---|
| 新增 / 编辑 | `pi-mcp.ts:210-272`（写 `:221-271`） | `:218-219`：`scope === "project" && workspace ? projectMcpPath : userMcpPath` | `mcpServers[name]`：`command`/`args`/`url`/`env`/`headers`/`description`/`exposure`/`toolExposure`/`timeout`/`enabled` |
| 开关 / exposure | `pi-mcp.ts:285-312`（写 `:299-311`） | `:296-297`：写回条目**原本所在文件** | `enabled`（`:302`）、`exposure`（空串 → delete，`:303-306`） |
| 删除 | `pi-mcp.ts:321-341`（写 `:330-339`） | `:327-328`：按条目原 scope | `delete mcpServers[name]` |
| 校验 | `:170-178` | — | `name` `^[A-Za-z0-9_-]+$`；stdio 要求 `command`；http 要求 `url` 为 http(s) |
| 值不回显 | `:39-42`、`:70-107` | — | `env`/`headers` 的**值**永不回传，只给键名与 `hasSecret`；间接值（`${ENV}` / `!cmd`）可回显 |
| 生效 | 重启 Pi | `McpSettings.tsx:190` | 仅文字提示，**没有「保存并重启」按钮** |

> 风险：
> 1. `scope=project` 但 `workspace` 为空时**静默降级写用户级**（`:218-219`），与「项目级条目不得被搬到用户级」的设计意图相悖。
> 2. `removeMcpServer` 找不到条目时仍会写盘（`:330`），会在磁盘上**新建** `{ "mcpServers": {} }`。
> 3. `exposure` / `toolExposure` 主进程**零校验**，可写入 Pi 不认识的枚举值。
> 4. `enabled` 每次保存必写（`:268`），把「未设置（默认启用）」变成显式 `true`，产生 diff 噪音。

---

## 5. 启动参数（`pi --mode rpc` 之外）

| 参数 | 位置 | 触发条件 | 效果 |
|---|---|---|---|
| `--mode rpc` | `pi-transport.ts:121` | 恒定 | 唯一集成方式 |
| `--session-dir <dir>` | `pi-service.ts:254-255` | 配置了 `backend.sessionDir` 或 `PI_GUI_SESSION_DIR` | 让 Pi **真的**写进界面配置的目录；为空则不传（回落到 Pi 默认） |
| `--append-system-prompt <abs>` | `pi-service.ts:250`、`344-347` | `<userData>/system-prompt-append.md` **存在且 trim 后非空**（`system-prompt.ts:110-113`） | 用户文本落到 prompt 的 `addendum` 段；既存段（`preamble`/`tools`/`rules`）不变 |
| cwd | `pi-transport.ts:209-214` | 由 workspace 决议（§7.10） | Pi 的工作目录 = 会话归属 |
| env | `pi-transport.ts:213` | **全量继承 `process.env`** | `PI_CODING_AGENT_DIR` 等会传导给 Pi；`PI_GUI_*` 也一并进入子进程（Pi 不读） |

**明确不传**：`--no-session`（会让会话不落盘，与侧边栏冲突，`pi-transport.ts:108-120`）、
`--system-prompt`（实测会删掉 `tools`/`rules` 段，`system-prompt.ts:13-15`）。

附加指令文件的写入：`system-prompt.ts:84-99`（临时文件 + rename）；清空即删文件；
长度是 **8000 字符软上限**（`ModelSettings.tsx:32`），**主进程不截断也不校验**。

---

## 6. 运行时 setter：谁落盘、谁只在内存

| setter | 调用点 | 界面 | 落盘方 | 生效 |
|---|---|---|---|---|
| `set_steering_mode` | `pi-service.ts:1262-1264` | 工具页 › 运行时开关 | **Pi** → `settings.json` 的 `steeringMode` | 立即 |
| `set_follow_up_mode` | `:1265-1267` | 同上 | **Pi** → `followUpMode` | 立即 |
| `set_auto_compaction` | `:1268-1270` | 同上 | **Pi** → `compaction.enabled` | 立即 |
| `set_auto_retry` | `:1271-1273` | 同上 | **Pi** → `retry.enabled`；`get_state` **不回报**，应用用本地镜像（`pi-service.ts:160,1249,452`） | 立即 |
| `set_model` / `set_thinking_level` | `:1099-1101` / `:1152-1154`；启动时 `applyDefaultModel`（`:357-374`） | 输入框选择器 / 循环快捷键 | 只改 Pi 进程内存 | 立即 |
| `cycle_model` / `cycle_thinking_level` | `:1120-1124` / `:1143-1146` | 快捷键 | 同上 | 立即 |
| `set_session_name` | `:1063-1065`（IPC 先 `sanitizeSessionName`） | 侧边栏重命名 | **Pi** → 会话 `.jsonl` 追加 `session_info` | 立即 |
| `compact`（±`customInstructions`） | `:1367-1380` | 状态栏 / 确认框 / `/` 面板 | **Pi** → 会话文件里的 `compaction` entry | 立即 |

**与应用 `config.json` 的优先级**：启动模型 / 思考等级以**应用配置为准**（`start()` 末尾无条件
`set_model` / `set_thinking_level`）；Pi 的 `defaultProvider/defaultModel/defaultThinkingLevel`
**只读展示、不写**（`pi-settings.ts:84-89`）。

> 风险：
> 1. `RUNTIME_UPDATE` 只作用于**活动运行时**（`index.ts:399-406`）→ 多会话并行时别的子进程保留旧值。
> 2. `autoRetryEnabled` 是本地镜像，进程重启回 `true`（`pi-service.ts:452`）→ 若 Pi 侧真为 `false`，界面会谎报「开」。
> 3. 文档与 UI 文案自相矛盾（见 §11 第 1 条）。

---

## 7. 工具集（`defaultTools`）

| 关注点 | 位置 | 说明 |
|---|---|---|
| 展示「当前生效工具」 | `ToolsSettings.tsx:36-42,63-67` ← `piApi.getSystemPrompt()` | 用**重放后的真值**（`get_entries` → `buildSystemPromptView`，`system-prompt.ts:118-180`），不读配置猜 |
| 内置 / 扩展分组 | `ToolsSettings.tsx:161-165` | 内置基线 `BUILTIN_DEFAULT_TOOLS = ["read","bash","edit","write"]`（`pi-settings.ts:22`） |
| 勾选起点 | `ToolsSettings.tsx:94-97` | `selected ?? 配置值 ?? 当前生效清单（含扩展工具）` |
| 写入形态 | `pi-settings.ts:124-127` | **显式全量裸名字**（去重 + 排序），**从不写 `+name` / `-name`** |
| 空集语义 | `pi-settings.ts:156` | 空数组 → **删除** `defaultTools` → Pi 回落到内置默认集 |
| 扩展工具只读 | `ToolsSettings.tsx:178-196` + 文案 `i18n.ts:562` | 渲染为不可点的 span |

> 风险：
> 1. **勾掉全部 ≠ 关闭全部**：清空勾选会 `delete defaultTools`，agent 反而回到「全开」。
> 2. **扩展工具会被写进 `defaultTools`**：`currentSelection` 含 `activeTools`（含扩展注册的工具），
>    点「保存工具集」即把它们固化进 `settings.json` —— 与 §19.4「扩展工具只读、不可写入」矛盾。
> 3. **禁用 `read` / `bash` 没有二次确认**，也没有「至少保留一个读工具」约束（§19.4 承诺有）。
> 4. 文档声称会生成 `["-write"]` 形态（§19.4），代码永远全量裸名字。

---

## 8. prompt 注入与上下文

| 项 | 位置 | 说明 |
|---|---|---|
| `@file` 展开 | `index.ts:765-783` → `file-mentions.ts:296-313` | 主进程把 `@路径` 换成 `<file name="绝对路径">\n内容\n</file>`（与 Pi TUI 一致） |
| 单文件 / 总量上限 | `file-mentions.ts:46,49` | 256KB / 512KB；越界**保留原 token** 并写 stderr |
| 越界与二进制 | `file-mentions.ts:216-254` | `resolve`+`relative` 拒绝逃逸，`realpath` 二次校验；前 8KB 含 NUL 视为二进制 |
| 生效入口 | `index.ts:775-783` | `prompt` / `steer` / `follow_up`；`bash` **不展开**（`:790-802`） |
| `!command` | `lib/bash-input.ts:28-34` → `index.ts:790-802` → `pi-service.ts:857-874` | 用户直执行；命令超 8000 字符**拒绝**；超时 30 分钟 |
| bash 输出进上下文 | Pi 侧写 `bashExecution` 消息 | 应用运行中渲染本地 `BashCard`，正常结束后追加本地 `bashExecution` 条目（与历史同构，`getMessages()` 历史重建能读回）（`shared/types.ts:201-206`） |
| `addendum` 段来源 | `system-prompt.ts:9-11` | 来自 `--append-system-prompt`，`SystemPromptDialog` 标注「来自设置页的附加指令」 |

> 风险：`@` 展开是**串行阻塞式** `readFile`；`MAX_TOTAL_BYTES` 用 `stat().size` 计数而非实际读取字节；
> 自定义压缩指令被**静默截断**到 8000 字符（`index.ts:961-972`），与 `!command` 的「超长拒绝」策略不一致。

---

## 9. 环境变量

| 变量 | 读取点 | 影响 | 是否传导给 Pi 子进程 |
|---|---|---|---|
| `PI_GUI_PI_PATH` | `pi-transport.ts:201`、`pi-cli.ts:54`、`probe.ts:23`、`config-store.ts:450,474` | 决定用哪个可执行文件 | 只影响本应用选的 exe（变量本身也随 env 传给子进程，但 Pi 不读） |
| `PI_GUI_SESSION_DIR` | `session-index.ts:36-38`、`config-store.ts:453,475`、`pi-service.ts:254` | 列表扫描根 + Pi 落盘目录 | **是**（显式 `--session-dir`） |
| `PI_GUI_AGENT_DIR` | `pi-agent-config.ts:36-39`、`pi-mcp.ts:24`、`pi-skills.ts:40,174` | 只改**本应用读写哪份配置** | **否**（`pi-cli.ts:10-13,56` 明确不加 `--agent-dir`；Pi 1.7.0 子命令判它未知选项） |
| `PI_CODING_AGENT_DIR`（隐含） | 应用**只读跟随**（与 `PI_GUI_AGENT_DIR` 一起构成双根） | 这是**唯一**能真正让 Pi 换配置目录的途径；守卫与只读视图都认它 | **是**（Pi 自己读） |

> 风险：设置 `PI_GUI_AGENT_DIR` 时，GUI 编辑的是 A 目录，Pi 与 `pi install/mcp login` 作用于
> 真实 `~/.pi/agent`（B 目录）→ 「改了没生效」。这已在 `AGENTS.md:1840-1846` 记录，
> 但 §19.8 验收项 8 与 `PROGRESS.md` 早期记录仍写着相反的断言（见 §11 第 2 条）。

---

## 10. CLI 副作用

统一封装 `pi-cli.ts:53-140`：`spawn` 数组传参、默认 30s 超时后 `SIGKILL`、输出上限 256KB、
**不加 `--agent-dir`**。

| 动作 | 位置 | 命令 | 会改 Pi 的什么 | 外部副作用 |
|---|---|---|---|---|
| 安装技能/包 | `pi-skills.ts:288-315` | `pi install <source>` | **Pi 写** `settings.json` 的 `packages` + 包本体落盘 | 拉 npm/git |
| 卸载 | `pi-skills.ts:318-335` | `pi remove <source>` | 同上（删条目） | 视来源而定 |
| MCP 探测 | `pi-mcp.ts:349-402` | `pi mcp list --json` | 只读配置，但会刷新 OAuth token / 写 `mcp.log` | **真的连接**（npx 子进程 / HTTP） |
| MCP 登录 | `pi-mcp.ts:409-430` | `pi mcp login <name>` | Pi 的凭据存储 | 打开浏览器 + 回调；可取消 |
| MCP 登出 | `pi-mcp.ts:437-452` | `pi mcp logout <name>` | 删 Pi 侧凭据 | 无 |

> 风险：
> 1. `pi install/remove` 与应用的 `writePreserving` **无文件锁**，并发改同一个 `settings.json` 存在
>    「读到旧文档 → rename 覆盖」的丢字段竞态。
> 2. 安装 / 卸载 / 探测**都没有二次确认**；探测虽称只读却真的产生外部连接。
> 3. 真实联网安装与 OAuth 登录仍是**未验证**路径（`PROGRESS.md` M8 已记）。

---

## 11. 明确**不写**的域（以及一个例外）

| 项 | 结论 | 证据 |
|---|---|---|
| `trust.json`（project trust） | **未实现**（只在文案里提到「需 project trust」） | `src/**` 无 `trust` 路径构造；仅 `i18n.ts:717` 文案 |
| `auth.json` / OAuth 凭据 | **未实现**（只由 `pi mcp login` 在 Pi 侧写） | 无凭据路径引用；`ProviderSettings.tsx:189-191` 只复制 `pi auth login` 命令 |
| `packages` | 应用不写，由 Pi 写 | `pi-skills.ts:282` |
| `lastChangelogVersion` / `extensionChangelogVersions` | 应用不写，仅透传 | `{ ...current }` |
| `models-store.json` | **完全不碰**（连读都没有） | `src/**` 零命中 |
| TUI 专属项（`theme`/`tuiMode`/`fullscreen*`/`editorPaddingX`…） | 不写（主题写在应用自己的 `config.json`） | `src/main/**` 零命中 |
| `scopedModels` | 不写（用 `enabledModels` 代替） | 零命中 |
| `defaultProvider`/`defaultModel`/`defaultThinkingLevel` | 只读 | `pi-settings.ts:84-89` |
| `mcp.log` | 只读 | `pi-mcp.ts:470-479` |
| **例外：会话数据** | 导入会把用户选中的 `.jsonl` **复制进** Pi 的会话目录（`import-session.ts:129-138`、`index.ts:884-887`，失败回滚删文件）；导出只读+另存 | 因此「应用不改动 Pi 的数据」这一说法**不成立**，配置域与数据域要分开陈述 |

---

## 12. 风险清单（按严重度，供决策）

| # | 严重度 | 问题 | 位置 | 建议 |
|---|---|---|---|---|
| 1 | **高** | provider 保存会**丢弃模型级字段**（`name`/`contextWindow`/`cost` 等） | `pi-settings.ts:339` vs `:249-257` | 要么保留原 `models` 数组里同 id 的对象（`{...old, id}`），要么在面板上明示「只支持 id」 |
| 2 | **高** | 扩展工具被写进 `defaultTools` | `ToolsSettings.tsx:94-97,116-131` + `pi-settings.ts:154-158` | 保存前过滤掉非内置工具；或把 `activeTools` 拆成「内置 / 扩展」两个来源 |
| 3 | **高** | 清空工具勾选 = 删除键 = 回到内置全开 | `pi-settings.ts:156` | 改成显式写空数组的替代方案（如写 `["-*"]` 或禁止全空），并在 UI 提示 |
| 4 | 中 | `PI_GUI_AGENT_DIR` 不隔离 Pi（GUI 与 Pi 读写不同目录） | `pi-cli.ts:10-13` | 文档明确写死这一点，并清理 §19.8 / PROGRESS 的相反断言 |
| 5 | 中 | 运行时四开关的「是否落盘」有相反说法 | `pi-settings.ts:376`、`i18n.ts:567` 说「不写」；`AGENTS.md:1853`、`i18n.ts:704` 说「Pi 会写」 | 以「Pi 自己落盘」为准，改掉前两处 |
| 6 | 中 | 禁用 `read`/`bash` 无二次确认、无「至少保留一个读工具」 | `ToolsSettings.tsx:105-114` | 补 `ConfirmDialog`（已存在） |
| 7 | 中 | `compaction.enabled` 有可写路径但无 UI → 潜在双写 | `pi-settings.ts:162` | 删除该分支（交给 Pi 的 setter） |
| 8 | 中 | MCP `scope=project` 无 workspace 时静默落用户级；删除不存在条目会新建空文件 | `pi-mcp.ts:218-219,330` | 前者报错，后者在条目不存在时早退 |
| 9 | 中 | 配置文件写入**零自动化测试** | `src/main/*.test.ts` 无 `writePreserving` 相关用例 | 补 5 例：保留未知字段、损坏拒写、首次备份、0600、原子写失败回滚 |
| 10 | 低 | `writePreserving` 会把 Pi 的 `0644` 改成 `0600`、重排键顺序 | `pi-agent-config.ts:132-136` | 在文档里写明（安全收益 > diff 噪音） |
| 11 | 低 | `cleanupTempFiles` / `fileExists` 是死代码 | `pi-agent-config.ts:147-161` | 接线或删除 |
| 12 | 低 | 附加指令 8000 字符只是软上限 | `ModelSettings.tsx:32` | 主进程加同值校验（拒绝而非截断） |
| 13 | 低 | `@file` 展开串行阻塞、总量按 `stat().size` 计数 | `file-mentions.ts:296-313` | 需要时改并发 + 按实读字节计数 |

---

## 13. 文档 vs 实现的不一致（需拍板）

| # | 断言 | 出处 | 实际代码 |
|---|---|---|---|
| 1 | 运行时四开关「不落盘 / 不写入配置文件」 | `pi-settings.ts:376`（注释「第一层：运行时设置（不落盘）」）、`i18n.ts:567`（「通过 RPC 修改…不写入配置文件」） | `AGENTS.md:1853`（§19.2 表格：**是，由 Pi 自己写**）与同一面板的提示 `i18n.ts:704`（「这些开关由 Pi 自己写进它的 settings.json」） |
| 2 | `PI_GUI_AGENT_DIR` 时 Pi 子进程也收到 `--agent-dir` | `AGENTS.md:1938`（§19.8 验收 8）、`PROGRESS.md:171` | `pi-cli.ts:10-13,56` 明确不加；`AGENTS.md:1840-1846` 已纠正（与 §19.8 自相矛盾） |
| 3 | `defaultTools` 可写 `["-write"]` 形态 | `AGENTS.md` §19.4（同时写了「显式全量」与「或 `["-write"]` 形式」） | `pi-settings.ts:124-127` 只实现显式全量裸名字，空集则删键 |
| 4 | 禁用 `read`/`bash` 需二次确认、至少保留一个读工具 | `AGENTS.md` §19.4 | 未实现：`ToolsSettings.tsx:105-114` 直接翻转 |
| 5 | 扩展工具「只读、不可写进 defaultTools」 | `AGENTS.md` §19.4、`i18n.ts:562` | 保存时随 `currentSelection` 写入（`ToolsSettings.tsx:94-97,116-131`），见 §12 第 2 条 |
| 6 | 「应用不改动 Pi 的数据」（多处措辞给人这种印象） | `AGENTS.md` §10 的安全叙述、README | 导入会写 Pi 的 sessions 目录（§11 例外），导出/重命名也涉及会话文件 |

---

## 14. 可复核命令

```bash
# 唯一写入入口与调用点
rg -n "writePreserving\(" src/main
rg -n "writeFile|rename\(|copyFile" src/main

# settings.json 写入的键
rg -n "draft\.(defaultTools|compaction|enabledModels|notices|skills|enableSkillCommands)" src/main

# agent 目录解析与 PI_GUI_AGENT_DIR 的真实影响范围
rg -n "PI_GUI_AGENT_DIR|--agent-dir" src/main

# 启动参数
rg -n "extraArgs.push|--session-dir|--append-system-prompt" src/main

# 运行时 setter
rg -n "set_steering_mode|set_follow_up_mode|set_auto_compaction|set_auto_retry" src/main

# CLI 副作用
rg -n "runPi\(\[" src/main
```

---

## 15. 审核建议（只需回答 4 个问题）

1. §12 第 1–3 条（高）是否本轮就修？三条都属于「会静默改坏 Pi 配置/行为」，修法都不大。
2. `PI_GUI_AGENT_DIR` 的定位要不要更进一步（只做测试隔离 / 干脆改名为 `PI_CABLE_*`）？
3. `defaultTools` 的写入策略：继续「显式全量裸名字」，还是改回 §19.4 描述的增量 `-name` 形态？
4. 配置文件写入的 5 例单测（§12 第 9 条）是否列为下一个必需项？
