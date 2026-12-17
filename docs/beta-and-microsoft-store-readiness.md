# Beta 发布与 Microsoft Store 质量评估

> 评估日期：2026-12-18
> 基线：`develop` @ `29c924b`（合入 P1–P3 待办与子代理复审修复后）
> 产物：`out/make/dmg/arm64/Pi Cable-0.1.0-arm64.dmg`（119 MB，SHA-256 `e443fb9bb9153bbb73fece51555002adaa476e9c754001f112f02062f832d5de`；`hdiutil verify` VALID；ad-hoc 重签 `Identifier=com.picable.app`，未公证）

## 结论

| 问题 | 结论 |
|---|---|
| 现在能否发布 **beta**？ | **macOS 内部/小范围测试 Beta：可以有条件发布**（建议先做关键 P0 手工验收、版本号标 pre-release、补发布说明）；**公开 Beta：暂不建议**（未签名/未公证、P0 多项未验证、无自动更新/崩溃上报、无隐私政策与支持渠道；仅 arm64 dmg）。 |
| 是否满足 **Microsoft Store** 发布质量？ | **不满足（No-Go）**。当前只有 macOS dmg/通用 zip，没有 Windows 构建与 MSIX/APPX 包、没有 Windows 运行时适配验证、没有 Store 身份/签名/合规材料；需要单独立一个 Windows 里程碑后再评估。 |

## 一、当前质量基线（macOS）

已经通过的门禁：

- `npm run lint`（格式门禁 + `tsc --noEmit`，含 `noUnused*`）：通过
- `npm test`：67 个测试文件 / 511 例全绿（含真实 `pi` 冒烟与假传输边界用例）
- `npm run make:dmg`：成功产出 dmg，`hdiutil verify` 通过
- dev（`electron-forge start`）与打包 `.app` 均实际启动并验证过核心界面、懒加载、扩展抽屉 ARIA、费用本地化、系统媒体特性
- 子代理复审的 13 项发现已逐项修复并逐项复核（见 `PROGRESS.md` M72）
- 安全基线：`contextIsolation` / `sandbox` / `nodeIntegration: false`、禁止导航到远程页面、外部链接白名单、`safeStorage` 凭据存储、§0 红线守卫测试均存在

## 二、Beta 发布评估

### 可以发布的边界：内部 / 私测 Beta（macOS arm64）

可以打一个内部 Beta，前提是至少完成以下事项：

1. 将 `package.json` 版本改为预发布版本（如 `0.1.0-beta.1`）并打 tag / 生成发布说明；
2. 完成 `TODO.md` P0 中影响主流程的最小集合：
   - dmg 挂载后拖入 Applications、首次打开、基础会话收发与工具卡 / diff；
   - 真实模型会话的编辑工具与状态卡数值；
   - 真实 SSH 主机连接与会话列表（至少 SSH config 别名一条链路）；
   - 导出保存对话框与目录选择对话框；
3. 明确告知测试者：dmg **未签名、未公证**，首次打开需右键「打开」或在终端移除隔离属性；目前仅 arm64。

### 公开 Beta 的阻塞项（尚未满足）

| 阻塞项 | 现状 | 需要做什么 |
|---|---|---|
| 代码签名与公证 | 仅 ad-hoc 重签，Gatekeeper 会拦截未隔离放行 | Apple Developer ID 签名 + 公证 + staple；建议同时产 x64/universal 或明确 arm64-only 支持范围 |
| P0 人工验收 | `TODO.md` P0 大量项目仍为未验证（真实扩展 UI 边界、MCP OAuth、真实联网 `pi install`、自定义 SSH 密码/口令/跳板机真机、真实远程终端窗口等） | 按 `PROGRESS.md` 验收表逐项过一遍并记录 |
| 发布与运维配套 | 无自动更新、无崩溃上报、无隐私政策 / 支持入口 / 发布说明 / CHANGELOG | 至少补隐私说明、支持方式、版本日志；自动更新与崩溃收集可列为 Beta 后置但会显著影响体验 |
| 平台范围 | 只构建并验证了 macOS arm64；Windows/Linux 未构建 | 对外明确仅支持 macOS arm64，或补其他平台构建与验收 |
| 英文母语者终审 | 已做自动扫描与措辞修正，仍有 P3 人工项 | 公开前过一遍长句与错误文案 |
| 版本与标签 | `package.json` 仍是 `0.1.0`，无 release tag | 改为 pre-release 版本并打 tag |

## 三、Microsoft Store 质量评估（No-Go）

Microsoft Store 对 Win32/Electron 应用的提交不是「把 zip 传上去」：需要 Windows 可运行的产品、MSIX/APPX 打包与清单、身份与签名、商店合规材料，以及 Windows 上的完整 QA。按当前仓库状态逐项核对：

