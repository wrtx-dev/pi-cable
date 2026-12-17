/**
 * 生成 MSIX/Windows Store 清单所需的应用图标（AGENTS.md §11.2）。
 *
 * 与 `generate-icons.cjs` 一样从 `resources/icons/icon-512.png` 派生，
 * 不维护第二份矢量源；Windows 清单要求这些文件精确尺寸：
 * - StoreLogo.png 50×50
 * - Square44x44Logo.png 44×44
 * - Square150x150Logo.png 150×150
 *
 * 用法：npm run icons:msix
 */

const { app, nativeImage } = require("electron");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const sourcePath = path.join(root, "resources", "icons", "icon-512.png");
const outDir = path.join(root, "resources", "msix", "Assets");

app.disableHardwareAcceleration();

app.whenReady().then(() => {
  const source = nativeImage.createFromPath(sourcePath);
  if (source.isEmpty()) {
    console.error(`无法读取图标源：${sourcePath}`);
    app.exit(1);
    return;
  }
  fs.mkdirSync(outDir, { recursive: true });
  const assets = [
    ["StoreLogo.png", 50],
    ["Square44x44Logo.png", 44],
    ["Square150x150Logo.png", 150],
  ];
  for (const [name, size] of assets) {
    const png = source.resize({ width: size, height: size, quality: "best" }).toPNG();
    fs.writeFileSync(path.join(outDir, name), png);
    console.log(`  ${name} (${size}×${size})`);
  }
  console.log(`MSIX 图标已生成于 ${path.relative(root, outDir)}/`);
  app.quit();
});
