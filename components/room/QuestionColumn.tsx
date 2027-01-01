"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { onBack, onRows } from "@/lib/live";
import { DIFFICULTIES, DIFFICULTY_LABEL, DIFFICULTY_COLOR, type DifficultyTier, CATEGORY_BY_KEY } from "@/lib/constants";
import { templateFor } from "@/lib/templates";
import { clearTimer } from "@/lib/timer";
import { Button } from "@/components/ui/button";
import { QuestionCard } from "@/components/room/QuestionCard";
import { Plus } from "lucide-react";
import type { Section, Me, RoomFetch } from "@/components/room/RoomShell";
import type { Member } from "@/components/room/PresenceList";
import { apiPath } from "@/lib/api-path";

export type Question = {
  id: string;
  section_id: string;
  difficulty: DifficultyTier;
  flag: string;
  points: number;
  status: "not_started" | "in_progress" | "solved";
  order_index: number;
  updated_at: string;
  claimed_by: string | null;
  solved_at: string | null;
};

export function QuestionColumn({
  section,
  me,
  members,
  csrfFetch,
  onChanged,
}: {
  section: Section;
  me: Me;
  members: Member[];
  csrfFetch: RoomFetch;
  // the shell keeps the solved/total counts; tell it after our own writes so
  // they move right away instead of on the realtime echo
  onChanged?: () => void;
}) {
  const [questions, setQuestions] = useState<Question[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);

  // the section on screen, so an answer for one left behind is thrown away
  const current = useRef(section.id);
  current.current = section.id;

  const load = useCallback(async (quietly = false) => {
    if (!quietly) {
      setLoading(true);
      setLoadFailed(false);
    }
    const res = await fetch(apiPath(`/api/questions?section_id=${section.id}`)).catch(() => null);
    const data = res?.ok ? ((await res.json().catch(() => null)) as { questions: Question[] } | null) : null;
    if (current.current !== section.id) return;
    if (data) {
      setQuestions(data.questions);
      setLoadFailed(false);
    } else if (!quietly) {
      // don't pass a failed load off as "no questions yet"
      setLoadFailed(true);
    }
    setLoading(false);
  }, [section.id]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const offRows = onRows("questions", (change) => {
      if (change.type === "DELETE") {
        clearTimer(change.id);
        return setQuestions((prev) => prev.filter((q) => q.id !== change.id));
      }
      const row = change.row as unknown as Question;
      if (row.section_id !== section.id) return;
      setQuestions((prev) => {
        if (prev.some((q) => q.id === row.id)) return prev.map((q) => (q.id === row.id ? { ...q, ...row } : q));
        return change.type === "INSERT" ? [...prev, row] : prev;
      });
    });
    const offBack = onBack(() => load(true));
    return () => {
      offRows();
      offBack();
    };
  }, [section.id, load]);

  async function addQuestion(difficulty: DifficultyTier) {
    const res = await csrfFetch("/api/questions", {
      method: "POST",
      body: JSON.stringify({ section_id: section.id, difficulty, points: 0 }),
    });
    if (!res.ok) return;
    const data = (await res.json()) as { question: Question };
    setQuestions((prev) => (prev.some((q) => q.id === data.question.id) ? prev : [...prev, data.question]));
    onChanged?.();
  }

  // merge our own edits in right away instead of waiting on the realtime echo
  function updateQuestion(id: string, patch: Partial<Question>) {
    setQuestions((prev) => prev.map((q) => (q.id === id ? { ...q, ...patch } : q)));
    onChanged?.();
  }

  function removeQuestion(id: string) {
    setQuestions((prev) => prev.filter((q) => q.id !== id));
    onChanged?.();
  }

  const blurb = section.category_key ? CATEGORY_BY_KEY[section.category_key]?.blurb : null;
  const template = templateFor(section.category_key);

  return (
    <div className="p-4 max-w-4xl mx-auto">
      <div className="mb-4 pb-3 border-b border-border">
        <h1 className="font-mono text-lg text-accent-cyan uppercase tracking-wide">
          {section.name}
        </h1>
        {blurb && (
          <p className="text-xs text-text-secondary mt-1 max-w-2xl">{blurb}</p>
        )}
      </div>

      {loadFailed && !loading ? (
        <div role="alert" className="panel p-4 flex items-center gap-3 text-[13px] text-text-secondary">
          <span className="flex-1">Couldn&apos;t load the questions for this section.</span>
          <Button size="sm" variant="outline" onClick={() => load()}>
            Retry
          </Button>
        </div>
      ) : loading ? (
        <div className="space-y-2">
          {Array.from({ length: 3 }).map((_, i) => (
            <div
              key={i}
              className="h-28 bg-bg-elevated border border-border animate-pulse"
            />
          ))}
        </div>
      ) : (
        <div className="space-y-6">
          {DIFFICULTIES.map((d) => {
            const rows = questions.filter((q) => q.difficulty === d);
            return (
              <DifficultyGroup
                key={d}
                difficulty={d}
                questions={rows}
                onAdd={() => addQuestion(d)}
                me={me}
                members={members}
                csrfFetch={csrfFetch}
                template={template}
                onRemoved={removeQuestion}
                onUpdated={updateQuestion}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}

function DifficultyGroup({
  difficulty,
  questions,
  onAdd,
  me,
  members,
  csrfFetch,
  template,
  onRemoved,
  onUpdated,
}: {
  difficulty: DifficultyTier;
  questions: Question[];
  onAdd: () => void;
  me: Me;
  members: Member[];
  csrfFetch: RoomFetch;
  template: ReturnType<typeof templateFor>;
  onRemoved: (id: string) => void;
  onUpdated: (id: string, patch: Partial<Question>) => void;
}) {
  return (
    <section>
      <div className="flex items-center gap-2 mb-2">
        <span className="status-dot" style={{ background: DIFFICULTY_COLOR[difficulty] }} />
        <h2 className="font-mono text-xs uppercase tracking-wider text-text-secondary">
          {DIFFICULTY_LABEL[difficulty]}
        </h2>
        <span className="text-[11px] font-mono text-text-dim">
          ({questions.length})
        </span>
        <Button
          size="sm"
          variant="ghost"
          onClick={onAdd}
          className="ml-auto"
          aria-label={`Add ${DIFFICULTY_LABEL[difficulty].toLowerCase()} question`}
        >
          <Plus size={12} /> add
        </Button>
      </div>
      {questions.length === 0 ? (
        <div className="text-[11px] text-text-dim font-mono py-2 px-3 border border-dashed border-border">
          no {DIFFICULTY_LABEL[difficulty].toLowerCase()} questions yet
        </div>
      ) : (
        <ul className="space-y-2">
          {questions.map((q) => (
            <li key={q.id}>
              <QuestionCard
                question={q}
                me={me}
                claimer={members.find((m) => m.id === q.claimed_by)}
                csrfFetch={csrfFetch}
                template={template}
                onRemoved={() => onRemoved(q.id)}
                onUpdated={(patch) => onUpdated(q.id, patch)}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
