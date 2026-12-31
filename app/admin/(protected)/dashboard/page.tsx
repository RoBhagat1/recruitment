'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import Card from '@/components/ui/Card';
import { applicantLabel } from '@/lib/applicantLabel';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import ProgressBar from '@/components/ui/ProgressBar';
import StatusBanner from '@/components/StatusBanner';
import { CoffeeChatList } from '@/components/CoffeeChats';
import type { CoffeeChat } from '@/lib/db';
import { behindStatus } from '@/lib/removeGrader';

/** "today", "yesterday", "3 days ago" for a Unix-seconds time */
function ago(sec: number | null | undefined): string {
  if (sec == null) return 'not started';
  // Calendar days in the viewer's time zone (11pm yesterday is "yesterday")
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((day(new Date()) - day(new Date(sec * 1000))) / 86400000);
  return days <= 0 ? 'last graded today' : days === 1 ? 'last graded yesterday' : `last graded ${days} days ago`;
}

interface GraderProgress { id: number; name: string; email: string; total: number; completed: number; removed?: boolean; lastGraded?: number | null }
interface AssignmentData { assignmentId: number; graderId: number; graderName: string; team: string; status: string; scores: Record<string, number>; total: number | null; comment: string | null }
interface ApplicationData {
  id: number; rowIndex: number; fields: Record<string, string>;
  adminNote: string | null; finalScore: number | null; rank: number | null;
  assignments: AssignmentData[];
  average: number | null;
  /** Teams this applicant applied to, and their live average for each */
  teams: string[];
  teamAverages: Record<string, number | null>;
  coffeeChats: CoffeeChat[];
  conflicts: string[];
}
interface TeamInfo { name: string; column: string | null; scoreFields: string[] }
interface DashboardData {
  status: string; progress: { total: number; completed: number };
  graders: GraderProgress[]; applications: ApplicationData[];
  scoreFields: string[]; csvHeaders: string[];
  /** [] when the round has no teams */
  teams: TeamInfo[];
  graderInstructions: string | null;
  hiddenFields: string[];
  unmatchedCoffeeChats: CoffeeChat[];
}

