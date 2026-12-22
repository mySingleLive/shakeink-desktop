"use client"

import * as React from "react"
import { Menu as MenuPrimitive } from "@base-ui/react/menu"

import { cn } from "@/lib/utils"
import { ChevronRightIcon, CheckIcon } from "lucide-react"
import { ContentDrawerPopupParentContext, useContentDrawerInteraction, useContentDrawerPopup } from "@/lib/desktop/content-drawer-context"
import { renderMenuItemChildren } from "./menu-item-content"

function DropdownMenu({ ...props }: MenuPrimitive.Root.Props) {
  const drawer = useContentDrawerInteraction()
  return drawer ? <DrawerDropdownMenu {...props} /> : <MenuPrimitive.Root data-slot="dropdown-menu" {...props} />
}
function DrawerDropdownMenu(props: MenuPrimitive.Root.Props) {
  const popup = useContentDrawerPopup(props)
  return <ContentDrawerPopupParentContext.Provider value={popup.wasPaused}><MenuPrimitive.Root data-slot="dropdown-menu" {...props} open={popup.open} onOpenChange={popup.onOpenChange} disabled={props.disabled || popup.paused} /></ContentDrawerPopupParentContext.Provider>
}

function DropdownMenuPortal({ ...props }: MenuPrimitive.Portal.Props) {
  return <MenuPrimitive.Portal data-slot="dropdown-menu-portal" {...props} />
}

function DropdownMenuTrigger({ ...props }: MenuPrimitive.Trigger.Props) {
  return <MenuPrimitive.Trigger data-slot="dropdown-menu-trigger" {...props} />
}

function DropdownMenuContent({
  anchor,
  align = "start",
  alignOffset = 0,
  side = "bottom",
  sideOffset = 4,
  className,
  submenu = false,
  ...props
}: MenuPrimitive.Popup.Props &
  Pick<MenuPrimitive.Positioner.Props, "anchor" | "align" | "alignOffset" | "side" | "sideOffset"> & { submenu?: boolean }) {
  const drawer = useContentDrawerInteraction(), paused = drawer?.paused ?? false
  return (
    <MenuPrimitive.Portal>
      <MenuPrimitive.Positioner
        anchor={anchor}
        className="isolate outline-none"
        style={{ zIndex: submenu ? "var(--z-submenu)" : "var(--z-menu)" }}
        align={align}
        alignOffset={alignOffset}
        side={side}
        sideOffset={sideOffset}
        data-content-drawer-owned={drawer ? "true" : undefined}
        data-content-drawer-paused={paused || undefined}
        inert={paused}
        aria-hidden={paused || undefined}
      >
        <MenuPrimitive.Popup
          data-slot="dropdown-menu-content"
          data-submenu={submenu ? "true" : undefined}
          className={cn("ui-menu w-(--anchor-width)", className)}
          {...props}
          finalFocus={paused ? false : props.finalFocus}
        />
      </MenuPrimitive.Positioner>
    </MenuPrimitive.Portal>
  )
}

function DropdownMenuGroup({ ...props }: MenuPrimitive.Group.Props) {
  return <MenuPrimitive.Group data-slot="dropdown-menu-group" {...props} />
}

function DropdownMenuLabel({
  className,
  inset,
  ...props
}: MenuPrimitive.GroupLabel.Props & {
  inset?: boolean
}) {
  return (
    <MenuPrimitive.GroupLabel
      data-slot="dropdown-menu-label"
      data-inset={inset}
      className={cn("ui-menu-label", className)}
      {...props}
    />
  )
}

function DropdownMenuItem({
  className,
  inset,
  variant = "default",
  selected,
  two,
  children,
  ...props
}: MenuPrimitive.Item.Props & {
  inset?: boolean
  variant?: "default" | "destructive"
  /** 选中态：文字与图标取 --primary，右侧显示 ✓ */
  selected?: boolean
  /** 两行项：主标题 + .ui-menu-desc 说明 */
  two?: boolean
}) {
  return (
    <MenuPrimitive.Item
      data-slot="dropdown-menu-item"
      data-inset={inset}
      data-variant={variant}
      data-selected={selected ? "true" : undefined}
      data-two={two ? "true" : undefined}
      className={cn("ui-menu-item", className)}
      {...props}
    >
      {renderMenuItemChildren(children)}
      {selected ? <span className="ui-menu-indicator" aria-hidden="true"><CheckIcon /></span> : null}
    </MenuPrimitive.Item>
  )
}

