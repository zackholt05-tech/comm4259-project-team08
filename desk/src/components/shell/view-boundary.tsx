/**
 * ViewBoundary: if an area fails to load (a code chunk that cannot be
 * fetched, for example after a redeploy) or throws while rendering, the
 * workspace shows an alert with a reload button instead of going blank. It
 * clears when the area changes. React reports the error to the console.
 */
import { Component, type ReactNode } from "react";

import { Note } from "../ui.tsx";

type Props = { area: string; children: ReactNode };
type State = { error: Error | null; area: string };

export class ViewBoundary extends Component<Props, State> {
  state: State = { error: null, area: this.props.area };

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    return props.area === state.area ? null : { error: null, area: props.area };
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="cd-view" data-testid="view-error">
        <h1 className="cd-error-title">This area could not be shown</h1>
        <Note lead={error.message} error role="alert" detail="Reload the page to try again; the other areas are unaffected." />
        <button type="button" className="cd-btn cd-btn--sm" onClick={() => window.location.reload()}>Reload</button>
      </div>
    );
  }
}
