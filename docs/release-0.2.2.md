# Pi Cable 0.2.2 发布说明

发布分支：`release/0.2.2`（待发布）
标签：`v0.2.2`（待发布）
发布日期：2026-12-22

## 主要变更

本版本是 0.2.1 的补丁版本，汇总 0.2.1 之后的缺陷修复与界面优化：

- **退出清理**：按一次 Cmd+Q 后不再残留 `ssh` / `pi` / `pi --version` 等子进程；统一子进程登记表（退出时 SIGTERM→SIGKILL 并等待整组退出），`RuntimeManager` / `PiService` 增加退出竞态保护；再按 Cmd+Q 也会复用同一轮清理。修复 macOS 26/27 提示应用仍在后台运行的问题。
- **输入框直接执行 `!command`**：`!command` 可在回合生成过程中直接执行（不打断当前回合，输出在 `agent_end` 后按 Pi 语义进入上下文）；完成后的临时 `BashCard` 转为消息流中的 `bashExecution` 条目，不再长期钉在输入框上方或引起新消息切换闪烁；同时把正在执行的 `!command` 计为运行时 `busy`，切走不会误回收。
- **斜杠命令全英文**：`/` 面板应用动作统一使用与 Pi TUI 一致的英文斜杠命令名（`/compact`、`/copy`、`/export`、`/fork`、`/clone`、`/tree`、`/reload`、`/trust`、`/session`、`/new`、`/name`），说明保留本地化；支持直接键盘输入 `/compact <说明>`、`/name <名称>` 并预填对话框。
- **Git 分支显示**：输入框右上方新增只读当前 Git 分支胶囊（游离 HEAD 显示短 commit），本地只读解析 `.git/HEAD`，远程经只读 ssh 探测；窗口聚焦 / 切换 workspace / 生成结束 / `!command` 完成后刷新。
- **侧边栏与品牌行**：当前 workspace 分组支持点击收起（默认展开，本次运行内记忆，新建会话时自动展开）；左上品牌行图标 28→32px、名称 18→20px 并在侧栏剩余宽度内横向居中；修复收起当前目录后 hover 底色遮挡左侧指示条。

## 质量验证

- `npm run lint`：通过
- `npm test`：74 个测试文件 / 549 例全绿
- `npm run package`：通过
- `npm run make:dmg`：产出 `Pi Cable-0.2.2-arm64.dmg`，`hdiutil verify` VALID
- dev 与打包产物均做过 CDP 实测（退出清理、流式 `!command`、英文斜杠命令、Git 分支胶囊、侧边栏收起与悬停指示条）

## 已知限制

- macOS dmg/zip 为 ad-hoc 重签，**未使用 Apple Developer ID 签名与公证**；首次打开可能需要
  「右键 → 打开」或执行 `xattr -dr com.apple.quarantine "/Applications/Pi Cable.app"`。
- Windows 进程树清理在缺少 Job Object 时，父包装进程先退出后的孙进程无法由 `taskkill /T` 定位
  （见 `PROGRESS.md` 平台限制与 `TODO.md` P4）。
- `TODO.md` P0 中真实远程主机、真实 OAuth / `pi install` 联网等人工验收项仍需按环境验收。
- 0.2.2 本轮仅生成 macOS 本地 dmg 供测试，未重新触发三平台 GitHub Release 发布流程。
