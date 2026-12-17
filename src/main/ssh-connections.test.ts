/**
 * `ssh-connections.ts` 的单测（AGENTS.md §4.2）。
 *
 * 覆盖自定义 SSH 主机的字段校验与配置归一化（配置损坏不能阻塞启动）。
 */

import { describe, expect, it } from "vitest";
import { normalizeCustomSshHost, validateCustomSshHost } from "./ssh-connections";

describe("validateCustomSshHost", () => {
  it("接受合法资料并整理类型（端口字符串 → 数字）", () => {
    expect(
      validateCustomSshHost({
        name: "prod-1",
        hostname: "192.168.1.20",
        port: "2222",
        username: "deploy",
        identityFile: "~/.ssh/prod_ed25519",
      }),
    ).toEqual({
      ok: true,
      profile: {
        name: "prod-1",
        hostname: "192.168.1.20",
        port: 2222,
        username: "deploy",
        identityFile: "~/.ssh/prod_ed25519",
      },
    });
  });

  it("省略可选字段也是合法资料", () => {
    expect(validateCustomSshHost({ name: "box", hostname: "box.example.com" })).toEqual({
      ok: true,
      profile: { name: "box", hostname: "box.example.com" },
    });
  });

  it("拒绝非法名称 / 主机地址 / 端口 / 用户名 / 证书路径并按字段报告", () => {
    expect(validateCustomSshHost({ name: "-bad", hostname: "h" })).toEqual({
      ok: false,
      field: "name",
    });
    expect(validateCustomSshHost({ name: "a b", hostname: "h" })).toEqual({
      ok: false,
      field: "name",
    });
    expect(validateCustomSshHost({ name: "ok", hostname: "-oProxyCommand=evil" })).toEqual({
      ok: false,
      field: "hostname",
    });
    expect(validateCustomSshHost({ name: "ok", hostname: "host with space" })).toEqual({
      ok: false,
      field: "hostname",
    });
    expect(validateCustomSshHost({ name: "ok", hostname: "h", port: 0 })).toEqual({
      ok: false,
      field: "port",
    });
    expect(validateCustomSshHost({ name: "ok", hostname: "h", port: "70000" })).toEqual({
      ok: false,
      field: "port",
    });
    expect(validateCustomSshHost({ name: "ok", hostname: "h", port: "abc" })).toEqual({
      ok: false,
      field: "port",
    });
    expect(validateCustomSshHost({ name: "ok", hostname: "h", username: "-root" })).toEqual({
      ok: false,
      field: "username",
    });
    expect(
      validateCustomSshHost({ name: "ok", hostname: "h", identityFile: "relative/key" }),
    ).toEqual({ ok: false, field: "identityFile" });
    expect(
      validateCustomSshHost({ name: "ok", hostname: "h", identityFile: "/a\nb" }),
    ).toEqual({ ok: false, field: "identityFile" });
  });

  it("IPv6 主机地址可接受", () => {
    expect(validateCustomSshHost({ name: "v6", hostname: "2001:db8::1" }).ok).toBe(true);
  });

  it("接受跳板机与主机键校验策略，并拒绝非法值", () => {
    expect(
      validateCustomSshHost({
        name: "jump",
        hostname: "app.internal",
        proxyJump: "user@bastion:2222",
        hostKeyPolicy: "strict",
      }),
    ).toEqual({
      ok: true,
      profile: {
        name: "jump",
        hostname: "app.internal",
        proxyJump: "user@bastion:2222",
        hostKeyPolicy: "strict",
      },
    });
    expect(
      validateCustomSshHost({ name: "jump", hostname: "h", proxyJump: "-oProxyCommand=x" }),
    ).toEqual({ ok: false, field: "proxyJump" });
    expect(
      validateCustomSshHost({ name: "jump", hostname: "h", proxyJump: "a, ,b" }),
    ).toEqual({ ok: false, field: "proxyJump" });
    expect(
      validateCustomSshHost({
        name: "jump",
        hostname: "h",
        proxyJump: "ok,-oProxyCommand=id",
      }),
    ).toEqual({ ok: false, field: "proxyJump" });
    expect(
      validateCustomSshHost({ name: "jump", hostname: "h", proxyJump: "bastion\n-oX" }),
    ).toEqual({ ok: false, field: "proxyJump" });
    expect(
      validateCustomSshHost({ name: "jump", hostname: "h", hostKeyPolicy: "off" }),
    ).toEqual({ ok: false, field: "hostKeyPolicy" });
  });
});

describe("normalizeCustomSshHost", () => {
  it("配置里损坏的条目被丢弃，非法可选字段被忽略", () => {
    expect(normalizeCustomSshHost(null)).toBeNull();
    expect(normalizeCustomSshHost({ name: "", hostname: "h" })).toBeNull();
    expect(normalizeCustomSshHost({ name: "ok", hostname: "" })).toBeNull();
    expect(
      normalizeCustomSshHost({
        name: "ok",
        hostname: "h",
        port: 99999,
        username: "bad user",
        identityFile: "relative",
      }),
    ).toEqual({ name: "ok", hostname: "h" });
  });

  it("保留合法字段并去除首尾空白", () => {
    expect(
      normalizeCustomSshHost({
        name: " ok ",
        hostname: " h.example ",
        port: 2200,
        username: " u ",
        proxyJump: " bastion ",
        hostKeyPolicy: "strict",
      }),
    ).toEqual({
      name: "ok",
      hostname: "h.example",
      port: 2200,
      username: "u",
      proxyJump: "bastion",
      hostKeyPolicy: "strict",
    });
  });

  it("非法跳板机 / 主机键策略被忽略而不丢弃整条主机", () => {
    expect(
      normalizeCustomSshHost({
        name: "ok",
        hostname: "h",
        proxyJump: "-bad",
        hostKeyPolicy: "insecure",
      }),
    ).toEqual({ name: "ok", hostname: "h" });
  });
});
