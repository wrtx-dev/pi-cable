/**
 * `ssh-targets.ts` 的单测（AGENTS.md §4.2）。
 *
 * 确认自定义主机的端口 / 用户 / 证书 / 密码选项进入 ssh argv 与环境，
 * 而密码不出现在命令行参数里；ssh config 别名的旧行为保持不变。
 */

import { homedir } from "node:os";
import { afterEach, describe, expect, it } from "vitest";
import {
  buildSshInvocation,
  configureSshTargets,
  resolveSshTargetFrom,
} from "./ssh-targets";

afterEach(() => configureSshTargets(null));

describe("resolveSshTargetFrom", () => {
  it("ssh config 别名：原样作为 destination，无额外选项", () => {
    expect(resolveSshTargetFrom("thinkpad", [])).toEqual({
      host: "thinkpad",
      destination: "thinkpad",
      options: [],
      custom: false,
    });
  });

  it("自定义主机：拼出 -p / -l / -i / IdentitiesOnly / accept-new 并展开 ~", () => {
    const target = resolveSshTargetFrom(
      "prod",
      [
        {
          name: "prod",
          hostname: "10.0.0.5",
          port: 2222,
          username: "deploy",
          identityFile: "~/.ssh/prod_key",
        },
      ],
      () => "secret",
    );
    expect(target.destination).toBe("10.0.0.5");
    expect(target.options).toEqual([
      "-p",
      "2222",
      "-l",
      "deploy",
      "-i",
      `${homedir()}/.ssh/prod_key`,
      "-o",
      "IdentitiesOnly=yes",
      "-o",
      "StrictHostKeyChecking=accept-new",
    ]);
    expect(target.password).toBe("secret");
    expect(target.custom).toBe(true);
  });
});

describe("buildSshInvocation", () => {
  it("无密码（别名）：保留 BatchMode=yes 与超时/保活参数", () => {
    configureSshTargets({ customHosts: () => [], passwordFor: () => undefined, askpassPath: "/ap" });
    const inv = buildSshInvocation("thinkpad", "echo hi", {
      keepalive: true,
      connectTimeoutSec: 8,
    });
    expect(inv.args[0]).toBe("-o");
    expect(inv.args).toContain("BatchMode=yes");
    expect(inv.args).toContain("ConnectTimeout=8");
    expect(inv.args).toContain("ServerAliveInterval=15");
    expect(inv.args.slice(-2)).toEqual(["thinkpad", "echo hi"]);
    expect(inv.askpassEnv).toBeUndefined();
    expect(inv.env.PI_CABLE_SSH_PASSWORD).toBeUndefined();
  });

  it("带密码的自定义主机：不设 BatchMode，走 askpass 环境且密码不在 argv 中", () => {
    configureSshTargets({
      customHosts: () => [
        { name: "prod", hostname: "10.0.0.5", port: 22, username: "deploy" },
      ],
      passwordFor: (host) => (host === "prod" ? "p@ss word" : undefined),
      askpassPath: "/tmp/pi-cable/ssh-askpass.sh",
    });
    const inv = buildSshInvocation("prod", "echo hi", {
      tty: true,
      keepalive: true,
      connectTimeoutSec: 8,
    });
    expect(inv.args).toContain("-t");
    expect(inv.args).not.toContain("BatchMode=yes");
    expect(inv.args).toContain("NumberOfPasswordPrompts=1");
    expect(inv.args.join(" ")).not.toContain("p@ss word");
    expect(inv.args.slice(-2)).toEqual(["10.0.0.5", "echo hi"]);
    expect(inv.env.SSH_ASKPASS).toBe("/tmp/pi-cable/ssh-askpass.sh");
    expect(inv.env.SSH_ASKPASS_REQUIRE).toBe("force");
    expect(inv.env.PI_CABLE_SSH_PASSWORD).toBe("p@ss word");
    expect(inv.askpassEnv?.PI_CABLE_SSH_PASSWORD).toBe("p@ss word");
  });

  it("自定义主机无密码（仅证书）：仍然 BatchMode=yes，带自定义选项", () => {
    configureSshTargets({
      customHosts: () => [
        { name: "keyonly", hostname: "key.example.com", port: 2200, identityFile: "/keys/id" },
      ],
      passwordFor: () => undefined,
      askpassPath: "/ap",
    });
    const inv = buildSshInvocation("keyonly", "true");
    expect(inv.args).toContain("BatchMode=yes");
    expect(inv.args).toEqual(
      expect.arrayContaining(["-p", "2200", "-i", "/keys/id", "key.example.com"]),
    );
    expect(inv.env.PI_CABLE_SSH_PASSWORD).toBeUndefined();
  });
});
