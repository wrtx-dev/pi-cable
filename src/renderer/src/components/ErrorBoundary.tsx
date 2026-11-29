/**
 * 渲染错误边界。
 *
 * 桌面应用里一个未捕获的渲染异常会直接白屏，用户既看不到原因也无法恢复。
 * 这里把异常收成一个可读的错误页，并给出「重载界面」出口。
 *
 * 只用于兜底：正常路径不应触发，因此样式保持极简。
 */

import { Component, type ErrorInfo, type ReactNode } from "react";
import { translate, type Language } from "@shared/i18n";

/** 错误边界的 props。 */
interface Props {
  /** 被保护的子树。 */
  children: ReactNode;
}

/** 错误边界的 state。 */
interface State {
  /** 捕获到的错误；无错误时为 null。 */
  error: Error | null;
  /** 出错的组件栈，便于定位。 */
  componentStack: string;
}

/**
 * 渲染异常边界。
 *
 * React 只支持 class 组件做错误边界，因此这里不使用函数组件。
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, componentStack: "" };

  /**
   * 捕获子树抛出的错误并切换到错误页。
   *
   * @param error 抛出的错误。
   * @returns 新的 state。
   */
  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  /**
   * 记录组件栈，帮助定位是哪个组件出错。
   *
   * @param error 抛出的错误。
   * @param info React 提供的组件栈信息。
   */
  componentDidCatch(error: Error, info: ErrorInfo): void {
    this.setState({ componentStack: info.componentStack ?? "" });
    // 同时写控制台：开发态下配合 HMR 报错更容易定位。
    console.error("[渲染异常]", error, info.componentStack);
  }

  /**
   * 渲染子树或错误页。
   *
   * @returns 正常时返回子树，出错时返回可读的错误面板。
   */
  render(): ReactNode {
    const { error, componentStack } = this.state;
    if (!error) return this.props.children;

    // 错误边界包在 SettingsProvider 之外（必须如此），拿不到 hook，
    // 因此从 <html lang> 反推语言 —— 它由 useSettings 在应用外观时写入。
    const language: Language = document.documentElement.lang.startsWith("zh") ? "zh-CN" : "en-US";

    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 bg-background px-8 text-foreground">
        <div className="w-full max-w-2xl space-y-3">
          <div>
            <h1 className="text-sm font-semibold">
              {translate(language, "error.renderTitle")}
            </h1>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              {translate(language, "error.renderDesc")}
            </p>
          </div>

          <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-border bg-muted/40 px-3 py-2 font-mono text-[0.6875rem] leading-relaxed">
            {error.message}
            {componentStack ? `\n${componentStack}` : ""}
          </pre>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90"
            >
              {translate(language, "error.reload")}
            </button>
            <button
              type="button"
              onClick={() => this.setState({ error: null, componentStack: "" })}
              className="rounded-md border border-border px-3 py-1.5 text-xs transition-colors hover:bg-accent"
            >
              {translate(language, "error.retryRender")}
            </button>
          </div>
        </div>
      </div>
    );
  }
}
