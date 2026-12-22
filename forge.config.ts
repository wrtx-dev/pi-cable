/**
 * Electron Forge 配置（AGENTS.md §3、§11）。
 *
 * 取代原来的 electron-vite：
 * - 构建与打包统一由 Forge 驱动（`npm start` / `npm run package` / `npm run make`）；
 * - 三个进程的编译仍由 Vite 完成，但走 Forge 自己的 `@electron-forge/plugin-vite`，
 *   不再依赖 `electron-vite` 这个包装层；
 * - `hotRestart: true` 让主进程重建后自动重启应用（§11 要求的三个进程热更新）。
 *
 * 产物布局（plugin-vite 约定，不要手改）：
 * - 主进程：`.vite/build/main.cjs`
 * - preload：`.vite/build/preload.cjs`
 * - 渲染层：`.vite/renderer/main_window/index.html`
 */

import { resolve } from "node:path";
import { MakerDeb } from "@electron-forge/maker-deb";
import { MakerDMG } from "@electron-forge/maker-dmg";
import { MakerRpm, type MakerRpmConfig } from "@electron-forge/maker-rpm";
import { MakerSquirrel } from "@electron-forge/maker-squirrel";
import { MakerZIP } from "@electron-forge/maker-zip";
import { VitePlugin } from "@electron-forge/plugin-vite";
import type { ForgeConfig } from "@electron-forge/shared-types";

