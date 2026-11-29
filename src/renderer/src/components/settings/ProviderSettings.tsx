/**
 * Provider 管理（AGENTS.md §19.5，第三层）。
 *
 * 读写 `~/.pi/agent/models.json` 的 `providers` 段，用来接入
 * Ollama / vLLM / LM Studio / 各类兼容 endpoint —— 这是 GUI 里唯一
 * 能「新增 provider」的入口。
 *
 * 两条硬约束：
 * - **明文 apiKey 不回显**：列表只显示「已设置 / 未设置」；
 * - **OAuth 不做 GUI 流程**：只提供 `pi auth login <provider>` 的复制按钮。
 */

import { AlertTriangle, KeyRound, Loader2, Plus, Trash2 } from "lucide-react";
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
import type { PiProviderEntry, PiProviderProbeResult } from "@shared/types";

/** Pi 支持的 API 协议，供下拉选择（与主进程校验列表保持一致）。 */
const API_OPTIONS = [
  "openai-completions",
  "openai-responses",
  "anthropic-messages",
  "google-generative-ai",
] as const;

/** 编辑中的表单。 */
interface ProviderDraft {
  /** 是否已有同名 provider（决定按键名是否只读）。 */
  existing: boolean;
  /** 键名。 */
  name: string;
  /** API 基地址。 */
  baseUrl: string;
  /** API 协议。 */
  api: string;
  /** 模型 id，逗号或换行分隔。 */
  models: string;
  /** 新密钥；留空表示保持原样。 */
  apiKey: string;
  /** 是否清除已有密钥。 */
  clearKey: boolean;
}

/**
 * 空表单。
 *
 * @returns 新建用的草稿。
 */
function emptyDraft(): ProviderDraft {
  return {
    existing: false,
    name: "",
    baseUrl: "",
    api: "openai-completions",
    models: "",
    apiKey: "",
    clearKey: false,
  };
}

/**
 * 把条目转成草稿（不含明文密钥）。
 *
 * @param entry provider 条目。
 * @returns 编辑草稿。
 */
function draftFromEntry(entry: PiProviderEntry): ProviderDraft {
  return {
    existing: true,
    name: entry.name,
    baseUrl: entry.baseUrl,
    api: entry.api || "openai-completions",
    models: entry.models.join(", "),
    // 明文永不回显；间接引用（$VAR / !cmd）可以回显便于核对。
    apiKey: entry.apiKey ?? "",
    clearKey: false,
  };
}

/**
 * Provider 管理页。
 *
 * @param props.onRestartPi 保存后重启 Pi。
 */
