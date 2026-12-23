/**
 * `ssh-config.ts` 的单测（AGENTS.md §4.2）。
 *
 * 只测纯解析函数：真读 `~/.ssh/config` 的行为在集成里验证。
 */

import { homedir } from "node:os";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { isValidSshAlias, parseIncludeDirectives, parseSshConfigHosts } from "./ssh-config";

describe("parseSshConfigHosts", () => {
  it("取出 Host 别名，忽略通配与否定项", () => {
    const text = [
      "Host thinkpad",
      "  HostName 192.168.0.10",
      "  User m0nk3y",
      "Host ser build-box",
      "Host *",
      "Host !bad",
      "Host 10.0.0.? ",
    ].join("\n");

    expect(parseSshConfigHosts(text)).toEqual(["thinkpad", "ser", "build-box"]);
  });

  it("支持 `Host=name` 写法、注释与 CRLF", () => {
    const text = "Host=thinkpad # 我的笔记本\r\n# Host ignored\r\n  Host   pad\r\n";
    expect(parseSshConfigHosts(text)).toEqual(["thinkpad", "pad"]);
  });

  it("去重并保持出现顺序", () => {
    const text = ["Host a b", "Host b c"].join("\n");
    expect(parseSshConfigHosts(text)).toEqual(["a", "b", "c"]);
  });

  it("忽略非 Host 指令", () => {
    const text = ["HostName foo", "User bar", "Port 22", "Match all"].join("\n");
    expect(parseSshConfigHosts(text)).toEqual([]);
  });
});

describe("parseIncludeDirectives", () => {
  it("展开 ~ 并按基准目录解析相对路径", () => {
    const dir = resolve("/home/u/.ssh");
    const paths = parseIncludeDirectives("Include conf.d/*\nInclude ~/other.conf", dir);
    expect(paths[0]).toBe(resolve(dir, "conf.d/*"));
    expect(paths[1]).toBe(resolve(homedir(), "other.conf"));
  });

  it("没有 Include 时返回空数组", () => {
    expect(parseIncludeDirectives("Host a\n", "/x")).toEqual([]);
  });
});

describe("isValidSshAlias（防 ssh 选项注入）", () => {
  it("拒绝以 - 开头的别名（会被 ssh 当选项）", () => {
    for (const host of ["-Jattacker", "-oProxyCommand=x", "-lroot", "--"]) {
      expect(isValidSshAlias(host)).toBe(false);
    }
  });

  it("接受常见的别名形态", () => {
    for (const host of ["thinkpad", "ser", "user@host", "192.168.0.3", "a_b.c-d"]) {
      expect(isValidSshAlias(host)).toBe(true);
    }
  });

  it("拒绝空串、空白与超长值", () => {
    expect(isValidSshAlias("")).toBe(false);
    expect(isValidSshAlias("a b")).toBe(false);
    expect(isValidSshAlias("a".repeat(256))).toBe(false);
  });
});
