/**
 * 图标生成脚本。
 *
 * 为什么用 Electron 而不是 ImageMagick：ImageMagick 内置的 SVG 渲染器
 * 不支持 `url(#gradient)`，连圆角矩形都可能丢；而 Chromium 是我们要
 * 交付的真实渲染环境，用它栅格化能保证「所见即所得」。
 *
 * 产物（resources/icons/）：
 * - icon-{16,24,32,48,64,128,256,512}.png —— 通用位图
 * - icon.png —— 512 主图，Linux 窗口图标与 electron-builder 默认值
 * - icon.ico —— Windows 多尺寸图标（ICO 容器直接内嵌 PNG，Vista 起支持）
 *
 * 用法：npm run icons
 */

const { app, BrowserWindow } = require("electron");
const fs = require("node:fs");
const path = require("node:path");

/** 栅格化用的工作尺寸：受屏幕高度限制，800 足够覆盖 512 目标。 */
const RENDER_SIZE = 800;

/** 需要导出的位图尺寸。 */
const PNG_SIZES = [16, 24, 32, 48, 64, 128, 256, 512];

/** 打进 .ico 的尺寸；16/32/48 是 Windows 传统三档，256 供大图标视图。 */
const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256];

const root = path.resolve(__dirname, "..");
const svgPath = path.join(root, "resources", "icon.svg");
const outDir = path.join(root, "resources", "icons");

/**
 * 用 Chromium 渲染 SVG 并截图为指定尺寸的 PNG Buffer。
 *
 * 窗口可绘制区域受物理屏幕高度限制（本机为 864），因此这里渲染 800×800，
 * 再由 `nativeImage.resize` 缩放 —— 缩放方向始终是「由大缩小」，不会糊。
 *
 * @returns 800×800 的 PNG Buffer。
 */
async function renderSvg() {
  const win = new BrowserWindow({
    width: RENDER_SIZE,
    height: RENDER_SIZE,
    transparent: true,
    frame: false,
    show: false,
    webPreferences: { offscreen: true },
  });

  // 用 HTML 包一层：确保 SVG 贴住 0,0 且没有外边距，截出来的图可直接当图标。
  const html = `<!doctype html><meta charset="utf-8">
<style>html,body{margin:0;padding:0;background:transparent;overflow:hidden}
img{display:block;width:${RENDER_SIZE}px;height:${RENDER_SIZE}px}</style>
<img src="file://${svgPath}">`;
  const htmlPath = path.join(outDir, "__render.html");
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(htmlPath, html);

  await win.loadFile(htmlPath);
  // 等一帧以上的时间，确保渐变与描边都已完成绘制。
  await new Promise((resolve) => setTimeout(resolve, 700));

  const image = await win.capturePage();
  const png = image.toPNG();
  fs.unlinkSync(htmlPath);
  win.destroy();
  return png;
}

/**
 * 把若干 PNG 打包成 ICO 容器。
 *
 * ICO 结构（每个条目 16 字节头 + 数据）：
 * - ICONDIR: reserved(2) type(2)=1 count(2)
 * - ICONDIRENTRY × count: width(1) height(1) colors(1) reserved(1)
 *                         planes(2) bpp(2) bytes(4) offset(4)
 * - 之后是各尺寸的图像数据（此处直接放 PNG，Vista 及以上支持）。
 *
 * @param entries 尺寸与对应 PNG 数据。
 * @returns ICO 文件的 Buffer。
 */
function buildIco(entries) {
  const HEADER = 6;
  const ENTRY = 16;
  const header = Buffer.alloc(HEADER);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type = icon
  header.writeUInt16LE(entries.length, 4);

  const dir = Buffer.alloc(ENTRY * entries.length);
  let offset = HEADER + ENTRY * entries.length;

  entries.forEach(({ size, png }, index) => {
    const base = index * ENTRY;
    // 256 及以上在 ICO 里用 0 表示，这是格式本身的约定。
    dir.writeUInt8(size >= 256 ? 0 : size, base + 0);
    dir.writeUInt8(size >= 256 ? 0 : size, base + 1);
    dir.writeUInt8(0, base + 2); // 调色板颜色数，真彩色为 0
    dir.writeUInt8(0, base + 3); // reserved
    dir.writeUInt16LE(1, base + 4); // color planes
    dir.writeUInt16LE(32, base + 6); // bits per pixel
    dir.writeUInt32LE(png.length, base + 8);
    dir.writeUInt32LE(offset, base + 12);
    offset += png.length;
  });

  return Buffer.concat([header, dir, ...entries.map((entry) => entry.png)]);
}

app.disableHardwareAcceleration();

app.whenReady().then(async () => {
  const masterPng = await renderSvg();
  const master = require("electron").nativeImage.createFromBuffer(masterPng);

  const written = [];
  const icoEntries = [];

  for (const size of PNG_SIZES) {
    // resize 的 quality 参数用 best，保证小尺寸边缘不发灰。
    const resized = master.resize({ width: size, height: size, quality: "best" });
    const png = resized.toPNG();
    fs.writeFileSync(path.join(outDir, `icon-${size}.png`), png);
    written.push(`icon-${size}.png`);

    if (ICO_SIZES.includes(size)) icoEntries.push({ size, png });
  }

  // 主图：Linux 窗口图标与 electron-builder 默认取 icon.png。
  const mainPng = master.resize({ width: 512, height: 512, quality: "best" }).toPNG();
  fs.writeFileSync(path.join(outDir, "icon.png"), mainPng);
  written.push("icon.png");

  fs.writeFileSync(path.join(outDir, "icon.ico"), buildIco(icoEntries));
  written.push(`icon.ico（${ICO_SIZES.length} 个尺寸）`);

  console.log(`图标已生成于 ${path.relative(root, outDir)}/`);
  for (const name of written) console.log(`  ${name}`);
  app.quit();
});