| 维度 | 现状 | 判定 |
|---|---|---|
| Windows 安装包 | `forge.config.ts` 仅配置 `MakerZIP`（三平台）与 `MakerDMG`（macOS）；无 MSIX/APPX（或 NSIS/Squirrel）maker，无 Windows 构建产物 | **阻塞** |
| Windows 构建与测试 | 无 Windows CI / 无 Windows 实机验收；多项 shell 脚本用例 `skipIf(process.platform === "win32")`，Windows 路径未覆盖 | **阻塞** |
| `pi` 可执行文件解析 | `pi-transport.ts` / `probe.ts` 直接 `spawn/execFile("pi", …)`，Windows 上 npm 全局安装通常是 `pi.cmd`/PowerShell shim，不带 shell 的 `spawn` 可能无法解析 `.cmd`；`path-env.ts` 的 PATH 修复依赖 POSIX `/bin/sh -ilc` 与冒号分隔解析，Windows 失效 | **阻塞** |
| Windows SSH 凭据 | `ssh-credentials.ts` 生成 POSIX `#!/bin/sh` askpass 脚本并 `chmod 0700`；Windows OpenSSH 无法直接执行该脚本，`chmod`/0600 也不能形成 Windows ACL；自定义主机密码/口令认证大概率不可用；`ssh` 本身在 Windows 10/11 还是可选功能 | **阻塞** |
| Windows 生态集成 | 未调用 `app.setAppUserModelId`；Store 身份/任务栏/通知标识未绑定；无 Windows 安装/卸载/更新体验；`system-actions` 的终端/路径/文件管理器只在 mac 实测 | **阻塞** |
| Store 打包与签名 | 无 MSIX 清单（Identity / Publisher / Capabilities / 图标资源 / 目标架构）；无代码签名证书与 Partner Center 身份；未跑 Windows App Certification Kit | **阻塞** |
| Store 合规材料 | 无隐私政策、支持 URL、年龄分级、出口/加密声明、商店截图与本地化描述；无第三方许可/开源声明汇总（MIT 许可证本体有，但未整理分发清单） | **阻塞** |
| 外部依赖体验 | 应用依赖用户已安装 `pi` CLI 与 `ssh`；Store 用户环境不一定有，需清晰的安装检测/引导与错误提示；是否完全符合 Store 对下载/执行外部可执行文件的政策需在提交前按最新 Store 政策核对 | **高风险** |
| 运行时质量 | 崩溃上报、日志导出、自动更新缺失；无 Windows 高 DPI / IME / 无边框窗口缩放 / 多显示器 / 辅助功能实测；`SSH` 未安装时的错误文案仍有硬编码中文路径 | **未达标** |
| 安全基线 | Electron 安全开关、导航拦截、凭据 `safeStorage`、§0 红线守卫是加分项 | **已有基础，但需 Windows 实机验证** |

### 若要上 Microsoft Store：建议的 Windows 里程碑（按顺序）

1. **Windows 可运行性**
   - 解析 Windows 上的 `pi`（`pi.cmd` / 实际路径 / `cmd /c` 或打包 shim），让 `--version` 与 RPC 启动都工作；
   - Windows PATH 修复改为 Windows 原生方式（PowerShell / 已知目录 / `;` 分隔，不再依赖 `/bin/sh`）；
   - 重做 Windows 凭据与 askpass（原生可执行 helper 或兼容 Windows OpenSSH 的方式；用 DPAPI/`safeStorage` + Windows ACL 验证文件权限）；
   - `app.setAppUserModelId("com.picable.app")` 等 Windows 应用标识。
2. **Windows 打包与签名**
   - 增加 Windows maker（MSIX/APPX 或 Store 接受的打包方式）、应用清单、图标与架构配置；
   - 本地签名证书用于安装测试；准备 Partner Center 身份与提交签名流程；
   - 在 Windows CI 上执行 `lint` / `test`（含全量非 skip 用例）/ 打包。
3. **Windows QA 与 Store 认证**
   - Windows 10/11 实机验收：启动、无边框窗口、终端、路径、导出、IME、高 DPI、SSH（系统 OpenSSH 安装/缺失两种）、`pi` 未安装时的引导、卸载/升级、单实例；
   - 跑 Windows App Certification Kit；
   - 准备 Store 资料：隐私政策、支持 URL、年龄分级、出口/加密声明、截图、描述、更新说明、第三方声明；
   - 通过后才能提交 Microsoft Store 审核。

## 四、建议的短期动作

1. 当前 dmg 只用于内部测试；若要让测试者安装，发布说明必须写明右键打开/`xattr -dr com.apple.quarantine` 与 arm64 限制。
2. 先完成 P0 主流程手工验收并记录，再把版本切成 `0.1.0-beta.1`、打 tag、写 release notes。
3. 公测前补齐 Apple Developer ID 签名/公证（及可选自动更新/崩溃上报）。
4. Microsoft Store 单独开 Windows 里程碑，不要用当前 macOS dmg 或 zip 直接尝试提交。
