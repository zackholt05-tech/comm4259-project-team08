/**
 * P&L: what switching to logistic is worth on validation, how sure the
 * resampling is, and how the comparison moves with the cost inputs. The gap
 * explorer picks the benchmark and block length (benchmark=, block= in the
 * URL); the sensitivity grid follows the cost case; the payoff matrix and
 * the inputs for every case close the page. All figures come from the
 * staged export; nothing here is refit.
 */
import { PageHead } from "../components/page-head.tsx";
import { Section } from "../components/ui.tsx";
import { intervalFor, SCENARIO_LABEL } from "../data/derive.ts";
import { BENCHMARK_NOUN, blockLengths, DEFAULT_BLOCK, parseBenchmark, parseBlock, type Benchmark } from "../data/pnl.ts";
import type { DeskData, PnlInterval } from "../data/types.ts";
import { formatDateRange, formatUsd, sessions } from "../lib/format.ts";
import { setParams, type Route } from "../lib/route.ts";
import { CostTable, PayoffMatrix } from "./pnl-costs.tsx";
import { GapExplorer } from "./pnl-gap.tsx";
import { SensitivityGrid } from "./pnl-sensitivity.tsx";

function headline(gap: PnlInterval | null, benchmark: Benchmark, block: number): string {
  if (!gap) return "No paired interval was exported for this selection";
  const noun = BENCHMARK_NOUN[benchmark];
  const side = gap.point >= 0 ? `Logistic leads ${noun} by ${formatUsd(gap.point)}` : `Logistic trails ${noun} by ${formatUsd(-gap.point)}`;
  const blocks = block === DEFAULT_BLOCK ? "" : ` with ${block}-session blocks`;
  return `${side} a day in modeled P&L; the ${Math.round(gap.confidence * 100)}% interval${blocks} ${gap.includesZero ? "includes" : "excludes"} zero.`;
}

export function PnlView({ data, route }: { data: DeskData; route: Route }) {
  const scenario = route.scenario;
  const blocks = blockLengths(data);
  const benchmark = parseBenchmark(route.params.get("benchmark"));
  const block = parseBlock(route.params.get("block"), blocks);
  const gap = intervalFor(data, scenario, benchmark, block);
  const { validation } = data.splits;
  const pick = (nextBenchmark: Benchmark, nextBlock: number) =>
    setParams(route, { benchmark: nextBenchmark === "vix_rule" ? undefined : nextBenchmark, block: nextBlock === DEFAULT_BLOCK ? undefined : String(nextBlock) });
  return (
    <article className="cd-view cd-pnl" data-testid="view-pnl">
      <PageHead
        kicker={<><b>Validation {validation.start.slice(0, 4)}–{validation.end.slice(0, 4)}</b> · {formatDateRange(validation.start, validation.end)} · {sessions(validation.rows)} · {SCENARIO_LABEL[scenario]} cost case</>}
        title={headline(gap, benchmark, block)}
        titleTestId="pnl-headline"
        lede="Modeled USD per trading day under the team’s cost assumptions, not observed desk P&L."
        caseFor={{ route, data }}
      />
      <GapExplorer data={data} scenario={scenario} benchmark={benchmark} block={block} blocks={blocks} onPick={pick} />
      <Section title="Cost sensitivity, logistic − VIX rule" unit="Modeled USD per day · cutoffs re-fit on training data for each pair of inputs" testId="sensitivity">
        <SensitivityGrid key={scenario} data={data} scenario={scenario} />
      </Section>
      <Section title="Payoffs and cost inputs" unit="Team assumptions · modeled USD per session" testId="costs">
        <PayoffMatrix data={data} scenario={scenario} />
        <details className="cd-disclosure" data-testid="cost-inputs">
          <summary>Inputs and training-fit cutoffs for all three cases</summary>
          <div className="cd-disclosure__body"><CostTable data={data} scenario={scenario} /></div>
        </details>
      </Section>
    </article>
  );
}
