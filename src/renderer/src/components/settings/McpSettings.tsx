/**
 * MCP 设置（AGENTS.md §20.2）。
 *
 * 与其它设置页的区别：**探测与登录会真的产生副作用**。
 * 因此这里刻意做成：
 * - 打开页面只读 `mcp.json`，绝不自动连接；
 * - 探测是一个显式按钮，期间禁用并显示进度；
 * - 登录会打开浏览器，提供「取消」，且同一时刻只允许一个。
 */

import { AlertTriangle, Loader2, Plug, Plus, RefreshCw, Trash2 } from "lucide-react";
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
import type { PiMcpProbeResult, PiMcpServerEntry, PiMcpView } from "@shared/types";

/** 工具暴露方式的可选值与文案键。 */
const EXPOSURE_OPTIONS = [
  { value: "", key: "settings.mcp.exposureDirect" },
  { value: "direct", key: "settings.mcp.exposureDirect" },
  { value: "codemode", key: "settings.mcp.exposureCodemode" },
  { value: "deferred", key: "settings.mcp.exposureDeferred" },
] as const;

/** 编辑中的表单。 */
interface ServerDraft {
  /** 是否为已存在的 server（决定名称是否可改）。 */
  existing: boolean;
  name: string;
  transport: "stdio" | "http";
  command: string;
  args: string;
  url: string;
  /** env 明文只有新增时留空；编辑时留空表示保持原样。 */
  env: string;
  headers: string;
  description: string;
  exposure: string;
  toolExposure: string;
  /** 超时（秒），字符串便于留空表示「不设置」。 */
  timeout: string;
  /** 写哪个文件：新增可选，编辑时固定为条目原 scope。 */
  scope: "user" | "project";
  enabled: boolean;
}

/**
 * 空表单。
 *
 * @returns 新建草稿。
 */
function emptyDraft(): ServerDraft {
  return {
    existing: false,
    name: "",
    transport: "stdio",
    command: "",
    args: "",
    url: "",
    env: "",
    headers: "",
    description: "",
    exposure: "",
    toolExposure: "",
    timeout: "",
    scope: "user",
    enabled: true,
  };
}

/**
 * 把条目转成草稿。
 *
 * 密钥值不回填：`env` / `headers` 留空即表示保持原样（§20.2）。
 *
 * @param entry server 条目。
 * @returns 编辑草稿。
 */
function draftFromEntry(entry: PiMcpServerEntry): ServerDraft {
  return {
    existing: true,
    name: entry.name,
    transport: entry.transport,
    command: entry.command ?? "",
    args: entry.args.join(" "),
    url: entry.url ?? "",
    env: "",
    headers: "",
    description: entry.description,
    exposure: entry.exposure,
    toolExposure: entry.toolExposure,
    timeout: entry.timeout !== undefined ? String(entry.timeout) : "",
    scope: entry.scope,
    enabled: entry.enabled,
  };
}

/**
 * MCP 设置页。
 */
