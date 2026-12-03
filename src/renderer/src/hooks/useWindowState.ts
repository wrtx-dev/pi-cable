/**
 * 窗口状态（平台 / 最大化 / 焦点）。
 *
 * 单独抽成 hook 的原因：至少三处需要它（品牌行给红绿灯让位、主区顶行让位、
 * Windows/Linux 自绘窗口按钮），而 `window:state` 是**推送**——
 * `did-finish-load` 那次推送早于 React 挂载，监听器还没注册就会被丢掉。
 * 只订阅不拉取的话，首帧 `platform` 是 `undefined`，所有依赖平台的布局
 * （`pt-[44px]`、`pl-[92px]`）都不生效：品牌被红绿灯盖住、折叠按钮压在红绿灯上。
 *
 * 所以这里统一「先订阅变化、再主动拉一次当前状态」。
 */

import { useEffect, useState } from "react";
import type { WindowState } from "@shared/types";

/**
 * 订阅并补齐首帧的窗口状态。
 *
 * @returns 当前窗口状态；首帧拉取完成前为 null。
 */
export function useWindowState(): WindowState | null {
  const [state, setState] = useState<WindowState | null>(null);

  useEffect(() => {
    // 先订阅：避免 getState 返回与后续事件之间漏掉一次变化。
    const unsubscribe = window.windowApi.onState(setState);
    void window.windowApi.getState().then((initial) => {
      if (initial) setState(initial);
    });
    return unsubscribe;
  }, []);

  return state;
}
