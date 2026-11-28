/**
 * PostCSS 配置。
 *
 * 以 CommonJS 导出，与 tailwind.config.js 保持一致，
 * 避免 Node 因缺少 `"type": "module"` 而重解析配置。
 */
module.exports = {
  plugins: {
    tailwindcss: {},
    autoprefixer: {},
  },
};