export default function AdminDashboardPage() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState('');
  const [copiedEmails, setCopiedEmails] = useState<'' | 'copied' | 'failed'>('');
  const [sortBy, setSortBy] = useState<'rowIndex' | 'average'>('rowIndex');
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [topN, setTopN] = useState('');
  const [teamTopN, setTeamTopN] = useState<Record<string, string>>({});
  const [teamTab, setTeamTab] = useState<string>('');
  const [finalizing, setFinalizing] = useState(false);
  const [finalizeError, setFinalizeError] = useState('');
  const [resetting, setResetting] = useState(false);
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [savingNote, setSavingNote] = useState<number | null>(null);
  const [instructions, setInstructions] = useState('');
  const [savingInstructions, setSavingInstructions] = useState(false);
  const router = useRouter();

  // A failed background refresh shows a banner; it only replaces the page if
  // nothing has loaded yet (otherwise a Wi-Fi blip wiped the dashboard)
  const [refreshError, setRefreshError] = useState('');
  const loaded = useRef(false);
  const fail = useCallback((message: string) => {
    if (loaded.current) setRefreshError(message);
    else setError(message);
  }, []);

  const fetchData = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/dashboard');
      if (res.status === 401) { router.push('/admin/login'); return; }
      const json = await res.json();
      if (!res.ok) { fail(json.error ?? 'Failed to load data'); return; }
      loaded.current = true;
      setRefreshError('');
      setData(json);
      setInstructions((prev) => prev || (json.graderInstructions ?? ''));
      // Seed local note state from server (only for apps not currently being edited)
      setNotes((prev) => {
        const next = { ...prev };
        for (const app of json.applications ?? []) {
          if (!(app.id in next)) next[app.id] = app.adminNote ?? '';
        }
        return next;
      });
    } catch {
      fail('Couldn\'t refresh the dashboard. Check your connection; it retries every 30 seconds.');
    }
  }, [router, fail]);

  useEffect(() => {
    fetchData();
    const interval = setInterval(fetchData, 30000);
    return () => clearInterval(interval);
  }, [fetchData]);

  const toggleExpand = (id: number) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  // Notes and instructions save when the box loses focus; say so if that fails,
  // so nobody walks away thinking their text was saved
  const [saveError, setSaveError] = useState<{ key: string; message: string } | null>(null);
  const save = async (key: string, url: string, method: string, body: unknown) => {
    try {
      const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (res.status === 401) {
        setSaveError({ key, message: 'Not saved: you were signed out. Copy your text, sign in again, and paste it back.' });
      } else if (!res.ok) {
        setSaveError({ key, message: 'Not saved. Click into the box and out again to retry.' });
      } else {
        setSaveError((prev) => (prev?.key === key ? null : prev));
      }
    } catch {
      setSaveError({ key, message: 'Not saved: no connection. Click into the box and out again to retry.' });
    }
  };

  const handleSaveNote = async (appId: number) => {
    setSavingNote(appId);
    await save(`note-${appId}`, `/api/admin/applications/${appId}/note`, 'POST', { note: notes[appId] ?? '' });
    setSavingNote(null);
  };

  const [linkError, setLinkError] = useState('');
  const handleLinkChat = async (chatId: number, applicationId: number | null) => {
    setLinkError('');
    try {
      const res = await fetch(`/api/admin/coffee-chats/${chatId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ applicationId }),
      });
      if (!res.ok) setLinkError((await res.json().catch(() => null))?.error ?? 'Could not link that coffee chat.');
    } catch {
      setLinkError('Could not link that coffee chat: no connection.');
    }
    await fetchData();
  };

  // Show or hide a column from graders; takes effect on their next page load
  const [savingHidden, setSavingHidden] = useState(false);
  const toggleHidden = async (column: string) => {
    if (!data) return;
    const next = data.hiddenFields.includes(column)
      ? data.hiddenFields.filter((h) => h !== column)
      : [...data.hiddenFields, column];
    setSavingHidden(true);
    setData({ ...data, hiddenFields: next });
    await save('hidden', '/api/admin/config', 'PATCH', { hiddenFields: next });
    await fetchData();
    setSavingHidden(false);
  };

  const handleSaveInstructions = async () => {
    setSavingInstructions(true);
    await save('instructions', '/api/admin/config', 'PATCH', { graderInstructions: instructions });
    setSavingInstructions(false);
  };

  const handleFinalize = async (force = false) => {
    let n: number | Record<string, number>;
    if (data && data.teams.length > 0) {
      const byTeam: Record<string, number> = {};
      for (const t of data.teams) {
        const v = parseInt(teamTopN[t.name] ?? '', 10);
        if (!v || v < 1) { setFinalizeError(`Enter how many to select for ${t.name}.`); return; }
        byTeam[t.name] = v;
      }
      n = byTeam;
    } else {
      n = parseInt(topN, 10);
      if (!n || n < 1) { setFinalizeError('Enter a valid number'); return; }
    }
    setFinalizing(true);
    setFinalizeError('');
    let res: Response, json: { error?: string; incompleteCount?: number; shortCount?: number };
    try {
      res = await fetch('/api/admin/finalize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topN: n, force }),
      });
      json = await res.json();
    } catch {
      setFinalizeError('Could not finalize: no connection. Nothing was changed; try again.');
      setFinalizing(false);
      return;
    }
    if (!res.ok) {
      if ((json.incompleteCount || json.shortCount) && !force) {
        if (confirm(`${(json.error ?? '').replace(/ Pass force:true to finalize anyway\.$/, '')} Finalize anyway?`)) {
          setFinalizing(false);
          handleFinalize(true);
          return;
        }
      } else {
        setFinalizeError(json.error ?? 'Could not finalize.');
      }
    } else {
      await fetchData();
      router.push('/admin/dashboard/finalize');
    }
    setFinalizing(false);
  };

  const handleReset = async () => {
    const inProgress = data?.status === 'active';
    const warning = inProgress
      ? `This round is still going: ${data?.progress.completed ?? 0} of ${data?.progress.total ?? 0} assignments are scored.\n\n` +
        'New Round deletes every application, score, coffee chat and grader. It cannot be undone. ' +
        'Export the CSV first if you need anything.\n\nDelete this round and start over?'
      : 'Reset all data and start a new round? This cannot be undone.';
    if (!confirm(warning)) return;
    setResetting(true);
    try {
      const res = await fetch('/api/admin/reset', { method: 'POST' });
      if (res.ok) { router.push('/setup'); return; }
      alert('Reset failed. Nothing was deleted; try again.');
    } catch {
      alert('Reset failed: no connection. Try again.');
    }
    setResetting(false);
  };

  if (error) return (
    <div className="min-h-screen bg-gray-50 p-8">
      <StatusBanner message={error} type="error" />
    </div>
  );

  if (!data) return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center">
      <div className="text-gray-400 animate-pulse">Loading...</div>
    </div>
  );

  // With teams, a tab shows one team: its applicants, graders and averages
  const hasTeams = data.teams.length > 0;
  const team = hasTeams && data.teams.some((t) => t.name === teamTab) ? teamTab : '';
  const scoreOf = (a: ApplicationData) =>
    team ? a.teamAverages[team] ?? null
      : hasTeams ? Math.max(-1, ...Object.values(a.teamAverages).map((v) => v ?? -1))
      : a.average;
  const fieldsFor = (a: AssignmentData) => data.teams.find((t) => t.name === a.team)?.scoreFields ?? data.scoreFields;
  const sorted = data.applications
    .filter((a) => !team || a.teams.includes(team))
    .map((a) => (team ? { ...a, assignments: a.assignments.filter((x) => x.team === team) } : a))
    .sort((a, b) =>
      sortBy === 'average'
        ? (scoreOf(b) ?? -1) - (scoreOf(a) ?? -1)
        : a.rowIndex - b.rowIndex
    );
  // Applicants short of 2 graders on a team they applied to
  const shortTeams = (a: ApplicationData) =>
    (hasTeams ? a.teams : ['']).filter((t) => (!team || t === team) && a.assignments.filter((x) => x.team === t).length < 2);

  const contextFields = data.csvHeaders.filter((h) => !data.scoreFields.includes(h));
  const appOptions = data.applications
    .map((a) => ({ id: a.id, label: `${applicantLabel(data.csvHeaders, a.fields, a.rowIndex)} (#${a.rowIndex + 1})` }))
    .sort((a, b) => a.label.localeCompare(b.label));

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="max-w-6xl mx-auto py-10 px-4 space-y-6">
        {refreshError && <StatusBanner message={refreshError} type="error" />}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-3xl font-light tracking-tight text-uma-rust">Admin Dashboard</h1>
            <p className="text-gray-500 text-sm mt-1">Monitor grading progress and finalize results</p>
          </div>
          <div className="flex flex-wrap items-center sm:items-stretch gap-2">
            {data.status === 'setup' ? (
              <Button onClick={() => router.push('/setup')}>Set up a round →</Button>
            ) : (
              <Badge label={data.status} color={data.status === 'active' ? 'blue' : 'green'} />
            )}
            {data.status === 'active' && (
              <Button variant="ghost" onClick={() => router.push('/admin/assignments')}>Edit Assignments</Button>
            )}
            {data.status === 'finalized' && (
              <Button variant="ghost" onClick={() => router.push('/admin/dashboard/finalize')}>View Results</Button>
            )}
            <Button variant="danger" onClick={handleReset} loading={resetting}>New Round</Button>
          </div>
        </div>

        {data.status === 'setup' && (
          <Card className="p-6 border-indigo-200 bg-indigo-50">
            <h2 className="font-semibold text-indigo-900">No recruitment round yet</h2>
            <p className="text-sm text-indigo-800 mt-1 mb-4">
              Upload the applications CSV, pick what gets scored, and add graders by their Google email.
            </p>
            <Button onClick={() => router.push('/setup')}>Set up a round →</Button>
          </Card>
        )}

        {/* Applications short of 2 graders (usually a conflict with no one free to take over) */}
        {data.status === 'active' && (() => {
          const short = data.applications.flatMap((a) =>
            (hasTeams ? a.teams : ['']).flatMap((t) => {
              const n = a.assignments.filter((x) => x.team === t).length;
              return n < 2 ? [{ id: a.id, label: applicantLabel(data.csvHeaders, a.fields, a.rowIndex), team: t, n }] : [];
            }));
          if (short.length === 0) return null;
          return (
            <Card className="p-5 border-red-200 bg-red-50">
              <h2 className="font-semibold text-red-900">
                {short.length === 1 ? '1 application is' : `${short.length} applications are`} missing a grader
              </h2>
              <p className="text-sm text-red-800 mt-1">
                Each application needs 2 graders{hasTeams ? ' on each team it applied to' : ''}. This usually happens when someone declares a conflict and no one else is free.
                Add a grader or reassign one on Edit Assignments.
              </p>
              <ul className="text-sm text-red-900 mt-2 space-y-0.5">
                {short.map((s) => (
                  <li key={`${s.id}-${s.team}`}>
                    {s.label}{s.team ? ` (${s.team})` : ''}: {s.n === 0 ? 'no graders' : '1 grader'}
                  </li>
                ))}
              </ul>
              <div className="mt-3">
                <Button variant="ghost" onClick={() => router.push('/admin/assignments')}>Go to Edit Assignments</Button>
              </div>
            </Card>
          );
        })()}

        {/* Progress */}
        <Card className="p-6">
          <h2 className="font-semibold text-gray-800 mb-4">Overall Progress</h2>
          <ProgressBar value={data.progress.completed} max={data.progress.total} label="Assignments completed" />
          {(() => {
            const left = data.graders.filter((g) => !g.removed && g.completed < g.total);
            return left.length > 0 && (
              <div className="mt-4 flex flex-wrap items-center gap-3">
                <p className="text-sm text-gray-600">{left.length === 1 ? '1 grader still has' : `${left.length} graders still have`} applications to grade.</p>
                <Button variant="secondary" className="text-xs py-1 px-3" onClick={async () => {
                  try { await navigator.clipboard.writeText(left.map((g) => g.email).join(', ')); setCopiedEmails('copied'); }
                  catch { setCopiedEmails('failed'); }
                  setTimeout(() => setCopiedEmails(''), 2500);
                }}>{copiedEmails === 'copied' ? 'Copied' : 'Copy their emails'}</Button>
                {copiedEmails === 'failed' && (
                  <span className="text-xs text-gray-600 select-all">Couldn&apos;t copy. Here they are: {left.map((g) => g.email).join(', ')}</span>
                )}
              </div>
            );
          })()}
          {/* Most behind first: "Behind" = work left and below the group's average */}
          <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-4">
            {behindStatus(data.graders.filter((g) => !g.removed)).concat(behindStatus(data.graders.filter((g) => g.removed))).map((g) => (
              <div key={g.id} className={`text-center p-3 rounded-lg ${g.behind ? 'bg-red-50 border border-red-200' : 'bg-gray-50'}`}>
                <p className="font-medium text-sm text-gray-800 truncate">{g.name}</p>
                <p className="text-2xl font-bold text-indigo-600 mt-1">{g.completed}<span className="text-sm text-gray-400">/{g.total}</span></p>
                <p className="text-xs text-gray-500">{g.total > 0 ? `${g.pct}% done` : 'no applications'}</p>
                {g.removed ? (
                  <p className="text-xs text-gray-400 mt-1">Removed</p>
                ) : (
                  <p className={`text-xs mt-1 ${g.behind ? 'text-red-700 font-medium' : 'text-gray-400'}`}>
                    {g.total === 0 ? '' : <>{g.behind ? 'Behind · ' : ''}{g.completed === g.total ? 'all done' : ago(g.lastGraded)}</>}
                  </p>
                )}
              </div>
            ))}
          </div>
        </Card>

        {/* Grader instructions */}
        <Card className="p-6">
          <h2 className="font-semibold text-gray-800 mb-1">Instructions for Graders</h2>
          <p className="text-xs text-gray-500 mb-3">This text appears at the top of every application for all graders. Use it for rubrics, scoring criteria, or reminders.</p>
          <textarea
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
            onBlur={handleSaveInstructions}
            placeholder="e.g. Score based on clarity of writing and relevance to the role. Ignore formatting."
            rows={3}
            className="w-full text-sm text-gray-800 border border-gray-200 rounded-lg px-3 py-2 resize-none focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
          {savingInstructions && <p className="text-xs text-gray-400 mt-1">Saving…</p>}
          {saveError?.key === 'instructions' && <p className="text-xs text-red-700 mt-1">{saveError.message}</p>}
        </Card>

        {/* Columns graders can see */}
        {data.status !== 'finalized' && (
          <Card className="p-6">
            <h2 className="font-semibold text-gray-800 mb-1">What graders see</h2>
            <p className="text-xs text-gray-500 mb-3">
              Click a column to hide it from graders (or show it again). Scored columns always show. You still see
              everything here and in the export.
            </p>
            <div className="flex flex-wrap gap-2">
              {data.csvHeaders.filter((h) => !data.scoreFields.includes(h)).map((h) => {
                const hidden = data.hiddenFields.includes(h);
                return (
                  <button
                    key={h}
                    type="button"
                    aria-pressed={!hidden}
                    disabled={savingHidden}
                    onClick={() => toggleHidden(h)}
                    title={h}
                    className={`max-w-xs truncate rounded-full border px-3 py-1 text-xs cursor-pointer disabled:opacity-60 ${hidden ? 'border-gray-300 text-gray-400 line-through' : 'border-uma-rust text-uma-rust hover:bg-indigo-50'}`}
                  >
                    {hidden ? 'Hidden: ' : ''}{h}
                  </button>
                );
              })}
            </div>
            {saveError?.key === 'hidden' && <p className="text-xs text-red-700 mt-2">{saveError.message.replace('Click into the box and out again to retry.', 'Try again.')}</p>}
          </Card>
        )}

        {/* Applications table */}
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between p-4 border-b border-gray-100">
            <h2 className="font-semibold text-gray-800">{team ? `${team} applicants` : 'Applications'} ({sorted.length})</h2>
            {linkError && <div className="mx-4 flex-1"><StatusBanner message={linkError} type="error" /></div>}
            <div className="flex items-center gap-2 text-sm">
              <span className="text-gray-500">Sort by:</span>
              <button onClick={() => setSortBy('rowIndex')} className={`px-2 py-1 rounded ${sortBy === 'rowIndex' ? 'bg-indigo-100 text-indigo-700' : 'text-gray-500 hover:bg-gray-100'}`}>Row #</button>
              <button onClick={() => setSortBy('average')} className={`px-2 py-1 rounded ${sortBy === 'average' ? 'bg-indigo-100 text-indigo-700' : 'text-gray-500 hover:bg-gray-100'}`}>Score</button>
            </div>
          </div>
          {hasTeams && (
            <div role="tablist" aria-label="Team" className="flex flex-wrap gap-2 px-4 pt-3">
              {[{ name: '', label: 'All' }, ...data.teams.map((t) => ({ name: t.name, label: t.name }))].map((t) => (
                <button key={t.name} role="tab" aria-selected={team === t.name} onClick={() => setTeamTab(t.name)}
                  className={`rounded-full px-3 py-1 text-sm border cursor-pointer ${team === t.name ? 'bg-uma-rust text-white border-uma-rust' : 'border-gray-300 text-gray-600 hover:text-gray-900'}`}>
                  {t.label}
                </button>
              ))}
            </div>
          )}
          <div className="divide-y divide-gray-100">
            {sorted.map((app) => (
              <div key={app.id}>
                <button
                  onClick={() => toggleExpand(app.id)}
                  className="w-full flex flex-wrap sm:flex-nowrap items-center gap-x-4 gap-y-2 p-4 hover:bg-gray-50 text-left transition-colors"
                >
                  <span className="text-xs text-gray-400 w-8">#{app.rowIndex + 1}</span>
                  {/* On phones the name gets its own line and the badges wrap under it */}
                  <span className="flex-1 min-w-[60%] sm:min-w-0 text-sm text-gray-700 truncate">
                    {applicantLabel(data.csvHeaders, app.fields, app.rowIndex)}
                  </span>
                  {hasTeams && !team && (app.teams.length === 0
                    ? <Badge label="No team" color="gray" />
                    : app.teams.map((t) => <Badge key={t} label={t} color="blue" />))}
                  {shortTeams(app).map((t) => {
                    const n = app.assignments.filter((x) => x.team === t).length;
                    return <Badge key={t || 'all'} label={`${!team && t ? `${t}: ` : ''}${n === 0 ? 'No graders' : '1 grader'}`} color="red" />;
                  })}
                  {app.conflicts.length > 0 && (
                    <Badge label={`Conflict: ${app.conflicts.join(', ')}`} color="red" />
                  )}
                  {app.coffeeChats.some((c) => c.kind === 'info_session') && <Badge label="Info session" color="blue" />}
                  {app.coffeeChats.filter((c) => c.kind !== 'info_session').length > 0 && (
                    <Badge label={`☕ ${app.coffeeChats.filter((c) => c.kind !== 'info_session').length}`} color="yellow" />
                  )}
                  {app.assignments.map((a) => (
                    <Badge key={a.assignmentId} label={`${a.graderName}${hasTeams && !team ? ` (${a.team})` : ''}: ${a.total !== null ? a.total : '–'}`} color={a.status === 'completed' ? 'green' : 'yellow'} />
                  ))}
                  {hasTeams && !team ? (
                    <span className="text-xs text-right text-gray-600 shrink-0">
                      {app.teams.map((t) => `${t} ${app.teamAverages[t] != null ? app.teamAverages[t]!.toFixed(2) : '–'}`).join(' · ') || '–'}
                    </span>
                  ) : (
                    <span className={`text-sm font-semibold w-16 text-right ${scoreOf(app) !== null ? 'text-indigo-700' : 'text-gray-300'}`}>
                      {scoreOf(app) !== null ? scoreOf(app)!.toFixed(2) : '–'}
                    </span>
                  )}
                  <span className="text-gray-400 text-xs">{expanded.has(app.id) ? '▲' : '▼'}</span>
                </button>
                {expanded.has(app.id) && (
                  <div className="px-4 pb-4 bg-gray-50">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3">
                      {/* Context fields */}
                      {contextFields.length > 0 && (
                        <div className="sm:col-span-2 grid grid-cols-2 gap-2">
                          {contextFields.map((f) => {
                            const val = app.fields[f] || '';
                            const isUrl = val.startsWith('http://') || val.startsWith('https://');
                            return (
                              <div key={f} className="text-xs">
                                <span className="text-gray-400 font-medium">{f}: </span>
                                {isUrl ? (
                                  <a href={val} target="_blank" rel="noopener noreferrer" className="text-indigo-600 underline">{val}</a>
                                ) : (
                                  <span className="text-gray-700">{val}</span>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                      {/* Score breakdown per grader */}
                      {app.assignments.map((a) => (
                        <div key={a.assignmentId} className="bg-white rounded-lg p-3 border border-gray-200">
                          <p className="text-xs font-medium text-gray-700 mb-2">{a.graderName}{a.team ? ` (${a.team})` : ''} — {a.status === 'completed' ? <span className="text-green-600">Done</span> : <span className="text-yellow-600">Pending</span>}</p>
                          {fieldsFor(a).map((field) => (
                            <div key={field} className="flex justify-between text-xs py-0.5">
                              <span className="text-gray-500 truncate mr-2">{field}</span>
                              <span className="font-medium text-gray-800">{a.scores[field] ?? '–'}</span>
                            </div>
                          ))}
                          {a.comment && (
                            <div className="mt-2 pt-2 border-t border-gray-100">
                              <p className="text-xs text-gray-400 font-medium mb-0.5">Comment</p>
                              <p className="text-xs text-gray-700 whitespace-pre-wrap">{a.comment}</p>
                            </div>
                          )}
                        </div>
                      ))}

                      {/* Coffee chats */}
                      {app.coffeeChats.length > 0 && (
                        <div className="sm:col-span-2 bg-amber-50 rounded-lg p-3 border border-amber-200">
                          <p className="text-xs font-medium text-amber-700 mb-2">
                            Coffee chats ({app.coffeeChats.filter((c) => c.kind !== 'info_session').length})
                            {app.coffeeChats.some((c) => c.kind === 'info_session') && (
                              <span className="text-blue-700"> · Info session: {app.coffeeChats.filter((c) => c.kind === 'info_session').map((c) => c.chatDate || 'attended').join(', ')}</span>
                            )}
                          </p>
                          <CoffeeChatList chats={app.coffeeChats.filter((c) => c.kind !== 'info_session')} compact />
                          <div className="mt-3 pt-2 border-t border-amber-100 space-y-1">
                            {app.coffeeChats.map((c) => (
                              <div key={c.id} className="flex items-center gap-2 text-xs text-gray-500">
                                <span className="truncate">
                                  {c.kind === 'info_session' ? 'Info session sign-in' : `${c.member || 'Unknown'}'s chat`} ({c.applicantName || c.applicantEmail}):
                                </span>
                                <select
                                  value=""
                                  onChange={(e) => handleLinkChat(c.id, e.target.value === 'none' ? null : Number(e.target.value))}
                                  className="border border-gray-200 rounded px-1 py-0.5 text-xs bg-white"
                                >
                                  <option value="">Wrong person? Move…</option>
                                  <option value="none">Unlink (back to unmatched)</option>
                                  {appOptions.filter((o) => o.id !== app.id).map((o) => (
                                    <option key={o.id} value={o.id}>{o.label}</option>
                                  ))}
                                </select>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Admin note */}
                      <div className="sm:col-span-2 bg-white rounded-lg p-3 border border-gray-200">
                        <p className="text-xs font-medium text-gray-500 mb-1.5">Admin notes</p>
                        <textarea
                          value={notes[app.id] ?? ''}
                          onChange={(e) => setNotes((prev) => ({ ...prev, [app.id]: e.target.value }))}
                          onBlur={() => handleSaveNote(app.id)}
                          placeholder="Add context or notes about this applicant…"
                          rows={2}
                          className="w-full text-xs text-gray-800 border border-gray-200 rounded px-2 py-1.5 resize-none focus:outline-none focus:ring-1 focus:ring-indigo-400"
                        />
                        {savingNote === app.id && <p className="text-xs text-gray-400 mt-1">Saving…</p>}
                        {saveError?.key === `note-${app.id}` && <p className="text-xs text-red-700 mt-1">{saveError.message}</p>}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </Card>

        {/* Coffee chats / info session sign-ins that didn't match any application */}
        {(['coffee_chat', 'info_session'] as const).map((kind) => {
          const list = data.unmatchedCoffeeChats.filter((c) => (c.kind ?? 'coffee_chat') === kind);
          if (list.length === 0) return null;
          return (
            <Card key={kind} className="p-6">
              <details>
                <summary className="cursor-pointer font-semibold text-gray-800">
                  {kind === 'coffee_chat' ? 'Coffee chats' : 'Info session sign-ins'} with no matching application ({list.length})
                </summary>
                <p className="text-xs text-gray-500 mt-2 mb-3">
                  No application had the same email or name. Most likely these people didn&apos;t apply, but if one did
                  (a nickname, or a different email), link them here.
                </p>
                <div className="space-y-2">
                  {list.map((c) => (
                    <div key={c.id} className="flex flex-wrap items-center gap-2">
                      <p className="text-sm text-gray-700 flex-1 min-w-48">
                        {c.applicantName || '(no name)'}
                        <span className="text-gray-400">
                          {' '}{c.applicantEmail}{kind === 'coffee_chat' ? ` · chatted with ${c.member || 'unknown'}` : c.chatDate ? ` · ${c.chatDate}` : ''}
                        </span>
                      </p>
                      <select
                        value=""
                        onChange={(e) => e.target.value && handleLinkChat(c.id, Number(e.target.value))}
                        className="border border-gray-300 rounded-lg px-2 py-1 text-sm bg-white"
                      >
                        <option value="">Link to applicant…</option>
                        {appOptions.map((o) => (
                          <option key={o.id} value={o.id}>{o.label}</option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              </details>
            </Card>
          );
        })}

        {/* Finalize panel */}
        {data.status !== 'finalized' && (
          <Card className="p-6">
            <h2 className="font-semibold text-gray-800 mb-4">Finalize Results</h2>
            {finalizeError && <div className="mb-3"><StatusBanner message={finalizeError} type="error" /></div>}
            {hasTeams ? (
              <div className="flex flex-wrap items-center gap-4">
                {data.teams.map((t) => (
                  <label key={t.name} className="flex items-center gap-2 text-sm text-gray-600">
                    {t.name}: top
                    <input type="number" min="1" value={teamTopN[t.name] ?? ''} placeholder="N"
                      onChange={(e) => setTeamTopN({ ...teamTopN, [t.name]: e.target.value })}
                      className="w-20 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500" />
                  </label>
                ))}
                <Button onClick={() => handleFinalize(false)} loading={finalizing}>Finalize</Button>
              </div>
            ) : (
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-2">
                <label className="text-sm text-gray-600">Select top</label>
                <input
                  type="number"
                  min="1"
                  value={topN}
                  onChange={(e) => setTopN(e.target.value)}
                  placeholder="N"
                  className="w-20 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <span className="text-sm text-gray-600">applicants</span>
              </div>
              <Button onClick={() => handleFinalize(false)} loading={finalizing}>Finalize</Button>
            </div>
            )}
            {data.progress.completed < data.progress.total && (
              <p className="text-xs text-yellow-600 mt-2">
                ⚠ {data.progress.total - data.progress.completed} assignments still pending — you can finalize anyway.
              </p>
            )}
          </Card>
        )}
      </div>
    </div>
  );
}
