'use client';

import { MIN_APPS_TO_CALIBRATE } from '@/lib/normalize';
import { useState, useEffect, Fragment } from 'react';
import { useRouter } from 'next/navigation';
import Card from '@/components/ui/Card';
import { applicantLabel } from '@/lib/applicantLabel';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';

interface ApplicationData {
  id: number; rowIndex: number; fields: Record<string, string>;
  finalScore: number | null; rank: number | null;
  assignments: Array<{ graderName: string; total: number | null; status: string; team?: string }>;
  average: number | null;
  teams?: string[];
  results?: Record<string, { finalScore: number | null; rank: number | null }>;
}

interface NormalizationFactor {
  graderId: number; graderName: string; rawMean: number; rawSd?: number; adjustment: number; apps?: number; calibrated?: boolean;
}

interface DashboardData {
  status: string; applications: ApplicationData[];
  csvHeaders: string[]; scoreFields: string[];
  normalizationFactors: NormalizationFactor[] | null;
  topN: number | null;
  teams?: Array<{ name: string }>;
  topNByTeam?: Record<string, number>;
  normalizationByTeam?: Record<string, NormalizationFactor[]>;
}

// One team's results, in the shape the page shows (the round's own results
// when it has no teams)
function forTeam(d: DashboardData, team: string | null): DashboardData {
  if (team === null) return d;
  return {
    ...d,
    applications: d.applications
      .filter((a) => a.teams?.includes(team))
      .map((a) => ({
        ...a,
        rank: a.results?.[team]?.rank ?? null,
        finalScore: a.results?.[team]?.finalScore ?? null,
        assignments: a.assignments.filter((x) => x.team === team),
      })),
    normalizationFactors: d.normalizationByTeam?.[team] ?? null,
    topN: d.topNByTeam?.[team] ?? null,
  };
}

