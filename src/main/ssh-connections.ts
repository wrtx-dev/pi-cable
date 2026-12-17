/**
 * 自定义 SSH 主机的校验与归一化（AGENTS.md §4.2）。
 *
 * 纯函数：渲染层提交的资料与 `config.json` 里的旧数据都先过这里，
 * 主进程任何地方都不直接把未校验的主机名 / 用户 / 端口拼进 ssh argv。
 */

import type { CustomSshHost } from "../shared/types";
import { isValidSshAlias } from "./ssh-config";

/** 校验失败时指出哪个字段（调用方据此映射 i18n 文案）。 */
export type CustomSshHostField =
  | "name"
  | "hostname"
  | "port"
  | "username"
  | "identityFile"
  | "proxyJump"
  | "hostKeyPolicy";

/** 严格校验结果（保存 / 编辑时用）。 */
export type ValidateCustomSshHostResult =
  | { ok: true; profile: CustomSshHost }
  | { ok: false; field: CustomSshHostField };

/**
 * 主机地址是否可用作 ssh destination。
 *
 * 允许域名、IPv4、IPv6 字面量（含冒号）；拒绝空白 / 控制字符 / 以 `-` 开头
 * （后者会被 ssh 当成选项）。
 */
function isValidHostname(value: string): boolean {
  if (value === "" || value.length > 255) return false;
  if (value.startsWith("-")) return false;
  // eslint-disable-next-line no-control-regex -- 控制字符正是要拒绝的东西
  return !/[\s\u0000-\u001f\u007f]/u.test(value);
}

/**
 * 用户名是否合法（以 `-l` 参数传入，仍然只接受保守字符集）。
 */
function isValidUsername(value: string): boolean {
  return /^[A-Za-z0-9_.][A-Za-z0-9_.@-]{0,63}$/u.test(value);
}

/**
 * 证书 / 私钥路径：不接受换行与 NUL；空串表示未填写。
 */
function isValidIdentityPath(value: string): boolean {
  if (value === "" || value.length > 4096) return false;
  if (/[\r\n\0]/u.test(value)) return false;
  // 绝对路径、`~/…` 或 Windows 盘符路径；相对路径会相对应用 cwd，容易指错文件。
  return value.startsWith("/") || value.startsWith("~/") || /^[A-Za-z]:[\\/]/u.test(value);
}

/**
 * 跳板机地址（`-J` 的值）是否合法。
 *
 * 支持 `host` / `user@host` / `host:port` / 逗号分隔的多跳，但不能为空、
 * 不能以 `-` 开头（会被 ssh 当成选项），也不能含空白或控制字符。
 * 具体的主机名 / 端口解析交给 ssh 自己，这里只做安全边界。
 */
function isValidProxyJump(value: string): boolean {
  if (value === "" || value.length > 1024) return false;
  if (value.startsWith("-")) return false;
  if (/[\s\u0000-\u001f\u007f]/u.test(value)) return false;
  // 不允许空段（`,,`）/首尾逗号，且每一段都不能以 `-` 开头：
  // `-J` 的值会按逗号拆成多跳，`ok,-oProxyCommand=...` 这种后段选项注入必须拒绝。
  return value.split(",").every((segment) => {
    const trimmed = segment.trim();
    return trimmed !== "" && !trimmed.startsWith("-");
  });
}

/**
 * 解析端口输入。
 *
 * @param raw 原始值（number / 数字字符串 / 空）。
 * @returns `undefined` 表示未填写；`null` 表示非法。
 */
function parsePort(raw: unknown): { seen: boolean; value?: number; invalid: boolean } {
  if (raw === undefined || raw === null || raw === "") return { seen: false, invalid: false };
  if (typeof raw === "number") {
    if (!Number.isInteger(raw) || raw < 1 || raw > 65535) return { seen: true, invalid: true };
    return { seen: true, value: raw, invalid: false };
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (trimmed === "") return { seen: false, invalid: false };
    if (!/^\d{1,5}$/u.test(trimmed)) return { seen: true, invalid: true };
    const value = Number(trimmed);
    if (value < 1 || value > 65535) return { seen: true, invalid: true };
    return { seen: true, value, invalid: false };
  }
  return { seen: true, invalid: true };
}

