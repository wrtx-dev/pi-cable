# Pi Cable 0.3.0 发布说明

发布分支：`release/0.3.0`
标签：`v0.3.0`
发布日期：2026-12-31
GitHub Release：<https://github.com/wrtx-dev/pi-cable/releases/tag/v0.3.0>

## 主要变更

本版本汇总 0.2.1 之后的缺陷修复与多项新功能（原预置的 0.2.2 版本号从未发布，因包含新功能改为 0.3.0）：

- **内嵌终端**：主区底部新增 240px 内嵌终端面板（`@xterm/xterm` + `node-pty`），入口为输入框下方页脚的「终端」按钮；本机启动登录 shell，远程复用 `ssh -t`（含自定义主机选项 / askpass）；主题跟随深浅色、尺寸自适应、16ms 合帧 + 64KB 流控、窗口关闭 / 整页重载 / 应用退出统一回收；抽屉打开时暂时让位且保留 PTY。
- **顶部会话 tab 栏与侧栏定位联动**：多会话并行时消息区上方显示已打开会话的 tab 栏（≥2 个才显示，状态点 / 主机徽标 / 会话名 / workspace 短名 / 关闭）；点击 tab 自动展开侧栏对应机器与工作区并滚动到活动会话，折叠侧栏时不自动展开、展开后补滚；关闭 busy tab 复用「结束运行」确认框，空闲关闭切相邻 tab。
- **切换 tab 性能优化**：打开的 tab 保活其绑定运行时（`runtime:set-pinned`），切 tab 不再重启 `pi` 进程；新增内存会话快照缓存（LRU 6），干净缓存且 `sessionFile` / `messageCount` 未变时跳过 `getMessages`，实测 1035 条消息的大会话切换 ~617ms → ~116ms、小会话 ~43ms；不转发后台事件、不挂载隐藏 ChatView。
- **用户消息快速导航**：对话区右侧悬浮导航，按对话区高度动态切换形态——放得下为纵向指示块（可点击 + Tooltip 预览），放不下为窄胶囊（上一条 / 当前第几个与总数上下排列 / 目录 / 下一条）；跳转落点与贴底跟随、激活项推导准确。
- **输入框与快捷键**：
  - 生成中可直接执行 `!command`（不打断当前回合，完成后转为消息流中的 `bashExecution` 条目）；
  - 斜杠面板应用动作统一为与 TUI 一致的英文命令名（`/compact` `/copy` `/export` `/fork` `/clone` `/tree` `/reload` `/trust` `/session` `/new` `/name`），支持直接键入 `/compact <说明>`、`/name <名称>`；
  - 生成中扩展命令 `/xxx` 走 `prompt` 立即执行（不再被 steer/follow-up 误拒），命令列表过期时自动回退重试；
  - `Cmd/Ctrl+Enter` 在生成中按当前引导/跟进语义的相反语义发送；`Alt+Up` 按 TUI 逻辑召回全部排队消息到输入框；
  - 补全面板方向键移动高亮时自动滚入可视区。
- **Git 分支胶囊**：输入框右上方只读当前 workspace 的 Git 分支（游离 HEAD 显示 7 位短 commit）；本地只读解析 `.git/HEAD`，远程经只读 ssh 探测；窗口聚焦 / 切 workspace / 生成结束 / agent `bash` 切换分支后刷新。
- **侧边栏与界面细节**：当前 workspace 分组可点击收起（默认展开、本次运行内记忆）；品牌行图标 32px / 名称 20px 并居中；折叠目录 hover 不再遮挡左侧指示条；「回到底部」按钮层级高于吸顶过程标题；顶栏图标按钮 hover / 焦点统一 28×28 视觉面。
- **会话历史与压缩**：重开会话改由 `get_entries` 按 `leafId → parentId` 重建活动分支，保留压缩前原文与多张摘要卡（不再退化为 `get_messages` 的当前上下文）。
- **设置 › 关于**：新增只读「关于」分类（应用 / Electron / Chromium / Node.js / 平台架构 / Pi 版本、项目主页、复制诊断信息）。
- **扩展 UI 抽屉改版**：与 Composer 统一浮起白卡视觉；长题干默认折叠 4 行并可展开/收起；选项 / 输入交互区固定在题干滚动区外，底栏固定；选项改无边框圆角行并区分单选 / 多选与高亮 Check；多请求时显示队列提示；抽屉打开时 widget 压到 compact。
- **退出清理**：Cmd+Q 后不再残留 `ssh` / `pi` / `pi --version` 等子进程（统一子进程登记表、退出清理状态机与竞态保护）。
- **Windows 与远程**：
  - 支持连接 Windows OpenSSH 服务器（PowerShell 探测与脚本、会话列表 / workspace / 文件 / 导出 / Git / 终端 / Pi RPC 的 Windows 分支、GBK 错误解码）；
  - 修复远程工作区串入本机分组列表；`@` 补全打开时强制刷新工作区新文件（本地 + 远程）；
  - Windows 本地运行修复：`pi.cmd` 解析与批处理 `cmd.exe` 转义、PATH 平台分隔符、终端探测 / 打开路径与 Store 执行别名、`.gitattributes` 统一 LF、`package-lock` 补齐。