export function McpSettings(): JSX.Element {
  const { t } = useSettings();

  const [view, setView] = useState<PiMcpView | null>(null);
  const [draft, setDraft] = useState<ServerDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [needsRestart, setNeedsRestart] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** 探测状态：结果 + 进行中标记。 */
  const [probe, setProbe] = useState<PiMcpProbeResult | null>(null);
  const [probing, setProbing] = useState(false);
  /** 登录状态：正在登录的 server 名。 */
  const [loggingIn, setLoggingIn] = useState<string | null>(null);
  const [loginOutput, setLoginOutput] = useState<string | null>(null);

  /**
   * 载入 server 列表（只读，不连接）。
   */
  const load = useCallback(async () => {
    try {
      setView(await window.mcpApi.get());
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
   * 保存草稿。
   */
  const save = async (): Promise<void> => {
    if (!draft) return;
    setSaving(true);
    setError(null);
    try {
      const next = await window.mcpApi.save({
        name: draft.name.trim(),
        transport: draft.transport,
        command: draft.command.trim(),
        args: draft.args.split(/\s+/).filter(Boolean),
        url: draft.url.trim(),
        // 编辑时留空 → undefined → 主进程保持原样；新增时留空也保持为空。
        env: draft.env.trim() === "" ? undefined : draft.env,
        headers: draft.headers.trim() === "" ? undefined : draft.headers,
        description: draft.description,
        exposure: draft.exposure,
        toolExposure: draft.toolExposure,
        timeout: draft.timeout.trim() === "" ? undefined : Number(draft.timeout),
        scope: draft.scope,
        enabled: draft.enabled,
      });
      setView(next);
      setDraft(null);
      setNeedsRestart(true);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setSaving(false);
    }
  };

  /**
   * 切换启用状态或修改 exposure。
   *
   * @param name server 名。
   * @param patch 变更项。
   */
  const update = async (
    name: string,
    patch: { enabled?: boolean; exposure?: string },
  ): Promise<void> => {
    setError(null);
    try {
      setView(await window.mcpApi.update(name, patch));
      setNeedsRestart(true);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  };

  /**
   * 删除 server。
   *
   * @param name server 名。
   */
  const remove = async (name: string): Promise<void> => {
    setError(null);
    try {
      setView(await window.mcpApi.remove(name));
      setNeedsRestart(true);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  };

  /**
   * 探测连接（会真的启动子进程 / 发 HTTP 请求）。
   */
  const runProbe = async (): Promise<void> => {
    setProbing(true);
    setError(null);
    try {
      setProbe(await window.mcpApi.probe());
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setProbing(false);
    }
  };

  /**
   * 触发 OAuth 登录。
   *
   * @param name server 名。
   */
  const login = async (name: string): Promise<void> => {
    setLoggingIn(name);
    setLoginOutput(null);
    setError(null);
    try {
      const result = await window.mcpApi.login(name);
      setLoginOutput(result.output);
      // 登录成功后通常需要重连，顺手探测一次（用户本来就在等这个结果）。
      if (result.ok) setProbe(await window.mcpApi.probe());
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setLoggingIn(null);
    }
  };

  /**
   * 取消登录。
   */
  const cancelLogin = async (): Promise<void> => {
    await window.mcpApi.cancelLogin();
    setLoggingIn(null);
  };

  /** 把探测结果按名字索引，渲染时查表。 */
  const probeByName = new Map((probe?.servers ?? []).map((entry) => [entry.name, entry]));

  return (
    <div>
      {view.corrupt ? (
        <div className="mb-4 flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-[0.6875rem] text-destructive">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
          <span className="min-w-0 break-all">
            {t("settings.tools.corrupt", { path: view.corrupt.path, error: view.corrupt.error })}
          </span>
        </div>
      ) : null}

      <SettingsGroup
        title={t("settings.mcp.group")}
        description={t("settings.mcp.groupDesc")}
      />

      {/* server 列表 */}
      {view.servers.length === 0 ? (
        <p className="border-b border-border py-3 text-[0.6875rem] text-muted-foreground">
          {t("settings.mcp.empty")}
        </p>
      ) : (
        <ul className="border-b border-border">
          {view.servers.map((server) => {
            const status = probeByName.get(server.name);
            return (
              <li key={`${server.scope}:${server.name}`} className="border-b border-border/60 py-2 last:border-b-0">
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Plug className="size-3 shrink-0 text-muted-foreground" />
                      <span className="font-mono text-xs">{server.name}</span>
                      <span
                        className={cn(
                          "rounded px-1 py-0.5 text-[0.625rem]",
                          server.scope === "project"
                            ? "bg-accent text-accent-foreground"
                            : "bg-muted text-muted-foreground",
                        )}
                      >
                        {server.scope === "project"
                          ? t("settings.skills.scope.project")
                          : t("settings.skills.scope.user")}
                      </span>
                      <span className="rounded bg-muted px-1 py-0.5 font-mono text-[0.625rem] text-muted-foreground">
                        {server.transport}
                      </span>
                      {/* 有未回显的密钥时只给一个标记，绝不展开值 */}
                      {server.hasSecret ? (
                        <span
                          title={t("settings.mcp.secretKeys", {
                            keys: [...server.envKeys, ...server.headerKeys].join(", "),
                          })}
                          className="rounded bg-muted px-1 py-0.5 text-[0.625rem] text-muted-foreground"
                        >
                          {t("settings.providers.hasSecretShort")}
                        </span>
                      ) : null}

                      {status ? (
                        <span
                          className={cn(
                            "rounded px-1 py-0.5 font-mono text-[0.625rem]",
                            status.state === "connected"
                              ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                              : "bg-destructive/10 text-destructive",
                          )}
                        >
                          {status.state}
                          {status.tools > 0 ? ` · ${t("settings.mcp.tools", { n: status.tools })}` : ""}
                        </span>
                      ) : null}
                    </div>

                    <p className="mt-0.5 truncate font-mono text-[0.625rem] text-muted-foreground">
                      {server.transport === "stdio"
                        ? [server.command, ...server.args].filter(Boolean).join(" ")
                        : server.url}
                    </p>

                    {server.timeout !== undefined ? (
                      <p className="mt-0.5 font-mono text-[0.625rem] text-muted-foreground/70">
                        timeout {server.timeout}s
                        {server.toolExposure ? ` · toolExposure ${server.toolExposure}` : ""}
                      </p>
                    ) : null}

                    {server.description ? (
                      <p className="mt-0.5 text-[0.6875rem] leading-relaxed text-muted-foreground">
                        {server.description}
                      </p>
                    ) : null}

                    {status?.error ? (
                      <p className="mt-1 break-all text-[0.625rem] leading-relaxed text-destructive">
                        {status.error}
                      </p>
                    ) : null}
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    <Toggle
                      checked={server.enabled}
                      onChange={(next) => void update(server.name, { enabled: next })}
                    />
                    <Button size="sm" variant="ghost" onClick={() => setDraft(draftFromEntry(server))}>
                      {t("settings.mcp.edit")}
                    </Button>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      title={t("settings.mcp.remove")}
                      aria-label={t("settings.mcp.remove")}
                      onClick={() => void remove(server.name)}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                </div>

                {/* OAuth 相关：只在 HTTP server 上出现 */}
                {server.transport === "http" ? (
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 pl-5">
                    {loggingIn === server.name ? (
                      <>
                        <span className="flex items-center gap-1.5 text-[0.6875rem] text-muted-foreground">
                          <Loader2 className="size-3 animate-spin" />
                          {t("settings.mcp.loggingIn")}
                        </span>
                        <Button size="sm" variant="ghost" onClick={() => void cancelLogin()}>
                          {t("settings.mcp.cancelLogin")}
                        </Button>
                      </>
                    ) : (
                      <>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={loggingIn !== null}
                          onClick={() => void login(server.name)}
                        >
                          {t("settings.mcp.login")}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={async () => {
                            const result = await window.mcpApi.logout(server.name);
                            setLoginOutput(result.output);
                          }}
                        >
                          {t("settings.mcp.logout")}
                        </Button>
                      </>
                    )}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      {/* 操作区：新增 + 探测 */}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button size="sm" variant="secondary" onClick={() => setDraft(emptyDraft())}>
          <Plus className="size-3.5" />
          {t("settings.mcp.add")}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => void runProbe()} disabled={probing}>
          {probing ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
          {probing ? t("settings.mcp.probing") : t("settings.mcp.probe")}
        </Button>
        {needsRestart ? (
          <span className="text-[0.625rem] text-amber-600 dark:text-amber-500">
            {t("settings.mcp.needsRestart")}
          </span>
        ) : null}
      </div>

      <p className="mt-1.5 text-[0.625rem] leading-relaxed text-muted-foreground">
        {t("settings.mcp.probeHint")}
      </p>

      {probe?.error ? (
        <p className="mt-2 break-all text-[0.6875rem] leading-relaxed text-destructive">
          {probe.error}
        </p>
      ) : null}

      {loginOutput ? (
        <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded border border-border bg-muted/40 px-2 py-1.5 font-mono text-[0.625rem] leading-relaxed">
          {loginOutput}
        </pre>
      ) : null}

      {/* 新增 / 编辑表单 */}
      {draft ? (
        <div className="mt-3 space-y-2 rounded-lg border border-border p-3">
          <div className="text-[0.6875rem] font-medium">
            {draft.existing ? t("settings.mcp.editTitle", { name: draft.name }) : t("settings.mcp.addTitle")}
          </div>

          <SettingRow label={t("settings.mcp.name")} description={t("settings.mcp.nameDesc")}>
            <Input
              value={draft.name}
              disabled={draft.existing}
              onChange={(event) => setDraft({ ...draft, name: event.target.value })}
              placeholder="filesystem"
              spellCheck={false}
              className="w-56 font-mono text-xs"
            />
          </SettingRow>

          <SettingRow label={t("settings.mcp.transport")}>
            <select
              value={draft.transport}
              onChange={(event) =>
                setDraft({ ...draft, transport: event.target.value as "stdio" | "http" })
              }
              className="h-8 rounded-md border border-border bg-transparent px-2 text-xs"
            >
              <option value="stdio">{t("settings.mcp.transportStdio")}</option>
              <option value="http">{t("settings.mcp.transportHttp")}</option>
            </select>
          </SettingRow>

          {draft.transport === "stdio" ? (
            <>
              <SettingRow label={t("settings.mcp.command")} description={t("settings.mcp.commandDesc")}>
                <Input
                  value={draft.command}
                  onChange={(event) => setDraft({ ...draft, command: event.target.value })}
                  placeholder="npx"
                  spellCheck={false}
                  className="w-64 font-mono text-xs"
                />
              </SettingRow>
              <SettingRow label={t("settings.mcp.args")} description={t("settings.mcp.argsDesc")}>
                <Input
                  value={draft.args}
                  onChange={(event) => setDraft({ ...draft, args: event.target.value })}
                  placeholder="-y @modelcontextprotocol/server-filesystem ."
                  spellCheck={false}
                  className="w-80 font-mono text-xs"
                />
              </SettingRow>
              <SettingRow
                label={t("settings.mcp.env")}
                description={draft.existing ? t("settings.mcp.secretKeep") : t("settings.mcp.envDesc")}
              >
                <textarea
                  value={draft.env}
                  onChange={(event) => setDraft({ ...draft, env: event.target.value })}
                  rows={3}
                  spellCheck={false}
                  placeholder={"API_KEY=${MY_KEY}"}
                  className="w-72 resize-y rounded-md border border-border bg-transparent px-2 py-1 font-mono text-[0.6875rem] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                />
              </SettingRow>
            </>
          ) : (
            <>
              <SettingRow label={t("settings.mcp.url")}>
                <Input
                  value={draft.url}
                  onChange={(event) => setDraft({ ...draft, url: event.target.value })}
                  placeholder="https://example.com/mcp"
                  spellCheck={false}
                  className="w-80 font-mono text-xs"
                />
              </SettingRow>
              <SettingRow
                label={t("settings.mcp.headers")}
                description={draft.existing ? t("settings.mcp.secretKeep") : t("settings.mcp.headersDesc")}
              >
                <textarea
                  value={draft.headers}
                  onChange={(event) => setDraft({ ...draft, headers: event.target.value })}
                  rows={3}
                  spellCheck={false}
                  placeholder={"Authorization=Bearer ${DOCS_TOKEN}"}
                  className="w-72 resize-y rounded-md border border-border bg-transparent px-2 py-1 font-mono text-[0.6875rem] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                />
              </SettingRow>
            </>
          )}

          <SettingRow label={t("settings.mcp.description")} description={t("settings.mcp.descriptionDesc")}>
            <Input
              value={draft.description}
              onChange={(event) => setDraft({ ...draft, description: event.target.value })}
              className="w-72 text-xs"
            />
          </SettingRow>

          <SettingRow label={t("settings.mcp.exposure")}>
            <select
              value={draft.exposure}
              onChange={(event) => setDraft({ ...draft, exposure: event.target.value })}
              className="h-8 rounded-md border border-border bg-transparent px-2 font-mono text-xs"
            >
              {EXPOSURE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {t(option.key)}
                </option>
              ))}
            </select>
          </SettingRow>

          <SettingRow label={t("settings.mcp.toolExposure")} description={t("settings.mcp.toolExposureDesc")}>
            <select
              value={draft.toolExposure}
              onChange={(event) => setDraft({ ...draft, toolExposure: event.target.value })}
              className="h-8 rounded-md border border-border bg-transparent px-2 font-mono text-xs"
            >
              {EXPOSURE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {t(option.key)}
                </option>
              ))}
            </select>
          </SettingRow>

          <SettingRow label={t("settings.mcp.timeout")} description={t("settings.mcp.timeoutDesc")}>
            <Input
              value={draft.timeout}
              onChange={(event) => setDraft({ ...draft, timeout: event.target.value })}
              placeholder="60"
              inputMode="numeric"
              className="w-24 font-mono text-xs"
            />
          </SettingRow>

          {/* 新增时可选择写到用户级还是项目级；编辑时固定为原 scope */}
          <SettingRow
            label={t("settings.mcp.scope")}
            description={t("settings.mcp.scopeDesc")}
          >
            <select
              value={draft.scope}
              disabled={draft.existing}
              onChange={(event) =>
                setDraft({ ...draft, scope: event.target.value as "user" | "project" })
              }
              className="h-8 rounded-md border border-border bg-transparent px-2 text-xs disabled:opacity-50"
            >
              <option value="user">{t("settings.skills.scope.user")}</option>
              <option value="project">{t("settings.skills.scope.project")}</option>
            </select>
          </SettingRow>

          <div className="flex items-center justify-between border-b border-border pb-2">
            <span className="text-[0.6875rem]">{t("settings.mcp.enabled")}</span>
            <Toggle
              checked={draft.enabled}
              onChange={(next) => setDraft({ ...draft, enabled: next })}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Button size="sm" onClick={() => void save()} disabled={saving || draft.name.trim() === ""}>
              {saving ? <Loader2 className="size-3.5 animate-spin" /> : null}
              {t("common.save")}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setDraft(null)}>
              {t("common.cancel")}
            </Button>
          </div>
        </div>
      ) : null}

      <div className="mt-3 space-y-0.5">
        <p className="break-all font-mono text-[0.625rem] text-muted-foreground">{view.userPath}</p>
        {view.projectPath ? (
          <p className="break-all font-mono text-[0.625rem] text-muted-foreground">
            {view.projectPath}
          </p>
        ) : null}
      </div>

      {error ? (
        <p className="mt-2 break-all text-[0.6875rem] leading-relaxed text-destructive">{error}</p>
      ) : null}
    </div>
  );
}
