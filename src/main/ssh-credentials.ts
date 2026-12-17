/**
 * 自定义 SSH 主机的密码存储（AGENTS.md §4.2）。
 *
 * 密码**不写进 config.json**：用 Electron `safeStorage` 加密后单独存到
 * `userData/ssh-credentials.json`（文件 0600），渲染层永远拿不到明文。
 * 单独成文件也避免 config.json 被用户复制/截图时意外带出凭据。
 */

import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { safeStorage } from "electron";

/** 凭据文件名（在 userData 下）。 */
const CREDENTIALS_FILE = "ssh-credentials.json";
/** askpass 辅助脚本文件名（只从环境变量读密码，不含密码本体）。 */
const ASKPASS_FILE = "ssh-askpass.sh";

/** 凭据存储：内存缓存 + 加密落盘。 */
export class SshCredentialStore {
  private readonly filePath: string;
  private passwords = new Map<string, string>();
  /** 写入串行化，避免并发 set/delete 的临时文件互踩。 */
  private chain: Promise<void> = Promise.resolve();

  /**
   * @param userDataDir Electron userData 目录。
   */
  constructor(userDataDir: string) {
    this.filePath = join(userDataDir, CREDENTIALS_FILE);
  }

  /**
   * 从磁盘加载并解密凭据。
   *
   * 文件缺失、损坏或系统未提供可用加密时退化为空表（不阻塞启动）；
   * 仅影响「已保存密码」能否加载，用户仍可重新输入。
   */
  async load(): Promise<void> {
    try {
      if (!safeStorage.isEncryptionAvailable()) return;
      const raw = await readFile(this.filePath, "utf8");
      const parsed = JSON.parse(raw) as { version?: unknown; data?: unknown };
      if (parsed.version !== 1 || typeof parsed.data !== "string") return;
      const plain = safeStorage.decryptString(Buffer.from(parsed.data, "base64"));
      const entries = JSON.parse(plain) as unknown;
      if (!entries || typeof entries !== "object" || Array.isArray(entries)) return;
      const next = new Map<string, string>();
      for (const [host, password] of Object.entries(entries as Record<string, unknown>)) {
        if (host !== "" && typeof password === "string") next.set(host, password);
      }
      this.passwords = next;
    } catch {
      // 损坏 / 密钥变化：当作没有保存过密码；不覆盖现场文件，用户重新保存即可。
    }
  }

  /** 是否已为某台主机保存密码。 */
  has(host: string): boolean {
    return this.passwords.has(host);
  }

  /** 取密码（仅主进程内使用，绝不回传渲染层）。 */
  get(host: string): string | undefined {
    return this.passwords.get(host);
  }

  /** 已保存密码的主机名列表（诊断 / 派生视图用）。 */
  list(): string[] {
    return [...this.passwords.keys()];
  }

  /**
   * 保存 / 替换密码；系统安全存储不可用时抛错（由 IPC 映射成可读文案）。
   *
   * @param host 主机键。
   * @param password 明文密码。
   */
  async set(host: string, password: string): Promise<void> {
    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error("SSH_SECRET_UNAVAILABLE");
    }
    this.passwords.set(host, password);
    await this.persist();
  }

  /**
   * 删除某台主机的密码（没有时什么也不做）。
   *
   * @param host 主机键。
   */
  async delete(host: string): Promise<void> {
    if (!this.passwords.delete(host)) return;
    await this.persist();
  }

  /**
   * 原子写回加密凭据。
   *
   * 使用固定 `.tmp` + 串行链：并发 persist 不会互相踩（与 ConfigStore 同一做法）。
   */
  private persist(): Promise<void> {
    this.chain = this.chain
      .catch(() => undefined)
      .then(async () => {
        const data = safeStorage.encryptString(JSON.stringify(Object.fromEntries(this.passwords)));
        await mkdir(dirname(this.filePath), { recursive: true });
        const tmp = `${this.filePath}.tmp`;
        await writeFile(tmp, JSON.stringify({ version: 1, data: data.toString("base64") }), {
          encoding: "utf8",
          mode: 0o600,
        });
        await chmod(tmp, 0o600);
        await rename(tmp, this.filePath);
      });
    return this.chain;
  }
}

/**
 * 落一个 0700 的 askpass 辅助脚本（内容固定，不含任何密码）。
 *
 * ssh 在需要口令时执行它；密码通过每个子进程独立的环境变量传入，
 * 脚本只负责把 `$PI_CABLE_SSH_PASSWORD` 打到 stdout。
 *
 * @param userDataDir Electron userData 目录。
 * @returns 辅助脚本绝对路径。
 */
export async function ensureSshAskpassHelper(userDataDir: string): Promise<string> {
  const filePath = join(userDataDir, ASKPASS_FILE);
  await mkdir(dirname(filePath), { recursive: true });
  await writeFile(
    filePath,
    "#!/bin/sh\nprintf '%s\\n' \"$PI_CABLE_SSH_PASSWORD\"\n",
    { encoding: "utf8", mode: 0o700 },
  );
  await chmod(filePath, 0o700);
  return filePath;
}
