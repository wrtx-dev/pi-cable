/**
 * Tailwind 配置。
 *
 * 以 CommonJS 导出：项目未声明 `"type": "module"`，
 * 主进程产物是 CJS，配置文件保持 CJS 可避免 Node 反复重解析。
 */
module.exports = {
  // dark class 由主题提供者在 <html> 上切换，
  // 因此「跟随系统」与「手动覆盖」两条路径共用同一个选择器。
  darkMode: ["class"],
  content: ["./src/renderer/index.html", "./src/renderer/src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // shadcn/ui 设计令牌。每个令牌都解析到 styles/globals.css 中定义的
        // CSS 变量，深浅色两套调色板正是在那里声明。
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        // 三层明度中的画布层（侧栏 / 品牌行）与画布上的下沉面板（状态卡）。
        // 详见 AGENTS.md §7.2：canvas 恒暗于 background。
        canvas: {
          DEFAULT: "hsl(var(--canvas))",
          sunken: "hsl(var(--canvas-sunken))",
        },
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
        // 代码块 / diff / 工具输出统一的内嵌底色（`--code-bg`）。
        // 早先组件里写 `bg-code-bg` 但没在这里注册，Tailwind 静默丢弃，
        // 代码区底色全部丢失（评审发现）。
        code: {
          bg: "hsl(var(--code-bg))",
        },
        // diff 专用颜色：独立于 shadcn 令牌，因为差异视图需要在
        // 深浅两种主题下都保证可读性（绿=新增、红=删除）。
        diff: {
          add: "hsl(var(--diff-add))",
          "add-foreground": "hsl(var(--diff-add-foreground))",
          del: "hsl(var(--diff-del))",
          "del-foreground": "hsl(var(--diff-del-foreground))",
        },
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
      },
      fontFamily: {
        sans: ["var(--font-sans)"],
        mono: ["var(--font-mono)"],
      },
      /**
       * 字号刻度（AGENTS.md §7.2）。
       *
       * 比 Tailwind 默认整体上调一档：桌面端 10–11px 的中文在 Retina 上偏细，
       * 且原来 10/11/12/14px 四档挤在一起、层级看不出来。现在固定 11 / 12.5 / 14 / 15.5，
       * 再把字重（450 / 500 / 600）叠上去，才有「标题—正文—元信息」的区分。
       */
      fontSize: {
        "2xs": ["0.6875rem", { lineHeight: "1.05rem", letterSpacing: "0.01em" }],
        xs: ["0.78125rem", { lineHeight: "1.15rem" }],
        sm: ["0.875rem", { lineHeight: "1.35rem" }],
        base: ["0.96875rem", { lineHeight: "1.55rem" }],
      },
      keyframes: {
        // 新消息入场：轻微上移 + 淡入，避免生硬跳变。
        "fade-in": {
          from: { opacity: "0", transform: "translateY(4px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
        // 流式指示点的呼吸动画。
        "pulse-dot": {
          "0%, 100%": { opacity: "0.3" },
          "50%": { opacity: "1" },
        },
      },
      animation: {
        "fade-in": "fade-in 160ms ease-out",
        "pulse-dot": "pulse-dot 1.2s ease-in-out infinite",
      },
    },
  },
  plugins: [require("tailwindcss-animate")],
};
