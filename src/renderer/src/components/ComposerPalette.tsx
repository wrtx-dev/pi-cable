/**
 * 输入框的补全面板（AGENTS.md §7.1）。
 *
 * 支撑两类触发：
 * - `/` 斜杠命令：候选来自 Pi 的 `get_commands`（扩展 / prompt 模板 / 技能），
 *   另外附上几个**应用自己的动作**（压缩上下文、新建会话…）——
 *   Pi 的内置 TUI 命令在 RPC 下不可执行，与其列出来点了没反应，不如给能用的；
 * - `@` 文件引用：候选来自主进程列举的 workspace 文件，插入相对路径，
 *   发送时由主进程读成 `<file name="…">` 附件。
 *
 * 面板贴在输入框上方，与扩展提问抽屉同一层位置（都属「正在输入」的一部分）。
 */

import { ChevronRight, File, Folder, Sparkles, Terminal } from "lucide-react";
import type { PiCommandInfo, WorkspaceFileEntry } from "@shared/types";
import type { FileCandidate } from "@renderer/lib/composer-trigger";
import { useSettings } from "@renderer/hooks/useSettings";
import { cn } from "@renderer/lib/utils";

/** 触发词决定候选类型。 */
export type PaletteMode = "slash" | "mention";

/** 应用自身的动作（不是 Pi 命令，点了直接执行）。 */
export type AppActionId = "compact" | "newSession" | "renameSession";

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
  file?: FileCandidate;
}

/** 应用动作清单（顺序即展示顺序）。 */
const APP_ACTIONS: Array<{ id: AppActionId; labelKey: "palette.actionCompact" | "palette.actionNew" | "palette.actionRename" }> = [
  { id: "compact", labelKey: "palette.actionCompact" },
  { id: "newSession", labelKey: "palette.actionNew" },
  { id: "renameSession", labelKey: "palette.actionRename" },
];

/**
 * 把命令与动作合并成 slash 模式的候选。
 *
 * 应用动作同样要按查询过滤：否则输入 `/zzz` 时命令全被过滤掉、
 * 却仍然弹出三个「应用动作」，看起来像过滤失效（实测踩过）。
 *
 * @param commands Pi 提供的命令（已按查询过滤）。
 * @param query 当前查询串（不含 `/`），用于过滤动作名。
 * @param t 翻译函数（动作名要本地化）。
 * @returns 候选列表。
 */
export function buildSlashItems(
  commands: PiCommandInfo[],
  query: string,
  t: (key: "palette.actionCompact" | "palette.actionNew" | "palette.actionRename" | "palette.appAction") => string,
): PaletteItem[] {
  const commandItems: PaletteItem[] = commands.map((command) => ({
    key: `cmd:${command.source}:${command.name}`,
    label: `/${command.name}`,
    hint: command.description,
    kind: command.source,
    command,
  }));

  const needle = query.trim().toLowerCase();
  const actionItems: PaletteItem[] = APP_ACTIONS.map((action) => ({
    key: `action:${action.id}`,
    label: t(action.labelKey),
    hint: t("palette.appAction"),
    kind: "action" as const,
    action: action.id,
  })).filter((item) => needle === "" || item.label.toLowerCase().includes(needle));

  return [...commandItems, ...actionItems];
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
 * 每类候选的图标。
 *
 * @param kind 候选类型。
 * @returns 图标组件。
 */
function iconFor(kind: PaletteItem["kind"]): typeof File {
  switch (kind) {
    case "file":
      return File;
    case "directory":
      return Folder;
    case "action":
      return Sparkles;
    case "skill":
    case "prompt":
      return Terminal;
    default:
      return Terminal;
  }
}

/**
 * 补全面板。
 *
 * @param props.mode 当前触发类型。
 * @param props.items 已过滤的候选。
 * @param props.index 当前高亮下标。
 * @param props.onPick 选择某一项。
 * @param props.onHover 鼠标悬停时同步高亮。
 */
export function ComposerPalette({
  mode,
  items,
  index,
  onPick,
  onHover,
}: {
  mode: PaletteMode;
  items: PaletteItem[];
  index: number;
  onPick: (item: PaletteItem) => void;
  onHover: (index: number) => void;
}): JSX.Element | null {
  const { t } = useSettings();
  if (items.length === 0) return null;

  return (
    <div className="w-full">
      <div
        // 与输入框区分开：略浅一层的浮层底色 + 更强阴影，避免两块卡片「一样重」。
        className="overflow-hidden rounded-xl border border-border bg-popover shadow-md"
        // 语言无关锚点：自动化与快捷键都靠它定位（与扩展抽屉同一约定）。
        data-composer-palette={mode}
        role="listbox"
        aria-label={mode === "slash" ? t("palette.commandLabel") : t("palette.fileLabel")}
      >
        <div className="flex items-center gap-2 border-b border-border/60 px-3 py-1.5">
          <span className="text-[0.6875rem] font-medium text-muted-foreground">
            {mode === "slash" ? t("palette.commands") : t("palette.files")}
          </span>
          <span className="ml-auto shrink-0 text-[0.625rem] text-muted-foreground">
            {t("palette.hint")}
          </span>
        </div>

        <div className="max-h-56 overflow-y-auto py-1">
          {items.map((item, itemIndex) => {
            const Icon = iconFor(item.kind);
            return (
              <button
                key={item.key}
                type="button"
                role="option"
                aria-selected={itemIndex === index}
                onMouseEnter={() => onHover(itemIndex)}
                onClick={() => onPick(item)}
                className={cn(
                  "flex w-full items-center gap-2 px-3 py-1 text-left transition-colors",
                  // 选中行除了底色，再加一条内嵌的左缘强调条：
                  // 深色下 `--accent` 与卡片底色很接近，只靠底色几乎看不出选中（实测）。
                  itemIndex === index
                    ? "bg-accent text-accent-foreground shadow-[inset_2px_0_0_hsl(var(--primary))]"
                    : "hover:bg-accent/50",
                )}
              >
                <Icon className="size-3 shrink-0 opacity-60" />
                <span className="min-w-0 shrink-0 truncate font-mono text-xs">{item.label}</span>
                {item.hint ? (
                  <span className="min-w-0 flex-1 truncate text-[0.6875rem] text-muted-foreground">
                    {item.hint}
                  </span>
                ) : null}
                {itemIndex === index ? (
                  <ChevronRight className="ml-auto size-3 shrink-0 opacity-40" />
                ) : null}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
