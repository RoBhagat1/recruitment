'use client';

import { useState, useEffect, useCallback, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import Card from '@/components/ui/Card';
import { applicantLabel } from '@/lib/applicantLabel';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
import StatusBanner from '@/components/StatusBanner';

interface AssignmentEntry {
  assignmentId: number;
  applicationId: number;
  rowIndex: number;
  fields: Record<string, string>;
  status: string;
  team: string;
}

interface GraderData {
  id: number;
  name: string;
  email: string;
  manualOnly?: boolean;
  removed?: boolean;
  total: number;
  completed: number;
  assignments: AssignmentEntry[];
}

interface AssignmentsData {
  graders: GraderData[];
  /** assignmentId -> ids of graders it can go to */
  eligible: Record<number, number[]>;
  csvHeaders: string[];
  scoreFields: string[];
  status: string;
  /** Team names, for the Add grader form ([] when the round has no teams) */
  teams?: string[];
}

export default function AssignmentsPage() {
  const [data, setData] = useState<AssignmentsData | null>(null);
  const [error, setError] = useState('');
  const [reassigning, setReassigning] = useState<number | null>(null); // assignmentId
  const [reassignError, setReassignError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  // Add grader form
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newTeams, setNewTeams] = useState<string[]>([]);
  const [addError, setAddError] = useState('');
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState<number | null>(null);
  const router = useRouter();

  const fetchData = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/assignments');
      if (res.status === 401) { router.push('/admin/login'); return; }
      const json = await res.json();
      if (!res.ok) { setError(json.error); return; }
      setData(json);
    } catch {
      setError('Failed to load assignments');
    }
  }, [router]);

  useEffect(() => { fetchData(); }, [fetchData]);

  // toGraderId: who gets it; left out, whoever has the fewest assignments
  const handleReassign = async (assignmentId: number, graderName: string, appLabel: string, toGraderId?: number) => {
    const toName = toGraderId === undefined ? 'whoever has the fewest assignments' : data?.graders.find((g) => g.id === toGraderId)?.name;
    if (!confirm(`Move "${appLabel}" from ${graderName} to ${toName}?`)) return;
    setReassigning(assignmentId);
    setSuccessMsg('');
    try {
      const res = await fetch('/api/admin/assignments/reassign', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assignmentId, toGraderId }),
      });
      const json = await res.json();
      if (!res.ok) { setReassignError(json.error ?? 'Could not reassign.'); return; }
      setReassignError('');
      setSuccessMsg(`Reassigned to ${json.newGraderName}`);
      await fetchData();
    } catch {
      setReassignError('Network error. Please try again.');
    } finally {
      setReassigning(null);
    }
  };

  const handleAddGrader = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setAddError('');
    setSuccessMsg('');
    try {
      const res = await fetch('/api/admin/graders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newName, email: newEmail, teams: newTeams }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) { setAddError(json.error ?? 'Could not add the grader.'); return; }
      setReassignError('');
      setSuccessMsg(`Added ${json.name}. They have no applications yet: use "Reassign to…" on a pending application to give them one.`);
      setAdding(false);
      setNewName(''); setNewEmail(''); setNewTeams([]);
      await fetchData();
    } catch {
      setAddError('Network error. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  // Their unfinished applications go to the rest of their team; finished ones stay
  const handleRemove = async (g: GraderData) => {
    const left = g.total - g.completed;
    const group = (data?.teams ?? []).length > 0 ? 'the rest of their team' : 'the other graders';
    const moving = left > 0
      ? `Their ${left === 1 ? 'unfinished application' : `${left} unfinished applications`} will be spread across ${group} (graders you added later only if no one else can take one). `
      : '';
    const kept = g.completed === 0 ? '' : g.completed === 1 ? 'The 1 they finished stays and still counts. ' : `The ${g.completed} they finished stay and still count. `;
    if (!confirm(`Remove ${g.name}? ${moving}${kept}They won't be able to grade anymore.`)) return;
    setRemoving(g.id);
    setSuccessMsg('');
    setReassignError('');
    try {
      const res = await fetch('/api/admin/graders/remove', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ graderId: g.id }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        // Not enough graders to keep every application's reads distinct: say so up front
        if (Array.isArray(json.stuck) && json.stuck.length > 0) alert(json.error);
        setReassignError(json.error ?? 'Could not remove the grader.');
        await fetchData();
        return;
      }
      setSuccessMsg(`Removed ${json.name}${json.moved > 0 ? `; ${json.moved === 1 ? 'their unfinished application was' : `their ${json.moved} unfinished applications were`} handed to other graders` : ''}.`);
      await fetchData();
    } catch {
      setReassignError('Network error. Please try again.');
    } finally {
      setRemoving(null);
    }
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

  const getAppLabel = (fields: Record<string, string>, rowIndex: number) =>
    applicantLabel(data.csvHeaders, fields, rowIndex);

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="max-w-5xl mx-auto py-10 px-4 space-y-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-3xl font-light tracking-tight text-uma-rust">Edit Assignments</h1>
            <p className="text-gray-500 text-sm mt-1">
              Reassign pending applications between graders. Completed assignments cannot be moved.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {data.status === 'active' && !adding && (
              <Button disabled={removing !== null} onClick={() => { setAdding(true); setAddError(''); }}>+ Add grader</Button>
            )}
            <Button variant="secondary" onClick={() => router.push('/admin/dashboard')}>← Dashboard</Button>
          </div>
        </div>

        {adding && (
          <Card className="p-5">
            <form onSubmit={handleAddGrader} className="space-y-4">
              <div>
                <h2 className="font-semibold text-gray-800">Add a grader</h2>
                <p className="text-xs text-gray-500 mt-1">
                  They won&apos;t get any applications automatically. After adding them, use &quot;Reassign to…&quot; on a pending application to give them one.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="text-sm text-gray-600">
                  Name
                  <input value={newName} onChange={(e) => setNewName(e.target.value)} required maxLength={100}
                    className="mt-1 w-full text-sm text-gray-800 border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500" />
                </label>
                <label className="text-sm text-gray-600">
                  Google email they sign in with
                  <input type="email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} required
                    className="mt-1 w-full text-sm text-gray-800 border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500" />
                </label>
              </div>
              {(data.teams ?? []).length > 0 && (
                <fieldset>
                  <legend className="text-sm text-gray-600 mb-1">Teams they grade for</legend>
                  <div className="flex flex-wrap gap-4">
                    {(data.teams ?? []).map((t) => (
                      <label key={t} className="flex items-center gap-2 text-sm text-gray-800">
                        <input type="checkbox" checked={newTeams.includes(t)}
                          onChange={(e) => setNewTeams((prev) => e.target.checked ? [...prev, t] : prev.filter((x) => x !== t))} />
                        {t}
                      </label>
                    ))}
                  </div>
                </fieldset>
              )}
              {addError && <StatusBanner message={addError} type="error" />}
              <div className="flex gap-2">
                <Button type="submit" loading={saving}>Add grader</Button>
                <Button type="button" variant="ghost" disabled={saving}
                  onClick={() => { setAdding(false); setAddError(''); setNewName(''); setNewEmail(''); setNewTeams([]); }}>Cancel</Button>
              </div>
            </form>
          </Card>
        )}

        {reassignError && <StatusBanner message={reassignError} type="error" />}
        {successMsg && (
          <StatusBanner message={successMsg} type="success" />
        )}

        {/* Summary row */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {data.graders.filter((g) => !g.removed || g.total > 0).map((g) => (
            <Card key={g.id} className="p-4 text-center">
              <p className="font-medium text-sm text-gray-800 truncate">{g.name}</p>
              <p className="text-2xl font-bold text-indigo-600 mt-1">{g.total}</p>
              <p className="text-xs text-gray-500">assignments</p>
              {g.completed > 0 && (
                <p className="text-xs text-green-600 mt-1">{g.completed} done</p>
              )}
            </Card>
          ))}
        </div>

        {/* Per-grader assignment lists */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
          {data.graders.filter((g) => !g.removed || g.total > 0).map((grader) => (
            <Card key={grader.id} className="overflow-hidden">
              <div className="px-4 py-3 border-b border-gray-100 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold text-gray-800 break-words">{grader.name}</p>
                  <p className="text-xs text-gray-400 break-all">{grader.email}</p>
                  {grader.removed && (
                    <p className="text-xs text-gray-500 mt-0.5">Removed: the applications they finished still count</p>
                  )}
                  {!grader.removed && grader.manualOnly && (
                    <p className="text-xs text-amber-700 mt-0.5">Added later: only gets applications you give them</p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <Badge
                    label={`${grader.total} apps`}
                    color="blue"
                  />
                  {data.status === 'active' && !grader.removed && (
                    <Button variant="ghost" className="text-xs py-1 px-2" loading={removing === grader.id}
                      disabled={removing !== null || reassigning !== null} onClick={() => handleRemove(grader)}>Remove</Button>
                  )}
                </div>
              </div>
              <div className="divide-y divide-gray-50">
                {grader.assignments.length === 0 && (
                  <p className="text-xs text-gray-400 text-center py-6">No assignments</p>
                )}
                {grader.assignments.map((a) => {
                  const label = getAppLabel(a.fields, a.rowIndex);
                  const isDone = a.status === 'completed';
                  return (
                    <div
                      key={a.assignmentId}
                      className={`flex flex-wrap sm:flex-nowrap items-center gap-x-3 gap-y-1.5 px-4 py-2.5 ${isDone ? 'bg-green-50/40' : ''}`}
                    >
                      <span className="text-xs text-gray-400 w-6 shrink-0">#{a.rowIndex + 1}</span>
                      {/* Full name on phones (wraps); the team and Reassign drop below when needed */}
                      <span className={`flex-1 min-w-[55%] sm:min-w-0 text-sm break-words sm:truncate ${isDone ? 'text-gray-400' : 'text-gray-800'}`}>
                        {label}
                      </span>
                      {a.team && <span className="text-xs text-gray-500 shrink-0">{a.team}</span>}
                      {isDone ? (
                        <Badge label="Done" color="green" />
                      ) : (
                        <select
                          aria-label={`Reassign ${label} from ${grader.name}`}
                          value=""
                          disabled={reassigning === a.assignmentId || removing !== null}
                          onChange={(e) => {
                            const v = e.target.value;
                            if (v) handleReassign(a.assignmentId, grader.name, label, v === 'auto' ? undefined : Number(v));
                          }}
                          className="text-xs text-uma-rust bg-transparent border border-gray-300 rounded-full px-2 py-1 shrink-0 max-w-40 cursor-pointer disabled:opacity-40"
                        >
                          <option value="">{reassigning === a.assignmentId ? 'Moving…' : 'Reassign to…'}</option>
                          {(data.eligible[a.assignmentId] ?? []).length > 0 ? (
                            <>
                              {/* Graders added later are never picked automatically */}
                              {data.graders.some((g) => !g.manualOnly && (data.eligible[a.assignmentId] ?? []).includes(g.id)) && (
                                <option value="auto">Fewest assignments (auto)</option>
                              )}
                              {data.graders
                                .filter((g) => (data.eligible[a.assignmentId] ?? []).includes(g.id))
                                .map((g) => (
                                  <option key={g.id} value={g.id}>{g.name} ({g.total - g.completed} pending)</option>
                                ))}
                            </>
                          ) : (
                            <option value="" disabled>No one else is free for this one</option>
                          )}
                        </select>
                      )}
                    </div>
                  );
                })}
              </div>
            </Card>
          ))}
        </div>
      </div>
    </div>
  );
}
