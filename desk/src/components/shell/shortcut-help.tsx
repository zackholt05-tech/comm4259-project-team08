/**
 * The keyboard shortcut sheet: a modal dialog opened by ? or from Display.
 * Escape, the Close button or a click outside the sheet closes it, and focus
 * returns to where it was.
 */
import { useEffect, useRef } from "react";

const KEYS: [string[], string][] = [
  [["1", "2", "3", "4", "5"], "Open Desk, Replay, Models, P&L or Methods"],
  [["[", "]"], "Previous or next session: the signal sessions on Desk, the sessions shown on Replay"],
  [["←", "→"], "On a focused chart: step one session"],
  [["Home", "End"], "On a focused chart: first or last session"],
  [["Page Up", "Page Down"], "On a focused chart: about 20 sessions back or forward"],
  [["↑", "↓"], "In a table with selectable rows: move between rows; Enter selects"],
  [["Esc"], "Close a menu, a note or this sheet"],
  [["?"], "Open this sheet"],
];

export function ShortcutHelp({ open, onClose }: { open: boolean; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const box = dialog.current;
    if (!box) return;
    if (open && !box.open) box.showModal();
    if (!open && box.open) box.close();
  }, [open]);
  return (
    <dialog
      ref={dialog} className="cd-help" aria-labelledby="cd-help-title" data-testid="shortcut-help"
      onClose={onClose} onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}
    >
      <div className="cd-help__body">
        <h2 id="cd-help-title">Keyboard shortcuts</h2>
        <table className="cd-table cd-table--compact">
          <thead><tr><th scope="col">Keys</th><th scope="col">Action</th></tr></thead>
          <tbody>
            {KEYS.map(([keys, action]) => (
              <tr key={action}>
                <th scope="row">{keys.map((k, i) => <span key={k}>{i ? " " : null}<kbd className="cd-kbd">{k}</kbd></span>)}</th>
                <td>{action}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="cd-meta">Shortcuts are off while typing in a field, moving a slider or with a menu open.</p>
        <form method="dialog"><button type="submit" className="cd-btn cd-btn--sm">Close</button></form>
      </div>
    </dialog>
  );
}
