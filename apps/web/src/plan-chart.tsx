import { formatEur, type InvestigationAnswer } from '@executive-bi/schemas';
import { Figure } from './figure.tsx';
import type { Investigation } from './use-investigation.ts';

export function PlanChart({
  chart,
  investigation,
  investigationId,
}: {
  chart: InvestigationAnswer['chart'];
  investigation: Investigation;
  investigationId: string;
}) {
  return (
    <section
      className="result-section plan-section"
      aria-labelledby="chart-heading"
    >
      <h2 id="chart-heading">MRR by plan</h2>
      {chart ? (
        <>
          {!chart.reconciles && (
            <p className="data-note">
              Incomplete breakdown · unassigned MRR shown below.
            </p>
          )}
          <ul className="bar-list">
            {chart.data.map((row) => (
              <li key={row.dimensionValue}>
                <div className="flex justify-between gap-3">
                  <span>{row.dimensionValue}</span>
                  <Figure
                    investigation={investigation}
                    target={{
                      investigationId,
                      evidenceId: chart.sourceEvidenceId,
                      title: `MRR on the ${row.dimensionValue} plan`,
                      value: formatEur(row.mrrEurCents),
                      focus: {
                        field: 'dimensionValue',
                        value: row.dimensionValue,
                      },
                    }}
                  />
                </div>
                <div className="bar-track" aria-hidden="true">
                  <div
                    className="bar-fill"
                    style={{
                      width: `${(row.mrrEurCents / Math.max(1, ...chart.data.map((item) => item.mrrEurCents))) * 100}%`,
                    }}
                  />
                </div>
              </li>
            ))}
            {!chart.reconciles && (
              <li className="flex justify-between gap-3">
                <span>Unassigned</span>
                <span>{formatEur(chart.unassignedMrrEurCents)}</span>
              </li>
            )}
          </ul>
          {!chart.data.length && <p>No named plan MRR is available.</p>}
        </>
      ) : (
        <p>
          MRR by plan chart unavailable. Usable breakdown evidence is missing.
        </p>
      )}
    </section>
  );
}
