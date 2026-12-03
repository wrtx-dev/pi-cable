// 一次性原型截图脚本：把 docs/prototypes/<name>.svg 渲染成 /tmp/proto-png/<name>.png。
// 用法：env -u ELECTRON_RUN_AS_NODE npx electron docs/prototypes/shoot.cjs <name.svg>
// 说明：qlmanage 会按正方形 cover 裁剪 SVG，这里用 Electron（Chromium）按原尺寸逐张截图；
// 每次只渲染一张，避免连续创建 / 销毁窗口时的 ERR_FAILED 竞态。
const { app, BrowserWindow } = require("electron");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = __dirname;
const OUT = "/tmp/proto-png";
const file = process.argv[process.argv.length - 1];
const src = path.join(ROOT, file);

const settle = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  if (!fs.existsSync(src)) {
    process.stderr.write(`missing: ${src}\n`);
    app.exit(2);
    return;
  }
  fs.mkdirSync(OUT, { recursive: true });
  // 按 SVG 根元素的 width/height 决定窗口尺寸，方便不同尺寸的原型。
  const head = fs.readFileSync(src, "utf8").slice(0, 400);
  const w = Number(/width="(\d+)"/.exec(head)?.[1] ?? 1180);
  const h = Number(/height="(\d+)"/.exec(head)?.[1] ?? 820);
  const win = new BrowserWindow({
    width: w,
    height: h,
    show: false,
    frame: false,
    backgroundColor: "#ffffff",
  });
  try {
    await win.loadFile(src);
    await settle(700);
    const image = await win.webContents.capturePage();
    fs.writeFileSync(path.join(OUT, file.replace(/\.svg$/, ".png")), image.toPNG());
    process.stdout.write(`ok: ${file}\n`);
  } catch (error) {
    process.stderr.write(`fail: ${file} ${String(error)}\n`);
  }
  app.exit(0);
});