## 质量验证

- `npm run lint`（格式门禁 + `tsc --noEmit` 含未用检查）：通过
- `npm test`：92 个测试文件 / 665 passed + 6 skipped（671 例）全绿
- `npm run package`：通过；打包产物实际启动并加载界面（CDP 验证）
- 独立评审（§16.4 subagent `reviewer` 只读）：M79 / M89 / M99 / M105 / M107 / M108 / M109 / M110 均完成评审并修复全部发现（M109 五轮、M110 三轮复审至 No issues found）
- dev 与打包产物双通道 CDP 实测：内嵌终端、会话 tab 栏与侧栏定位、tab 切换性能、用户消息导航、扩展 UI 抽屉、流式扩展命令路由、Git 分支胶囊、Windows 本地运行等
- GitHub Actions（`release/0.3.0` 触发）：validate / macOS / Windows+MSIX / Linux 打包与 publish-release 全 success，GitHub Release `v0.3.0` 自动上线（Run 与资产明细见 `PROGRESS.md` 发布记录）

## 已知限制

- macOS dmg/zip 为 ad-hoc 重签，**未使用 Apple Developer ID 签名与公证**；首次打开可能需要
  「右键 → 打开」或执行 `xattr -dr com.apple.quarantine "/Applications/Pi Cable.app"`；
  当前 macOS CI runner 为 arm64 构建。
- Windows MSIX 未配置仓库签名 secrets 时使用 CI 自签名证书，安装前需信任随附的
  `pi-cable-msix-cert.cer`；Squirrel Setup.exe 未签名。正式分发前请配置有效代码签名证书。
- 内嵌终端为固定 240px 高度，无多标签 / 搜索 / 分屏；真实远程主机内嵌终端与 Linux 打包实跑仍属 `TODO.md` P0 人工验收项。
- Windows 进程树清理在缺少 Job Object 时，父包装进程先退出后的孙进程无法由 `taskkill /T` 定位（见 `TODO.md` P4）。
- `TODO.md` P0 中多台真实远程主机 tab / 侧栏定位、读屏器与焦点行为、Windows 自定义 SSH askpass、真实 OAuth / `pi install` 联网等人工验收项仍需按环境验收。
- Microsoft Store 上架仍未满足：见 `docs/beta-and-microsoft-store-readiness.md`。

## 发布产物

由 GitHub Actions 在 `release/0.3.0` 分支自动构建并发布到 GitHub Releases（标签 `v0.3.0`）：

| Artifact | 内容 |
|---|---|
| `pi-cable-macos` | dmg + zip |
| `pi-cable-windows` | Squirrel Setup.exe + zip |
| `pi-cable-windows-msix` | MSIX + 测试签名公钥 `.cer` |
| `pi-cable-linux` | deb + rpm + zip |

GitHub Release 附件（11 个）：

- macOS：`Pi.Cable-0.3.0-arm64.dmg`、`Pi.Cable-darwin-arm64-0.3.0.zip`
- Windows：`PiCableSetup.exe`、`Pi.Cable-win32-x64-0.3.0.zip`、`PiCable-0.3.0-full.nupkg`、`RELEASES`、`Pi.Cable-0.3.0-x64.msix`、`pi-cable-msix-cert.cer`
- Linux：`pi-cable_0.3.0_amd64.deb`、`pi-cable-0.3.0-1.x86_64.rpm`、`Pi.Cable-linux-x64-0.3.0.zip`

各资产的实际大小与 SHA-256 以 GitHub Release 页面显示的校验值为准。
