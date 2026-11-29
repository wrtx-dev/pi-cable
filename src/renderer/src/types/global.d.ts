/**
 * 渲染进程的全局类型声明。
 *
 * preload 通过 `contextBridge` 在 `window` 上挂了四个命名空间；
 * 这里集中声明它们的类型，避免每个组件各自 `declare global`。
 *
 * 注意：这些声明只描述**类型**，运行时能力全部由 preload 提供。
 */

import type {
  ConfigApi,
  McpApi,
  PiApi,
  PiSettingsApi,
  SkillsApi,
  WindowApi,
  WorkspaceApi,
} from "@shared/types";

/** 快捷操作桥：不接收任何参数，路径由主进程解析。 */
export interface SystemApi {
  /**
   * 在当前 workspace 打开系统终端。
   * @returns 成功返回 null；失败返回可读原因。
   */
  openTerminal(): Promise<string | null>;
  /**
   * 在当前 workspace 打开文件管理器。
   * @returns 成功返回 null；失败返回可读原因。
   */
  openFolder(): Promise<string | null>;
}

declare global {
  interface Window {
    /** Pi 后端能力（会话、消息、模型、统计、System Prompt）。 */
    piApi: PiApi;
    /** 应用配置读写。 */
    configApi: ConfigApi;
    /** 无边框窗口控制。 */
    windowApi: WindowApi;
    /** 快捷操作（终端 / 文件管理器）。 */
    systemApi: SystemApi;
    /** 工作区选择与校验（§7.10）。 */
    workspaceApi: WorkspaceApi;
    /** Pi 自身设置与 Provider（§19）。 */
    piSettingsApi: PiSettingsApi;
    /** 技能（§20.1）。 */
    skillsApi: SkillsApi;
    /** MCP 服务器（§20.2）。 */
    mcpApi: McpApi;
  }
}

export {};
