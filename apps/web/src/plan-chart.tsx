import { formatEur } from '@executive-bi/schemas';
import type { InvestigationAnswer } from '@executive-bi/schemas';
import { EvidenceButton } from './evidence.tsx';

export function PlanChart({
  chart,
  onInspect,
}: {
  chart: InvestigationAnswer['chart'];
  onInspect: (evidenceId: string) => void;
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
          <div aria-hidden="true" className="bar-list">
            {chart.data.map((row) => (
              <div key={row.dimensionValue}>
                <div className="flex justify-between gap-3">
                  <span>{row.dimensionValue}</span>
                  <span>{formatEur(row.mrrEurCents)}</span>
                </div>
                <div className="bar-track">
                  <div
                    className="bar-fill"
                    style={{
                      width: `${(row.mrrEurCents / Math.max(1, ...chart.data.map((item) => item.mrrEurCents))) * 100}%`,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
          <table className="sr-only">
            <caption className="text-left font-semibold">
              Plan MRR values (EUR)
            </caption>
            <thead>
              <tr>
                <th scope="col">Plan</th>
                <th scope="col">MRR</th>
              </tr>
            </thead>
            <tbody>
              {chart.data.map((row) => (
                <tr key={row.dimensionValue}>
                  <th scope="row">{row.dimensionValue}</th>
                  <td>{formatEur(row.mrrEurCents)}</td>
                </tr>
              ))}
              {!chart.reconciles && (
                <tr>
                  <th scope="row">Unassigned</th>
                  <td>{formatEur(chart.unassignedMrrEurCents)}</td>
                </tr>
              )}
            </tbody>
          </table>
          {!chart.data.length && <p>No named plan MRR is available.</p>}
          <EvidenceButton
            className="text-button"
            onClick={() => onInspect(chart.sourceEvidenceId)}
          >
            Inspect chart evidence
          </EvidenceButton>
        </>
      ) : (
        <p>
          MRR by plan chart unavailable. Usable breakdown evidence is missing.
        </p>
      )}
    </section>
  );
}
