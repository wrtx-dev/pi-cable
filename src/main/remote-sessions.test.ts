/**
 * `remote-sessions.ts` 的单测（AGENTS.md §4.2、§9.1）。
 *
 * 只测纯函数：TSV 解析与脚本生成。真连主机的路径在人工验收里做。
 */

import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildListSessionsScript,
  buildWindowsListSessionsScript,
  DEFAULT_REMOTE_SESSION_SUBDIR,
  parseRemoteSessionRows,
} from "./remote-sessions";

describe("parseRemoteSessionRows", () => {
  it("解析出路径 / 时间 / 大小 / cwd / 名称", () => {
    const header = JSON.stringify({ type: "session", cwd: "/home/u/proj", timestamp: "t" });
    const info = JSON.stringify({ type: "session_info", name: "修复登录" });
    const stdout = [`1700000000\t2048\t/home/u/.pi/agent/sessions/x/a.jsonl\t${header}\t${info}`].join(
      "\n",
    );

    const rows = parseRemoteSessionRows(stdout);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      path: "/home/u/.pi/agent/sessions/x/a.jsonl",
      updatedAt: 1_700_000_000_000,
      size: 2048,
      cwd: "/home/u/proj",
      name: "修复登录",
    });
  });

  it("从首条用户消息提取预览（数组 content）", () => {
    const header = JSON.stringify({ type: "session", cwd: "/p" });
    const user = JSON.stringify({
      type: "message",
      message: { role: "user", content: [{ type: "text", text: "帮我把登录  改成\nOAuth" }] },
    });
    const rows = parseRemoteSessionRows(`1700000000\t10\t/a.jsonl\t${header}\t\t${user}`);
    expect(rows[0]?.preview).toBe("帮我把登录 改成 OAuth");
  });

  it("被截断的用户消息用正则兜底取文本", () => {
    const header = JSON.stringify({ type: "session", cwd: "/p" });
    const truncated = '{"type":"message","message":{"role":"user","content":[{"type":"text","text":"先看一';
    const rows = parseRemoteSessionRows(`1700000000\t10\t/a.jsonl\t${header}\t\t${truncated}`);
    expect(rows[0]?.preview).toBe("先看一");
  });

  it("没有 session_info 时 name 为 undefined，仍然保留该行", () => {
    const header = JSON.stringify({ type: "session", cwd: "/p" });
    const rows = parseRemoteSessionRows(`1700000000\t10\t/a.jsonl\t${header}\t`);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.name).toBeUndefined();
  });

  it("损坏的 JSON 不影响整行，只是缺字段", () => {
    const rows = parseRemoteSessionRows(`1700000000\t10\t/a.jsonl\t{not-json\t{also-bad`);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ path: "/a.jsonl", cwd: undefined, name: undefined });
  });

  it("跳过空行与字段不足的行", () => {
    expect(parseRemoteSessionRows("\n\ngarbage\n1\t2\tonly-three\n")).toEqual([]);
  });

  it("容忍 CRLF 与重复项", () => {
    const header = JSON.stringify({ type: "session", cwd: "/p" });
    const line = `1700000000\t1\t/a.jsonl\t${header}\t`;
    expect(parseRemoteSessionRows(`${line}\r\n${line}\r\n`)).toHaveLength(2);
  });
});

