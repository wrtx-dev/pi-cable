/**
 * 把 Electron Forge 的 Windows 打包目录封装成 MSIX（AGENTS.md §11.2）。
 *
 * 为什么自己封装而不是引入 Electron 专用打包库：
 * - MSIX 对 Win32 桌面桥的要求只是 `AppxManifest.xml` + `Assets` + `MakeAppx.exe`；
 * - 这样 CI 只依赖 Windows SDK（GitHub `windows-latest` 自带），不需要额外的
 *   Electron 打包依赖，也能在本地用 `--stage-only` 校验清单与目录结构。
 *
 * 用法：
 *   node scripts/package-msix.mjs [--package-dir <dir>] [--output <msix>]
 *     [--arch x64|arm64|x86] [--identity <name>] [--publisher <CN=...>] [--stage-only]
 *
 * 环境变量：MSIX_IDENTITY_NAME / MSIX_PUBLISHER / MAKEAPPX_PATH
 */

import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, cpSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PRODUCT_NAME = "Pi Cable";
const EXECUTABLE_NAME = `${PRODUCT_NAME}.exe`;

/**
 * 把 package.json 的 SemVer 版本转成 MSIX 要求的四段数字版本。
 *
 * @param {string} version package.json 的 version。
 * @returns {string} 例如 `0.1.0.0`。
 */
export function toMsixVersion(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)/u.exec(version ?? "");
  if (!match) throw new Error(`无法把版本 "${version}" 转成 MSIX 四段版本号`);
  return `${Number(match[1])}.${Number(match[2])}.${Number(match[3])}.0`;
}

/**
 * 生成 AppxManifest.xml 文本（纯函数，便于本地校验）。
 *
 * @param {{identity:string,publisher:string,version:string,arch:string,description:string}} options 清单字段。
 * @returns {string} XML 文本。
 */
export function buildMsixManifest({ identity, publisher, version, arch, description }) {
  const xmlEscape = (value) =>
    String(value)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&apos;");
  return `<?xml version="1.0" encoding="utf-8"?>
<Package
  xmlns="http://schemas.microsoft.com/appx/manifest/foundation/windows10"
  xmlns:uap="http://schemas.microsoft.com/appx/manifest/uap/windows10"
  xmlns:rescap="http://schemas.microsoft.com/appx/manifest/foundation/windows10/restrictedcapabilities"
  IgnorableNamespaces="uap rescap">
  <Identity
    Name="${xmlEscape(identity)}"
    Publisher="${xmlEscape(publisher)}"
    Version="${xmlEscape(version)}"
    ProcessorArchitecture="${xmlEscape(arch)}" />
  <Properties>
    <DisplayName>${xmlEscape(PRODUCT_NAME)}</DisplayName>
    <PublisherDisplayName>${xmlEscape(PRODUCT_NAME)}</PublisherDisplayName>
    <Logo>Assets\\StoreLogo.png</Logo>
  </Properties>
  <Dependencies>
    <TargetDeviceFamily Name="Windows.Desktop" MinVersion="10.0.17763.0" MaxVersionTested="10.0.22621.0" />
  </Dependencies>
  <Resources>
    <Resource Language="en-us" />
  </Resources>
  <Applications>
    <Application Id="App" Executable="${xmlEscape(EXECUTABLE_NAME)}" EntryPoint="Windows.FullTrustApplication">
      <uap:VisualElements
        DisplayName="${xmlEscape(PRODUCT_NAME)}"
        Description="${xmlEscape(description)}"
        BackgroundColor="transparent"
        Square150x150Logo="Assets\\Square150x150Logo.png"
        Square44x44Logo="Assets\\Square44x44Logo.png" />
    </Application>
  </Applications>
  <Capabilities>
    <rescap:Capability Name="runFullTrust" />
  </Capabilities>
</Package>
`;
}

/**
 * 解析简单的 `--key value` 命令行参数。
 *
 * @param {string[]} argv 参数列表（不含 node 与脚本路径）。
 * @returns {Record<string, string | boolean>} 参数表。
 */
function parseArgs(argv) {
  const result = {};
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (!arg.startsWith("--")) continue;
    const key = arg.slice(2);
    if (key === "stage-only") {
      result[key] = true;
      continue;
    }
    const value = argv[index + 1];
    if (value === undefined || value.startsWith("--")) {
      throw new Error(`参数 --${key} 缺少值`);
    }
    result[key] = value;
    index += 1;
  }
  return result;
}

/**
 * 在 out/ 下寻找 Forge 生成的 Windows 打包目录。
 *
 * @param {string} arch 目标架构。
 * @returns {string} 打包目录绝对路径。
 */
