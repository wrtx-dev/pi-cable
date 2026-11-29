/**
 * 主进程侧的文案翻译（AGENTS.md §18）。
 *
 * 为什么主进程也要翻译：路径校验失败、找不到 `pi`、终端启动失败等错误
 * 是主进程产生的，但都显示在界面上。如果这里仍写死中文，
 * 界面切到英文后就会「界面英文 + 报错中文」。
 *
 * 实现方式：模块级保存当前语言，由 `ConfigStore` 加载/更新配置时刷新。
 * 这样各服务模块不必层层传参，也不会产生对 ConfigStore 的循环依赖。
 */

import { translate, type Language, type MessageKey, type MessageParams } from "../shared/i18n";

/** 当前生效语言；默认英文（未初始化时的安全值，避免出现中文硬编码）。 */
let currentLanguage: Language = "en-US";

/**
 * 更新当前语言。
 *
 * @param language 已解析的语言标识。
 */
export function setMainLanguage(language: Language): void {
  currentLanguage = language;
}

/**
 * 读取当前语言（供需要自行拼接文案的场景使用）。
 *
 * @returns 当前语言。
 */
export function getMainLanguage(): Language {
  return currentLanguage;
}

/**
 * 翻译一条主进程文案。
 *
 * @param key 文案键。
 * @param params 插值参数。
 * @returns 已翻译文本。
 */
export function tm(key: MessageKey, params?: MessageParams): string {
  return translate(currentLanguage, key, params);
}
