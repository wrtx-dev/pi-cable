/**
 * 模型设置（AGENTS.md §7.6）：默认模型、默认思考等级、附加系统指令。
 *
 * 前三者里，默认模型/等级在 `start()` 后应用；附加指令要重启 Pi 才生效，
 * 因为它必须作为 `--append-system-prompt` 传给子进程（§7.8）。
 *
 * 这里**只提供追加**，不提供整体替换：实测 `--system-prompt` 会删掉
 * `tools` 与 `rules` 段，模型将不知道有哪些工具可用。
 */

import { Check, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import {
  SettingRow,
  SettingsGroup,
} from "@renderer/components/settings/SettingRow";
import { Button } from "@renderer/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@renderer/components/ui/dropdown-menu";
import { useSettings } from "@renderer/hooks/useSettings";
import { readableIpcError } from "@renderer/lib/pi-errors";
import { cn } from "@renderer/lib/utils";
import type { ModelInfo, SessionState } from "@shared/types";

/** 附加指令的软上限；超出只告警、不截断。 */
const APPEND_SOFT_LIMIT = 8000;

/**
 * 模型设置表单。
 *
 * @param props.models 可用模型。
 * @param props.thinkingLevels 当前模型支持的思考等级。
 * @param props.session 当前会话状态，用于展示实际生效值。
 */
export function ModelSettings({
  models,
  thinkingLevels,
  session,
}: {
  models: ModelInfo[];
  thinkingLevels: string[];
  session: SessionState | null;
}): JSX.Element {
  const { settings, update, t } = useSettings();

  /** 附加指令草稿与已保存值；用于判断是否脏。 */
  const [appendDraft, setAppendDraft] = useState("");
  const [savedAppend, setSavedAppend] = useState("");
  const [appendPath, setAppendPath] = useState<string | null>(null);
  const [savingAppend, setSavingAppend] = useState(false);
  const [appendError, setAppendError] = useState<string | null>(null);
  /** 保存成功后的提示，直到用户再次编辑。 */
  const [savedHint, setSavedHint] = useState(false);

  // 读取已保存的附加指令与文件路径。
  useEffect(() => {
    let cancelled = false;
    void window.piApi.getAppendPrompt().then((text) => {
      if (cancelled) return;
      setAppendDraft(text);
      setSavedAppend(text);
    });
    void window.piApi.getAppendPromptPath().then((path) => {
      if (!cancelled) setAppendPath(path);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!settings) {
    return <p className="text-xs text-muted-foreground">{t("common.loading")}</p>;
  }

  const { defaultModel, defaultThinkingLevel } = settings.model;
  const appendDirty = appendDraft !== savedAppend;

  /**
   * 保存附加指令。
   */
  const saveAppend = async (): Promise<void> => {
    setSavingAppend(true);
    setAppendError(null);
    try {
      await window.piApi.saveAppendPrompt(appendDraft);
      setSavedAppend(appendDraft);
      setSavedHint(true);
    } catch (caught) {
      setAppendError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setSavingAppend(false);
    }
  };

  return (
    <div>
      <SettingsGroup
        title={t("settings.model.group")}
        description={t("settings.model.groupDesc")}
      />

      <SettingRow
        label={t("settings.model.model")}
        description={t("settings.model.current", { value: session?.model?.name ?? t("common.unknown") })}
      >
        <DropdownMenu>
          <DropdownMenuTrigger className="flex h-8 items-center gap-1.5 rounded-md border border-border px-2 text-2xs transition-colors hover:bg-accent">
            <span className="max-w-[12rem] truncate font-mono">
              {defaultModel
                ? (models.find((m) => m.provider === defaultModel.provider && m.id === defaultModel.id)
                    ?.name ?? `${defaultModel.provider}/${defaultModel.id}`)
                : t("settings.model.notSpecified")}
            </span>
          </DropdownMenuTrigger>

          <DropdownMenuContent align="end" className="max-h-80 w-72 overflow-y-auto">
            <DropdownMenuLabel>{t("settings.model.group")}</DropdownMenuLabel>
            <DropdownMenuItem onSelect={() => void update({ model: { defaultModel: null } })}>
              <span className="flex-1 text-xs">{t("common.none")}</span>
              {defaultModel === null ? <Check className="size-3.5" /> : null}
            </DropdownMenuItem>

            {models.map((model) => {
              const selected =
                defaultModel?.provider === model.provider && defaultModel?.id === model.id;
              return (
                <DropdownMenuItem
                  key={`${model.provider}/${model.id}`}
                  onSelect={() =>
                    void update({
                      model: { defaultModel: { provider: model.provider, id: model.id } },
                    })
                  }
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs">{model.name}</span>
                    <span className="block truncate text-2xs text-muted-foreground">
                      {model.provider}
                    </span>
                  </span>
                  {selected ? <Check className="size-3.5 shrink-0" /> : null}
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>
      </SettingRow>

      <SettingRow
        label={t("settings.model.thinking")}
        description={t("settings.model.thinkingCurrent", {
          value: session?.thinkingLevel ?? "off",
        })}
      >
        <DropdownMenu>
          <DropdownMenuTrigger className="flex h-8 items-center gap-1.5 rounded-md border border-border px-2 text-2xs transition-colors hover:bg-accent">
            <span className="font-mono">{defaultThinkingLevel ?? t("common.none")}</span>
          </DropdownMenuTrigger>

          <DropdownMenuContent align="end">
            <DropdownMenuLabel>{t("settings.model.thinking")}</DropdownMenuLabel>
            <DropdownMenuItem onSelect={() => void update({ model: { defaultThinkingLevel: null } })}>
              <span className="flex-1 text-xs">{t("common.none")}</span>
              {defaultThinkingLevel === null ? <Check className="size-3.5" /> : null}
            </DropdownMenuItem>

            {thinkingLevels.map((level) => (
              <DropdownMenuItem
                key={level}
                onSelect={() => void update({ model: { defaultThinkingLevel: level } })}
              >
                <span className="flex-1 font-mono text-xs">{level}</span>
                {defaultThinkingLevel === level ? <Check className="size-3.5" /> : null}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </SettingRow>

      {/* ---- 附加系统指令 ---- */}
      <SettingsGroup
        title={t("settings.model.promptGroup")}
        description={t("settings.model.promptGroupDesc")}
      />

      <div className="border-b border-border py-3">
        <textarea
          value={appendDraft}
          onChange={(event) => {
            setAppendDraft(event.target.value);
            setSavedHint(false);
          }}
          rows={7}
          spellCheck={false}
          placeholder={t("settings.model.promptPlaceholder")}
          className={cn(
            "w-full resize-y rounded-md border border-border bg-transparent px-3 py-2",
            "font-mono leading-relaxed placeholder:text-muted-foreground",
            "focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
          )}
          style={{ fontSize: "var(--font-size-code)" }}
        />

        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={() => void saveAppend()} disabled={!appendDirty || savingAppend}>
            {savingAppend ? <Loader2 className="size-3.5 animate-spin" /> : null}
            {t("settings.model.savePrompt")}
          </Button>

          <span className="font-mono text-2xs text-muted-foreground">
            {t("settings.model.chars", { n: appendDraft.length })}
            {appendDraft.length > APPEND_SOFT_LIMIT
              ? t("settings.model.softLimit", { limit: APPEND_SOFT_LIMIT })
              : ""}
          </span>

          {/* 超出软上限只告警：用户明确知道代价就行，不静默截断。 */}
          {appendDraft.length > APPEND_SOFT_LIMIT ? (
            <span className="text-2xs text-amber-600 dark:text-amber-500">
              {t("settings.model.tooLong")}
            </span>
          ) : null}
        </div>

        {savedHint ? (
          <p className="mt-2 text-2xs leading-relaxed text-amber-600 dark:text-amber-500">
            {t("settings.model.savedHint")}
          </p>
        ) : null}

        {appendPath ? (
          <p className="mt-2 break-all font-mono text-2xs leading-relaxed text-muted-foreground">
            {appendPath}
          </p>
        ) : null}

        {appendError ? (
          <p className="mt-2 text-2xs text-destructive">{appendError}</p>
        ) : null}
      </div>
    </div>
  );
}
