/**
 * 终端启动命令的解析（AGENTS.md §7.6、§7.8）。
 *
 * 拆成纯函数是为了能单测：终端名 → 参数这件事各家互不兼容，写错了只在
 * 「点了没反应 / 开在错误目录」时暴露，很难靠人工回归。
 *
 * 输入只有三样：平台、设置里填的字符串、目标目录。真正的存在性探测留给
 * 调用方（`system-actions.ts`），这里不碰文件系统。
 */

/** 一次启动所需的命令与参数。 */
export interface TerminalLaunch {
  /** 可执行文件（可能是绝对路径）。 */
  file: string;
  /** 参数数组（不经过 shell）。 */
  args: string[];
  /** 是否让子进程直接继承这个工作目录（未知终端靠它兜底）。 */
  cwd?: string;
}

/** 已知终端的「指定工作目录」参数。 */
const KNOWN_TERMINALS: Record<string, (dir: string) => string[]> = {
  ghostty: (dir) => [`--working-directory=${dir}`],
  "gnome-terminal": (dir) => [`--working-directory=${dir}`],
  konsole: (dir) => ["--workdir", dir],
  "xfce4-terminal": (dir) => [`--working-directory=${dir}`],
  kitty: (dir) => ["--directory", dir],
  alacritty: (dir) => ["--working-directory", dir],
  wezterm: (dir) => ["start", "--cwd", dir],
  foot: (dir) => [`--working-directory=${dir}`],
  tilix: (dir) => ["--working-directory", dir],
  terminator: (dir) => ["--working-directory", dir],
  // Windows Terminal：`wt -d <dir>` 打开新标签并进入目录。
  wt: (dir) => ["-d", dir],
  // 没有工作目录参数的终端：让 shell 自己 cd。
  xterm: (dir) => ["-e", "sh", "-c", `cd ${shellQuote(dir)} && exec $SHELL`],
  "x-terminal-emulator": (dir) => ["-e", "sh", "-c", `cd ${shellQuote(dir)} && exec $SHELL`],
};

/**
 * 为 shell 字符串加单引号并转义内部单引号。
 *
 * 只在「参数必须是一整条 shell 命令」的终端（xterm 等）里用到；
 * 其余终端把目录作为独立参数传入，不经过 shell。
 *
 * @param value 原始字符串。
 * @returns 可安全嵌入 shell 命令的单引号包裹字符串。
 */
export function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

/**
 * 取路径的末段（用于匹配已知终端表）。
 *
 * @param bin 可执行文件名或路径。
 * @returns 文件名部分。
 */
export function baseName(bin: string): string {
  const parts = bin.split(/[\\/]/u).filter(Boolean);
  return parts[parts.length - 1] ?? bin;
}

/**
 * 按可执行文件名查找已知终端的参数构造器。
 *
 * @param bin 可执行文件名或路径。
 * @returns 参数构造器；未知终端返回 undefined。
 */
export function knownTerminalArgs(bin: string): ((dir: string) => string[]) | undefined {
  return KNOWN_TERMINALS[baseName(bin).toLowerCase()];
}

/**
 * 把设置里的字符串拆成「命令 + 参数」。
 *
 * 支持单/双引号包裹含空格的路径（`/Applications/My Term.app`），
 * 其余按空白切分。**不解释** shell 语法（管道、变量展开一概不做）。
 *
 * @param input 用户填写的命令。
 * @returns 可执行文件与前置参数；空串返回 null。
 */
export function splitCommand(input: string): { file: string; args: string[] } | null {
  const tokens: string[] = [];
  let current = "";
  let quote: '"' | "'" | null = null;
  let hasContent = false;

  for (const char of input.trim()) {
    if (quote) {
      if (char === quote) quote = null;
      else current += char;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      hasContent = true;
      continue;
    }
    if (/\s/u.test(char)) {
      if (hasContent) {
        tokens.push(current);
        current = "";
        hasContent = false;
      }
      continue;
    }
    current += char;
    hasContent = true;
  }
  if (hasContent) tokens.push(current);

  const [file, ...args] = tokens;
  return file ? { file, args } : null;
}

/**
 * 解析用户在设置里指定的终端。
 *
 * @param platform 目标平台。
 * @param configured 设置值（`backend.terminal`），空串表示「自动检测」。
 * @param dir 目标工作目录。
 * @returns 要执行的命令；空设置时返回 null（交给自动探测）。
 */
export function resolveConfiguredTerminal(
  platform: NodeJS.Platform,
  configured: string,
  dir: string,
): TerminalLaunch | null {
  const parsed = splitCommand(configured);
  if (!parsed) return null;

  // macOS：`.app` 用 `open -a`（命令行端口与 GUI 应用是两套入口）。
  if (platform === "darwin" && parsed.file.endsWith(".app")) {
    return { file: "open", args: ["-a", parsed.file, ...parsed.args, dir] };
  }

  const known = knownTerminalArgs(parsed.file);
  if (known) {
    return { file: parsed.file, args: [...parsed.args, ...known(dir)] };
  }

  // 未知终端：仍然照用户的设置启动（§7.8），工作目录靠继承 cwd 兜底。
  // 不硬塞 `-e sh -c …` —— 那会把不认识的参数喂给一个真实存在的程序。
  return { file: parsed.file, args: parsed.args, cwd: dir };
}

/**
 * 平台的默认终端（未配置且未探测到已知终端时的最后兜底）。
 *
 * @param platform 目标平台。
 * @param dir 目标工作目录。
 * @returns 要执行的命令。
 */
export function defaultTerminalLaunch(
  platform: NodeJS.Platform,
  dir: string,
): TerminalLaunch | null {
  if (platform === "darwin") return { file: "open", args: ["-a", "Terminal", dir] };
  if (platform === "win32") {
    return { file: "cmd", args: ["/c", "start", "cmd", "/K", "cd", "/d", dir] };
  }
  return null;
}
