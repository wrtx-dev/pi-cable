/**
 * 技能设置（AGENTS.md §20.1）。
 *
 * 三块内容：
 * 1. 总开关：是否把技能注册成 `/skill:name`；
 * 2. 逐个启用/禁用：写 `settings.json` 的 `skills` 排除条目；
 * 3. 安装/卸载：调官方 `pi install` / `pi remove`，不自己维护 `packages`。
 */

import { Download, Loader2, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  SettingRow,
  SettingsGroup,
  Toggle,
} from "@renderer/components/settings/SettingRow";
import { Button } from "@renderer/components/ui/button";
import { Input } from "@renderer/components/ui/input";
import { useSettings } from "@renderer/hooks/useSettings";
import { cn } from "@renderer/lib/utils";
import type { PiSkillsView } from "@shared/types";

/**
 * 技能设置页。
 */
export function SkillsSettings(): JSX.Element {
  const { t } = useSettings();

  const [view, setView] = useState<PiSkillsView | null>(null);
  const [busyPath, setBusyPath] = useState<string | null>(null);
  const [needsRestart, setNeedsRestart] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** 安装来源与输出。 */
  const [source, setSource] = useState("");
  const [installing, setInstalling] = useState(false);
  const [output, setOutput] = useState<string | null>(null);

  /**
   * 载入技能总览。
   */
  const load = useCallback(async () => {
    try {
      setView(await window.skillsApi.get());
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (!view) {
    return <p className="text-xs text-muted-foreground">{t("common.loading")}</p>;
  }

  /**
   * 切换单个技能的启用状态。
   *
   * @param path 技能目录。
   * @param enabled 目标状态。
   */
  const toggleSkill = async (path: string, enabled: boolean): Promise<void> => {
    setBusyPath(path);
    setError(null);
    try {
      setView(await window.skillsApi.setEnabled(path, enabled));
      setNeedsRestart(true);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusyPath(null);
    }
  };

  /**
   * 切换总开关。
   *
   * @param enabled 是否注册命令。
   */
  const toggleCommands = async (enabled: boolean): Promise<void> => {
    setError(null);
    try {
      setView(await window.skillsApi.setCommandsEnabled(enabled));
      setNeedsRestart(true);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  };

  /**
   * 安装（`pi install`）。
   */
  const install = async (): Promise<void> => {
    const value = source.trim();
    if (value === "") return;
    setInstalling(true);
    setError(null);
    setOutput(null);
    try {
      const result = await window.skillsApi.install(value);
      setView(result.view);
      setOutput(result.output || t("main.cliNoOutput"));
      setNeedsRestart(true);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setInstalling(false);
    }
  };

  /**
   * 卸载（`pi remove`）。
   */
  const remove = async (): Promise<void> => {
    const value = source.trim();
    if (value === "") return;
    setInstalling(true);
    setError(null);
    setOutput(null);
    try {
      const result = await window.skillsApi.remove(value);
      setView(result.view);
      setOutput(result.output || t("main.cliNoOutput"));
      setNeedsRestart(true);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setInstalling(false);
    }
  };

  return (
    <div>
      {view.corrupt ? (
        <p className="mb-4 break-all rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-[0.6875rem] text-destructive">
          {t("settings.tools.corrupt", { path: view.corrupt.path, error: view.corrupt.error })}
        </p>
      ) : null}

      <SettingsGroup
        title={t("settings.skills.group")}
        description={t("settings.skills.groupDesc")}
      />

      <SettingRow
        label={t("settings.skills.commands")}
        description={t("settings.skills.commandsDesc")}
      >
        <Toggle checked={view.enableSkillCommands} onChange={(next) => void toggleCommands(next)} />
      </SettingRow>

      {/* 技能列表：左侧信息，右侧开关 */}
      {view.skills.length === 0 ? (
        <p className="border-b border-border py-3 text-[0.6875rem] text-muted-foreground">
          {t("settings.skills.empty")}
        </p>
      ) : (
        <ul className="border-b border-border">
          {view.skills.map((skill) => (
            <li key={skill.path} className="flex items-start gap-3 py-2">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-mono text-xs">{skill.name}</span>
                  <span
                    className={cn(
                      "rounded px-1 py-0.5 text-[0.625rem]",
                      skill.scope === "project"
                        ? "bg-accent text-accent-foreground"
                        : "bg-muted text-muted-foreground",
                    )}
                  >
                    {skill.scope === "project"
                      ? t("settings.skills.scope.project")
                      : t("settings.skills.scope.user")}
                  </span>
                  {/* 技能自己声明只能靠命令触发时，标注出来避免误解 */}
                  {skill.commandOnly ? (
                    <span className="rounded bg-muted px-1 py-0.5 text-[0.625rem] text-muted-foreground">
                      {t("settings.skills.commandOnly")}
                    </span>
                  ) : null}
                </div>
                {skill.description ? (
                  <p className="mt-0.5 text-[0.6875rem] leading-relaxed text-muted-foreground">
                    {skill.description}
                  </p>
                ) : null}
                <p
                  className="mt-0.5 truncate font-mono text-[0.625rem] text-muted-foreground/70"
                  title={skill.path}
                >
                  {skill.path}
                </p>
              </div>

              <div className="shrink-0 pt-0.5">
                {busyPath === skill.path ? (
                  <Loader2 className="size-3.5 animate-spin text-muted-foreground" />
                ) : (
                  <Toggle
                    checked={skill.enabled}
                    onChange={(next) => void toggleSkill(skill.path, next)}
                  />
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {/* 安装 / 卸载 */}
      <SettingsGroup
        title={t("settings.skills.installGroup")}
        description={t("settings.skills.installGroupDesc")}
      />

      <div className="flex flex-wrap items-center gap-2 border-b border-border py-3">
        <Input
          value={source}
          onChange={(event) => setSource(event.target.value)}
          placeholder={t("settings.skills.sourcePlaceholder")}
          spellCheck={false}
          className="w-80 font-mono text-xs"
          aria-label={t("settings.skills.source")}
        />
        <Button
          size="sm"
          onClick={() => void install()}
          disabled={installing || source.trim() === ""}
        >
          {installing ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}
          {t("settings.skills.install")}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => void remove()}
          disabled={installing || source.trim() === ""}
        >
          <Trash2 className="size-3.5" />
          {t("settings.skills.remove")}
        </Button>
      </div>

      {needsRestart ? (
        <p className="mt-2 text-[0.6875rem] text-amber-600 dark:text-amber-500">
          {t("settings.skills.needsRestart")}
        </p>
      ) : null}

      {output ? (
        <div className="mt-2">
          <div className="mb-1 text-[0.625rem] uppercase tracking-wide text-muted-foreground">
            {t("settings.skills.output")}
          </div>
          <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded border border-border bg-muted/40 px-2 py-1.5 font-mono text-[0.625rem] leading-relaxed">
            {output}
          </pre>
        </div>
      ) : null}

      <p className="mt-3 break-all font-mono text-[0.625rem] leading-relaxed text-muted-foreground">
        {view.settingsPath}
      </p>

      {error ? (
        <p className="mt-2 break-all text-[0.6875rem] leading-relaxed text-destructive">{error}</p>
      ) : null}
    </div>
  );
}
