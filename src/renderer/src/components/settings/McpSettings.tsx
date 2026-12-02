/**
 * MCP 设置（AGENTS.md §20.2）。
 *
 * **只读**：列出用户级 / 项目级 `mcp.json` 里的 server（密钥值永不回显），
 * 并提供两个**允许的**显式动作 —— 连接探测（`pi mcp list`）与 OAuth 登录/登出
 * （`pi mcp login|logout`）。增删改已按 §0 红线移除：`mcp.json` 由用户在 Pi 侧维护。
 *
 * 与其它设置页的区别：**探测与登录会真的产生副作用**，因此：
 * - 打开页面只读 `mcp.json`，绝不自动连接；
 * - 探测是显式按钮，期间禁用并显示进度；
 * - 登录会打开浏览器，提供「取消」，同一时刻只允许一个。
 */

import { AlertTriangle, Loader2, Plug, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { SettingsGroup } from "@renderer/components/settings/SettingRow";
import { Button } from "@renderer/components/ui/button";
import { useSettings } from "@renderer/hooks/useSettings";
import { cn } from "@renderer/lib/utils";
import type { PiMcpProbeResult, PiMcpView } from "@shared/types";

/**
 * MCP 设置页。
 */
export function McpSettings(): JSX.Element {
  const { t } = useSettings();
  /** 加载去重：连点重试 / 多次挂载不并发请求。 */
  const loadingRef = useRef(false);

  const [view, setView] = useState<PiMcpView | null>(null);
  const [error, setError] = useState<string | null>(null);

  /** 探测状态：结果 + 进行中标记。 */
  const [probe, setProbe] = useState<PiMcpProbeResult | null>(null);
  const [probing, setProbing] = useState(false);
  /**
   * 正在进行的 OAuth 动作。
   *
   * 登录与登出必须分开：登出不打开浏览器，显示「等待浏览器登录…」会误导；
   * 登出也没有可取消的 signal，不能给「取消」按钮。
   */
  const [oauth, setOauth] = useState<{ kind: "login" | "logout"; name: string } | null>(null);
  const [loginOutput, setLoginOutput] = useState<string | null>(null);

  /**
   * 载入 server 列表（只读，不连接）。
   */
  const load = useCallback(async () => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    // 清掉上一次的错误：否则重试成功后会同时显示内容与旧错误。
    setError(null);
    try {
      setView(await window.mcpApi.get());
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      loadingRef.current = false;
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // 首次加载失败时给出原因与重试，而不是永久停在「正在读取…」。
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
    setOauth({ kind: "login", name });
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
      setOauth(null);
    }
  };

  /**
   * 登出（`pi mcp logout`）。
   *
   * 与登录一样：显式动作、可能失败、成功后重连一次（凭据已失效，旧状态不可信）。
   *
   * @param name server 名。
   */
  const logout = async (name: string): Promise<void> => {
    setOauth({ kind: "logout", name });
    setLoginOutput(null);
    setError(null);
    try {
      const result = await window.mcpApi.logout(name);
      setLoginOutput(result.output);
      if (result.ok) setProbe(await window.mcpApi.probe());
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setOauth(null);
    }
  };

  /**
   * 取消登录（只对登录有效；登出没有可取消的 signal）。
   */
  const cancelLogin = async (): Promise<void> => {
    // 只发取消信号：忙态由 `login()` 的 finally 收尾。
    // 这里若提前 `setOauth(null)`，用户立刻再点「登录」会撞上主进程的 busy 闸门。
    await window.mcpApi.cancelLogin();
  };

  /** 把探测结果按名字索引，渲染时查表。 */
  const probeByName = new Map((probe?.servers ?? []).map((entry) => [entry.name, entry]));

  return (
    <div>
      {view.corrupt ? (
        <div className="mb-4 flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-2xs text-destructive">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
          <span className="min-w-0 break-all">
            {t("settings.mcp.corrupt", { path: view.corrupt.path, error: view.corrupt.error })}
          </span>
        </div>
      ) : null}

      <SettingsGroup
        title={t("settings.mcp.group")}
        description={t("settings.mcp.groupDesc")}
      />

      {/* server 列表 */}
      {view.servers.length === 0 ? (
        <p className="border-b border-border py-3 text-2xs text-muted-foreground">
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
                          "rounded px-1 py-0.5 text-2xs",
                          server.scope === "project"
                            ? "bg-accent text-accent-foreground"
                            : "bg-muted text-muted-foreground",
                        )}
                      >
                        {server.scope === "project"
                          ? t("settings.skills.scope.project")
                          : t("settings.skills.scope.user")}
                      </span>
                      <span className="rounded bg-muted px-1 py-0.5 font-mono text-2xs text-muted-foreground">
                        {server.transport}
                      </span>
                      {/* 有未回显的密钥时只给一个标记，绝不展开值 */}
                      {server.hasSecret ? (
                        <span
                          title={t("settings.mcp.secretKeys", {
                            keys: [...server.envKeys, ...server.headerKeys].join(", "),
                          })}
                          className="rounded bg-muted px-1 py-0.5 text-2xs text-muted-foreground"
                        >
                          {t("settings.mcp.secretSet")}
                        </span>
                      ) : null}

                      {status ? (
                        <span
                          className={cn(
                            "rounded px-1 py-0.5 font-mono text-2xs",
                            status.state === "connected"
                              ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                              : "bg-destructive/10 text-destructive",
                          )}
                        >
                          {status.state === "connected"
                            ? t("settings.mcp.stateConnected")
                            : status.state === "error"
                              ? t("settings.mcp.stateError")
                              : status.state}
                          {status.tools > 0 ? ` · ${t("settings.mcp.tools", { n: status.tools })}` : ""}
                        </span>
                      ) : null}
                    </div>

                    <p className="mt-0.5 truncate font-mono text-2xs text-muted-foreground">
                      {server.transport === "stdio"
                        ? [server.command, ...server.args].filter(Boolean).join(" ")
                        : server.url}
                    </p>

                    {Object.keys(server.envShown).length > 0 ||
                    Object.keys(server.headerShown).length > 0 ? (
                      <p className="mt-0.5 break-all font-mono text-2xs text-muted-foreground/70">
                        {Object.entries(server.envShown).map(([key, value]) => (
                          <span key={`env-${key}`} className="mr-2">
                            {key}={value}
                          </span>
                        ))}
                        {Object.entries(server.headerShown).map(([key, value]) => (
                          <span key={`hdr-${key}`} className="mr-2">
                            {key}: {value}
                          </span>
                        ))}
                      </p>
                    ) : null}

                    {server.timeout !== undefined ||
                    server.exposure !== "" ||
                    server.toolExposure !== "" ? (
                      <p className="mt-0.5 font-mono text-2xs text-muted-foreground/70">
                        {[
                          server.timeout !== undefined ? `timeout ${server.timeout}s` : "",
                          server.exposure ? `exposure ${server.exposure}` : "",
                          server.toolExposure ? `toolExposure ${server.toolExposure}` : "",
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    ) : null}

                    {server.description ? (
                      <p className="mt-0.5 text-2xs leading-relaxed text-muted-foreground">
                        {server.description}
                      </p>
                    ) : null}

                    {status?.error ? (
                      <p className="mt-1 break-all text-2xs leading-relaxed text-destructive">
                        {status.error}
                      </p>
                    ) : null}
                  </div>

                  {/* 启用状态只读展示（Pi 侧配置，应用不改，§0） */}
                  <div className="flex shrink-0 items-center gap-1">
                    <span className="rounded bg-muted px-1 py-0.5 text-2xs text-muted-foreground">
                      {server.enabled ? t("settings.mcp.enabledOn") : t("settings.mcp.enabledOff")}
                    </span>
                  </div>
                </div>

                {/* OAuth 相关：只在 HTTP server 上出现 */}
                {server.transport === "http" ? (
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 pl-5">
                    {oauth?.name === server.name ? (
                      <>
                        <span className="flex items-center gap-1.5 text-2xs text-muted-foreground">
                          <Loader2 className="size-3 animate-spin" />
                          {oauth.kind === "login"
                            ? t("settings.mcp.loggingIn")
                            : t("settings.mcp.loggingOut")}
                        </span>
                        {/* 只有登录能真正取消（登出没有 signal） */}
                        {oauth.kind === "login" ? (
                          <Button size="sm" variant="ghost" onClick={() => void cancelLogin()}>
                            {t("settings.mcp.cancelLogin")}
                          </Button>
                        ) : null}
                      </>
                    ) : (
                      <>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={oauth !== null}
                          onClick={() => void login(server.name)}
                        >
                          {t("settings.mcp.login")}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={oauth !== null}
                          onClick={() => void logout(server.name)}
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

      {/* 操作区：只剩「探测」（登录/登出在 HTTP server 行内） */}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button size="sm" variant="ghost" onClick={() => void runProbe()} disabled={probing}>
          {probing ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
          {probing ? t("settings.mcp.probing") : t("settings.mcp.probe")}
        </Button>
      </div>

      <p className="mt-1.5 text-2xs leading-relaxed text-muted-foreground">
        {t("settings.mcp.probeHint")}
      </p>

      {probe?.error ? (
        <p className="mt-2 break-all text-2xs leading-relaxed text-destructive">
          {probe.error}
        </p>
      ) : null}

      {loginOutput ? (
        <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded border border-border bg-muted/40 px-2 py-1.5 font-mono text-2xs leading-relaxed">
          {loginOutput}
        </pre>
      ) : null}

      <div className="mt-3 space-y-0.5">
        <p className="break-all font-mono text-2xs text-muted-foreground">{view.userPath}</p>
        {view.projectPath ? (
          <p className="break-all font-mono text-2xs text-muted-foreground">
            {view.projectPath}
          </p>
        ) : null}
      </div>

      {error ? (
        <p className="mt-2 break-all text-2xs leading-relaxed text-destructive">{error}</p>
      ) : null}
    </div>
  );
}
