'use client';

import React, { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import ScoreSelector from '@/components/ScoreSelector';
import StatusBanner from '@/components/StatusBanner';
import { CoffeeChatList } from '@/components/CoffeeChats';
import type { CoffeeChat } from '@/lib/db';
import { loadDraft, saveDraft, clearDraft, pruneDrafts } from '@/lib/draft';

// Browser storage, or null where it's blocked (drafts then just aren't kept)
const storage = () => { try { return window.localStorage; } catch { return null; } };

interface AppData {
  applicationId: number;
  assignmentId: number;
  rowIndex: number;
  fields: Record<string, string>;
  existingScores: Record<string, number>;
  existingComment: string;
  completed?: boolean;
  roundOpen?: boolean;
  graderProgress: { total: number; completed: number };
  csvHeaders: string[];
  scoreFields: string[];
  team?: string;
  customScoreFields: string[];
  graderInstructions: string | null;
  graderEmail?: string;
  coffeeChats?: CoffeeChat[];
  uploaded?: { coffee_chat?: boolean; info_session?: boolean };
}

export default function GraderScoringPage() {
  const { applicationId } = useParams<{ applicationId: string }>();
  const [appData, setAppData] = useState<AppData | null>(null);
  const [scores, setScores] = useState<Record<string, number>>({});
  const [comment, setComment] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const router = useRouter();
  const [confirmConflict, setConfirmConflict] = useState(false);
  const [declaring, setDeclaring] = useState(false);
  const [conflictError, setConflictError] = useState('');
  // A finished application opens read-only, as a record of what you submitted
  const [editing, setEditing] = useState(false);
  // Unsubmitted work is kept in this browser: which assignment it's for (set
  // once the saved draft has been read, so it's never overwritten by the blank
  // form) and whether one was restored
  const [draftFor, setDraftFor] = useState<number | null>(null);
  const [draftRestored, setDraftRestored] = useState(false);
  // Whether the last autosave actually stuck (the browser can block storage)
  const [draftSaved, setDraftSaved] = useState(false);
  const isOldLink = !/^\d+$/.test(applicationId ?? '');

  useEffect(() => {
    // Old private grading links (/grade/<code>) no longer work: go to the signed-in list
    if (isOldLink) { router.replace('/grade'); return; }
    // Submit goes straight to the next application on this same page, so
    // clear the last one's state and start the new one at the top
    setAppData(null);
    setScores({});
    setComment('');
    setError('');
    setSubmitError('');
    setConfirmConflict(false);
    setConflictError('');
    setEditing(false);
    setDraftFor(null);
    setDraftRestored(false);
    setDraftSaved(false);
    // A slower load for an application you've already left must not land on
    // this one (it would show, save and submit the wrong application)
    let stale = false;
    fetch(`/api/grader/${applicationId}`)
      .then((r) => r.json())
      .then((d) => {
        if (stale) return;
        if (d.error) { setError(d.error); return; }
        pruneDrafts(storage());
        setAppData(d);
        const draft = d.completed ? null
          : loadDraft(storage(), d.graderEmail ?? '', d.assignmentId, [...(d.scoreFields ?? []), ...(d.customScoreFields ?? [])]);
        setScores({ ...(d.existingScores ?? {}), ...(draft?.scores ?? {}) });
        setComment(draft?.comment || (d.existingComment ?? ''));
        setDraftRestored(!!draft);
        setDraftFor(d.completed ? null : d.assignmentId);
        window.scrollTo(0, 0);
      })
      .catch(() => { if (!stale) setError('Network error'); });
    return () => { stale = true; };
  }, [applicationId, isOldLink, router]);

  // Keep unsubmitted scores and notes as they change
  useEffect(() => {
    if (!appData || draftFor !== appData.assignmentId) return;
    setDraftSaved(saveDraft(storage(), appData.graderEmail ?? '', appData.assignmentId, { scores, comment }));
  }, [appData, draftFor, scores, comment]);

  const handleConflict = async () => {
    setDeclaring(true);
    setConflictError('');
    try {
      const res = await fetch(`/api/grader/${applicationId}/conflict`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setConflictError(data.error ?? 'Something went wrong.'); return; }
      if (appData) { setDraftFor(null); clearDraft(storage(), appData.graderEmail ?? '', appData.assignmentId); }
      router.push('/grade');
    } catch {
      setConflictError('Network error. Please try again.');
    } finally {
      setDeclaring(false);
    }
  };

  const handleSubmit = async () => {
    if (!appData) return;
    const allFields = [...appData.scoreFields, ...(appData.customScoreFields ?? [])];
    const missing = allFields.filter((f) => scores[f] === undefined);
    if (missing.length > 0) {
      setSubmitError(`Please score all fields before submitting.`);
      return;
    }
    setSubmitting(true);
    setSubmitError('');
    try {
      const res = await fetch(`/api/grader/${applicationId}/score`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scores, comment }),
      });
      const data = await res.json();
      if (res.status === 401) {
        // Keep their work on screen: they can sign in in another tab and resubmit
        setSubmitError('You were signed out. Your scores and comment are still here: sign in again in a new tab, then come back and press submit.');
        return;
      }
      if (!res.ok) { setSubmitError(data.error ?? 'Could not submit. Try again.'); return; }
      // Submitted: the draft's job is done
      setDraftFor(null);
      clearDraft(storage(), appData.graderEmail ?? '', appData.assignmentId);
      // Saving an edit to a finished application goes back to the list
      if (appData.completed) {
        router.push('/grade');
      } else if (data.nextApplicationId) {
        router.push(`/grade/${data.nextApplicationId}`);
      } else {
        router.push('/grade');
      }
    } catch {
      setSubmitError('Network error. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  if (error) return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
      <Card className="p-8 max-w-sm w-full text-center">
        <p className="text-4xl mb-4">❌</p>
        <p className="text-gray-700">{error}</p>
        <Button className="mt-4" onClick={() => router.push('/grade')}>← Back</Button>
      </Card>
    </div>
  );

  if (!appData) return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center">
      <div className="text-gray-400 animate-pulse">Loading...</div>
    </div>
  );

  const renderWithLinks = (text: string) => {
    const urlRegex = /https?:\/\/[^\s]+/g;
    const parts: (string | React.ReactElement)[] = [];
    let lastIndex = 0;
    let match;
    while ((match = urlRegex.exec(text)) !== null) {
      if (match.index > lastIndex) parts.push(text.slice(lastIndex, match.index));
      parts.push(<a key={match.index} href={match[0]} target="_blank" rel="noopener noreferrer" className="text-indigo-600 underline break-all">{match[0]}</a>);
      lastIndex = match.index + match[0].length;
    }
    if (lastIndex < text.length) parts.push(text.slice(lastIndex));
    return parts;
  };

  const contextFields = appData.csvHeaders.filter((h) => !appData.scoreFields.includes(h));
  const essaysLeft = appData.scoreFields.filter((f) => scores[f] === undefined).length;
  const essaysDone = essaysLeft === 0;
  const coffeeChats = (appData.coffeeChats ?? []).filter((c) => c.kind !== 'info_session');
  const infoSessions = (appData.coffeeChats ?? []).filter((c) => c.kind === 'info_session');
  const allScoredFields = [...appData.scoreFields, ...(appData.customScoreFields ?? [])];
  const scoredCount = allScoredFields.filter((f) => scores[f] !== undefined).length;
  const totalScored = allScoredFields.length;
  const allScored = scoredCount === totalScored;
  const viewing = !!appData.completed && !editing;

  return (
    <div className="min-h-screen bg-gray-50 pb-28">
      {/* Header */}
      <div className="bg-white border-b border-gray-200 sticky top-0 z-10">
        <div className="max-w-2xl mx-auto px-4 py-3 flex items-center justify-between">
          <button onClick={() => router.push('/grade')} className="text-sm text-gray-500 hover:text-gray-700 flex items-center gap-1">
            ← Back
          </button>
          <div className="text-center">
            <span className="text-sm font-medium text-gray-700">Application #{appData.rowIndex + 1}{appData.team ? ` · ${appData.team}` : ''}</span>
            <p className="text-xs text-gray-400">
              {appData.graderProgress.completed} of {appData.graderProgress.total} done
            </p>
          </div>
          <span className="text-xs text-gray-400">{scoredCount}/{totalScored} scored</span>
        </div>
      </div>

      <div className="max-w-2xl mx-auto px-4 py-6 space-y-4">
        {draftRestored && !appData.completed && (
          <StatusBanner message="Picked up where you left off: your unsubmitted scores and notes were restored." type="info" />
        )}

        {/* Admin instructions */}
        {appData.graderInstructions && (
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-4">
            <p className="text-xs font-semibold text-amber-700 uppercase tracking-wider mb-1">Instructions</p>
            <p className="text-sm text-amber-900 whitespace-pre-wrap">{appData.graderInstructions}</p>
          </div>
        )}

        {/* Scored CSV columns */}
        {appData.scoreFields.map((field) => (
          <Card key={field} className="p-4">
            <div className="mb-3">
              <p className="text-xs font-semibold text-indigo-600 uppercase tracking-wider mb-1">{field}</p>
              <p className="text-sm text-gray-800 leading-relaxed whitespace-pre-wrap">
                {appData.fields[field] ? renderWithLinks(appData.fields[field]) : <span className="text-gray-400 italic">No response</span>}
              </p>
            </div>
            <div className="border-t border-gray-100 pt-3">
              <p className="text-xs text-gray-500 mb-2">Score (1 = poor, 5 = excellent)</p>
              <ScoreSelector
                value={scores[field] ?? null}
                onChange={(n) => setScores((prev) => ({ ...prev, [field]: n }))}
                disabled={viewing}
              />
            </div>
          </Card>
        ))}

        {/* Everything about the applicant waits until the essays are scored, so
            the name, resume, coffee chats and info session can't sway those scores */}
        {!essaysDone && (
          <Card className="p-4 border-dashed">
            <p className="text-sm text-gray-500">
              🔒 The applicant&apos;s name, resume, coffee chats and info session attendance appear once you&apos;ve
              scored the essays above ({essaysLeft} left).
            </p>
          </Card>
        )}

        {essaysDone && (
          <>
          {/* Context fields */}
          {contextFields.length > 0 && (
            <Card className="p-4">
              <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-3">Applicant Info</p>
              <div className="space-y-2">
                {contextFields.map((field) => {
                  const val = appData.fields[field] || '—';
                  const isUrl = val.startsWith('http://') || val.startsWith('https://');
                  return (
                    <div key={field} className="flex gap-2">
                      <span className="text-sm font-medium text-gray-500 min-w-24">{field}:</span>
                      {isUrl ? (
                        <a href={val} target="_blank" rel="noopener noreferrer" className="text-sm text-indigo-600 underline break-all">{val}</a>
                      ) : (
                        <span className="text-sm text-gray-800">{val}</span>
                      )}
                    </div>
                  );
                })}
              </div>
            </Card>
          )}

            {appData.uploaded?.info_session && (<Card className="p-4">
              <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">Info session</p>
              {infoSessions.length > 0 ? (
                <p className="text-sm text-gray-800">
                  ✅ Attended{infoSessions.map((c) => c.chatDate).filter(Boolean).length > 0 && `: ${infoSessions.map((c) => c.chatDate).filter(Boolean).join(', ')}`}
                </p>
              ) : (
                <p className="text-sm text-gray-500">No info session sign-in found.</p>
              )}
            </Card>)}

            {appData.uploaded?.coffee_chat && (<Card className="p-4 border-amber-200 bg-amber-50/40">
              <p className="text-xs font-semibold text-amber-700 uppercase tracking-wider mb-3">
                Coffee chats ({coffeeChats.length})
              </p>
              {coffeeChats.length > 0 ? (
                <CoffeeChatList chats={coffeeChats} />
              ) : (
                <p className="text-sm text-gray-500">No coffee chats on record.</p>
              )}
            </Card>)}
          </>
        )}

        {/* Custom score questions */}
        {essaysDone && (appData.customScoreFields ?? []).map((field) => (
          <Card key={`custom:${field}`} className="p-4">
            <div className="mb-3">
              <p className="text-xs font-semibold text-purple-600 uppercase tracking-wider mb-1">{field}</p>
            </div>
            <div className="border-t border-gray-100 pt-3">
              <p className="text-xs text-gray-500 mb-2">Score (1 = poor, 5 = excellent)</p>
              <ScoreSelector
                value={scores[field] ?? null}
                onChange={(n) => setScores((prev) => ({ ...prev, [field]: n }))}
                disabled={viewing}
              />
            </div>
          </Card>
        ))}

        {/* Flags / comments */}
        <Card className="p-4">
          <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">Flags / Comments</p>
          {viewing ? (
            <p className="text-sm text-gray-800 whitespace-pre-wrap">
              {comment || <span className="text-gray-400 italic">No comments</span>}
            </p>
          ) : (
          <textarea
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Any comments or flags for this application"
            rows={3}
            className="w-full text-sm text-gray-800 border border-gray-200 rounded-lg px-3 py-2 resize-none focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
          )}
        </Card>

        {/* Conflict of interest: only before you've submitted (the server refuses it after) */}
        {!appData.completed && <Card className="p-4">
          <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-1">Conflict of interest</p>
          <p className="text-xs text-gray-500 mb-3">
            Friend, same club, Greek life, anything that makes it hard to be fair? Hand it off and it goes to another
            grader right away. Nothing you entered here is saved.
          </p>
          {conflictError && <div className="mb-2"><StatusBanner message={conflictError} type="error" /></div>}
          {!confirmConflict ? (
            <Button variant="secondary" onClick={() => setConfirmConflict(true)}>I have a conflict of interest</Button>
          ) : (
            <div className="flex flex-wrap gap-2">
              <Button variant="danger" onClick={handleConflict} loading={declaring}>Yes, give it to another grader</Button>
              <Button variant="ghost" onClick={() => setConfirmConflict(false)}>Cancel</Button>
            </div>
          )}
        </Card>}

        {submitError && <StatusBanner message={submitError} type="error" />}
      </div>

      {/* Viewing a finished application: back to the list, or edit while grading is open */}
      {viewing && (
        <div className="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 p-4 z-10">
          <div className="max-w-2xl mx-auto flex items-center justify-between gap-4">
            <Button variant="ghost" onClick={() => router.push('/grade')}>← Back to your applications</Button>
            {appData.roundOpen ? (
              <Button variant="secondary" onClick={() => setEditing(true)}>Edit scores</Button>
            ) : (
              <span className="text-xs text-gray-500">Grading is closed, so this is read-only.</span>
            )}
          </div>
        </div>
      )}

      {/* Sticky submit bar */}
      {!viewing && <div className="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 p-4 z-10">
        <div className="max-w-2xl mx-auto flex items-center justify-between gap-4">
          <div className="flex-1">
            <div className="w-full bg-gray-200 rounded-full h-1.5">
              <div
                className="bg-indigo-600 h-1.5 rounded-full transition-all"
                style={{ width: `${(scoredCount / totalScored) * 100}%` }}
              />
            </div>
            <p className="text-xs text-gray-500 mt-1">
              {scoredCount} of {totalScored} fields scored
              {draftFor !== null && draftSaved && (scoredCount > 0 || comment.trim()) && <span className="text-gray-400"> · Draft saved on this device</span>}
            </p>
          </div>
          <Button
            onClick={handleSubmit}
            loading={submitting}
            disabled={!allScored}
            className="min-w-32"
          >
            {allScored ? (appData.completed ? 'Save changes' : 'Submit →') : `${totalScored - scoredCount} remaining`}
          </Button>
        </div>
      </div>}
    </div>
  );
}
