'use client';

import React, { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import ScoreSelector from '@/components/ScoreSelector';
import StatusBanner from '@/components/StatusBanner';
import { CoffeeChatList } from '@/components/CoffeeChats';
import type { CoffeeChat } from '@/lib/db';

interface AppData {
  applicationId: number;
  assignmentId: number;
  rowIndex: number;
  fields: Record<string, string>;
  existingScores: Record<string, number>;
  existingComment: string;
  graderProgress: { total: number; completed: number };
  csvHeaders: string[];
  scoreFields: string[];
  customScoreFields: string[];
  graderInstructions: string | null;
  coffeeChats?: CoffeeChat[];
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
  const isOldLink = !/^\d+$/.test(applicationId ?? '');

  useEffect(() => {
    // Old private grading links (/grade/<code>) no longer work: go to the signed-in list
    if (isOldLink) { router.replace('/grade'); return; }
    fetch(`/api/grader/${applicationId}`)
      .then((r) => r.json())
      .then((d) => {
        if (d.error) { setError(d.error); return; }
        setAppData(d);
        setScores(d.existingScores ?? {});
        setComment(d.existingComment ?? '');
      })
      .catch(() => setError('Network error'));
  }, [applicationId, isOldLink, router]);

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
      if (!res.ok) { setSubmitError(data.error); return; }
      if (data.nextApplicationId) {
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
  const allScoredFields = [...appData.scoreFields, ...(appData.customScoreFields ?? [])];
  const scoredCount = allScoredFields.filter((f) => scores[f] !== undefined).length;
  const totalScored = allScoredFields.length;
  const allScored = scoredCount === totalScored;

  return (
    <div className="min-h-screen bg-gray-50 pb-28">
      {/* Header */}
      <div className="bg-white border-b border-gray-200 sticky top-0 z-10">
        <div className="max-w-2xl mx-auto px-4 py-3 flex items-center justify-between">
          <button onClick={() => router.push('/grade')} className="text-sm text-gray-500 hover:text-gray-700 flex items-center gap-1">
            ← Back
          </button>
          <div className="text-center">
            <span className="text-sm font-medium text-gray-700">Application #{appData.rowIndex + 1}</span>
            <p className="text-xs text-gray-400">
              {appData.graderProgress.completed} of {appData.graderProgress.total} done
            </p>
          </div>
          <span className="text-xs text-gray-400">{scoredCount}/{totalScored} scored</span>
        </div>
      </div>

      <div className="max-w-2xl mx-auto px-4 py-6 space-y-4">
        {/* Admin instructions */}
        {appData.graderInstructions && (
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-4">
            <p className="text-xs font-semibold text-amber-700 uppercase tracking-wider mb-1">Instructions</p>
            <p className="text-sm text-amber-900 whitespace-pre-wrap">{appData.graderInstructions}</p>
          </div>
        )}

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

        {/* Coffee chats members had with this applicant */}
        {(appData.coffeeChats ?? []).length > 0 && (
          <Card className="p-4 border-amber-200 bg-amber-50/40">
            <p className="text-xs font-semibold text-amber-700 uppercase tracking-wider mb-3">
              Coffee chats ({appData.coffeeChats!.length})
            </p>
            <CoffeeChatList chats={appData.coffeeChats!} />
          </Card>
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
              />
            </div>
          </Card>
        ))}

        {/* Custom score questions */}
        {(appData.customScoreFields ?? []).map((field) => (
          <Card key={`custom:${field}`} className="p-4">
            <div className="mb-3">
              <p className="text-xs font-semibold text-purple-600 uppercase tracking-wider mb-1">{field}</p>
            </div>
            <div className="border-t border-gray-100 pt-3">
              <p className="text-xs text-gray-500 mb-2">Score (1 = poor, 5 = excellent)</p>
              <ScoreSelector
                value={scores[field] ?? null}
                onChange={(n) => setScores((prev) => ({ ...prev, [field]: n }))}
              />
            </div>
          </Card>
        ))}

        {/* Flags / comments */}
        <Card className="p-4">
          <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">Flags / Comments</p>
          <textarea
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Any comments or flags for this application"
            rows={3}
            className="w-full text-sm text-gray-800 border border-gray-200 rounded-lg px-3 py-2 resize-none focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </Card>

        {submitError && <StatusBanner message={submitError} type="error" />}
      </div>

      {/* Sticky submit bar */}
      <div className="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 p-4 z-10">
        <div className="max-w-2xl mx-auto flex items-center justify-between gap-4">
          <div className="flex-1">
            <div className="w-full bg-gray-200 rounded-full h-1.5">
              <div
                className="bg-indigo-600 h-1.5 rounded-full transition-all"
                style={{ width: `${(scoredCount / totalScored) * 100}%` }}
              />
            </div>
            <p className="text-xs text-gray-500 mt-1">{scoredCount} of {totalScored} fields scored</p>
          </div>
          <Button
            onClick={handleSubmit}
            loading={submitting}
            disabled={!allScored}
            className="min-w-32"
          >
            {allScored ? 'Submit →' : `${totalScored - scoredCount} remaining`}
          </Button>
        </div>
      </div>
    </div>
  );
}
