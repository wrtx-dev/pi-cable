/**
 * Git 分支刷新时机判定（AGENTS.md §7.1）。
 *
 * 独立成纯函数便于单测：agent 的 `bash` 工具切换分支后，要在
 * `tool_execution_end` 就重读 `.git/HEAD`，不能等整轮结束（原缺陷）。
 *
 * 远程刷新需要真实 `ssh`（约几百毫秒，受 4s 超时限制），不能每个 bash 命令都触发；
 * 因此本地对每次 bash 都刷新（读文件极便宜，也能覆盖脚本 / 别名内部切分支），
 * 远程只在命令文本看起来会操作 git / gh 时刷新，否则留到回合结束 / 窗口聚焦。
 */

/** 判定所需的工具执行信息。 */
export interface GitBranchToolRefreshInput {
  /** 工具名（Pi 内置 shell 工具为 `bash`）。 */
  toolName: string;
  /** 工具参数里的 command（未知时 undefined）。 */
  command?: unknown;
  /** 当前是否远程 workspace（远程刷新要 ssh，需要过滤）。 */
  remote: boolean;
}

/**
 * 判断一条命令文本是否可能在操作 Git（远程刷新过滤用）。
 *
 * @param command shell 命令原文。
 * @returns 出现 `git` / `gh` 时 true。
 */
export function commandMentionsGit(command: string): boolean {
  return /\b(?:git|gh)\b/iu.test(command);
}

/**
 * 判断用户 `!command` 完成后是否应立即刷新 Git 分支。
 *
 * 本地读 `.git/HEAD` 很便宜，总是刷新；远程只在命令文本涉及 git / gh 时刷新，
 * 避免 `!ls` / `!npm test` 也各起一次 ssh（回合结束 / 聚焦仍会兜底刷新）。
 *
 * @param command shell 命令原文（不带 `!`）。
 * @param remote 是否远程 workspace。
 * @returns 需要刷新时 true。
 */
export function shouldRefreshGitBranchAfterCommand(
  command: string,
  remote: boolean,
): boolean {
  return !remote || commandMentionsGit(command);
}

/**
 * 判断某次工具执行结束是否应立即刷新 Git 分支。
 *
 * @param input 工具名、参数 command 与是否远程。
 * @returns 需要刷新分支时 true。
 */
export function shouldRefreshGitBranchAfterTool(input: GitBranchToolRefreshInput): boolean {
  if (input.toolName !== "bash") return false;
  // 本地读 `.git/HEAD` 很便宜：不依赖命令文本，脚本 / 复合命令里的切分支也能覆盖。
  if (!input.remote) return true;
  // 远程：命令未知（比如从历史回放咬合的事件）时宁可刷新一次；已知命令只有出现
  // `git` / `gh` 才刷新，避免 agent 每执行一条 `npm test` 都起一次 ssh。
  if (typeof input.command !== "string") return true;
  return commandMentionsGit(input.command);
}
