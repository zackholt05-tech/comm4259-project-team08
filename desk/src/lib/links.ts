/**
 * Links to the project's own documents. The repository is private, so the
 * links open only for people with access. VITE_DOCS_REF picks the branch or
 * tag the links point at (default main).
 */
const REPOSITORY = "https://github.com/zackholt05-tech/comm4259-project-team08";
const REF: string = import.meta.env.VITE_DOCS_REF || "main";

export function docLink(path: string, anchor?: string): string {
  return `${REPOSITORY}/blob/${encodeURIComponent(REF)}/${path}${anchor ? `#${anchor}` : ""}`;
}

export const DOCS = {
  notebook: { label: "Analysis notebook", path: "notebooks/Project_Analysis.ipynb" },
  holdout: { label: "Project memo: holdout check (README, section 4.4)", path: "README.md", anchor: "44-check-the-selected-policy-on-the-holdout" },
  assumptions: { label: "P&L inputs and deviations", path: "docs/assumptions_and_deviations.md" },
  reproduce: { label: "How to reproduce the exports", path: "docs/reproduce.md" },
} as const;
