"use client"

import { Component, Fragment, type ReactNode } from "react"

import { Button } from "@/components/ui/button"
import { useTabsStore } from "@/stores/tabs"

type Props = { tabId: string; children: ReactNode }
type State = { error: Error | null; attempt: number }

/**
 * docs/639: a render error inside one content panel must not take the whole workbench down.
 *
 * The fallback never shows the thrown message (it can carry work content); React already logs it. A healthy panel
 * renders its children unchanged — the keyed fragment adds no DOM, it only forces a fresh mount on retry.
 */
export class PanelErrorBoundary extends Component<Props, State> {
  state: State = { error: null, attempt: 0 }

  static getDerivedStateFromError(error: Error): Pick<State, "error"> {
    return { error }
  }

  private retry = () => this.setState(state => ({ error: null, attempt: state.attempt + 1 }))

  private close = () => useTabsStore.getState().closeTab(this.props.tabId)

  render() {
    if (!this.state.error) return <Fragment key={this.state.attempt}>{this.props.children}</Fragment>
    return (
      <div role="alert" data-panel-error="" className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
        <p className="text-sm font-medium">这个面板显示时出现异常</p>
        <p className="text-sm text-muted-foreground">
          其余界面不受影响。重试会重新载入该面板，该面板内未提交的草稿可能丢失。若反复出现，请关闭该标签页。
        </p>
        <div className="flex items-center gap-2">
          <Button size="sm" onClick={this.retry}>重试</Button>
          <Button size="sm" variant="outline" onClick={this.close}>关闭标签页</Button>
        </div>
      </div>
    )
  }
}
