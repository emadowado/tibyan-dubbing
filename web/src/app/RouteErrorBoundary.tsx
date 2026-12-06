import { Component, type ReactNode } from 'react'

/** A screen that throws shows the error state; the shell (navigation) stays usable (prompt §5.2). Reset by remounting with a new key. */
export class RouteErrorBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}
