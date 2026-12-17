/**
 * SSH 连接目标解析（AGENTS.md §4.2）。
 *
 * 主机可能来自 `~/.ssh/config` 的别名，也可能是应用内自定义连接（不在 ssh config 里，
 * 需要自己拼 `-p / -l / -i` 等选项与密码 askpass）。所有 ssh 调用都经过这里，
 * 这样探测 / 列会话 / 文件 / 工作区 / PiTransport / 远程终端拿到同一套参数。
 */

import { homedir } from "node:os";
import { join } from "node:path";
import type { CustomSshHost } from "../shared/types";

/**
 * 所有 ssh 调用共用的保活参数。
 *
 * 为什么需要：RPC 会话会长时间静默（模型思考、用户离开），NAT / 防火墙常把空闲
 * 连接表项清掉，表现是「发消息没反应、几秒后进程退出」。`ServerAliveInterval`
 * 每 15s 发一次探测，连续 3 次无响应才判定断开；`TCPKeepAlive` 兜住更底层的空闲。
 */
export const SSH_KEEPALIVE_ARGS = [
  "-o",
  "ServerAliveInterval=15",
  "-o",
  "ServerAliveCountMax=3",
  "-o",
  "TCPKeepAlive=yes",
] as const;

/** 应用运行期提供的配置 / 密码 / askpass 路径。 */
export interface SshTargetProvider {
  /** 当前自定义主机列表（由 ConfigStore 提供）。 */
  customHosts(): CustomSshHost[];
  /** 取某台主机的密码（内存里的解密值；没有为 undefined）。 */
  passwordFor(host: string): string | undefined;
  /** 取某台主机的私钥口令（可选；没有为 undefined）。 */
  passphraseFor?(host: string): string | undefined;
  /** askpass 辅助脚本的绝对路径。 */
  askpassPath: string;
}

let provider: SshTargetProvider | null = null;

/**
 * 配置全局目标解析器（bootstrap 时调用一次；测试可覆盖后还原）。
 *
 * @param next 提供者；null 仅用于测试重置。
 */
export function configureSshTargets(next: SshTargetProvider | null): void {
  provider = next;
}

/** 解析后的 ssh 目标。 */
export interface ResolvedSshTarget {
  /** 应用内主机键（别名或自定义连接名）。 */
  host: string;
  /** 传给 ssh 的 destination（ssh config 别名 / 自定义主机地址）。 */
  destination: string;
  /** destination 之前的选项（`-p` / `-l` / `-i` / StrictHostKeyChecking 等）。 */
  options: string[];
  /** 自定义连接保存的密码（如有）。 */
  password?: string;
  /** 自定义连接保存的私钥口令（如有）。 */
  passphrase?: string;
  /** 是否是应用内自定义连接。 */
  custom: boolean;
}

/**
 * 展开 `~/`（ssh 的 `-i` 不会自动展开）。
 *
 * @param value 用户填写的路径。
 * @returns 绝对路径。
 */
export function expandIdentityPath(value: string): string {
  if (value === "~") return homedir();
  if (value.startsWith("~/")) return join(homedir(), value.slice(2));
  return value;
}

/**
 * 纯函数版目标解析（便于单测）。
 *
 * @param host 连接键。
 * @param customHosts 自定义主机列表。
 * @param passwordFor 取密码函数。
 * @returns 解析结果。
 */
export function resolveSshTargetFrom(
  host: string,
  customHosts: CustomSshHost[],
  passwordFor: (host: string) => string | undefined = () => undefined,
  passphraseFor: (host: string) => string | undefined = () => undefined,
): ResolvedSshTarget {
  const custom = customHosts.find((item) => item.name === host);
  if (!custom) {
    return { host, destination: host, options: [], custom: false };
  }
  const options: string[] = [];
  if (custom.port !== undefined) options.push("-p", String(custom.port));
  if (custom.username !== undefined && custom.username !== "") {
    options.push("-l", custom.username);
  }
  if (custom.identityFile !== undefined && custom.identityFile !== "") {
    options.push("-i", expandIdentityPath(custom.identityFile), "-o", "IdentitiesOnly=yes");
  }
  if (custom.proxyJump !== undefined && custom.proxyJump !== "") {
    // 跳板机：ssh 会自己解析多跳 / 端口 / 用户，密码 / 口令由 askpass 环境提供。
    options.push("-J", custom.proxyJump);
  }
  // 自定义主机通常不在 known_hosts 里：默认首次连接自动接受新主机键（已有不匹配仍会拒绝），
  // 否则非交互 ssh 会直接失败（无法弹 yes/no）；用户可在编辑时改为 strict。
  const policy = custom.hostKeyPolicy === "strict" ? "strict" : "accept-new";
  options.push("-o", `StrictHostKeyChecking=${policy}`);
  const password = passwordFor(host);
  const passphrase = passphraseFor(host);
  const resolved: ResolvedSshTarget = {
    host,
    destination: custom.hostname,
    options,
    custom: true,
  };
  if (password !== undefined && password !== "") resolved.password = password;
  if (passphrase !== undefined && passphrase !== "") resolved.passphrase = passphrase;
  return resolved;
}

