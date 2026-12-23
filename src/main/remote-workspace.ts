/**
 * 远程工作区准备（AGENTS.md §4.2、§7.10）。
 *
 * 远端没有目录选择器（本机对话框只认本地路径），因此界面让用户**手输远端路径**，
 * 由这里做三件事：校验、必要时 `mkdir -p`、`cd … && pwd -P` 拿到规范化绝对路径。
 *
 * 为什么必须规范化：运行时的会话键是 "主机 + 路径"。`~/proj` 与
 * `/home/monkey/proj` 会算成两个键，于是「在同一个项目里新建会话」变成两个进程
 * （§7.12）。`pwd -P` 由远端自己解析符号链接，比自己拼路径可靠。
 */

import { buildPowerShellCommand, isWindowsRemotePath, psUtf8Expression } from "./remote-platform";
import { runSsh, summarizeSshError } from "./ssh-exec";

/** 准备结果。 */
export type PrepareRemoteResult = { ok: true; path: string } | { ok: false; error: string };

/**
 * 把用户输入的远端路径转成 shell 片段。
 *
 * `~` / `~/…` 交给**远端**展开（本机不知道远端的家目录）：拼成
 * `"$HOME"/'rest'`，其中 rest 用单引号包住，既不展开也不分词。
 *
 * @param path 用户输入的路径。
 * @returns 可直接插进远端脚本的片段。
 */
export function quoteRemotePath(path: string): string {
  // `$HOME` 与 `~` 等价：调用方常用 `$HOME/...` 拼默认目录，
  // 若被单引号包住就**不会展开**（实测：会话列表因此静默变成空列表）。
  if (path === "~" || path === "$HOME") return '"$HOME"';
  if (path.startsWith("~/")) return `"$HOME"/${singleQuote(path.slice(2))}`;
  if (path.startsWith("$HOME/")) return `"$HOME"/${singleQuote(path.slice(6))}`;
  return singleQuote(path);
}

/**
 * 单引号转义。
 *
 * @param value 原始文本。
 * @returns 用单引号包住、内部单引号转义后的片段。
 */
function singleQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

/**
 * 判断路径是否落在 Pi 自己的配置目录里。
 *
 * §0.1 第 3 条：应用不在 Pi 的配置目录里创建文件。远程同样遵守 ——
 * 保守地按「家目录下的 `.pi`」判断（`PI_CODING_AGENT_DIR` 无法从远端可靠读取）。
 *
 * @param path 用户输入的路径。
 * @returns 命中时返回 true。
 */
export function isPiConfigPath(path: string): boolean {
  // 覆盖 `~`、`$HOME`、`/home/*`、`/Users/*`、`/root`、`/var/home/*` 等家目录写法，
  // 以及**任何路径里出现的 `.pi` 段** —— 只匹配前缀会被 `.pi/agent`（相对路径）
  // 或 `/root/.pi` 绕过，进而在远端 Pi 配置目录里 `mkdir`（违反 §0.1）。
  // Windows 路径用反斜杠，同样按 `[\/]` 识别 `.pi` 段。
  return /(^|[\\/])\.pi([\\/]|$)/u.test(path);
}

/**
 * 构造 Windows workspace 准备的 PowerShell 脚本。
 *
 * 支持 `C:\...`、`~\...`、`$HOME\...`；先规范路径并拒绝 `.pi` 段
 * （含已存在目标的符号链接 / 联接点 Target），再按 create 决定 mkdir，最后输出规范路径。
 * 退出码：3 目录不存在/不是文件夹，4 无法解析父路径，6 命中 Pi 配置目录。
 *
 * @param path 用户输入的 Windows 路径片段。
 * @param create 是否允许创建目录。
 * @returns PowerShell 脚本正文。
 */
