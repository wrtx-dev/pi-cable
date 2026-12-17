/**
 * `system-actions.ts` 纯函数单测（AGENTS.md §7.8、§10）。
 *
 * `.command` 脚本不能直接写入密码或密钥口令：只生成导出语句与 0600 短命文件计划。
 */

import { describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({ shell: { openPath: vi.fn() } }));

import { planMacCommandScript } from "./system-actions";

describe("planMacCommandScript", () => {
  it("密码与密钥口令都走 0600 短命文件，不写进 .command 文本", () => {
    const plan = planMacCommandScript(
      ["ssh", "-t", "prod"],
      {
        SSH_ASKPASS: "/tmp/askpass.sh",
        SSH_ASKPASS_REQUIRE: "force",
        LC_ALL: "C",
        PI_CABLE_SSH_PASSWORD: "login-secret",
        PI_CABLE_SSH_PASSPHRASE: "key-secret",
      },
      "/tmp/term",
    );
    const script = plan.lines.join("\n");
    expect(script).not.toContain("login-secret");
    expect(script).not.toContain("key-secret");
    expect(script).toContain("export PI_CABLE_SSH_PASSWORD=\"$(cat '/tmp/term/password')\"");
    expect(script).toContain("export PI_CABLE_SSH_PASSPHRASE=\"$(cat '/tmp/term/passphrase')\"");
    expect(script).toContain("rm -f '/tmp/term/password'");
    expect(script).toContain("rm -f '/tmp/term/passphrase'");
    expect(script).toContain("rm -f \"$0\"");
    expect(script).toContain("export LC_ALL='C'");
    expect(plan.secretFiles).toEqual([
      { path: "/tmp/term/password", value: "login-secret" },
      { path: "/tmp/term/passphrase", value: "key-secret" },
    ]);
  });

  it("没有凭据时只生成普通环境导出与 exec 行", () => {
    const plan = planMacCommandScript(["ssh", "host"], { SSH_ASKPASS: "/ap" }, "/tmp/term");
    expect(plan.secretFiles).toEqual([]);
    expect(plan.lines.join("\n")).not.toContain("PI_CABLE_SSH_PASSWORD");
    expect(plan.lines.at(-1)).toBe("exec 'ssh' 'host'");
  });
});
