/**
 * App: loads and checks the staged snapshot once, then renders the shell
 * (masthead, status line, bottom bar, ground) around the current area.
 * Loading and error states are explicit; nothing renders partial numbers
 * from a snapshot that failed its checks.
 *
 * The launch page (#/) replaces the shell: always Night with the moving
 * ground, whatever Display says, and the snapshot loads behind it so the Desk
 * is ready on Continue. One ground serves both, so Continue never starts a
 * second WebGL context; DocumentTheme renders before it so the ground reads
 * the new ink in the same commit.
 */
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";

import { DitherGround } from "./components/shell/dither-ground.tsx";
import { DocumentTheme } from "./components/shell/document-theme.tsx";
import { BottomBar, Masthead } from "./components/shell/masthead.tsx";
import { ShortcutHelp } from "./components/shell/shortcut-help.tsx";
import { StatusLine } from "./components/shell/status-line.tsx";
import { ViewBoundary } from "./components/shell/view-boundary.tsx";
import { Note } from "./components/ui.tsx";
import { ExportError } from "./data/csv.ts";
import { loadDeskData, type LoadState } from "./data/load.ts";
import { useDisplay } from "./lib/display.ts";
import { useRoute, VIEW_LABEL, type Route } from "./lib/route.ts";
import { useShortcuts } from "./lib/shortcuts.ts";
import { DeskView } from "./views/desk.tsx";
import { LaunchView } from "./views/launch.tsx";
import { MethodsView } from "./views/methods.tsx";
import { ReplayView } from "./views/replay.tsx";

// The two heaviest areas load on first visit.
const ModelsView = lazy(() => import("./views/models.tsx").then((m) => ({ default: m.ModelsView })));
const PnlView = lazy(() => import("./views/pnl.tsx").then((m) => ({ default: m.PnlView })));

function Workspace({ state, route }: { state: LoadState; route: Route }) {
  if (state.status === "loading") return <p className="cd-meta" role="status" data-testid="loading">Loading the snapshot…</p>;
  if (state.status === "error") {
    return (
      <div className="cd-view" data-testid="load-error">
        <h1 className="cd-error-title">The snapshot is unavailable</h1>
        <Note lead={state.message} error role="alert" detail={state.detail} />
        <p className="cd-meta">Nothing is shown from a snapshot that is missing or fails its checks.</p>
      </div>
    );
  }
  const { data } = state;
  return (
    <>
      {route.known ? null : <Note lead="No such area." role="status">Showing the Desk.</Note>}
      <ViewBoundary area={route.view}>
        <Suspense fallback={<p className="cd-meta" role="status" data-testid="view-loading">Loading {VIEW_LABEL[route.view]}…</p>}>
          {route.view === "replay" ? <ReplayView data={data} route={route} />
            : route.view === "models" ? <ModelsView data={data} route={route} />
            : route.view === "pnl" ? <PnlView data={data} route={route} />
            : route.view === "methods" ? <MethodsView data={data} />
            : <DeskView data={data} route={route} />}
        </Suspense>
      </ViewBoundary>
    </>
  );
}

export function App() {
  const route = useRoute();
  const launch = route.view === "launch";
  const display = useDisplay({ forced: launch ? "dark" : null });
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const main = useRef<HTMLElement>(null);
  const firstView = useRef(true);
  const [help, setHelp] = useState(false);
  const openHelp = useCallback(() => setHelp(true), []);
  useShortcuts({ route, enabled: !launch, onHelp: openHelp });

  useEffect(() => {
    let live = true;
    loadDeskData().then(
      (data) => { if (live) setState({ status: "ready", data }); },
      (error: unknown) => {
        if (!live) return;
        const detail = error instanceof ExportError ? "The staged file failed a schema check; rerun npm run stage." : "The browser could not read the staged file.";
        setState({ status: "error", message: error instanceof Error ? error.message : String(error), detail });
      },
    );
    return () => { live = false; };
  }, []);

  useEffect(() => {
    document.title = launch ? "KARG Alpha" : `${VIEW_LABEL[route.view]} · KARG Alpha`;
    if (firstView.current) { firstView.current = false; return; }
    window.scrollTo({ top: 0 });
    main.current?.focus({ preventScroll: true });
  }, [route.view, launch]);

  const data = state.status === "ready" ? state.data : null;
  return (
    <div className="cd-shell">
      <DocumentTheme theme={display.theme} preference={display.preference} density={display.density} launch={launch} />
      <DitherGround ground={launch ? "moving" : display.ground} reduced={display.reduced} theme={display.theme} launch={launch} />
      {launch ? <LaunchView route={route} /> : (
        <>
          <a className="cd-skip-link" href="#main" onClick={(event) => { event.preventDefault(); main.current?.focus(); }}>Skip to content</a>
          <Masthead
            route={route} data={data} theme={display.theme} preference={display.preference} setPreference={display.setPreference}
            ground={display.ground} setGround={display.setGround} density={display.density} setDensity={display.setDensity} reduced={display.reduced}
            onHelp={openHelp}
          />
          <main id="main" ref={main} className="cd-main" tabIndex={-1}>
            <div className="cd-main__inner">
              <Workspace state={state} route={route} />
            </div>
          </main>
          <StatusLine data={data} />
          <BottomBar route={route} />
          <ShortcutHelp open={help} onClose={() => setHelp(false)} />
        </>
      )}
    </div>
  );
}
