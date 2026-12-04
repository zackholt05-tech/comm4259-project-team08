/**
 * Status line: what this is (a historical snapshot), how fresh it is
 * (market-data cutoff and export time as separate facts), and the standing
 * notices (the VIX rule governs; logistic is a shadow signal; no trades).
 */
import type { DeskData } from "../../data/types.ts";
import { formatDate, formatUtc } from "../../lib/format.ts";

export function StatusLine({ data }: { data: DeskData | null }) {
  return (
    <footer className="cd-statusline">
      <p>
        <b>Historical snapshot</b>
        {data ? (
          <>
            {" · "}Market data through {formatDate(data.snapshot.dataEnd)}
            {" · "}Results exported {formatUtc(data.source.exportGeneratedAt)}
          </>
        ) : null}
      </p>
      <p className="cd-statusline__notes">
        <span>VIX rule governs quotes. Logistic is a shadow signal; no trades are simulated or placed.</span>
        {data ? <span>Performance figures: validation {data.splits.validation.start.slice(0, 4)}–{data.splits.validation.end.slice(0, 4)} only.</span> : null}
      </p>
    </footer>
  );
}