export function buildWindowsPrepareWorkspaceScript(path: string, create: boolean): string {
  const lines = [
    "$ErrorActionPreference = 'Stop'",
    `$create = ${create ? "$true" : "$false"}`,
    `$t = ${psUtf8Expression(path)}`,
    "if ($t -eq '~' -or $t -eq '$HOME') { $t = $env:USERPROFILE }",
    "elseif ($t.StartsWith('~\\') -or $t.StartsWith('~/')) { $t = Join-Path $env:USERPROFILE $t.Substring(2) }",
    "elseif ($t.StartsWith('$HOME\\') -or $t.StartsWith('$HOME/')) { $t = Join-Path $env:USERPROFILE $t.Substring(6) }",
    'try { $full = [IO.Path]::GetFullPath($t).TrimEnd("\\", "/") } catch { exit 4 }',
    'if ($full -match "^[A-Za-z]:$") { $full = $full + "\\" }',
    "function Test-PiPath($p) { return ($p -match '(?i)(^|[\\\\/])\\.pi([\\\\/]|$)') }",
    'function Test-NoReparse($p) {',
    '  $rootPath = [IO.Path]::GetPathRoot($p)',
    '  $cur = $rootPath',
    '  $rest = $p.Substring($rootPath.Length).TrimStart("\\", "/")',
    '  foreach ($seg in ($rest -split "[\\\\/]")) {',
    '    if ($seg -eq "") { continue }',
    '    $cur = Join-Path $cur $seg',
    '    if (-not (Test-Path -LiteralPath $cur)) { break }',
    '    try { $it = Get-Item -LiteralPath $cur -Force } catch { return $false }',
    '    if (($it.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { return $false }',
    '  }',
    '  return $true',
    '}',
    'if (Test-PiPath $full) { exit 6 }',
    'if (-not (Test-NoReparse $full)) { exit 5 }',
    'if ($create) {',
    '  try { New-Item -ItemType Directory -Force -Path $full | Out-Null } catch { exit 3 }',
    '}',
    'if (-not (Test-Path -LiteralPath $full -PathType Container)) { exit 3 }',
    'try { $item = Get-Item -LiteralPath $full -Force } catch { exit 3 }',
    'if (-not (Test-NoReparse $item.FullName)) { exit 5 }',
    'if (Test-PiPath $item.FullName) { exit 6 }',
    'Write-Output $item.FullName',
  ];
  return lines.join("\n");
}

/**
 * 在远端准备一个工作区目录。
 *
 * @param host ssh 别名。
 * @param path 远端路径（支持 `~/…`）。
 * @param create 目录不存在时是否创建。
 * @returns 成功时给出规范化后的绝对路径；失败给出可直接展示的原因。
 */
