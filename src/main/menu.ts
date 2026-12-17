/**
 * 应用菜单（AGENTS.md §7.5）。
 *
 * 无边框窗口在 Windows / Linux 上**不要菜单栏**；但 macOS 的应用菜单属于系统级约定 ——
 * 没有它，菜单栏里会是一个陌生的应用名，用户也找不到「关于 / 隐藏 / 退出」。
 * 所以这里给 macOS 装一个最小可用的菜单，其余平台仍然 `setApplicationMenu(null)`。
 */

import { app, Menu, type MenuItemConstructorOptions } from "electron";

/**
 * 构造菜单模板（纯函数，便于单测）。
 *
 * 角色（`role`）的文案由 Electron 按系统语言本地化，不自行翻译 ——
 * 「关于 / 隐藏 / 退出」跟着 macOS 走，界面语言只影响应用内文案（§18）。
 *
 * @param platform 目标平台。
 * @param appName 应用显示名（用于应用菜单标题）。
 * @returns macOS 返回菜单模板；其它平台返回 null（表示不装菜单）。
 */
export function buildApplicationMenuTemplate(
  platform: NodeJS.Platform,
  appName: string,
): MenuItemConstructorOptions[] | null {
  if (platform !== "darwin") return null;

  return [
    {
      label: appName,
      submenu: [
        // 关于：内容由 `app.setAboutPanelOptions` 提供（名称 / 版本 / 版权）。
        { role: "about" },
        { type: "separator" },
        { role: "services", submenu: [] },
        { type: "separator" },
        { role: "hide" },
        { role: "hideOthers" },
        { role: "unhide" },
        { type: "separator" },
        { role: "quit" },
      ],
    },
    // 编辑菜单：输入框与文本选区的撤销 / 复制 / 粘贴 / 全选。
    { role: "editMenu" },
    // 窗口菜单：最小化 / 缩放 / 前置全部窗口。
    { role: "windowMenu" },
  ];
}

/**
 * 安装应用菜单。
 *
 * 在 `app.whenReady()` 之后调用；macOS 装最小菜单，其余平台清空菜单栏。
 *
 * @returns 无。
 */
export function installApplicationMenu(): void {
  const template = buildApplicationMenuTemplate(process.platform, "Pi Cable");
  if (!template) {
    Menu.setApplicationMenu(null);
    return;
  }

  const version = app.getVersion();
  app.setAboutPanelOptions({
    applicationName: "Pi Cable",
    /*
     * macOS 的关于面板显示「版本 <applicationVersion> (<version>)」：
     * 后者是 CFBundleVersion（build）。dev 下不设它就会显示 Electron 的版本（43.3.0），
     * 看起来像应用版本 —— 因此与 package 版本保持一致，打包产物里两者本来就相同。
     */
    applicationVersion: version,
    version,
    copyright: "Pi coding agent 的桌面客户端",
    // macOS 用 bundle 里的图标；这里给非 macOS 的关于面板留一个路径。
    iconPath: undefined,
  });

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}
