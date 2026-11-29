/**
 * 选择项目引导页（AGENTS.md §7.10）。
 *
 * 出现时机：启动时没有任何可信的工作目录（从桌面启动、cwd 是 `$HOME` 或 `/`）。
 * 这里把「先选一个项目」讲清楚，并给出三条路：目录选择器、手输路径、历史项目。
 *
 * 为什么不自动在 `$HOME` 开会话：那会让 agent 的读写范围覆盖整个家目录，
 * 用户对「它会动哪些文件」完全失去预期。
 */

import { FolderOpen, Keyboard, Loader2 } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@renderer/components/ui/button";
import { Input } from "@renderer/components/ui/input";
import { useSettings } from "@renderer/hooks/useSettings";
import { groupByWorkspace } from "@renderer/lib/session-groups";
import { cn, formatRelativeTime } from "@renderer/lib/utils";
import type { SessionSummary } from "@shared/types";

/**
 * 引导页。
 *
 * @param props.sessions 历史会话，用于聚合出「最近项目」。
 * @param props.homeDir 家目录，用于路径缩写。
 * @param props.busy 是否正在切换（禁用所有入口）。
 * @param props.error 上一次尝试的错误文本。
 * @param props.onPick 打开目录选择器。
 * @param props.onChoose 选定一个路径（来自手输或历史项目）。
 */
export function WorkspacePicker({
  sessions,
  homeDir,
  busy,
  error,
  onPick,
  onChoose,
}: {
  sessions: SessionSummary[];
  homeDir: string | undefined;
  busy: boolean;
  error: string | null;
  onPick: () => Promise<void>;
  onChoose: (path: string) => Promise<void>;
}): JSX.Element {
  const { t, language } = useSettings();
  const [manual, setManual] = useState("");
  const [showManual, setShowManual] = useState(false);

  // 最近项目：复用会话分组逻辑，取前 5 个 workspace。
  const recent = useMemo(() => {
    const groups = groupByWorkspace(sessions, undefined, homeDir);
    return groups.filter((group) => group.fullPath !== "").slice(0, 5);
  }, [sessions, homeDir]);

  /**
   * 提交手输路径。
   */
  const submitManual = async (): Promise<void> => {
    const value = manual.trim();
    if (!value || busy) return;
    await onChoose(value);
  };

  return (
    <div className="flex h-full items-center justify-center px-8">
      <div className="w-full max-w-lg">
        <div className="mb-6 text-center">
          <h1 className="text-sm font-semibold">{t("guide.title")}</h1>
          <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{t("guide.desc")}</p>
        </div>

        {/* 主入口：目录选择器 */}
        <Button
          className="w-full justify-start"
          onClick={() => void onPick()}
          disabled={busy}
        >
          {busy ? <Loader2 className="size-4 animate-spin" /> : <FolderOpen className="size-4" />}
          {t("guide.pick")}
        </Button>

        {/* 逃生口：目录选择器在部分桌面环境下不好用，必须能手输 */}
        {showManual ? (
          <form
            className="mt-2 flex gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              void submitManual();
            }}
          >
            <Input
              autoFocus
              value={manual}
              onChange={(event) => setManual(event.target.value)}
              placeholder={t("guide.manualPlaceholder")}
              spellCheck={false}
              className="font-mono text-xs"
              disabled={busy}
            />
            <Button type="submit" variant="secondary" size="sm" disabled={busy || manual.trim() === ""}>
              {t("guide.confirm")}
            </Button>
          </form>
        ) : (
          <Button
            variant="ghost"
            size="sm"
            className="mt-1 w-full justify-start text-xs text-muted-foreground"
            onClick={() => setShowManual(true)}
          >
            <Keyboard className="size-3.5" />
            {t("guide.manual")}
          </Button>
        )}

        {/* 历史项目 */}
        {recent.length > 0 ? (
          <div className="mt-6">
            <div className="mb-2 text-[0.6875rem] uppercase tracking-wide text-muted-foreground">
              {t("guide.recent")}
            </div>
            <ul className="space-y-0.5">
              {recent.map((group) => (
                <li key={group.key}>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void onChoose(group.fullPath)}
                    title={group.fullPath}
                    className={cn(
                      "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors",
                      "hover:bg-accent disabled:opacity-50",
                    )}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs">{group.label}</span>
                      <span className="block truncate font-mono text-[0.625rem] text-muted-foreground">
                        {group.fullPath}
                      </span>
                    </span>
                    <span className="shrink-0 font-mono text-[0.625rem] text-muted-foreground">
                      {formatRelativeTime(group.latestAt, t, language)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {error ? (
          <p className="mt-4 text-[0.6875rem] leading-relaxed text-destructive">{error}</p>
        ) : null}
      </div>
    </div>
  );
}