/**
 * 宽松归一化配置里的自定义主机（加载 config.json 时用）。
 *
 * 资料损坏时丢弃整条（name/hostname 不合法）或忽略非法可选字段，
 * 不能因为一条坏配置让应用启动失败（§9.2）。
 *
 * @param raw 原始未知值。
 * @returns 合法主机；无效返回 null。
 */
export function normalizeCustomSshHost(raw: unknown): CustomSshHost | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const name = typeof record.name === "string" ? record.name.trim() : "";
  if (!isValidSshAlias(name)) return null;
  const hostname = typeof record.hostname === "string" ? record.hostname.trim() : "";
  if (!isValidHostname(hostname)) return null;

  const profile: CustomSshHost = { name, hostname };
  const port = parsePort(record.port);
  if (!port.invalid && port.value !== undefined) profile.port = port.value;
  const username = typeof record.username === "string" ? record.username.trim() : "";
  if (username !== "" && isValidUsername(username)) profile.username = username;
  const identity = typeof record.identityFile === "string" ? record.identityFile.trim() : "";
  if (identity !== "" && isValidIdentityPath(identity)) profile.identityFile = identity;
  const proxyJump = typeof record.proxyJump === "string" ? record.proxyJump.trim() : "";
  if (proxyJump !== "" && isValidProxyJump(proxyJump)) profile.proxyJump = proxyJump;
  if (record.hostKeyPolicy === "accept-new" || record.hostKeyPolicy === "strict") {
    profile.hostKeyPolicy = record.hostKeyPolicy;
  }
  return profile;
}

/**
 * 严格校验保存请求里的自定义主机。
 *
 * 与 `normalizeCustomSshHost` 共享判定，但把非法输入细分成字段错误，
 * 由主进程 IPC 映射成可读文案（不静默丢用户输入）。
 *
 * @param raw 渲染层提交的对象。
 * @returns 校验后的 profile 或失败字段。
 */
export function validateCustomSshHost(raw: unknown): ValidateCustomSshHostResult {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, field: "name" };
  }
  const record = raw as Record<string, unknown>;
  const name = typeof record.name === "string" ? record.name.trim() : "";
  if (!isValidSshAlias(name)) return { ok: false, field: "name" };

  const hostname = typeof record.hostname === "string" ? record.hostname.trim() : "";
  if (!isValidHostname(hostname)) return { ok: false, field: "hostname" };

  const port = parsePort(record.port);
  if (port.invalid) return { ok: false, field: "port" };

  let username: string | undefined;
  if (record.username !== undefined && record.username !== null) {
    if (typeof record.username !== "string") return { ok: false, field: "username" };
    const trimmed = record.username.trim();
    if (trimmed !== "") {
      if (!isValidUsername(trimmed)) return { ok: false, field: "username" };
      username = trimmed;
    }
  }

  let identityFile: string | undefined;
  if (record.identityFile !== undefined && record.identityFile !== null) {
    if (typeof record.identityFile !== "string") return { ok: false, field: "identityFile" };
    const trimmed = record.identityFile.trim();
    if (trimmed !== "") {
      if (!isValidIdentityPath(trimmed)) return { ok: false, field: "identityFile" };
      identityFile = trimmed;
    }
  }

  let proxyJump: string | undefined;
  if (record.proxyJump !== undefined && record.proxyJump !== null) {
    if (typeof record.proxyJump !== "string") return { ok: false, field: "proxyJump" };
    const trimmed = record.proxyJump.trim();
    if (trimmed !== "") {
      if (!isValidProxyJump(trimmed)) return { ok: false, field: "proxyJump" };
      proxyJump = trimmed;
    }
  }

  let hostKeyPolicy: CustomSshHost["hostKeyPolicy"];
  if (record.hostKeyPolicy !== undefined && record.hostKeyPolicy !== null) {
    if (record.hostKeyPolicy !== "accept-new" && record.hostKeyPolicy !== "strict") {
      return { ok: false, field: "hostKeyPolicy" };
    }
    hostKeyPolicy = record.hostKeyPolicy;
  }

  const profile: CustomSshHost = { name, hostname };
  if (port.value !== undefined) profile.port = port.value;
  if (username !== undefined) profile.username = username;
  if (identityFile !== undefined) profile.identityFile = identityFile;
  if (proxyJump !== undefined) profile.proxyJump = proxyJump;
  if (hostKeyPolicy !== undefined) profile.hostKeyPolicy = hostKeyPolicy;
  return { ok: true, profile };
}