describe("buildListSessionsScript", () => {
  it("macOS 用 BSD stat 方言", () => {
    const script = buildListSessionsScript("/s", "Darwin");
    expect(script).toContain("stat -f '%m %z %N'");
    expect(script).not.toContain("stat -c");
  });

  it("Linux 用 GNU stat 方言", () => {
    const script = buildListSessionsScript("/s", "Linux");
    expect(script).toContain("stat -c '%Y %s %n'");
    expect(script).not.toContain("stat -f");
  });

  it("目录不存在时以 3 退出（上层当作空列表，不报错）", () => {
    expect(buildListSessionsScript("/s", "Linux")).toContain("|| exit 3");
  });

  it("批量 stat + 单个 awk：每文件不再各起 stat/awk 进程", () => {
    const script = buildListSessionsScript("/s", "Linux");
    expect(script).toContain("-exec stat -c '%Y %s %n' {} +");
    expect(script.split("| awk '")).toHaveLength(2);
  });

  it("目录路径里的单引号被转义，不会拆坏脚本", () => {
    expect(buildListSessionsScript("/a'b", "Linux")).toContain(`d='/a'\\''b'`);
  });

  it("默认远端目录相对家目录解析", () => {
    expect(DEFAULT_REMOTE_SESSION_SUBDIR).toBe(".pi/agent/sessions");
  });

  it("不传目录时跟随远端的 PI_CODING_AGENT_DIR，否则回落 $HOME/.pi/agent/sessions", () => {
    const script = buildListSessionsScript(undefined, "Linux");
    expect(script).toContain("PI_CODING_AGENT_DIR");
    expect(script).toContain(`d="$HOME"/'.pi/agent/sessions'`);
    // 两者都没有时不会去猜一个本机路径。
    expect(script).not.toContain("/Users/");
  });

  it("$HOME 必须留给远端展开（否则默认目录被判成不存在 → 空列表）", () => {
    const script = buildListSessionsScript("$HOME/.pi/agent/sessions", "Linux");
    expect(script).toContain(`d="$HOME"/'.pi/agent/sessions'`);
    expect(script).not.toContain(`'$HOME/.pi/agent/sessions'`);
  });
});