function DropdownMenuSub({ ...props }: MenuPrimitive.SubmenuRoot.Props) {
  const drawer = useContentDrawerInteraction()
  return drawer ? <DrawerDropdownMenuSub {...props} /> : <MenuPrimitive.SubmenuRoot data-slot="dropdown-menu-sub" {...props} />
}
function DrawerDropdownMenuSub(props: MenuPrimitive.SubmenuRoot.Props) {
  const popup = useContentDrawerPopup(props)
  return <ContentDrawerPopupParentContext.Provider value={popup.wasPaused}><MenuPrimitive.SubmenuRoot data-slot="dropdown-menu-sub" {...props} open={popup.open} onOpenChange={popup.onOpenChange} disabled={props.disabled || popup.paused} /></ContentDrawerPopupParentContext.Provider>
}

function DropdownMenuSubTrigger({
  className,
  inset,
  children,
  showChevron = true,
  ...props
}: MenuPrimitive.SubmenuTrigger.Props & {
  inset?: boolean
  /** 右侧子菜单箭头；行本身可点击选中（如模型选择器）时传 false */
  showChevron?: boolean
}) {
  return (
    <MenuPrimitive.SubmenuTrigger
      data-slot="dropdown-menu-sub-trigger"
      data-inset={inset}
      className={cn("ui-menu-item", className)}
      {...props}
    >
      {renderMenuItemChildren(children)}
      {showChevron && <ChevronRightIcon className="ui-menu-sub-arrow" />}
    </MenuPrimitive.SubmenuTrigger>
  )
}

function DropdownMenuSubContent({
  align = "start",
  alignOffset = -4,
  side = "right",
  sideOffset = 4,
  className,
  ...props
}: React.ComponentProps<typeof DropdownMenuContent>) {
  return (
    <DropdownMenuContent
      data-slot="dropdown-menu-sub-content"
      className={cn("ui-menu", className)}
      align={align}
      alignOffset={alignOffset}
      side={side}
      sideOffset={sideOffset}
      submenu
      {...props}
    />
  )
}

function DropdownMenuCheckboxItem({
  className,
  children,
  checked,
  inset,
  ...props
}: MenuPrimitive.CheckboxItem.Props & {
  inset?: boolean
}) {
  return (
    <MenuPrimitive.CheckboxItem
      data-slot="dropdown-menu-checkbox-item"
      data-inset={inset}
      className={cn("ui-menu-item", className)}
      checked={checked}
      {...props}
    >
      {renderMenuItemChildren(children)}
      <span
        className="ui-menu-indicator"
        data-slot="dropdown-menu-checkbox-item-indicator"
        aria-hidden="true"
      >
        <MenuPrimitive.CheckboxItemIndicator>
          <CheckIcon />
        </MenuPrimitive.CheckboxItemIndicator>
      </span>
    </MenuPrimitive.CheckboxItem>
  )
}

function DropdownMenuRadioGroup({ ...props }: MenuPrimitive.RadioGroup.Props) {
  return <MenuPrimitive.RadioGroup data-slot="dropdown-menu-radio-group" {...props} />
}

function DropdownMenuRadioItem({
  className,
  children,
  inset,
  ...props
}: MenuPrimitive.RadioItem.Props & {
  inset?: boolean
}) {
  return (
    <MenuPrimitive.RadioItem
      data-slot="dropdown-menu-radio-item"
      data-inset={inset}
      className={cn("ui-menu-item", className)}
      {...props}
    >
      {renderMenuItemChildren(children)}
      <span
        className="ui-menu-indicator"
        data-slot="dropdown-menu-radio-item-indicator"
        aria-hidden="true"
      >
        <MenuPrimitive.RadioItemIndicator>
          <CheckIcon />
        </MenuPrimitive.RadioItemIndicator>
      </span>
    </MenuPrimitive.RadioItem>
  )
}

function DropdownMenuSeparator({
  className,
  ...props
}: MenuPrimitive.Separator.Props) {
  return (
    <MenuPrimitive.Separator
      data-slot="dropdown-menu-separator"
      className={cn("ui-menu-separator", className)}
      {...props}
    />
  )
}

function DropdownMenuShortcut({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="dropdown-menu-shortcut"
      className={cn("ui-menu-shortcut", className)}
      {...props}
    />
  )
}

export {
  DropdownMenu,
  DropdownMenuPortal,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
  DropdownMenuCheckboxItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
}