/**
 * 按当前全局提供者解析目标。
 *
 * @param host 别名或自定义连接名。
 * @returns 解析结果。
 */
export function resolveSshTarget(host: string): ResolvedSshTarget {
  if (!provider) return resolveSshTargetFrom(host, []);
  return resolveSshTargetFrom(
    host,
    provider.customHosts(),
    provider.passwordFor,
    provider.passphraseFor,
  );
}

/** 一次 ssh 调用的可执行参数与环境变量。 */
export interface SshInvocation {
  /** 固定为 ssh。 */
  file: "ssh";
  /** 完整 argv（不含可执行文件）。 */
  args: string[];
  /** 子进程环境（含 askpass 变量；密码不在 argv 里）。 */
  env: NodeJS.ProcessEnv;
  /** 解析后的目标。 */
  target: ResolvedSshTarget;
  /** 需要写进终端脚本 / 传给子进程的 askpass 变量（无密码时为 undefined）。 */
  askpassEnv?: Record<string, string>;
}

/** 构建 ssh 调用的选项。 */
export interface SshInvocationOptions {
  /** 是否加保活参数（长连接 / 普通远程命令都建议开）。 */
  keepalive?: boolean;
  /** `ConnectTimeout=N`（秒）；不传则不加。 */
  connectTimeoutSec?: number;
  /** 是否 `-t` 分配 tty（远程终端用）。 */
  tty?: boolean;
}

/**
 * 构造一次 ssh 调用的完整参数与环境。
 *
 * 有密码时不加 `BatchMode=yes`（它会禁用密码 / 键盘交互认证），而是通过
 * `SSH_ASKPASS` + `SSH_ASKPASS_REQUIRE=force` 提供密码；密码只放在环境变量里，
 * 不出现在命令行（`ps` 看不到）也不落盘（除临时 askpass 脚本由终端子进程读取）。
 *
 * @param host 连接键。
 * @param command 交给远端 shell 的命令字符串。
 * @param options 选项。
 * @returns 可交给 spawn 的文件 / 参数 / 环境。
 */
export function buildSshInvocation(
  host: string,
  command: string,
  options: SshInvocationOptions = {},
): SshInvocation {
  return buildSshInvocationForTarget(resolveSshTarget(host), command, options);
}

/**
 * 用已经解析好的目标构造 ssh 调用（测试连接需要临时资料与凭据，不走全局列表）。
 *
 * @param target 已解析目标（可携带临时密码 / 口令）。
 * @param command 交给远端 shell 的命令字符串。
 * @param options 选项。
 * @param askpassPath askpass 脚本路径；默认取全局 provider。
 * @returns 可交给 spawn 的文件 / 参数 / 环境。
 */
export function buildSshInvocationForTarget(
  target: ResolvedSshTarget,
  command: string,
  options: SshInvocationOptions = {},
  askpassPath: string | undefined = provider?.askpassPath,
): SshInvocation {
  const hasSecret = target.password !== undefined || target.passphrase !== undefined;
  const args: string[] = [];
  if (options.tty) args.push("-t");
  if (!hasSecret) {
    // 没有密码 / 口令时禁止口令交互：没有可用 key 就立即失败，而不是挂起等输入。
    args.push("-o", "BatchMode=yes");
  } else {
    args.push("-o", "NumberOfPasswordPrompts=1");
  }
  if (options.connectTimeoutSec !== undefined) {
    args.push("-o", `ConnectTimeout=${options.connectTimeoutSec}`);
  }
  if (options.keepalive) args.push(...SSH_KEEPALIVE_ARGS);
  args.push(...target.options, target.destination, command);

  if (!hasSecret || !askpassPath) {
    return { file: "ssh", args, env: process.env, target };
  }
  const askpassEnv: Record<string, string> = {
    // ssh 在没有 tty 时才会用 askpass；REQUIRE=force 保证即使有 tty 也走它。
    SSH_ASKPASS: askpassPath,
    SSH_ASKPASS_REQUIRE: "force",
    // askpass 脚本按提示里的 passphrase 区分密钥口令与登录密码；ssh 的提示会随
    // 用户 locale 翻译（如法语不含 passphrase），固定 C locale 才能稳定匹配。
    LC_ALL: "C",
    DISPLAY: process.env.DISPLAY ?? "pi-cable:0",
    PI_CABLE_SSH_PASSWORD: target.password ?? "",
    PI_CABLE_SSH_PASSPHRASE: target.passphrase ?? "",
  };
  return {
    file: "ssh",
    args,
    env: { ...process.env, ...askpassEnv },
    target,
    askpassEnv,
  };
}
