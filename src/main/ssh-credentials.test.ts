/**
 * `ssh-credentials.ts` 的单测（AGENTS.md §4.2、§10）。
 *
 * 用假的 Electron `safeStorage` 验证：密码与密钥口令分开保存、删除互不影响，
 * 删除主机时两者一起清掉；askpass 脚本按提示类型区分口令与密码，
 * 且脚本内容不含任何凭据本体。
 */

import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** 假加密控制：可模拟持久化失败；vi.hoisted 避免 mock 提升竞态。 */
const { fakeSafeStorage, fakeControl } = vi.hoisted(() => {
  const control = { failEncrypt: false };
  return {
    fakeControl: control,
    fakeSafeStorage: {
      isEncryptionAvailable: () => true,
      encryptString: (plain: string) => {
        if (control.failEncrypt) throw new Error("disk full");
        return Buffer.from(`enc:${plain}`, "utf8");
      },
      decryptString: (buf: Buffer) => {
        const text = buf.toString("utf8");
        if (!text.startsWith("enc:")) throw new Error("bad ciphertext");
        return text.slice(4);
      },
    },
  };
});

vi.mock("electron", () => ({ safeStorage: fakeSafeStorage }));

import { ensureSshAskpassHelper, SshCredentialStore } from "./ssh-credentials";

let dir = "";

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "pc-ssh-cred-"));
  fakeControl.failEncrypt = false;
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("SshCredentialStore", () => {
  it("密码与密钥口令分开保存、可分别清除，重新加载后恢复", async () => {
    const store = new SshCredentialStore(dir);
    await store.set("prod", "login-pass");
    await store.setPassphrase("prod", "key-pass");
    expect(store.has("prod")).toBe(true);
    expect(store.get("prod")).toBe("login-pass");
    expect(store.hasPassphrase("prod")).toBe(true);
    expect(store.getPassphrase("prod")).toBe("key-pass");

    await store.delete("prod");
    expect(store.has("prod")).toBe(false);
    expect(store.hasPassphrase("prod")).toBe(true);

    const reloaded = new SshCredentialStore(dir);
    await reloaded.load();
    expect(reloaded.has("prod")).toBe(false);
    expect(reloaded.getPassphrase("prod")).toBe("key-pass");
  });

  it("落盘文件为 0600 且不含明文；deleteAll 清掉密码与口令", async () => {
    const store = new SshCredentialStore(dir);
    await store.set("prod", "secret-password");
    await store.setPassphrase("prod", "secret-passphrase");
    const file = join(dir, "ssh-credentials.json");
    const raw = await readFile(file, "utf8");
    expect(raw).not.toContain("secret-password");
    expect(raw).not.toContain("secret-passphrase");
    // Windows 的 chmod 不映射到 POSIX 权限位（返回 0o666），文件权限靠用户目录 ACL 保护。
    if (process.platform !== "win32") {
      expect((await stat(file)).mode & 0o777).toBe(0o600);
    }

    await store.deleteAll("prod");
    expect(store.has("prod")).toBe(false);
    expect(store.hasPassphrase("prod")).toBe(false);
    const reloaded = new SshCredentialStore(dir);
    await reloaded.load();
    expect(reloaded.has("prod")).toBe(false);
    expect(reloaded.hasPassphrase("prod")).toBe(false);
  });

  it("deleteAll persist 失败时恢复内存，重试能真正清空磁盘密文", async () => {
    const store = new SshCredentialStore(dir);
    await store.set("prod", "secret-password");
    await store.setPassphrase("prod", "secret-passphrase");

    fakeControl.failEncrypt = true;
    await expect(store.deleteAll("prod")).rejects.toThrow("disk full");
    expect(store.has("prod")).toBe(true);
    expect(store.get("prod")).toBe("secret-password");
    expect(store.hasPassphrase("prod")).toBe(true);
    expect(store.getPassphrase("prod")).toBe("secret-passphrase");

    fakeControl.failEncrypt = false;
    await store.deleteAll("prod");
    expect(store.has("prod")).toBe(false);
    expect(store.hasPassphrase("prod")).toBe(false);
    const reloaded = new SshCredentialStore(dir);
    await reloaded.load();
    expect(reloaded.has("prod")).toBe(false);
    expect(reloaded.hasPassphrase("prod")).toBe(false);
  });
});

describe("ensureSshAskpassHelper", () => {
  it("生成 0700 脚本：口令提示读 PI_CABLE_SSH_PASSPHRASE，其余读密码", async () => {
    const script = await ensureSshAskpassHelper(dir);
    if (process.platform !== "win32") {
      expect((await stat(script)).mode & 0o777).toBe(0o700);
    }
    const content = await readFile(script, "utf8");
    expect(content).toContain("*[Pp]assphrase*)");
    expect(content).toContain("PI_CABLE_SSH_PASSPHRASE");
    expect(content).toContain("PI_CABLE_SSH_PASSWORD");
    // 脚本是固定内容，不能写进任何凭据本体。
    expect(content).not.toMatch(/login-pass|secret-password/);
  });
});