function findPackagedAppDir(arch) {
  const outDir = join(ROOT, "out");
  if (!existsSync(outDir)) throw new Error("找不到 out/：请先运行 electron-forge package");
  const candidates = readdirSync(outDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && /win32/i.test(entry.name))
    .map((entry) => join(outDir, entry.name))
    .filter((dir) => existsSync(join(dir, EXECUTABLE_NAME)));
  const suffix = `-win32-${arch}`;
  const preferred = candidates.find((dir) => dir.endsWith(suffix));
  const selected = preferred ?? candidates[0];
  if (!selected) {
    throw new Error(`找不到包含 ${EXECUTABLE_NAME} 的 Windows 打包目录（out/*win32*）`);
  }
  return selected;
}

/**
 * 定位 Windows SDK 里的执行文件（makeappx.exe / signtool.exe）。
 *
 * @param {string} name 工具文件名。
 * @returns {string | null} 绝对路径或 null。
 */
export function findWindowsSdkTool(name) {
  const envOverride = name.toLowerCase() === "makeappx.exe" ? process.env.MAKEAPPX_PATH : undefined;
  if (envOverride && existsSync(envOverride)) return envOverride;

  const roots = [process.env["ProgramFiles(x86)"], process.env.ProgramFiles].filter(Boolean);
  for (const root of roots) {
    const binRoot = join(root, "Windows Kits", "10", "bin");
    if (!existsSync(binRoot)) continue;
    const versions = readdirSync(binRoot, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
    for (const version of versions) {
      for (const arch of ["x64", "arm64", "x86"]) {
        const candidate = join(binRoot, version, arch, name);
        if (existsSync(candidate)) return candidate;
      }
    }
  }
  for (const dir of (process.env.PATH ?? "").split(";")) {
    if (!dir) continue;
    const candidate = join(dir, name);
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

/**
 * 主流程：复制打包目录 + 写清单 + 调用 MakeAppx。
 */
function main() {
  const args = parseArgs(process.argv.slice(2));
  const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
  const archArg = String(args.arch ?? "");
  const arch = archArg || (process.arch === "x64" ? "x64" : process.arch === "arm64" ? "arm64" : "x86");
  const identity = String(args.identity ?? process.env.MSIX_IDENTITY_NAME ?? "com.picable.app");
  const publisher = String(args.publisher ?? process.env.MSIX_PUBLISHER ?? "CN=Pi Cable");
  const version = toMsixVersion(pkg.version);
  const packageDir = args["package-dir"]
    ? resolve(String(args["package-dir"]))
    : findPackagedAppDir(arch);
  if (!existsSync(join(packageDir, EXECUTABLE_NAME))) {
    throw new Error(`打包目录里没有 ${EXECUTABLE_NAME}: ${packageDir}`);
  }
  const assetsSource = join(ROOT, "resources", "msix", "Assets");
  if (!existsSync(assetsSource)) {
    throw new Error("缺少 resources/msix/Assets：请先运行 npm run icons:msix");
  }
  const stageDir = join(ROOT, "out", "msix", `stage-${arch}`);
  rmSync(stageDir, { recursive: true, force: true });
  mkdirSync(stageDir, { recursive: true });
  cpSync(packageDir, stageDir, { recursive: true });
  cpSync(assetsSource, join(stageDir, "Assets"), { recursive: true });
  const manifest = buildMsixManifest({
    identity,
    publisher,
    version,
    arch,
    description: pkg.description || "Desktop GUI for the Pi coding agent",
  });
  writeFileSync(join(stageDir, "AppxManifest.xml"), manifest, "utf8");
  console.log(`MSIX staging 已生成：${stageDir}`);

  if (args["stage-only"]) return;

  if (process.platform !== "win32" && !args["makeappx"]) {
    throw new Error("只有在 Windows 上才能调用 MakeAppx；本地请加 --stage-only 校验目录/清单");
  }
  const makeappx = args["makeappx"] || findWindowsSdkTool("makeappx.exe");
  if (!makeappx) {
    throw new Error("找不到 makeappx.exe（需要 Windows SDK；可设置 MAKEAPPX_PATH）");
  }
  const output = args.output
    ? resolve(String(args.output))
    : join(ROOT, "out", "make", "msix", arch, `${PRODUCT_NAME}-${pkg.version}-${arch}.msix`);
  mkdirSync(dirname(output), { recursive: true });
  rmSync(output, { force: true });
  const result = spawnSync(
    String(makeappx),
    ["pack", "/d", stageDir, "/p", output, "/o"],
    { stdio: "inherit" },
  );
  if (result.status !== 0) {
    throw new Error(`MakeAppx 失败（exit ${result.status ?? "unknown"}）`);
  }
  console.log(`MSIX 已生成：${output}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