export async function prepareRemoteWorkspace(
  host: string,
  path: string,
  create = true,
): Promise<PrepareRemoteResult> {
  const trimmed = path.trim();
  if (trimmed === "") return { ok: false, error: "路径不能为空" };
  // POSIX 只接受 `~/…`、`$HOME/…` 或绝对路径：相对路径会按远端的家目录落定，
  // 用户看到的目录与他以为的不是同一个（也绕过了 `.pi` 检查）。
  // Windows 接受 `C:\…`、UNC `\\server\share`、`~\…`、`$HOME\…`。
  const windows = isWindowsRemotePath(trimmed) || /^(?:~|\$HOME)[\\/]/u.test(trimmed);
  if (
    !windows &&
    !/^(?:~|\$HOME)(?:\/|$)|^\//u.test(trimmed)
  ) {
    return { ok: false, error: "请填写绝对路径、~/ 或 $HOME/ 开头的路径" };
  }
  // 换行会破坏远端脚本；含 NUL 更不可能是有意义的路径。
  if (/[\r\n]/u.test(trimmed)) return { ok: false, error: "路径里不能含换行" };
  if (isPiConfigPath(trimmed)) {
    return { ok: false, error: "不能使用 Pi 自己的配置目录作为工作区" };
  }

  if (windows) {
    const script = buildPowerShellCommand(buildWindowsPrepareWorkspaceScript(trimmed, create));
    const result = await runSsh(host, script, { timeoutMs: 15_000 });
    if (result.spawnError !== undefined) return { ok: false, error: result.spawnError };
    if (result.timedOut) return { ok: false, error: `${host}: 创建目录超时` };
    if (result.code === 4) {
      return { ok: false, error: "无法解析远端目录的真实路径，已中止" };
    }
    if (result.code === 5) {
      return { ok: false, error: "远端路径包含符号链接 / 联接点，已中止" };
    }
    if (result.code === 6) {
      return { ok: false, error: "不能使用 Pi 自己的配置目录作为工作区" };
    }
    if (result.code !== 0) {
      const detail = summarizeSshError(result.stderr);
      return { ok: false, error: detail === "" ? `${host}: 无法进入该目录` : detail };
    }
    const resolvedWindows = result.stdout.trim().split(/\r?\n/u).pop()?.trim() ?? "";
    if (resolvedWindows === "") return { ok: false, error: `${host}: 无法解析目录路径` };
    if (isPiConfigPath(resolvedWindows)) {
      return { ok: false, error: "不能使用 Pi 自己的配置目录作为工作区" };
    }
    return { ok: true, path: resolvedWindows };
  }

  const quoted = quoteRemotePath(trimmed);
  /*
   * 顺序很重要：**先判 .pi，再建目录**。
   *
   * 早先是 `mkdir -p` 之后才检查 `pwd -P`，于是 `~/work -> ~/.pi/agent` 这种
   * 符号链接会让目录先被建进 Pi 的配置目录、随后才报错 —— 违反 §0.1 第 3 条。
   * 现在先解析目标父目录的真实路径并判定，通过之后才创建。
   */
  const guard =
    `target=${quoted}; parent=$(dirname -- "$target"); ` +
    // `readlink -f` 不可用（老 BSD / busybox）时**直接失败**：
    // 退回字面量比较等于让 .pi 守卫失效（评审发现）。
    `real=$(readlink -f -- "$parent" 2>/dev/null) || exit 4; ` +
    `case "$real" in */.pi|*/.pi/*) exit 6 ;; esac`;
  // `mkdir -p` 只在用户显式「创建」时执行；打开历史工作区时目录必须已存在。
  const script = create
    ? `${guard}; mkdir -p -- "$target" && cd "$target" && pwd -P`
    : `${guard}; cd "$target" && pwd -P`;

  const result = await runSsh(host, script, { timeoutMs: 15_000 });
  if (result.spawnError !== undefined) return { ok: false, error: result.spawnError };
  if (result.timedOut) return { ok: false, error: `${host}: 创建目录超时` };
  if (result.code === 4) {
    return { ok: false, error: "无法解析远端目录的真实路径（缺少 readlink -f），已中止" };
  }
  if (result.code === 6) {
    // 父目录解析后落在 Pi 的配置目录里（符号链接绕过）——不允许。
    return { ok: false, error: "不能使用 Pi 自己的配置目录作为工作区" };
  }
  if (result.code !== 0) {
    const detail = summarizeSshError(result.stderr);
    return { ok: false, error: detail === "" ? `${host}: 无法进入该目录` : detail };
  }

  const resolved = result.stdout.trim().split(/\r?\n/u).pop()?.trim() ?? "";
  if (resolved === "") return { ok: false, error: `${host}: 无法解析目录路径` };
  // 规范化之后再查一次：`~/proj` 可能是指向 `~/.pi/agent` 的符号链接，
  // 此时只有 `pwd -P` 的结果能暴露真实落点（§0.1 第 3 条）。
  if (isPiConfigPath(resolved)) {
    return { ok: false, error: "不能使用 Pi 自己的配置目录作为工作区" };
  }
  return { ok: true, path: resolved };
}
