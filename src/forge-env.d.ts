/**
 * Electron Forge 的 Vite 插件注入的编译期常量。
 *
 * 插件在构建时把这两个标识符替换成字面量：
 * - 开发态：`MAIN_WINDOW_VITE_DEV_SERVER_URL` 是 dev server 地址；生产态是 `undefined`；
 * - `MAIN_WINDOW_VITE_NAME` 是该 renderer 的名字（本仓库为 `main_window`），
 *   用于拼出 `.vite/renderer/<name>/index.html`。
 *
 * 这两个常量只在主进程包里存在，渲染进程不要引用。
 */

declare const MAIN_WINDOW_VITE_DEV_SERVER_URL: string | undefined;
declare const MAIN_WINDOW_VITE_NAME: string;
