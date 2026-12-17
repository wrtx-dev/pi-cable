# Pi Cable 0.2.0 发布说明

发布分支：`release/0.2.0`
标签：`v0.2.0`
发布日期：2026-12-18
GitHub Release：<https://github.com/wrtx-dev/pi-cable/releases/tag/v0.2.0>

## 主要变更

本版本汇总 M69–M73：

- **对话与输入**
  - `!command` 直接执行实时输出（消费 `bash_execution_update`）
  - 空会话输入框居中 → 220ms 平滑停靠底部
  - 用户消息可选择、复制
  - 附件/命令面板体验修复与子代理复审问题修复
- **SSH 远程**
  - 设置 › SSH 独立管理页：`~/.ssh/config` 主机与自定义主机
  - 自定义主机支持端口 / 用户名 / 密码 / 私钥证书 / 密钥口令 /
    ProxyJump / 主机键策略（accept-new / strict）/ 测试连接
  - 密码与密钥口令使用 `safeStorage` 加密存 `userData/ssh-credentials.json`
  - 远程终端、远程 `@` 批量读取、远程会话列表窗口化
- **稳定性与性能**
  - `SessionIndex` watcher 增量刷新、并发合并、目录 mtime 缓存
  - 设置页 / 对话框按需懒加载（主 chunk 484KB → 402KB）
  - 远程文件列表 LRU 缓存与主机编辑失效；远程主机轮询错峰 / 探测退避
  - `RuntimeManager` 复用与缓存竞态修复
- **无障碍与本地化**
  - 扩展提问抽屉 `listbox` / `option` + `aria-activedescendant`
  - 费用按界面语言用 `Intl.NumberFormat` 格式化（USD）
  - `prefers-reduced-motion` / `prefers-contrast` / `forced-colors` 全局样式
  - 自绘窗口按钮键盘遍历与高对比边界
- **打包与发布**
  - GitHub Actions 工作流由 `release/*` 分支（如 `release/0.2.0`）触发
  - macOS：dmg + zip；Windows：Squirrel Setup.exe + zip + **MSIX**；Linux：deb + rpm + zip
  - 支持 `WINDOWS_CERT_PFX_BASE64` / `WINDOWS_CERT_PASSWORD` 正式证书签名 MSIX；
    未配置时 CI 生成一次性自签名证书并附 `.cer` 公钥

## 质量验证

- `npm run lint`（格式 + TypeScript 含 `noUnused*`）：通过
- `npm test`：67 个测试文件 / 511 例全绿
- `npm run package`：通过
- 子代理复审 13 项发现逐项修复并逐项复核（见 `PROGRESS.md` M72）
- Windows / Linux 安装包由 release 分支 GitHub Actions 产物提供

## 已知限制

- macOS dmg/zip 为 ad-hoc 重签，**未使用 Apple Developer ID 签名与公证**；首次打开可能需要在
  「右键 → 打开」或执行 `xattr -dr com.apple.quarantine "/Applications/Pi Cable.app"`；
  当前 macOS CI runner 为 arm64 构建。
- Windows MSIX 未配置仓库签名 secrets 时使用 CI 自签名证书，安装前需信任随附的
  `pi-cable-msix-cert.cer`；Squirrel Setup.exe 未签名。正式分发前请配置有效代码签名证书。
- Microsoft Store 上架尚未满足：见 `docs/beta-and-microsoft-store-readiness.md`（Windows 运行时适配、
  Store 合规材料与人工 QA 仍需单独里程碑）。
- `TODO.md` P0 中真实远端主机、真实 OAuth / `pi install` 联网等人工验收项仍需按环境验收。

## 发布产物

由 GitHub Actions 在 `release/0.2.0` 分支自动构建并发布到 GitHub Releases（标签 `v0.2.0`）：

| Artifact | 内容 |
|---|---|
| `pi-cable-macos` | dmg + zip |
| `pi-cable-windows` | Squirrel Setup.exe + zip |
| `pi-cable-windows-msix` | MSIX + 测试签名公钥 `.cer` |
| `pi-cable-linux` | deb + rpm + zip |

GitHub Release 附件（11 个）：

- macOS：`Pi.Cable-0.2.0-arm64.dmg`、`Pi.Cable-darwin-arm64-0.2.0.zip`
- Windows：`PiCableSetup.exe`、`Pi.Cable-win32-x64-0.2.0.zip`、`PiCable-0.2.0-full.nupkg`、`RELEASES`、`Pi.Cable-0.2.0-x64.msix`、`pi-cable-msix-cert.cer`
- Linux：`pi-cable_0.2.0_amd64.deb`、`pi-cable-0.2.0-1.x86_64.rpm`、`Pi.Cable-linux-x64-0.2.0.zip`

各资产的实际大小与 SHA-256 以 GitHub Release 页面显示的校验值为准。
