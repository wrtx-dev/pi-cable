/**
 * shadcn/ui Collapsible 组件。
 *
 * 基于 Radix Collapsible，用于工具卡片与思考过程块的折叠。
 * Radix 负责可访问性（aria-expanded、键盘交互），这里只做样式。
 */

import * as CollapsiblePrimitive from "@radix-ui/react-collapsible";
import * as React from "react";

/** 折叠容器，持有展开状态。 */
const Collapsible = CollapsiblePrimitive.Root;

/** 触发按钮，点击切换展开状态。 */
const CollapsibleTrigger = CollapsiblePrimitive.CollapsibleTrigger;

/**
 * 可折叠内容区。
 *
 * @param props Radix 属性。
 * @param ref 转发到内容元素。
 */
const CollapsibleContent = React.forwardRef<
  React.ElementRef<typeof CollapsiblePrimitive.CollapsibleContent>,
  React.ComponentPropsWithoutRef<typeof CollapsiblePrimitive.CollapsibleContent>
>(({ className, ...props }, ref) => (
  <CollapsiblePrimitive.CollapsibleContent ref={ref} className={className} {...props} />
));
CollapsibleContent.displayName = CollapsiblePrimitive.CollapsibleContent.displayName;

export { Collapsible, CollapsibleTrigger, CollapsibleContent };
