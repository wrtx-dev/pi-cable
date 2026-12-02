/**
 * Pi 运行时开关（AGENTS.md §19.2 第一层、§0.2 第 6 条）。
 *
 * 只保留**运行时**四项：引导投递、跟进投递、自动压缩、自动重试。
 * 它们通过 RPC setter 下发并立即生效；是否落盘由 **Pi 自己**决定，
 * 应用不读写 `settings.json`（§0 红线）。
 *
 * 原先这一页还包含「工具集」与「上下文与成本」两块，它们直接写 Pi 的
 * `settings.json`，已按红线移除（见 `PROGRESS.md` 的 M58 记录）。
 */

import { useCallback, useEffect, useRef, useState } from "react";
import {
  SettingRow,
  SettingsGroup,
  SegmentedControl,
  Toggle,
} from "@renderer/components/settings/SettingRow";
import { Button } from "@renderer/components/ui/button";
import { useSettings } from "@renderer/hooks/useSettings";
import type { PiRuntimeSettings } from "@shared/types";

/**
 * 运行时开关页。
 */
export function ToolsSettings(): JSX.Element {
  const { t } = useSettings();
  /** 加载去重：连点重试 / 多次挂载不并发请求。 */
  const loadingRef = useRef(false);
  const [runtime, setRuntime] = useState<PiRuntimeSettings | null>(null);
  const [error, setError] = useState<string | null>(null);

  /**
   * 读取运行时设置（来自 `get_state`，不读配置文件）。
   */
  const load = useCallback(async (): Promise<void> => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    // 清掉上一次的错误：否则重试成功后会同时显示内容与旧错误。
    setError(null);
    try {
      setRuntime(await window.piSettingsApi.getRuntime());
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

  // 「没有活动运行时」是常态（引导页 / 刚启动）：必须给出原因与重试，
  // 否则页面会永久停在「正在读取…」。
  if (!runtime) {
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
      <SettingsGroup
        title={t("settings.runtime.group")}
        description={t("settings.runtime.groupDesc")}
      />

      {/* 说清副作用：这些开关由 Pi 自己写进它的 settings.json（§0.2 第 6 条） */}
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

      {error ? (
        <p className="mt-2 break-all text-2xs leading-relaxed text-destructive">{error}</p>
      ) : null}
    </div>
  );
}
