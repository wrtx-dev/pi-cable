/**
 * 工具与运行时设置（AGENTS.md §19.4、§19.2 第一层）。
 *
 * 两块内容放在同一页，因为它们回答同一个问题：**agent 现在能做什么**。
 * - 上半：工具集（写 `settings.json` 的 `defaultTools`，重启后生效）；
 * - 下半：运行时开关（走 RPC，立即生效）。
 */

import { AlertTriangle, Loader2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  SettingRow,
  SettingsGroup,
  SegmentedControl,
  Toggle,
} from "@renderer/components/settings/SettingRow";
import { Button } from "@renderer/components/ui/button";
import { Input } from "@renderer/components/ui/input";
import { useSettings } from "@renderer/hooks/useSettings";
import { cn } from "@renderer/lib/utils";
import type { PiAgentSettingsView, PiRuntimeSettings } from "@shared/types";

/**
 * 工具与运行时设置页。
 *
 * @param props.onRestartPi 保存工具集后重启 Pi 使其生效。
 */
export function ToolsSettings({
  onRestartPi,
}: {
  onRestartPi: () => Promise<void>;
}): JSX.Element {
  const { t } = useSettings();

  const [view, setView] = useState<PiAgentSettingsView | null>(null);
  /**
   * 当前**实际生效**的工具清单。
   *
   * 来自 `getSystemPrompt().tools`（重放后的真值），而不是读配置文件猜 ——
   * 扩展注册的工具不会出现在 `defaultTools` 里（§19.4）。
   */
  const [activeTools, setActiveTools] = useState<string[]>([]);
  const [runtime, setRuntime] = useState<PiRuntimeSettings | null>(null);
  /** 本地勾选结果；未编辑时为 null，表示沿用配置。 */
  const [selected, setSelected] = useState<string[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const [needsRestart, setNeedsRestart] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** 第二层「上下文与成本」的本地草稿（数字与列表需要显式保存）。 */
  const [contextDraft, setContextDraft] = useState<{
    reserveTokens: string;
    keepRecentTokens: string;
    enabledModels: string;
  } | null>(null);
  const [savingContext, setSavingContext] = useState(false);

  /**
   * 载入 Pi 设置与运行时状态。
   */
  const load = useCallback(async () => {
    try {
      const [settingsView, runtimeView, promptView] = await Promise.all([
        window.piSettingsApi.get(),
        window.piSettingsApi.getRuntime(),
        window.piApi.getSystemPrompt().catch(() => null),
      ]);
      setView(settingsView);
      setRuntime(runtimeView);
      setActiveTools(promptView?.tools ?? []);
      // 草稿只在首次载入或保存后重置，避免刷新时覆盖用户正在编辑的值。
      setContextDraft((previous) =>
        previous ?? {
          reserveTokens: String(settingsView.compaction.reserveTokens ?? ""),
          keepRecentTokens: String(settingsView.compaction.keepRecentTokens ?? ""),
          enabledModels: settingsView.enabledModels.join(", "),
        },
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (!view || !runtime) {
    return <p className="text-xs text-muted-foreground">{t("common.loading")}</p>;
  }

  // 勾选态：配置里显式写过就用它，否则以「当前实际生效的工具」为起点。
  const currentSelection =
    selected ??
    (view.tools.configured.length > 0 ? view.tools.configured : activeTools);

  const corrupt = view.corrupt;

  /**
   * 切换某个工具的勾选。
   *
   * @param name 工具名。
   */
  const toggleTool = (name: string): void => {
    const next = currentSelection.includes(name)
      ? currentSelection.filter((item) => item !== name)
      : [...currentSelection, name];
    setSelected(next);
    setNeedsRestart(false);
  };

  /**
   * 保存工具集到 settings.json。
   */
  const saveTools = async (): Promise<void> => {
    setSaving(true);
    setError(null);
    try {
      const next = await window.piSettingsApi.update({ tools: currentSelection });
      setView(next);
      setSelected(null);
      setNeedsRestart(true);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setSaving(false);
    }
  };

  /**
   * 修改运行时开关，立即生效。
   *
   * @param patch 部分更新。
   */
  const updateRuntime = async (patch: Partial<PiRuntimeSettings>): Promise<void> => {
    setError(null);
    try {
      setRuntime(await window.piSettingsApi.updateRuntime(patch));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  };

  /**
   * 重启 Pi（工具集需要重启才生效）。
   */
  const restart = async (): Promise<void> => {
    setRestarting(true);
    try {
      await onRestartPi();
      await load();
      setNeedsRestart(false);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setRestarting(false);
    }
  };

  // 内置工具与扩展工具分开：扩展工具由扩展加载决定，写不进 defaultTools（§19.4）。
  const builtinNames = new Set(view.tools.builtinDefaults);
  const allKnown = [...new Set([...view.tools.builtinDefaults, ...currentSelection, ...activeTools])];
  const builtinTools = allKnown.filter((name) => builtinNames.has(name));
  const extensionTools = allKnown.filter((name) => !builtinNames.has(name));

  return (
    <div>
      {corrupt ? (
        <div className="mb-4 flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-2xs text-destructive">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
          <span className="min-w-0 break-all">
            {t("settings.tools.corrupt", { path: corrupt.path, error: corrupt.error })}
          </span>
        </div>
      ) : null}

      <SettingsGroup
        title={t("settings.tools.group")}
        description={t("settings.tools.groupDesc")}
      />

      <div className="border-b border-border py-3">
        <div className="mb-2 text-2xs font-medium text-muted-foreground">
          {t("settings.tools.builtin")}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {builtinTools.map((name) => {
            const checked = currentSelection.includes(name);
            return (
              <button
                key={name}
                type="button"
                onClick={() => toggleTool(name)}
                disabled={!!corrupt}
                className={cn(
                  "rounded-md border px-2 py-1 font-mono text-2xs transition-colors",
                  checked
                    ? "border-transparent bg-primary text-primary-foreground"
                    : "border-border text-muted-foreground hover:bg-accent",
                  corrupt && "cursor-not-allowed opacity-50",
                )}
              >
                {name}
              </button>
            );
          })}
        </div>
      </div>

      {extensionTools.length > 0 ? (
        <div className="border-b border-border py-3">
          <div className="mb-2 text-2xs font-medium text-muted-foreground">
            {t("settings.tools.extension")}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {extensionTools.map((name) => (
              <span
                key={name}
                title={t("settings.tools.extensionHint")}
                className="rounded-md border border-dashed border-border px-2 py-1 font-mono text-2xs text-muted-foreground"
              >
                {name}
              </span>
            ))}
          </div>
          <p className="mt-2 text-2xs leading-relaxed text-muted-foreground">
            {t("settings.tools.extensionHint")}
          </p>
        </div>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={() => void saveTools()} disabled={!selected || saving || !!corrupt}>
          {saving ? <Loader2 className="size-3.5 animate-spin" /> : null}
          {t("common.save")}
        </Button>
        {needsRestart ? (
          <Button size="sm" variant="secondary" onClick={() => void restart()} disabled={restarting}>
            {restarting ? <Loader2 className="size-3.5 animate-spin" /> : null}
            {t("settings.backend.saveAndRestart")}
          </Button>
        ) : null}
      </div>

      {needsRestart ? (
        <p className="mt-2 text-2xs text-amber-600 dark:text-amber-500">
          {t("settings.tools.needsRestart")}
        </p>
      ) : null}

      {/* ---- 第一层：运行时开关（立即生效）---- */}
      <SettingsGroup
        title={t("settings.runtime.group")}
        description={t("settings.runtime.groupDesc")}
      />

      {/* 说清副作用：这些开关由 Pi 自己写进它的 settings.json（§19.2 实测） */}
      <p className="-mt-1 mb-2 text-2xs leading-relaxed text-amber-600 dark:text-amber-500">
        {t("settings.runtime.persistedHint")}
      </p>

      <SettingRow
        label={t("settings.runtime.steering")}
        description={t("settings.runtime.steeringDesc")}
      >
        <SegmentedControl<"all" | "one-at-a-time">
          value={runtime.steeringMode}
          onChange={(mode) => void updateRuntime({ steeringMode: mode })}
          options={[
            { value: "one-at-a-time", label: t("settings.runtime.oneAtATime") },
            { value: "all", label: t("settings.runtime.all") },
          ]}
        />
      </SettingRow>

      <SettingRow
        label={t("settings.runtime.followUp")}
        description={t("settings.runtime.followUpDesc")}
      >
        <SegmentedControl<"all" | "one-at-a-time">
          value={runtime.followUpMode}
          onChange={(mode) => void updateRuntime({ followUpMode: mode })}
          options={[
            { value: "one-at-a-time", label: t("settings.runtime.oneAtATime") },
            { value: "all", label: t("settings.runtime.all") },
          ]}
        />
      </SettingRow>

      <SettingRow
        label={t("settings.runtime.autoCompaction")}
        description={t("settings.runtime.autoCompactionDesc")}
      >
        <Toggle
          checked={runtime.autoCompaction}
          onChange={(next) => void updateRuntime({ autoCompaction: next })}
        />
      </SettingRow>

      <SettingRow
        label={t("settings.runtime.autoRetry")}
        description={t("settings.runtime.autoRetryDesc")}
      >
        <Toggle
          checked={runtime.autoRetry}
          onChange={(next) => void updateRuntime({ autoRetry: next })}
        />
      </SettingRow>

      {/* ---- 第二层：上下文与成本（写 settings.json，重启后生效）---- */}
      {contextDraft ? (
        <>
          <SettingsGroup
            title={t("settings.context.group")}
            description={t("settings.context.groupDesc")}
          />

          <SettingRow
            label={t("settings.context.reserveTokens")}
            description={t("settings.context.reserveTokensDesc")}
          >
            <Input
              value={contextDraft.reserveTokens}
              onChange={(event) =>
                // 只收数字：主进程会拒绝 NaN，但让用户打字时就过滤掉更直接。
                setContextDraft({
                  ...contextDraft,
                  reserveTokens: event.target.value.replace(/[^0-9]/gu, ""),
                })
              }
              placeholder="16384"
              inputMode="numeric"
              className="w-28 font-mono text-xs"
            />
          </SettingRow>

          <SettingRow
            label={t("settings.context.keepRecentTokens")}
            description={t("settings.context.keepRecentTokensDesc")}
          >
            <Input
              value={contextDraft.keepRecentTokens}
              onChange={(event) =>
                setContextDraft({
                  ...contextDraft,
                  keepRecentTokens: event.target.value.replace(/[^0-9]/gu, ""),
                })
              }
              placeholder="20000"
              inputMode="numeric"
              className="w-28 font-mono text-xs"
            />
          </SettingRow>

          <SettingRow
            label={t("settings.context.enabledModels")}
            description={t("settings.context.enabledModelsDesc")}
          >
            <Input
              value={contextDraft.enabledModels}
              onChange={(event) =>
                setContextDraft({ ...contextDraft, enabledModels: event.target.value })
              }
              placeholder="anthropic/*, openai/gpt-*"
              spellCheck={false}
              className="w-72 font-mono text-xs"
            />
          </SettingRow>

          {/* 成本提示：三项独立开关，写入 notices.* */}
          {(
            [
              ["cacheMisses", view.notices.cacheMisses ?? false, "settings.context.noticeCacheMisses", "settings.context.noticeCacheMissesDesc"],
              ["cacheWarming", view.notices.cacheWarming ?? false, "settings.context.noticeCacheWarming", "settings.context.noticeCacheWarmingDesc"],
              ["compactionCosts", view.notices.compactionCosts ?? false, "settings.context.noticeCompaction", "settings.context.noticeCompactionDesc"],
            ] as const
          ).map(([key, checked, labelKey, descKey]) => (
            <SettingRow key={key} label={t(labelKey)} description={t(descKey)}>
              <Toggle
                checked={checked}
                onChange={async (next) => {
                  setError(null);
                  try {
                    setView(await window.piSettingsApi.update({ notices: { [key]: next } }));
                  } catch (caught) {
                    setError(caught instanceof Error ? caught.message : String(caught));
                  }
                }}
              />
            </SettingRow>
          ))}

          <div className="mt-3 flex items-center gap-2">
            <Button
              size="sm"
              onClick={async () => {
                setSavingContext(true);
                setError(null);
                try {
                  const next = await window.piSettingsApi.update({
                    compaction: {
                      // 空字符串表示「不改这一项」：只提交有值的数字。
                      ...(contextDraft.reserveTokens.trim() === ""
                        ? {}
                        : { reserveTokens: Number(contextDraft.reserveTokens) }),
                      ...(contextDraft.keepRecentTokens.trim() === ""
                        ? {}
                        : { keepRecentTokens: Number(contextDraft.keepRecentTokens) }),
                    },
                    enabledModels: contextDraft.enabledModels
                      .split(",")
                      .map((item) => item.trim())
                      .filter(Boolean),
                  });
                  setView(next);
                  setNeedsRestart(true);
                } catch (caught) {
                  setError(caught instanceof Error ? caught.message : String(caught));
                } finally {
                  setSavingContext(false);
                }
              }}
              disabled={savingContext || !!corrupt}
            >
              {savingContext ? <Loader2 className="size-3.5 animate-spin" /> : null}
              {t("common.save")}
            </Button>
          </div>
        </>
      ) : null}

      <p className="mt-3 break-all font-mono text-2xs leading-relaxed text-muted-foreground">
        {view.settingsPath}
      </p>

      {error ? (
        <p className="mt-2 break-all text-2xs leading-relaxed text-destructive">{error}</p>
      ) : null}
    </div>
  );
}
