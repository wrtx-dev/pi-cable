/**
 * `/` 面板的候选构造（AGENTS.md §7.1、§7.13）。
 *
 * 这里只放**纯函数与常量**：候选如何拼装、应用动作的顺序、按查询过滤。
 * 渲染与键盘交互留在 `ComposerPalette.tsx` / `Composer.tsx`。
 *
 * 拆出来的理由：应用动作清单会随着「用 RPC 复刻 TUI 命令」（§7.13）不断增长，
 * 顺序与过滤属于可回归的逻辑，必须有单测覆盖（§16.2），
 * 而组件文件里混入 React 依赖会让 node 环境的用例难以直接导入。
 */

import type { PiCommandInfo, WorkspaceFileEntry } from "@shared/types";

/** 触发词决定候选类型。 */
export type PaletteMode = "slash" | "mention";

/**
 * 应用自身的动作（不是 Pi 命令，点了直接执行）。
 *
 * 每一项都对应一条 RPC（映射见 AGENTS.md §7.13）。
 */
export type AppActionId =
  | "compact"
  | "copy"
  | "export"
  | "fork"
  | "clone"
  | "tree"
  | "reload"
  | "trust"
  | "sessionInfo"
  | "newSession"
  | "renameSession";

/** 应用动作的文案键（由调用方翻译）。 */
export type AppActionLabelKey =
  | "palette.actionCompact"
  | "palette.actionCopy"
  | "palette.actionExport"
  | "palette.actionFork"
  | "palette.actionClone"
  | "palette.actionTree"
  | "palette.actionReload"
  | "palette.actionTrust"
  | "palette.actionSessionInfo"
  | "palette.actionNew"
  | "palette.actionRename";

/** 面板一行。 */
export interface PaletteItem {
  /** 稳定 key。 */
  key: string;
  /** 主文本（命令名 / 路径）。 */
  label: string;
  /** 次要说明。 */
  hint?: string;
  /** 类型，决定图标与样式。 */
  kind: "extension" | "prompt" | "skill" | "action" | "file" | "directory";
  /** 触发时的原始数据。 */
  command?: PiCommandInfo;
  /** 应用动作标识。 */
  action?: AppActionId;
  /** 文件候选。 */
  file?: { path: string; isDirectory: boolean };
}

/**
 * 应用动作清单（顺序即展示顺序）。
 *
 * 顺序原则：会话内的空间管理（压缩）→ 取出内容（复制 / 导出）→ 查看状态（会话信息）
 * → 会话级操作（新建 / 重命名）。
 *
 * `command` 是与 Pi TUI 对应的**英文斜杠命令名**（§7.1、§7.13）：
 * 面板里一律显示 `/command`，方便中文界面下也能用英文键盘直接定位与执行；
 * 本地化文案只放在右侧说明里。
 */
export const APP_ACTIONS: ReadonlyArray<{
  id: AppActionId;
  command: string;
  labelKey: AppActionLabelKey;
}> = [
  { id: "compact", command: "compact", labelKey: "palette.actionCompact" },
  { id: "copy", command: "copy", labelKey: "palette.actionCopy" },
  { id: "export", command: "export", labelKey: "palette.actionExport" },
  { id: "fork", command: "fork", labelKey: "palette.actionFork" },
  { id: "clone", command: "clone", labelKey: "palette.actionClone" },
  { id: "tree", command: "tree", labelKey: "palette.actionTree" },
  { id: "reload", command: "reload", labelKey: "palette.actionReload" },
  { id: "trust", command: "trust", labelKey: "palette.actionTrust" },
  { id: "sessionInfo", command: "session", labelKey: "palette.actionSessionInfo" },
  { id: "newSession", command: "new", labelKey: "palette.actionNew" },
  { id: "renameSession", command: "name", labelKey: "palette.actionRename" },
];

/**
 * 把命令与动作合并成 slash 模式的候选。
 *
 * 应用动作同样要按查询过滤：否则输入 `/zzz` 时命令全被过滤掉、
 * 却仍然弹出几个「应用动作」，看起来像过滤失效（实测踩过）。
 *
 * @param commands Pi 提供的命令（已按查询过滤）。
 * @param query 当前查询串（不含 `/`），用于过滤动作名。
 * @param t 翻译函数（动作说明按界面语言本地化；命令名始终保持英文）。
 * @returns 候选列表。
 */
