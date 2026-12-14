"use client"

import { Component, type ReactNode } from "react"

import { Button } from "@/components/ui/button"

type Props = { children: ReactNode; onReload?: () => void }
type State = { error: Error | null }

/**
 * docs/639: the last resort for a render error no panel boundary caught. The fallback does not depend on the
 * providers it wraps; the reload action is injectable for tests and defaults to a real reload.
 */
export class RootErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): Pick<State, "error"> {
    return { error }
  }

  private reload = () => {
    if (this.props.onReload) this.props.onReload()
    else window.location.reload()
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <main role="alert" data-root-error="" className="flex h-dvh flex-col items-center justify-center gap-4 p-8 text-center">
        <p className="text-sm font-medium">界面出现异常</p>
        <p className="text-sm text-muted-foreground">
          重新载入会丢弃尚未保存的草稿。若反复出现，请关闭后重新打开应用。
        </p>
        <Button variant="outline" onClick={this.reload}>重新载入</Button>
      </main>
    )
  }
}