describe("listSessions 脚本实跑（本机 sh）", () => {
  // Windows 上没有 sh；本地开发机是 macOS/Linux，够覆盖真机逻辑。
  it.skipIf(process.platform === "win32")("列出会话并输出 5 段 TSV，名称与 cwd 都能解析", () => {
    const dir = mkdtempSync(join(tmpdir(), "pi-cable-remote-"));
    try {
      const bucket = join(dir, "bucket");
      mkdirSync(bucket);
      writeFileSync(
        join(bucket, "1.jsonl"),
        [
          JSON.stringify({ type: "session", version: 3, cwd: "/p" }),
          JSON.stringify({ type: "message", role: "user", text: "hi" }),
          JSON.stringify({ type: "session_info", name: "远程会话" }),
          "",
        ].join("\n"),
      );

      const os = process.platform === "darwin" ? "Darwin" : "Linux";
      // 同时覆盖 `$HOME` 拼接（默认目录的形式）：把 HOME 指到临时目录再跑。
      const stdout = execFileSync("sh", ["-c", buildListSessionsScript("$HOME", os)], {
        env: { ...process.env, HOME: dir },
        encoding: "utf-8",
      });

      const rows = parseRemoteSessionRows(stdout);
      expect(rows).toHaveLength(1);
      expect(rows[0]?.name).toBe("远程会话");
      expect(rows[0]?.cwd).toBe("/p");
      expect(rows[0]?.size).toBeGreaterThan(0);
      expect(rows[0]?.updatedAt).toBeGreaterThan(0);
      // 预览来自首条用户消息（远端没有 session_info 时的显示标签）。
      expect(rows[0]?.preview).toBe("hi");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.skipIf(process.platform === "win32")("一次列出多个文件，路径含空格也能解析", () => {
    const dir = mkdtempSync(join(tmpdir(), "pi-cable-remote-multi-"));
    try {
      const bucket = join(dir, "my sessions");
      mkdirSync(bucket);
      for (const [name, text, cwd] of [
        ["one.jsonl", "第一条", "/p1"],
        ["two.jsonl", "第二条", "/p2"],
      ] as const) {
        writeFileSync(
          join(bucket, name),
          [
            JSON.stringify({ type: "session", version: 3, cwd }),
            JSON.stringify({ type: "message", message: { role: "user", content: [{ type: "text", text }] } }),
            "",
          ].join("\n"),
        );
      }

      const os = process.platform === "darwin" ? "Darwin" : "Linux";
      const stdout = execFileSync("sh", ["-c", buildListSessionsScript(bucket, os)], {
        encoding: "utf-8",
      });
      const rows = parseRemoteSessionRows(stdout);
      expect(rows).toHaveLength(2);
      expect(rows.map((row) => row.cwd).sort()).toEqual(["/p1", "/p2"]);
      expect(rows.map((row) => row.preview).sort()).toEqual(["第一条", "第二条"]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.skipIf(process.platform === "win32")(
    "超大文件走 head/tail 窗口：尾部 session_info 与头部 preview 都能解析",
    () => {
      const dir = mkdtempSync(join(tmpdir(), "pi-cable-remote-big-"));
      try {
        const header = JSON.stringify({ type: "session", version: 3, cwd: "/p-big" });
        const user = JSON.stringify({
          type: "message",
          message: { role: "user", content: [{ type: "text", text: "大文件预览" }] },
        });
        const filler = JSON.stringify({ type: "message", message: { role: "assistant", content: [] } });
        const body = Array.from({ length: 20_000 }, () => filler).join("\n");
        const info = JSON.stringify({ type: "session_info", name: "大文件会话" });
        const filePath = join(dir, "big 'named' file.jsonl");
        writeFileSync(filePath, `${header}\n${user}\n${body}\n${info}\n`, "utf8");
        const os = process.platform === "darwin" ? "Darwin" : "Linux";
        const script = buildListSessionsScript(dir, os);
        expect(script).toContain("head -c 1048576");
        expect(script).toContain("tail -c 65536");
        const stdout = execFileSync("sh", ["-c", script], { encoding: "utf-8" });
        const rows = parseRemoteSessionRows(stdout);
        expect(rows.find((row) => row.path.endsWith("big 'named' file.jsonl"))).toMatchObject({
          cwd: "/p-big",
          name: "大文件会话",
          preview: "大文件预览",
        });
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  );

  it.skipIf(process.platform === "win32")(
    "session_info 埋在超大文件中间时回退全扫，不丢名称",
    () => {
      const dir = mkdtempSync(join(tmpdir(), "pi-cable-remote-mid-"));
      try {
        const header = JSON.stringify({ type: "session", version: 3, cwd: "/p-mid" });
        const user = JSON.stringify({
          type: "message",
          message: { role: "user", content: "中间命名预览" },
        });
        const filler = JSON.stringify({ type: "message", message: { role: "assistant", content: [] } });
        const half = Array.from({ length: 10_000 }, () => filler).join("\n");
        const info = JSON.stringify({ type: "session_info", name: "中间名字" });
        const filePath = join(dir, "big-mid.jsonl");
        writeFileSync(
          filePath,
          `${header}\n${user}\n${half}\n${info}\n${half}\n`,
          "utf8",
        );
        const os = process.platform === "darwin" ? "Darwin" : "Linux";
        const stdout = execFileSync("sh", ["-c", buildListSessionsScript(dir, os)], {
          encoding: "utf-8",
        });
        const rows = parseRemoteSessionRows(stdout);
        expect(rows.find((row) => row.path.endsWith("big-mid.jsonl"))).toMatchObject({
          cwd: "/p-mid",
          name: "中间名字",
          preview: "中间命名预览",
        });
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  );
});

describe("buildWindowsListSessionsScript", () => {
  it("PowerShell 脚本检测目录并输出同形 TSV（含 session_info / user 提取）", () => {
    const script = buildWindowsListSessionsScript("C:\\Users\\u\\.pi\\agent\\sessions");
    expect(script).toContain("exit 3");
    expect(script).toContain('"type":"session_info"');
    expect(script).toContain('"role":"user"');
    expect(script).toContain("ToUnixTimeSeconds");
    // 路径经 Base64 传入，不直接拼进脚本。
    expect(script).not.toContain("C:\\Users\\u\\.pi\\agent\\sessions");
  });
});
