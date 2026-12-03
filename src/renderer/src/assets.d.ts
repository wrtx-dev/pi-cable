/**
 * 静态资源模块声明。
 *
 * 渲染层需要引用仓库根目录下的 `resources/icon.svg`（AGENTS.md §17.4：
 * 矢量源只有一份，不允许在组件里手绘复制）。Vite 会把 `?url` 导入转换成
 * 可用的资源地址（dev 走 /@fs，构建时拷贝到 assets），这里补上类型。
 */

declare module "*.svg?url" {
  /** 资源在运行时可访问的 URL。 */
  const url: string;
  export default url;
}
