import { describe, expect, it } from "vitest";
import {
  baseName,
  defaultTerminalLaunch,
  knownTerminalArgs,
  knownTerminalCommandArgs,
  remoteTerminalArgv,
  remoteTerminalCommand,
  resolveConfiguredTerminal,
  resolveConfiguredTerminalCommand,
  shellQuote,
  splitCommand,
} from "./terminal";

describe("splitCommand", () => {
  it("按空白拆分命令与参数", () => {
    expect(splitCommand("kitty -1")).toEqual({ file: "kitty", args: ["-1"] });
    expect(splitCommand("  ghostty  ")).toEqual({ file: "ghostty", args: [] });
  });

  it("支持引号包裹含空格的路径", () => {
    expect(splitCommand(`"/Applications/My Term.app" --fast`)).toEqual({
      file: "/Applications/My Term.app",
      args: ["--fast"],
    });
    expect(splitCommand(`'/opt/a b/bin/x'`)).toEqual({ file: "/opt/a b/bin/x", args: [] });
  });

  it("空串返回 null", () => {
    expect(splitCommand("   ")).toBeNull();
  });
});

describe("baseName / knownTerminalArgs", () => {
  it("取路径末段并忽略大小写", () => {
    expect(baseName("/usr/bin/Ghostty")).toBe("Ghostty");
    expect(baseName("C:\\Program Files\\wt.exe")).toBe("wt.exe");
    expect(knownTerminalArgs("/usr/bin/kitty")).toBeTypeOf("function");
  });

  it("未知终端返回 undefined", () => {
    expect(knownTerminalArgs("my-terminal")).toBeUndefined();
  });
});

describe("resolveConfiguredTerminal", () => {
  it("空设置返回 null（交给自动探测）", () => {
    expect(resolveConfiguredTerminal("linux", "  ", "/tmp")).toBeNull();
  });

  it("已知终端追加各自的 cwd 参数", () => {
    expect(resolveConfiguredTerminal("linux", "kitty", "/w")).toEqual({
      file: "kitty",
      args: ["--directory", "/w"],
    });
    expect(resolveConfiguredTerminal("linux", "/opt/ghostty/bin/ghostty", "/w")).toEqual({
      file: "/opt/ghostty/bin/ghostty",
      args: ["--working-directory=/w"],
    });
  });

  it("保留用户自带参数（修复绝对路径 / 带参数写法被丢弃）", () => {
    expect(resolveConfiguredTerminal("linux", "kitty -1", "/w")).toEqual({
      file: "kitty",
      args: ["-1", "--directory", "/w"],
    });
  });

  it("未知终端照用，工作目录靠继承", () => {
    expect(resolveConfiguredTerminal("linux", "my-term --x", "/w")).toEqual({
      file: "my-term",
      args: ["--x"],
      cwd: "/w",
    });
  });

  it("macOS 的 .app 走 open -a", () => {
    expect(resolveConfiguredTerminal("darwin", "/Applications/Alacritty.app", "/w")).toEqual({
      file: "open",
      args: ["-a", "/Applications/Alacritty.app", "/w"],
    });
    // 不带 .app 的按 CLI 处理
    expect(resolveConfiguredTerminal("darwin", "kitty", "/w")).toEqual({
      file: "kitty",
      args: ["--directory", "/w"],
    });
  });

  it("Windows Terminal 用 -d", () => {
    expect(resolveConfiguredTerminal("win32", "wt", "C:\\w")).toEqual({
      file: "wt",
      args: ["-d", "C:\\w"],
    });
  });
});

describe("defaultTerminalLaunch", () => {
  it("Windows 默认 cmd 安全引用目录并用 verbatim 命令串启动", () => {
    const dir = "C:\\w\\p&echo pwned";
    expect(defaultTerminalLaunch("win32", dir)).toEqual({
      file: "cmd.exe",
      args: [
        "/d",
        "/e:on",
        "/v:off",
        "/s",
        "/c",
        `"start "" cmd /K cd /d "${dir}""`,
      ],
      windowsVerbatimArguments: true,
    });
    // `%` 必须阻断展开，`!` 依赖 /v:off 保持字面量。
    expect(defaultTerminalLaunch("win32", "C:\\100%\\x")?.args.at(-1)).toContain("%cd:~,%");
    expect(defaultTerminalLaunch("darwin", "/w")).toEqual({
      file: "open",
      args: ["-a", "Terminal", "/w"],
    });
    expect(defaultTerminalLaunch("linux", "/w")).toBeNull();
  });
});

describe("shellQuote", () => {
  it("转义单引号", () => {
    expect(shellQuote("/a'b")).toBe(`'/a'\\''b'`);
  });
});

describe("远程终端命令参数", () => {
  it("构造 ssh -t argv，并对 workspace 里的单引号转义", () => {
    expect(remoteTerminalArgv("thinkpad", "/srv/apps/api")).toEqual([
      "ssh",
      "-t",
      "thinkpad",
      'cd \'/srv/apps/api\' && exec "${SHELL:-/bin/sh}" -l',
    ]);
    expect(remoteTerminalArgv("thinkpad", "/a\'b")[3]).toBe(
      'cd \'/a\'\\\'\'b\' && exec "${SHELL:-/bin/sh}" -l',
    );
  });

  it("Windows 远程 workspace 用交互 PowerShell 并定位到目录", () => {
    const cmd = remoteTerminalCommand("C:\\Users\\u\\proj");
    expect(cmd).toContain("powershell -NoLogo -NoExit");
    expect(cmd).not.toContain("-NonInteractive");
    const encoded = /-EncodedCommand ([A-Za-z0-9+/=]+)$/u.exec(cmd)?.[1] ?? "";
    const script = Buffer.from(encoded, "base64").toString("utf16le");
    expect(script).toContain("Set-Location -LiteralPath");
    expect(remoteTerminalArgv("pc", "C:\\Users\\u\\proj")[3]).toBe(cmd);
  });

  it("已知终端映射运行命令参数，未知终端返回 undefined", () => {
    const argv = ["ssh", "-t", "h", "cmd"];
    expect(knownTerminalCommandArgs("ghostty")?.(argv)).toEqual(["-e", ...argv]);
    expect(knownTerminalCommandArgs("kitty")?.(argv)).toEqual(argv);
    expect(knownTerminalCommandArgs("gnome-terminal")?.(argv)).toEqual(["--", ...argv]);
    expect(knownTerminalCommandArgs("unknown-term")).toBeUndefined();
  });

  it("解析配置的终端 + 命令；.app 与未知终端返回 null 交给调用方处理", () => {
    const argv = ["ssh", "-t", "h", "cmd"];
    expect(resolveConfiguredTerminalCommand("linux", "kitty -1", argv)).toEqual({
      file: "kitty",
      args: ["-1", ...argv],
    });
    expect(resolveConfiguredTerminalCommand("darwin", "/Applications/Ghostty.app", argv)).toBeNull();
    expect(resolveConfiguredTerminalCommand("linux", "my-term", argv)).toBeNull();
    expect(resolveConfiguredTerminalCommand("linux", "", argv)).toBeNull();
  });
});