export function buildSlashItems(
  commands: PiCommandInfo[],
  query: string,
  t: (key: AppActionLabelKey | "palette.appAction") => string,
): PaletteItem[] {
  const commandItems: PaletteItem[] = commands.map((command) => ({
    key: `cmd:${command.source}:${command.name}`,
    label: `/${command.name}`,
    hint: command.description,
    kind: command.source,
    command,
  }));

  const needle = query.trim().toLowerCase();
  const actionItems: PaletteItem[] = APP_ACTIONS.filter((action) => {
    if (needle === "") return true;
    // 英文命令名、动作 id（如 rename / sessionInfo）与本地化说明都可匹配：
    // 中文界面下敲 `/copy` 必须命中，敲中文「复制」也保留原有习惯。
    return (
      action.command.toLowerCase().includes(needle) ||
      action.id.toLowerCase().includes(needle) ||
      t(action.labelKey).toLowerCase().includes(needle)
    );
  }).map((action) => ({
    key: `action:${action.id}`,
    // 标签始终是英文斜杠命令（§7.1）：面板里的可输入/可筛选对象全英文。
    label: `/${action.command}`,
    hint: `${t(action.labelKey)} · ${t("palette.appAction")}`,
    kind: "action" as const,
    action: action.id,
  }));

  const merged = [...commandItems, ...actionItems];
  if (needle === "") return merged;

  // 应用动作与同名 Pi 命令（扩展 / 模板）冲突时，精确输入该命令名让应用动作排前：
  // 面板总是先插命令、再执行动作，否则 `/copy` ⏎ 会插入文本而不是执行动作。
  const exactActions = merged.filter(
    (item) => item.kind === "action" && item.label.slice(1).toLowerCase() === needle,
  );
  if (exactActions.length === 0) return merged;
  const promoted = new Set(exactActions);
  return [...exactActions, ...merged.filter((item) => !promoted.has(item))];
}

/**
 * 一次提交被识别为应用动作命令的结果（含可选参数）。
 *
 * 只识别 `/command [argument]` 形式：命令在第一个字符、名称与 `APP_ACTIONS.command`
 * 精确匹配（大小写不敏感）。应用动作同时出现在 `/` 面板和键盘直输里，
 * 中文界面下也能直接敲 `/compact 只关注错误处理` 或 `/name 新名字` 后回车。
 */
export interface ParsedAppActionInput {
  /** 命中的应用动作。 */
  action: AppActionId;
  /** 命令后的可选参数（已 trim；空串表示没有参数）。 */
  argument: string;
}

/**
 * 解析一条提交文本是否是应用动作命令。
 *
 * 规则（与 §7.1、§7.13 对齐）：
 * - 必须以 `/` 开头（第 0 列，前导空白按普通文本）；
 * - 命令名匹配 `APP_ACTIONS.command`；
 * - 只有表格里带可选参数的 `/compact [instructions]` 与 `/name [name]`
 *   接受参数；其他动作带多余参数时返回 null（交给 Pi 当普通输入处理，
 *   避免把 `/copy some text` 这类消息截走）。
 *
 * @param raw 输入框原始文本（不要预先 trim 掉前导空白）。
 * @returns 命中时返回动作与参数；否则 null。
 */
export function parseAppActionInput(raw: string): ParsedAppActionInput | null {
  if (!raw.startsWith("/")) return null;
  // 只去掉尾部空白，保留前导空白用于判断「必须在第 0 列」。
  const match = /^\/(\S+)(?:[ \t]+([\s\S]*))?$/u.exec(raw.trimEnd());
  if (!match) return null;
  const name = (match[1] ?? "").toLowerCase();
  const action = APP_ACTIONS.find((item) => item.command === name);
  if (!action) return null;
  const argument = (match[2] ?? "").trim();
  if (argument !== "" && action.id !== "compact" && action.id !== "renameSession") {
    return null;
  }
  return { action: action.id, argument };
}

/**
 * 把文件条目转成候选。
 *
 * @param files workspace 文件列表。
 * @returns 候选列表。
 */
export function buildFileItems(files: WorkspaceFileEntry[]): PaletteItem[] {
  return files.map((file) => ({
    key: `file:${file.path}`,
    label: file.path,
    kind: file.isDirectory ? "directory" : "file",
    file: { path: file.path, isDirectory: file.isDirectory },
  }));
}

/**
 * 计算让高亮项进入滚动容器可视区所需的 `scrollTop`（§7.1）。
 *
 * 只调整容器自身滚动，不调用 `scrollIntoView` —— 后者会连同外层页面 / 输入区
 * 一起滚动，在窄窗口里把输入框挤出视口（§7.11 空间分配的教训）。
 * 高亮项完全可见时保持原值不动；坐标均来自 `getBoundingClientRect()`。
 *
 * @param currentScrollTop 容器当前滚动位置。
 * @param containerTop 容器可视区上边界（视口坐标）。
 * @param containerBottom 容器可视区下边界（视口坐标）。
 * @param itemTop 高亮项上边界（视口坐标）。
 * @param itemBottom 高亮项下边界（视口坐标）。
 * @returns 调整后的 `scrollTop`（不小于 0）。
 */
export function revealPaletteItemScrollTop(
  currentScrollTop: number,
  containerTop: number,
  containerBottom: number,
  itemTop: number,
  itemBottom: number,
): number {
  if (itemTop < containerTop) {
    return Math.max(0, currentScrollTop - (containerTop - itemTop));
  }
  if (itemBottom > containerBottom) {
    return currentScrollTop + (itemBottom - containerBottom);
  }
  return currentScrollTop;
}