const config: ForgeConfig = {
  packagerConfig: {
    // 打包后的目录名与应用名。`productName` 也写在这里，避免两者漂移（§17.1）。
    name: "Pi Cable",
    /*
     * 稳定的 bundle id（§11.1）。
     *
     * 不设时 Electron 默认用 `com.electron.<name>`，而 Forge 打包后**没有对 app
     * bundle 重新签名**：`codesign -dv` 显示 `Identifier=Electron`、`Info.plist=not bound`。
     * 这种不自洽的签名会让 macOS 的 TCC（本地网络 / 屏幕录制等）认不出这个应用 ——
     * 即使「设置 › 隐私与安全性 › 本地网络」里已经打开 Pi Cable，连接仍被拒绝（实测）。
     */
    appBundleId: "com.picable.app",
    // 应用图标：darwin 取 icon.icns、win32 取 icon.ico、linux 取 icon.png（由 npm run icons 生成）。
    // 不配它的话，Dock 与「关于」面板都会显示 Electron 的默认图标。
    icon: resolve("resources/icons/icon"),
    // 运行时需要的静态资源（Linux 窗口图标走 BrowserWindow.icon，见 §7.5）。
    extraResource: [resolve("resources/icons")],
    /*
     * macOS 15+ 的「本地网络」隐私权限（§4.2）。
     *
     * 通过 ssh 连 `~/.ssh/config` 里的局域网主机（`192.168.0.x`、`thinkpad` 这类）
     * 属于 Local Network 访问：没有 `NSLocalNetworkUsageDescription` 时系统要么不给
     * 提示、要么直接拒绝，表现就是「打包版连不上 ssh，dev 版正常」（实测）。
     * 这段文字会出现在系统弹窗与 设置 › 隐私与安全性 › 本地网络 的说明里。
     *
     * 说明：项目没有代码签名 / 公证（§11.1），未签名应用在部分系统版本上不会弹权限框，
     * 需要在「设置 › 隐私与安全性 › 本地网络」里手动为 Pi Cable 打开开关。
     */
    extendInfo: {
      NSLocalNetworkUsageDescription:
        "Pi Cable 需要通过 SSH 连接你配置的远程 Pi 主机（通常在同一局域网内）。" +
        "Pi Cable uses SSH to reach the remote Pi hosts you configured, usually on your local network.",
    },
    /*
     * 只保留 Vite 产物与 node-pty 原生依赖（§7.15）。
     *
     * Forge 的 Vite 插件默认 `ignore` 掉除 `/.vite` 以外的全部文件，
     * 但 node-pty 是 NAPI 原生模块（pty.node + spawn-helper），不能被 Rollup 打包，
     * 必须在 `resources/app/node_modules/node-pty` 下按运行时 require 加载。
     * 其余依赖都已打进上层前端 / 主进程 bundle，不额外复制。
     */
    ignore: (file) => {
      if (!file) return false;
      if (file.startsWith("/.vite")) return false;
      // 目录本身必须放行，否则 copy filter 不会下钻到 node-pty。
      if (file === "/node_modules") return false;
      if (file.startsWith("/node_modules/node-pty")) return false;
      return true;
    },
  },
  hooks: {
    /**
     * macOS 打包后用 `codesign` 做一次 **ad-hoc 重签**（§11.1）。
     *
     * 为什么不用 Forge 的 `osxSign`：没有开发者证书时它内部执行
     * `security find-identity -v` 后失败，而 `continueOnError: true` 让打包照常结束 ——
     * 结果是一个「半签名」的 bundle：`Identifier=Electron`、`Info.plist=not bound`。
     * 这种身份不自洽会让 macOS 的 TCC（本地网络等）认不出应用：
     * 用户明明在「隐私与安全性 › 本地网络」里打开了 Pi Cable，连接仍被拒绝（实测）。
     *
     * `codesign --force --deep --sign - <app>` 是纯 ad-hoc 签名：不需要证书，
     * 但会绑定 Info.plist、让 Identifier 取 `appBundleId`、并深度签名内部框架。
     */
    postPackage: async (_config, options) => {
      if (options.platform !== "darwin") return;
      const { execFile } = await import("node:child_process");
      const { promisify } = await import("node:util");
      const run = promisify(execFile);
      for (const outputPath of options.outputPaths) {
        const app = resolve(outputPath, "Pi Cable.app");
        // `--deep` 会连带签内部 framework / helper；失败就让打包失败，不静默吞掉。
        await run("codesign", ["--force", "--deep", "--sign", "-", app], { timeout: 180_000 });
      }
    },
  },
  // node-pty 自带 N-API prebuild（darwin / win32）与 spawn-helper，无需也不应
  // 在本机用 node-gyp 重编（@electron/rebuild 会因缺少 node-addon-api 等工具链失败）；
  // Linux 无 prebuild 时仍由安装阶段 node-gyp 产出 build/Release 并随包复制。
  rebuildConfig: { ignoreModules: ["node-pty"] },
  // 产物分两类（§11）：
  // - zip：三平台通用，用于自测（解压即用，不依赖 macOS 专有工具链）；
  // - dmg：macOS 安装包，双击挂载后把 Pi Cable 拖进 Applications 即可安装。
  //   `ULFO` 是本机 macOS 26+ 上 `hdiutil` 仍可挂载的压缩格式，`UDZO` 在部分新系统上
  //   会触发 appdmg 的 `.DS_Store` 写入失败（实测报错后改用 ULFO）。
  //   不传 `background` 时 electron-installer-dmg 会用自带的通用背景（白色 + 箭头），
  //   它不含任何品牌标识，因此不额外维护一张 dmg 背景图（§17 只允许一份矢量图标源）。
  //   **不签名**：仓库没有 Apple 开发者证书，产物未签名，首次打开需右键「打开」
  //   或在命令行去掉隔离属性（§11 有说明）。
  makers: [
    new MakerZIP({}, ["darwin", "linux", "win32"]),
    new MakerDMG(
      {
        title: "Pi Cable",
        icon: resolve("resources/icons/icon.icns"),
        format: "ULFO",
        iconSize: 96,
      },
      ["darwin"],
    ),
    // Windows：Squirrel 生成 Setup.exe（另由 `npm run package:msix` 产 MSIX，见 §11.2）。
    new MakerSquirrel(
      {
        name: "PiCable",
        authors: "Pi Cable",
        description: "Pi Cable — desktop GUI for the Pi coding agent",
        exe: "Pi Cable.exe",
        setupExe: "PiCableSetup.exe",
        setupIcon: resolve("resources/icons/icon.ico"),
        noMsi: true,
      },
      ["win32"],
    ),
    // Linux：deb 与 rpm 安装包；bin 用打包后的可执行文件名（Packager 的 name 为 Pi Cable）。
    new MakerDeb(
      {
        options: {
          name: "pi-cable",
          productName: "Pi Cable",
          genericName: "Desktop GUI for the Pi coding agent",
          description: "Desktop GUI for the Pi coding agent",
          productDescription: "Pi Cable is a desktop frontend for the Pi coding agent.",
          homepage: "https://github.com/wrtx-dev/pi-cable",
          icon: resolve("resources/icons/icon.png"),
          categories: ["Development", "Utility"],
          maintainer: "Pi Cable <wrtx-dev@users.noreply.github.com>",
          bin: "Pi Cable",
        },
      },
      ["linux"],
    ),
    new MakerRpm(
      {
        options: {
          name: "pi-cable",
          productName: "Pi Cable",
          genericName: "Desktop GUI for the Pi coding agent",
          description: "Desktop GUI for the Pi coding agent",
          productDescription: "Pi Cable is a desktop frontend for the Pi coding agent.",
          license: "MIT",
          homepage: "https://github.com/wrtx-dev/pi-cable",
          icon: resolve("resources/icons/icon.png"),
          categories: ["Development", "Utility"],
          bin: "Pi Cable",
          // electron-installer-redhat 运行时支持 specTemplate，但类型声明未列出。
          // 自定义模板修正 rpm 4.18 下 `cp -r usr/*` 取错 cwd 的问题（见模板注释）。
          specTemplate: resolve("resources/rpm/spec.ejs"),
        } as MakerRpmConfig["options"],
      },
      ["linux"],
    ),
  ],
  plugins: [
    new VitePlugin({
      // 主进程重建后自动重启，替代 electron-vite 的 watch + 重启行为（§11）。
      hotRestart: true,
      build: [
        {
          entry: "src/main/index.ts",
          config: "vite.main.config.ts",
          target: "main",
        },
        {
          entry: "src/preload/index.ts",
          config: "vite.preload.config.ts",
          target: "preload",
        },
      ],
      renderer: [{ name: "main_window", config: "vite.renderer.config.ts" }],
    }),
  ],
};

export default config;