export function ProviderSettings({
  onRestartPi,
}: {
  onRestartPi: () => Promise<void>;
}): JSX.Element {
  const { t } = useSettings();

  const [providers, setProviders] = useState<PiProviderEntry[] | null>(null);
  const [modelsPath, setModelsPath] = useState("");
  const [corrupt, setCorrupt] = useState<{ path: string; error: string } | undefined>();
  const [draft, setDraft] = useState<ProviderDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [needsRestart, setNeedsRestart] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** 明文密钥警告是否已确认。 */
  const [plainKeyAcknowledged, setPlainKeyAcknowledged] = useState(false);
  /** endpoint 探测结果（用户点「检测」才产生）。 */
  const [probe, setProbe] = useState<PiProviderProbeResult | null>(null);
  const [probing, setProbing] = useState(false);

  /**
   * 载入 provider 列表。
   */
  const load = useCallback(async () => {
    try {
      const result = await window.piSettingsApi.getProviders();
      setProviders(result.providers);
      setModelsPath(result.modelsPath);
      setCorrupt(result.corrupt);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (providers === null) {
    return <p className="text-xs text-muted-foreground">{t("common.loading")}</p>;
  }

  /**
   * 保存草稿。
   */
  const save = async (): Promise<void> => {
    if (!draft) return;
    setSaving(true);
    setError(null);
    try {
      const models = draft.models
        .split(/[,\n]/)
        .map((item) => item.trim())
        .filter(Boolean);

      const next = await window.piSettingsApi.saveProvider({
        name: draft.name.trim(),
        baseUrl: draft.baseUrl.trim(),
        api: draft.api,
        models,
        // 三项语义（§19.5）：undefined = 保持原样；"" = 清除；其它 = 写入。
        apiKey: draft.clearKey ? "" : draft.apiKey.trim() === "" ? undefined : draft.apiKey.trim(),
      });

      setProviders(next);
      setDraft(null);
      setPlainKeyAcknowledged(false);
      setNeedsRestart(true);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setSaving(false);
    }
  };

  /**
   * 删除一个 provider。
   *
   * @param name 键名。
   */
  const remove = async (name: string): Promise<void> => {
    setError(null);
    try {
      setProviders(await window.piSettingsApi.removeProvider(name));
      setNeedsRestart(true);
      if (draft?.name === name) setDraft(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  };

  /**
   * 复制 OAuth 登录命令（GUI 不做 OAuth 流程）。
   *
   * @param name provider 名。
   */
  const copyAuthCommand = async (name: string): Promise<void> => {
    await navigator.clipboard.writeText(`pi auth login ${name}`).catch(() => undefined);
  };

  const needsPlainKeyWarning = draft !== null && draft.apiKey.trim() !== "" && !draft.clearKey;

  /** 正在编辑的原始条目（用于展示「会保留哪些未知字段」）。 */
  const editingEntry = draft?.existing
    ? providers.find((entry) => entry.name === draft.name)
    : undefined;

  return (
    <div>
      {corrupt ? (
        <div className="mb-4 flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-[0.6875rem] text-destructive">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
          <span className="min-w-0 break-all">
            {t("settings.tools.corrupt", { path: corrupt.path, error: corrupt.error })}
          </span>
        </div>
      ) : null}

      <SettingsGroup
        title={t("settings.providers.group")}
        description={t("settings.providers.groupDesc")}
      />

      {/* 已有 provider 列表 */}
      {providers.length === 0 ? (
        <p className="border-b border-border py-3 text-[0.6875rem] text-muted-foreground">
          {t("settings.providers.empty")}
        </p>
      ) : (
        <ul className="border-b border-border">
          {providers.map((entry) => (
            <li key={entry.name} className="flex items-start gap-2 py-2">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-xs">{entry.name}</span>
                  {entry.hasSecret ? (
                    <span
                      title={t("settings.providers.hasSecret")}
                      className="rounded bg-muted px-1 py-0.5 text-[0.625rem] text-muted-foreground"
                    >
                      <KeyRound className="mr-0.5 inline size-2.5" />
                      {t("settings.providers.hasSecretShort")}
                    </span>
                  ) : null}
                </div>
                <div className="mt-0.5 truncate font-mono text-[0.625rem] text-muted-foreground">
                  {entry.api} · {entry.baseUrl}
                </div>
                {entry.unknownKeys.length > 0 ? (
                  <div
                    className="mt-0.5 truncate text-[0.625rem] text-muted-foreground/70"
                    title={entry.unknownKeys.join(", ")}
                  >
                    {t("settings.providers.preservedFields", { keys: entry.unknownKeys.join(", ") })}
                  </div>
                ) : null}
                <div className="mt-0.5 flex flex-wrap gap-1">
                  {entry.models.map((id) => (
                    <span
                      key={id}
                      className="rounded bg-muted px-1 py-0.5 font-mono text-[0.625rem] text-muted-foreground"
                    >
                      {id}
                    </span>
                  ))}
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setDraft(draftFromEntry(entry));
                    setPlainKeyAcknowledged(false);
                    setProbe(null);
                  }}
                >
                  {t("settings.providers.edit")}
                </Button>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  title={t("settings.providers.remove")}
                  aria-label={t("settings.providers.remove")}
                  onClick={() => void remove(entry.name)}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {/* 新增 / 编辑表单 */}
      {draft ? (
        <div className="mt-3 space-y-2 rounded-lg border border-border p-3">
          <div className="text-[0.6875rem] font-medium">
            {draft.existing ? t("settings.providers.editTitle", { name: draft.name }) : t("settings.providers.addTitle")}
          </div>

          <SettingRow label={t("settings.providers.name")} description={t("settings.providers.nameDesc")}>
            <Input
              value={draft.name}
              disabled={draft.existing}
              onChange={(event) => setDraft({ ...draft, name: event.target.value })}
              placeholder="ollama"
              spellCheck={false}
              className="w-56 font-mono text-xs"
            />
          </SettingRow>

          <SettingRow label={t("settings.providers.baseUrl")} description={t("settings.providers.baseUrlDesc")}>
            <Input
              value={draft.baseUrl}
              onChange={(event) => setDraft({ ...draft, baseUrl: event.target.value })}
              placeholder="http://localhost:11434/v1"
              spellCheck={false}
              className="w-72 font-mono text-xs"
            />
          </SettingRow>

          <SettingRow label={t("settings.providers.api")} description={t("settings.providers.apiDesc")}>
            <select
              value={draft.api}
              onChange={(event) => setDraft({ ...draft, api: event.target.value })}
              className="h-8 rounded-md border border-border bg-transparent px-2 font-mono text-xs"
            >
              {API_OPTIONS.map((api) => (
                <option key={api} value={api}>
                  {api}
                </option>
              ))}
            </select>
          </SettingRow>

          <SettingRow label={t("settings.providers.models")} description={t("settings.providers.modelsDesc")}>
            <Input
              value={draft.models}
              onChange={(event) => setDraft({ ...draft, models: event.target.value })}
              placeholder="qwen2.5-coder:7b, llama3.1:8b"
              spellCheck={false}
              className="w-72 font-mono text-xs"
            />
          </SettingRow>

          <SettingRow
            label={t("settings.providers.apiKey")}
            description={
              draft.existing && draft.apiKey === ""
                ? t("settings.providers.apiKeyKeep")
                : t("settings.providers.apiKeyDesc")
            }
          >
            <Input
              value={draft.apiKey}
              onChange={(event) => {
                setDraft({ ...draft, apiKey: event.target.value, clearKey: false });
                setPlainKeyAcknowledged(false);
              }}
              placeholder="$MY_API_KEY"
              spellCheck={false}
              className="w-56 font-mono text-xs"
              type="password"
            />
          </SettingRow>

          {draft.existing ? (
            <div className="flex items-center justify-between border-b border-border pb-2">
              <span className="text-[0.6875rem] text-muted-foreground">
                {t("settings.providers.clearKey")}
              </span>
              <Toggle
                checked={draft.clearKey}
                onChange={(next) => setDraft({ ...draft, clearKey: next, apiKey: next ? "" : draft.apiKey })}
              />
            </div>
          ) : null}

          {/* 明文密钥警告：必须确认才允许保存（§19.5）。 */}
          {needsPlainKeyWarning ? (
            <div className="rounded-md border border-amber-500/40 bg-amber-500/5 px-2.5 py-2">
              <p className="text-[0.6875rem] leading-relaxed text-amber-700 dark:text-amber-500">
                {t("settings.providers.plainKeyWarning")}
              </p>
              <label className="mt-1.5 flex cursor-pointer items-center gap-1.5 text-[0.6875rem]">
                <input
                  type="checkbox"
                  checked={plainKeyAcknowledged}
                  onChange={(event) => setPlainKeyAcknowledged(event.target.checked)}
                />
                {t("settings.providers.plainKeyAck")}
              </label>
            </div>
          ) : null}

          {/* endpoint 探测：只验证地址可达，不发送模型请求 */}
          <div className="flex flex-wrap items-center gap-2 border-b border-border pb-2">
            <Button
              size="sm"
              variant="ghost"
              onClick={async () => {
                setProbing(true);
                setProbe(null);
                try {
                  setProbe(await window.piSettingsApi.probeProvider(draft.baseUrl));
                } finally {
                  setProbing(false);
                }
              }}
              disabled={probing || draft.baseUrl.trim() === ""}
            >
              {probing ? <Loader2 className="size-3.5 animate-spin" /> : null}
              {t("settings.providers.probe")}
            </Button>

            {probe ? (
              <span
                className={cn(
                  "font-mono text-[0.625rem]",
                  probe.reachable ? "text-emerald-600 dark:text-emerald-400" : "text-destructive",
                )}
              >
                {probe.reachable
                  ? t("settings.providers.probeOk", {
                      status: probe.status ?? "?",
                      ms: probe.elapsedMs,
                    })
                  : t("settings.providers.probeFail", { detail: probe.detail ?? "" })}
              </span>
            ) : (
              <span className="text-[0.625rem] text-muted-foreground">
                {t("settings.providers.probeHint")}
              </span>
            )}
          </div>

          {/* 编辑已存在的 provider 时，明确告知其它字段不会被删 */}
          {draft.existing && editingEntry && editingEntry.unknownKeys.length > 0 ? (
            <p className="text-[0.625rem] leading-relaxed text-muted-foreground">
              {t("settings.providers.preservedFields", {
                keys: editingEntry.unknownKeys.join(", "),
              })}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Button
              size="sm"
              onClick={() => void save()}
              disabled={
                saving || draft.name.trim() === "" || draft.baseUrl.trim() === "" ||
                (needsPlainKeyWarning && !plainKeyAcknowledged)
              }
            >
              {saving ? <Loader2 className="size-3.5 animate-spin" /> : null}
              {t("common.save")}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setDraft(null)}>
              {t("common.cancel")}
            </Button>
          </div>
        </div>
      ) : (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setDraft(emptyDraft());
              setProbe(null);
            }}
          >
            <Plus className="size-3.5" />
            {t("settings.providers.add")}
          </Button>
          {needsRestart ? (
            <Button
              size="sm"
              onClick={async () => {
                await onRestartPi();
                await load();
                setNeedsRestart(false);
              }}
            >
              {t("settings.backend.saveAndRestart")}
            </Button>
          ) : null}
        </div>
      )}

      {needsRestart ? (
        <p className="mt-2 text-[0.6875rem] text-amber-600 dark:text-amber-500">
          {t("settings.providers.needsRestart")}
        </p>
      ) : null}

      {/* OAuth 不做 GUI 流程，只给命令。 */}
      <SettingsGroup
        title={t("settings.providers.oauthGroup")}
        description={t("settings.providers.oauthDesc")}
      />
      <div className="flex flex-wrap gap-1.5 border-b border-border pb-3">
        <button
          type="button"
          onClick={() => void copyAuthCommand("anthropic")}
          className={cn(
            "rounded-md border border-border px-2 py-1 font-mono text-[0.6875rem]",
            "text-muted-foreground transition-colors hover:bg-accent",
          )}
        >
          pi auth login anthropic
        </button>
        <button
          type="button"
          onClick={() => void copyAuthCommand("openai")}
          className="rounded-md border border-border px-2 py-1 font-mono text-[0.6875rem] text-muted-foreground transition-colors hover:bg-accent"
        >
          pi auth login openai
        </button>
      </div>

      <p className="mt-3 break-all font-mono text-[0.625rem] leading-relaxed text-muted-foreground">
        {modelsPath}
      </p>

      {error ? (
        <p className="mt-2 break-all text-[0.6875rem] leading-relaxed text-destructive">{error}</p>
      ) : null}
    </div>
  );
}
