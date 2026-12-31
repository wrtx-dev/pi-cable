# Pi Cable 0.2.1 发布说明

发布分支：`release/0.2.1`
标签：`v0.2.1`
发布日期：2026-12-18
GitHub Release：<https://github.com/wrtx-dev/pi-cable/releases/tag/v0.2.1>

## 主要变更

本版本是 0.2.0 的补丁版本，主要包含过程折叠区（工具调用合并）的两项体验优化：

- **过程折叠区标题吸顶**：展开后标题条吸附在聊天区顶部，显示方向箭头与「收起」；
  展开内容再长，滚到任意位置都能一键收起，不用先滚回分组标题。
- **收起后标题回位**：在展开内容深处收起时，自动把标题条拉回视口顶部，
  避免内容高度骤缩后找不到刚收起的分组。
- **展开时保持 scrollTop**：手动展开 / 收起过程分组时先冻结贴底跟随，
  不再在展开瞬间被自动拉到最底部；布局与虚拟列表测量稳定后再按真实距底距离恢复
  `following`，超出视口时正确显示「回到底部」。
- 虚拟列表行定位由 `transform` 改为 `top`，保证 `position: sticky` 不被 transform
  祖先偏移；新增 `lib/chat-scroll.ts` 滚动辅助函数与单测。
- 同步更新 `AGENTS.md` §7.3 与 `PROGRESS.md` M76 / M77。

## 质量验证

- `npm run lint`（格式 + TypeScript 含 `noUnused*`）：通过
- `npm test`：68 个测试文件 / 514 例全绿
- `npm run package`：通过
- dev 与打包版通过 CDP 实测：短 / 长会话展开时 `scrollTop` 保持、标题吸顶、
  收起回位、正确显示「回到底部」；截图目视确认吸顶样式
- GitHub Actions Run **50138919493**（`release/0.2.1` @ `ab46db6`）：validate / macOS /
  Windows+MSIX / Linux / publish-release 全 success；GitHub Release `v0.2.1` 自动上线

## 已知限制

- macOS dmg/zip 为 ad-hoc 重签，**未使用 Apple Developer ID 签名与公证**；首次打开可能需要
  「右键 → 打开」或执行 `xattr -dr com.apple.quarantine "/Applications/Pi Cable.app"`；
  当前 macOS CI runner 为 arm64 构建。
- Windows MSIX 未配置仓库签名 secrets 时使用 CI 自签名证书，安装前需信任随附的
  `pi-cable-msix-cert.cer`；Squirrel Setup.exe 未签名。正式分发前请配置有效代码签名证书。
- Microsoft Store 上架仍未满足：见 `docs/beta-and-microsoft-store-readiness.md`。
- `TODO.md` P0 中真实远端主机、真实 OAuth / `pi install` 联网等人工验收项仍需按环境验收。

## 发布产物

由 GitHub Actions 在 `release/0.2.1` 分支自动构建并发布到 GitHub Releases（标签 `v0.2.1`）：

| Artifact | 内容 |
|---|---|
| `pi-cable-macos` | dmg + zip |
| `pi-cable-windows` | Squirrel Setup.exe + zip |
| `pi-cable-windows-msix` | MSIX + 测试签名公钥 `.cer` |
| `pi-cable-linux` | deb + rpm + zip |

GitHub Release 附件（11 个）：

- macOS：`Pi.Cable-0.2.1-arm64.dmg`、`Pi.Cable-darwin-arm64-0.2.1.zip`
- Windows：`PiCableSetup.exe`、`Pi.Cable-win32-x64-0.2.1.zip`、`PiCable-0.2.1-full.nupkg`、`RELEASES`、`Pi.Cable-0.2.1-x64.msix`、`pi-cable-msix-cert.cer`
- Linux：`pi-cable_0.2.1_amd64.deb`、`pi-cable-0.2.1-1.x86_64.rpm`、`Pi.Cable-linux-x64-0.2.1.zip`

各资产的实际大小与 SHA-256 以 GitHub Release 页面显示的校验值为准。
