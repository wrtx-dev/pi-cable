import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { describe, expect, it } from "vitest";
import { normalizeGfmAutolinks } from "./markdown-autolink-fix";

/**
 * 渲染一段 Markdown 为静态 HTML（挂上与 MarkdownContent 相同的插件）。
 *
 * @param source Markdown 源码。
 * @returns HTML 字符串。
 */
function render(source: string): string {
  return renderToStaticMarkup(
    React.createElement(
      Markdown,
      { remarkPlugins: [remarkGfm] },
      normalizeGfmAutolinks(source),
    ),
  );
}

describe("normalizeGfmAutolinks（M113）", () => {
  it("加粗 URL 后紧跟中文标点时正确渲染 strong + 链接 + 标点", () => {
    expect(render("部署已完成，线上地址是 **https://pi.xwrt.dev**。")).toBe(
      '<p>部署已完成，线上地址是 <strong><a href="https://pi.xwrt.dev">https://pi.xwrt.dev</a></strong>。</p>',
    );
    expect(render("**https://pi.xwrt.dev**，后续")).toBe(
      '<p><strong><a href="https://pi.xwrt.dev">https://pi.xwrt.dev</a></strong>，后续</p>',
    );
  });

  it("加粗里带前置文本 / 内联节点时也能恢复 strong 范围", () => {
    expect(render("**见 https://pi.xwrt.dev**。")).toBe(
      '<p><strong>见 <a href="https://pi.xwrt.dev">https://pi.xwrt.dev</a></strong>。</p>',
    );
    expect(render("**a *b* https://pi.xwrt.dev**。")).toBe(
      '<p><strong>a <em>b</em> <a href="https://pi.xwrt.dev">https://pi.xwrt.dev</a></strong>。</p>',
    );
  });

  it("裸 URL 后紧跟中文标点 / 中文文本时标点不进入链接", () => {
    expect(render("地址是 https://pi.xwrt.dev。")).toBe(
      '<p>地址是 <a href="https://pi.xwrt.dev">https://pi.xwrt.dev</a>。</p>',
    );
    expect(render("地址是 https://pi.xwrt.dev，然后继续")).toBe(
      '<p>地址是 <a href="https://pi.xwrt.dev">https://pi.xwrt.dev</a>，然后继续</p>',
    );
  });

  it("斜体与 www 形式同样修复；代码里的星号不被改动", () => {
    expect(render("*https://pi.xwrt.dev*。")).toBe(
      '<p><em><a href="https://pi.xwrt.dev">https://pi.xwrt.dev</a></em>。</p>',
    );
    expect(render("**www.example.com**。")).toBe(
      '<p><strong><a href="http://www.example.com">www.example.com</a></strong>。</p>',
    );
    expect(render("`**https://pi.xwrt.dev**。`")).toBe(
      "<p><code>**https://pi.xwrt.dev**。</code></p>",
    );
  });

  it("不把正文里的普通星号 / 转义星号 / URL 内星号误判成强调（独立评审）", () => {
    expect(render("公式 2 * 3，见 https://a.com。**注意**")).toBe(
      '<p>公式 2 * 3，见 <a href="https://a.com">https://a.com</a>。<strong>注意</strong></p>',
    );
    expect(render("用 \\* 表示，见 https://x.com/a*b。")).toBe(
      '<p>用 * 表示，见 <a href="https://x.com/a*b">https://x.com/a*b</a>。</p>',
    );
    expect(render("2*3 见 https://x.com/a*b。")).toBe(
      '<p>2*3 见 <a href="https://x.com/a*b">https://x.com/a*b</a>。</p>',
    );
    expect(render("2*3 见 https://x.com/a**b。")).toBe(
      '<p>2*3 见 <a href="https://x.com/a**b">https://x.com/a**b</a>。</p>',
    );
    expect(render("2*3 见 https://x.com/a*。")).toBe(
      '<p>2*3 见 <a href="https://x.com/a*">https://x.com/a*</a>。</p>',
    );
    expect(render("**https://x.com**v2。")).toBe(
      '<p><strong><a href="https://x.com">https://x.com</a></strong>\uFEFFv2。</p>',
    );
  });

  it("闭合强调符前的句读 / 不配对括号不进入链接（独立评审）", () => {
    expect(render("**见 https://x.com.**")).toBe(
      '<p><strong>见 <a href="https://x.com">https://x.com</a>.</strong></p>',
    );
    expect(render("**https://x.com/a)**")).toBe(
      '<p><strong><a href="https://x.com/a">https://x.com/a</a>)</strong></p>',
    );
  });

  it("不误改缩进代码块、普通比较文本与围栏内带 info 的行（独立评审）", () => {
    expect(render('    const u = "https://x.com";')).toBe(
      '<pre><code>const u = &quot;https://x.com&quot;;\n</code></pre>',
    );
    expect(render("a < b 见 https://x.com，然后 c > d。")).toBe(
      '<p>a &lt; b 见 <a href="https://x.com">https://x.com</a>，然后 c &gt; d。</p>',
    );
    expect(render("```\nconst x = \"https://x.com\";\n```js\nconst y = \"https://y.com\";\n```")).toBe(
      '<pre><code>const x = &quot;https://x.com&quot;;\n```js\nconst y = &quot;https://y.com&quot;;\n</code></pre>',
    );
  });

  it("正常加粗 URL / 显式链接不受影响", () => {
    expect(render("**https://pi.xwrt.dev** 中文")).toBe(
      '<p><strong><a href="https://pi.xwrt.dev">https://pi.xwrt.dev</a></strong> 中文</p>',
    );
    expect(render("[label](https://pi.xwrt.dev)。")).toBe(
      '<p><a href="https://pi.xwrt.dev">label</a>。</p>',
    );
  });
});
