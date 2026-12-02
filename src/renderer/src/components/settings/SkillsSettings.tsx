/**
 * 技能设置（AGENTS.md §20.1）。
 *
 * **只读**：列出发现到的技能（名称 / 描述 / 作用域 / 是否被 Pi 侧禁用 / 路径）。
 * 按 §0 红线，应用不写 Pi 的 `settings.json` —— 启用与禁用请在 Pi 侧配置。
 *
 * 仅有的写操作是**允许的 CLI**：`pi install` / `pi remove`（由用户显式触发，
 * 写入 `packages` 的是 Pi 自己）。
 */

import { Download, Loader2, Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { SettingsGroup } from "@renderer/components/settings/SettingRow";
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
  /** 加载去重：连点重试 / 多次挂载不并发请求。 */
  const loadingRef = useRef(false);

  const [view, setView] = useState<PiSkillsView | null>(null);
  /** 安装 / 卸载后需要重启 Pi 才能发现新技能。 */
  const [needsRestart, setNeedsRestart] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** 安装来源与输出。 */
  const [source, setSource] = useState("");
  const [installing, setInstalling] = useState(false);
  const [output, setOutput] = useState<string | null>(null);

  /**
   * 载入技能总览。
   */
  const load = useCallback(async (): Promise<void> => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    // 清掉上一次的错误：否则重试成功后会同时显示内容与旧错误。
    setError(null);
    try {
      setView(await window.skillsApi.get());
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      loadingRef.current = false;
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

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

  // 首次加载失败时不能停在「正在读取…」：给出原因与重试（错误段落此前不可达）。
  if (!view) {
    if (!error) {
      return <p className="text-xs text-muted-foreground">{t("common.loading")}</p>;
    }
    return (
      <div className="space-y-2">
        <p className="break-all text-2xs leading-relaxed text-destructive">{error}</p>
        <Button type="button" size="sm" variant="outline" onClick={() => void load()}>
          {t("common.retry")}
        </Button>
      </div>
    );
  }

  return (
    <div>
      {/* 读不到 Pi 的 skills 配置时，「已禁用」状态不可信（只读诊断，不写盘） */}
      {view.corrupt ? (
        <p className="mb-4 break-all rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-2xs text-destructive">
          {t("settings.skills.corrupt", { path: view.corrupt.path, error: view.corrupt.error })}
        </p>
      ) : null}

      <SettingsGroup
        title={t("settings.skills.group")}
        description={t("settings.skills.groupDesc")}
      />

      {/* 技能列表：只读。启用 / 禁用属于 Pi 的配置，应用不改（§0）。 */}
      {view.skills.length === 0 ? (
        <p className="border-b border-border py-3 text-2xs text-muted-foreground">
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
                      "rounded px-1 py-0.5 text-2xs",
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
                    <span className="rounded bg-muted px-1 py-0.5 text-2xs text-muted-foreground">
                      {t("settings.skills.commandOnly")}
                    </span>
                  ) : null}
                  {/* 被 Pi 侧排除（settings.skills 里的 `-path`）时只读标注 */}
                  {skill.enabled ? null : (
                    <span className="rounded bg-muted px-1 py-0.5 text-2xs text-muted-foreground">
                      {t("settings.skills.disabled")}
                    </span>
                  )}
                </div>
                {skill.description ? (
                  <p className="mt-0.5 text-2xs leading-relaxed text-muted-foreground">
                    {skill.description}
                  </p>
                ) : null}
                <p
                  className="mt-0.5 truncate font-mono text-2xs text-muted-foreground/70"
                  title={skill.path}
                >
                  {skill.path}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}

      {/* 安装 / 卸载：官方 CLI，写方是 Pi（§0.2 第 5 条） */}
      <SettingsGroup
        title={t("settings.skills.installGroup")}
        description={t("settings.skills.installGroupDesc")}
      />
      <div className="space-y-2 border-b border-border py-3">
        <Input
          value={source}
          onChange={(event) => {
            setSource(event.target.value);
            setNeedsRestart(false);
          }}
          placeholder={t("settings.skills.sourcePlaceholder")}
          aria-label={t("settings.skills.source")}
        />
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            onClick={() => void install()}
            disabled={installing || source.trim() === ""}
            className="gap-1.5"
          >
            {installing ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}
            {t("settings.skills.install")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void remove()}
            disabled={installing || source.trim() === ""}
            className="gap-1.5"
          >
            <Trash2 className="size-3.5" />
            {t("settings.skills.remove")}
          </Button>
          {needsRestart ? (
            <span className="text-2xs text-muted-foreground">
              {t("settings.skills.needsRestart")}
            </span>
          ) : null}
        </div>
        {output ? (
          <pre className="selectable max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-md border border-border bg-muted/40 px-2 py-1.5 font-mono text-2xs leading-relaxed">
            {output}
          </pre>
        ) : null}
      </div>

      {error ? (
        <p className="mt-2 break-all text-2xs leading-relaxed text-destructive">{error}</p>
      ) : null}
    </div>
  );
}
