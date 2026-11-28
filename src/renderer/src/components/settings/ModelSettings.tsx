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
  const { settings, update } = useSettings();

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
    return <p className="text-xs text-muted-foreground">正在读取配置…</p>;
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
        title="默认模型"
        description="仅在启动或新建会话后应用；手动切换过的会话不会被覆盖。"
      />

      <SettingRow
        label="模型"
        description={`当前生效：${session?.model?.name ?? "未知"}`}
      >
        <DropdownMenu>
          <DropdownMenuTrigger className="flex h-8 items-center gap-1.5 rounded-md border border-border px-2 text-[0.6875rem] transition-colors hover:bg-accent">
            <span className="max-w-[12rem] truncate font-mono">
              {defaultModel
                ? (models.find((m) => m.provider === defaultModel.provider && m.id === defaultModel.id)
                    ?.name ?? `${defaultModel.provider}/${defaultModel.id}`)
                : "不指定（用 Pi 当前选择）"}
            </span>
          </DropdownMenuTrigger>

          <DropdownMenuContent align="end" className="max-h-80 w-72 overflow-y-auto">
            <DropdownMenuLabel>默认模型</DropdownMenuLabel>
            <DropdownMenuItem onSelect={() => void update({ model: { defaultModel: null } })}>
              <span className="flex-1 text-xs">不指定</span>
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
                    <span className="block truncate text-[0.625rem] text-muted-foreground">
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
        label="思考等级"
        description={`当前生效：${session?.thinkingLevel ?? "off"}`}
      >
        <DropdownMenu>
          <DropdownMenuTrigger className="flex h-8 items-center gap-1.5 rounded-md border border-border px-2 text-[0.6875rem] transition-colors hover:bg-accent">
            <span className="font-mono">{defaultThinkingLevel ?? "不指定"}</span>
          </DropdownMenuTrigger>

          <DropdownMenuContent align="end">
            <DropdownMenuLabel>默认思考等级</DropdownMenuLabel>
            <DropdownMenuItem onSelect={() => void update({ model: { defaultThinkingLevel: null } })}>
              <span className="flex-1 text-xs">不指定</span>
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
        title="附加系统指令"
        description="追加到 Pi 原生提示词之后（落在 addendum 段），不会影响工具声明与行为规则。"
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
          placeholder="例如：回答使用中文；改动前先读现有实现。"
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
            保存指令
          </Button>

          <span className="font-mono text-[0.625rem] text-muted-foreground">
            {appendDraft.length}
            {appendDraft.length > APPEND_SOFT_LIMIT ? ` / 建议 ≤ ${APPEND_SOFT_LIMIT}` : ""} 字符
          </span>

          {/* 超出软上限只告警：用户明确知道代价就行，不静默截断。 */}
          {appendDraft.length > APPEND_SOFT_LIMIT ? (
            <span className="text-[0.625rem] text-amber-600 dark:text-amber-500">
              偏长，会持续占用每次请求的上下文
            </span>
          ) : null}
        </div>

        {savedHint ? (
          <p className="mt-2 text-[0.6875rem] leading-relaxed text-amber-600 dark:text-amber-500">
            已保存。重启 Pi 后生效（到「后端」页点「保存并重启 Pi」）。
          </p>
        ) : null}

        {appendPath ? (
          <p className="mt-2 break-all font-mono text-[0.625rem] leading-relaxed text-muted-foreground">
            {appendPath}
          </p>
        ) : null}

        {appendError ? (
          <p className="mt-2 text-[0.6875rem] text-destructive">{appendError}</p>
        ) : null}
      </div>
    </div>
  );
}
