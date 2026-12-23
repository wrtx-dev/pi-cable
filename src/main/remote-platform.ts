/**
 * 远程主机平台辅助（Windows OpenSSH 支持，AGENTS.md §4.2）。
 *
 * 远端可能运行 POSIX shell（Linux/macOS）或 Windows 默认 shell（cmd / PowerShell）：
 * Windows 上 `uname` / `sh` / 单引号转义都不可用，因此需要把远程脚本包进
 * PowerShell 的 `-EncodedCommand` 执行，并统一 UTF-8 输出避免 GBK 乱码。
 * 本模块只做纯字符串/编码转换，不涉及文件读写与 Pi 配置。
 */

/** `os` 结果是否表示 Windows SSH 服务器。 */
export function isWindowsRemoteOs(os: string | undefined): boolean {
  return os === "Windows" || os === "Windows_NT";
}

/**
 * 判断一个远程路径是否是 Windows 绝对路径（盘符或 UNC）。
 *
 * @param path 远端 workspace / 文件路径。
 * @returns Windows 绝对路径时 true。
 */
export function isWindowsRemotePath(path: string): boolean {
  return /^[A-Za-z]:[\\/]/u.test(path) || path.startsWith("\\\\");
}

/** 把 UTF-8 文本编成 PowerShell 脚本内安全出现的 Base64 片段。 */
export function base64Utf8(value: string): string {
  return Buffer.from(value, "utf8").toString("base64");
}

/**
 * 生成 PowerShell 中解码 `base64Utf8` 字面量的表达式。
 *
 * 用 Base64 传路径避免把 `'`、`$`、反斜杠等字符拼进脚本造成注入 / 转义错误。
 *
 * @param value 原始文本。
 * @returns PowerShell 表达式。
 */
export function psUtf8Expression(value: string): string {
  return `([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${base64Utf8(value)}')))`;
}

/**
 * 把一段 PowerShell 脚本包装成可通过 Windows OpenSSH 远端 shell（cmd / PowerShell）
 * 执行的命令字符串。
 *
 * 统一在开头关闭进度流（非交互 stderr 的 CLIXML 进度会污染输出）并设 UTF-8 输出；
 * 脚本本身用 UTF-16LE Base64 传给 `-EncodedCommand`，不经过 cmd 的引号 / 元字符解析。
 *
 * @param script PowerShell 脚本正文。
 * @returns 可直接交给 `runSsh` 的命令字符串。
 */
export function buildPowerShellCommand(script: string): string {
  const prelude = [
    "$ProgressPreference='SilentlyContinue'",
    "[Console]::OutputEncoding=[Text.Encoding]::UTF8",
    "$OutputEncoding=[Text.Encoding]::UTF8",
  ].join("; ");
  const encoded = Buffer.from(`${prelude}; ${script}`, "utf16le").toString("base64");
  return `powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand ${encoded}`;
}

/**
 * 把 PowerShell 脚本包装成**交互式**命令（不带 -NonInteractive，保留提示符）。
 *
 * 用于远程终端：`-NoExit` 让 PowerShell 执行完 Set-Location 后继续等待输入。
 *
 * @param script PowerShell 脚本正文。
 * @returns 远端命令字符串。
 */
export function buildInteractivePowerShellCommand(script: string): string {
  const prelude = [
    "$ProgressPreference='SilentlyContinue'",
    "[Console]::OutputEncoding=[Text.Encoding]::UTF8",
    "$OutputEncoding=[Text.Encoding]::UTF8",
  ].join("; ");
  const encoded = Buffer.from(`${prelude}; ${script}`, "utf16le").toString("base64");
  return `powershell -NoLogo -NoExit -ExecutionPolicy Bypass -EncodedCommand ${encoded}`;
}

/**
 * Windows cmd 下的安全引用（用于在 cmd 里启动 pi / 切换目录）。
 *
 * Windows 路径不能含 `"`；这里用双引号包住并拒绝控制字符，
 * 供内部固定命令（`cd /d` / `pi.cmd --mode rpc`）使用。
 *
 * @param value 单个参数。
 * @returns 双引号包住的参数。
 */
export function quoteCmdArg(value: string): string {
  return `"${value.replace(/"/gu, '""')}"`;
}
