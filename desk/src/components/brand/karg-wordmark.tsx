/**
 * The KARG wordmark. Path data and viewBox are copied verbatim from the
 * team's tight-cropped wordmark SVG, which this component replaces, so this
 * file is now the mark's only source. The fill is currentColor so the mark
 * takes the theme's ink. Each letter is
 * its own path with an index (--i) so the launch page can ink them in turn.
 * Decorative: whoever places it supplies the accessible name beside it.
 */
import type { CSSProperties } from "react";

const LETTERS = [
  { letter: "K", d: "M 621 465 H 716 V 562 L 866 465 H 994 L 839 570.5 L 1017 699 H 890 L 763 610 L 621 701 Z" },
  { letter: "A", d: "M 973 652 L 1093.5 465 H 1204.5 L 1324 650 L 1392 699 H 1259 L 1222 642.5 H 1079 L 1040 700 Z M 1117 581 H 1183 L 1150 528 Z" },
  { letter: "R", d: "M 1328.5 465 H 1604 C 1632 465 1653 485 1653 509 V 588 C 1653 611 1636 627 1608 632 L 1700 699 H 1579 L 1422 594 V 700 L 1328.5 639 Z M 1422 526.5 H 1560.5 V 575 H 1422 Z" },
  { letter: "G", d: "M 1723 465 H 1977 L 2000 525.5 H 1762 V 635.5 H 1914 V 604 H 1841 L 1818 546 H 2001 V 646 C 2001 677 1980 699 1949 699 H 1734 C 1700 699 1674 675 1674 642 V 512 C 1674 485 1695 465 1723 465 Z" },
] as const;

export function KargWordmark({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="621 465 1380 236" aria-hidden="true" focusable="false">
      <g fill="currentColor" fillRule="evenodd">
        {LETTERS.map(({ letter, d }, i) => <path key={letter} data-letter={letter} style={{ "--i": i } as CSSProperties} d={d} />)}
      </g>
    </svg>
  );
}