export default function FinalizePage() {
  const [raw, setData] = useState<DashboardData | null>(null);
  const [teamTab, setTeamTab] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const router = useRouter();

  useEffect(() => {
    fetch('/api/admin/dashboard')
      .then((r) => r.json())
      .then((d) => {
        if (d.status !== 'finalized') router.push('/admin/dashboard');
        else setData(d);
      });
  }, [router]);

  if (!raw) return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center">
      <div className="text-gray-400 animate-pulse">Loading...</div>
    </div>
  );

  const teamNames = (raw.teams ?? []).map((t) => t.name);
  const team = teamNames.length > 0 ? (teamTab && teamNames.includes(teamTab) ? teamTab : teamNames[0]) : null;
  const data = forTeam(raw, team);
  const ranked = [...data.applications]
    .filter((a) => a.rank !== null)
    .sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999));

  const unranked = data.applications.filter((a) => a.rank === null);

  // Detect ties: applications sharing the same rank
  const rankCounts: Record<number, number> = {};
  for (const app of ranked) {
    if (app.rank !== null) rankCounts[app.rank] = (rankCounts[app.rank] ?? 0) + 1;
  }

  const contextFields = data.csvHeaders.filter((h) => !data.scoreFields.includes(h));
  // The top N chosen at finalize; applicants tied at the cutoff are all in
  const topN = data.topN;
  const isSelected = (app: ApplicationData) => topN !== null && app.rank !== null && app.rank <= topN;
  const selectedCount = ranked.filter(isSelected).length;

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="max-w-4xl mx-auto py-10 px-4 space-y-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-3xl font-light tracking-tight text-uma-rust">Final Results{team ? `: ${team}` : ''}</h1>
            <p className="text-gray-500 text-sm mt-1">
              {ranked.length} applications ranked{topN !== null && ` · ${selectedCount} selected (top ${topN})`}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => router.push('/admin/dashboard')}>← Dashboard</Button>
            <a href="/api/admin/export" download>
              <Button variant="secondary">Export CSV</Button>
            </a>
          </div>
        </div>

        {teamNames.length > 0 && (
          <div role="tablist" aria-label="Team" className="flex flex-wrap gap-2">
            {teamNames.map((t) => (
              <button key={t} role="tab" aria-selected={t === team} onClick={() => { setTeamTab(t); setExpandedId(null); }}
                className={`rounded-full px-4 py-1.5 text-sm border cursor-pointer ${t === team ? 'bg-uma-rust text-white border-uma-rust' : 'border-gray-300 text-gray-600 hover:text-gray-900'}`}>
                {t}
              </button>
            ))}
          </div>
        )}

        {/* Grader calibration */}
        {data.normalizationFactors && data.normalizationFactors.length > 0 && (
          <Card className="p-5">
            <p className="text-sm font-semibold text-gray-700 mb-3">Grader Calibration Applied</p>
            <p className="text-xs text-gray-500 mb-3">
              Scores were normalized so that harder and easier graders are weighted equally.
              Each score was compared to that grader&apos;s own average and spread (standard deviation), then put
              back on the group&apos;s 1&ndash;5 scale. Harsh vs. easy graders and narrow vs. wide graders count the same.
              {` Graders who finished fewer than ${MIN_APPS_TO_CALIBRATE} applications on a team keep their raw scores (when others finished more), since a handful of applications can't show how they grade.`}
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {data.normalizationFactors.map((f) => (
                <div key={f.graderId} className="bg-gray-50 rounded-lg p-3 text-xs">
                  <p className="font-medium text-gray-800 truncate">{f.graderName}</p>
                  <p className="text-gray-500 mt-0.5">Avg score: {f.rawMean.toFixed(2)}{f.rawSd !== undefined ? ` · spread ${f.rawSd.toFixed(2)}` : ''}</p>
                  {f.calibrated === false ? (
                    <p className="font-semibold mt-0.5 text-gray-500">Not adjusted ({f.apps === 1 ? 'only 1 application' : `only ${f.apps} applications`})</p>
                  ) : (
                  <p className={`font-semibold mt-0.5 ${f.adjustment > 0.05 ? 'text-blue-600' : f.adjustment < -0.05 ? 'text-orange-600' : 'text-gray-500'}`}>
                    {f.adjustment > 0.05 ? `+${f.adjustment.toFixed(2)} (harder grader)` :
                     f.adjustment < -0.05 ? `${f.adjustment.toFixed(2)} (easier grader)` :
                     'No adjustment'}
                  </p>
                  )}
                </div>
              ))}
            </div>
          </Card>
        )}

        {/* Tie warning */}
        {Object.values(rankCounts).some((c) => c > 1) && (
          <div className="bg-yellow-50 border border-yellow-200 rounded-xl p-4 flex gap-3">
            <span className="text-2xl">⚠️</span>
            <div>
              <p className="font-medium text-yellow-800">Ties detected</p>
              <p className="text-sm text-yellow-700">Highlighted rows share the same score. Manual review may be needed to break ties.</p>
            </div>
          </div>
        )}

        <Card className="overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-gray-50 border-b border-gray-200">
                <th className="text-left p-3 sm:p-4 font-medium text-gray-600 w-16">Rank</th>
                <th className="text-left p-3 sm:p-4 font-medium text-gray-600">Applicant</th>
                <th className="hidden sm:table-cell text-left p-4 font-medium text-gray-600">Graders</th>
                <th className="text-right p-3 sm:p-4 font-medium text-gray-600 w-20 sm:w-24">Avg Score</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {ranked.map((app, i) => {
                const isTied = app.rank !== null && (rankCounts[app.rank] ?? 0) > 1;
                const lastSelected = isSelected(app) && (i === ranked.length - 1 || !isSelected(ranked[i + 1]));
                return (
                  <Fragment key={app.id}>
                    <tr
                      className={`${isSelected(app) ? 'bg-indigo-50/40 ' : ''}${isTied ? 'bg-yellow-50 cursor-pointer hover:bg-yellow-100' : 'hover:bg-gray-50'} transition-colors`}
                      onClick={isTied ? () => setExpandedId(expandedId === app.id ? null : app.id) : undefined}
                    >
                      <td className="p-3 sm:p-4">
                        <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5 sm:gap-2">
                          <span className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold
                            ${app.rank === 1 ? 'bg-yellow-400 text-white' :
                              app.rank === 2 ? 'bg-gray-300 text-white' :
                              app.rank === 3 ? 'bg-amber-600 text-white' : 'bg-gray-100 text-gray-600'}`}>
                            {app.rank}
                          </span>
                          {isTied && <Badge label="TIE" color="orange" />}
                          {isSelected(app) && <Badge label="Selected" color="green" />}
                        </div>
                      </td>
                      <td className="p-3 sm:p-4">
                        <p className="font-medium text-gray-800 break-words">
                          {applicantLabel(data.csvHeaders, app.fields, app.rowIndex)}
                        </p>
                        {contextFields.filter((f) => app.fields[f] && !applicantLabel(data.csvHeaders, app.fields, app.rowIndex).includes(app.fields[f])).slice(0, 2).map((f) => (
                          <p key={f} className="text-xs text-gray-500">{app.fields[f]}</p>
                        ))}
                        {/* Phones: graders under the name (the Graders column is hidden) */}
                        <div className="flex gap-1.5 flex-wrap mt-1.5 sm:hidden">
                          {app.assignments.map((a, i) => (
                            <Badge
                              key={i}
                              label={`${a.graderName}: ${a.total ?? '–'}`}
                              color={a.status === 'completed' ? 'green' : 'yellow'}
                            />
                          ))}
                        </div>
                      </td>
                      <td className="hidden sm:table-cell p-4">
                        <div className="flex gap-2 flex-wrap">
                          {app.assignments.map((a, i) => (
                            <Badge
                              key={i}
                              label={`${a.graderName}: ${a.total ?? '–'}`}
                              color={a.status === 'completed' ? 'green' : 'yellow'}
                            />
                          ))}
                        </div>
                      </td>
                      <td className="p-3 sm:p-4 text-right">
                        <span className="text-lg font-bold text-indigo-700">
                          {app.finalScore !== null ? app.finalScore.toFixed(2) : '–'}
                        </span>
                      </td>
                    </tr>
                    {isTied && expandedId === app.id && (
                      <tr>
                        <td colSpan={4} className="px-4 pb-4 bg-yellow-50">
                          <div className="bg-white border border-yellow-200 rounded-lg p-4 space-y-2">
                            {data.csvHeaders.map((h) => app.fields[h] ? (
                              <div key={h} className="grid grid-cols-3 gap-2 text-sm">
                                <span className="text-gray-500 font-medium truncate">{h}</span>
                                <span className="col-span-2 text-gray-800 whitespace-pre-wrap break-words">{app.fields[h]}</span>
                              </div>
                            ) : null)}
                          </div>
                        </td>
                      </tr>
                    )}
                    {lastSelected && (
                      <tr>
                        <td colSpan={4} className="px-4 py-2 text-xs text-uma-rust border-t-2 border-uma-rust">
                          Cutoff: the {selectedCount} above are your top {topN}{selectedCount > (topN ?? 0) ? ', with a tie at the cutoff' : ''}.
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </Card>

        {unranked.length > 0 && (
          <p className="text-sm text-gray-400 text-center">{unranked.length} applications had no scores recorded.</p>
        )}
      </div>
    </div>
  );
}
