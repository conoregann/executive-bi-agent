import { formatEur } from '@executive-bi/schemas';
import type { InvestigationAnswer } from '@executive-bi/schemas';
import { EvidenceButton } from './evidence.tsx';

export function Waterfall({
  waterfall,
  onInspect,
}: {
  waterfall: NonNullable<InvestigationAnswer['waterfall']>;
  onInspect: (evidenceId: string) => void;
}) {
  const rows = waterfall.data;
  const maxValue = Math.max(
    1,
    ...rows.flatMap((row) => [row.startEurCents, row.endEurCents]),
  );
  const axisMax = Math.ceil(maxValue / 4 / 10000) * 10000 * 4 || 10000;
  const left = Math.max(104, formatEur(axisMax).length * 7 + 20);
  const right = 880;
  const top = 28;
  const bottom = 310;
  const scale = (bottom - top) / axisMax;
  const step = (right - left) / rows.length;
  const y = (value: number) => bottom - value * scale;
  return (
    <section
      className="result-section waterfall-section"
      aria-labelledby="waterfall-heading"
    >
      <h2 id="waterfall-heading">Revenue movement waterfall</h2>
      <p className="chart-caption">
        Monthly MRR bridge · values in EUR · bars show the change from each
        step’s starting balance.
      </p>
      <div
        className="waterfall-chart-scroll"
        role="region"
        aria-label="Revenue movement chart"
        tabIndex={0}
      >
        <svg
          viewBox="0 0 900 390"
          role="img"
          aria-label={`MRR movement from ${formatEur(waterfall.data[0]?.startEurCents ?? 0)} to ${formatEur(waterfall.data.at(-1)?.endEurCents ?? 0)}`}
        >
          {[0, 1, 2, 3, 4].map((tick) => {
            const value = (axisMax * tick) / 4;
            const tickY = y(value);
            return (
              <g key={tick}>
                <line
                  x1={left}
                  x2={right}
                  y1={tickY}
                  y2={tickY}
                  className="chart-gridline"
                />
                <text
                  x={left - 12}
                  y={tickY + 4}
                  textAnchor="end"
                  className="chart-axis-label"
                >
                  {formatEur(value)}
                </text>
              </g>
            );
          })}
          <line
            x1={left}
            x2={left}
            y1={top}
            y2={bottom}
            className="chart-axis"
          />
          {rows.map((row, index) => {
            const x = left + step * index + (step - 78) / 2;
            const startY = y(row.startEurCents);
            const endY = y(row.endEurCents);
            const barY = Math.min(startY, endY);
            const barHeight = Math.max(2, Math.abs(endY - startY));
            const nextX = left + step * (index + 1) + (step - 78) / 2;
            const isTotal = index === 0 || index === rows.length - 1;
            const labelY =
              row.valueEurCents < 0 ? barY + barHeight + 17 : barY - 8;
            return (
              <g key={row.label}>
                <rect
                  x={x}
                  y={barY}
                  width="78"
                  height={barHeight}
                  className={
                    isTotal
                      ? 'chart-total'
                      : row.valueEurCents < 0
                        ? 'chart-negative'
                        : 'chart-positive'
                  }
                />
                <text
                  x={x + 39}
                  y={labelY}
                  textAnchor="middle"
                  className="chart-value-label"
                >
                  {formatEur(row.valueEurCents)}
                </text>
                <text
                  x={x + 39}
                  y="339"
                  textAnchor="middle"
                  className="chart-category-label"
                >
                  {row.label}
                </text>
                {index < rows.length - 1 && (
                  <line
                    x1={x + 78}
                    x2={nextX}
                    y1={endY}
                    y2={endY}
                    className="chart-connector"
                  />
                )}
              </g>
            );
          })}
        </svg>
      </div>
      <details className="supporting-details chart-details">
        <summary>Values & sources</summary>
        <div
          className="table-scroll"
          tabIndex={0}
          role="region"
          aria-label="Revenue movement values"
        >
          <table>
            <caption>Deterministic revenue movement in EUR</caption>
            <thead>
              <tr>
                <th scope="col">Movement</th>
                <th scope="col">Value</th>
              </tr>
            </thead>
            <tbody>
              {waterfall.data.map((row) => (
                <tr key={row.label}>
                  <th scope="row">{row.label}</th>
                  <td>{formatEur(row.valueEurCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <EvidenceButton onClick={() => onInspect(waterfall.sourceEvidenceId)}>
          Inspect waterfall evidence
        </EvidenceButton>
      </details>
    </section>
  );
}
