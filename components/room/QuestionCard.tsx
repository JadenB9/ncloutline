"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { onBack, onRows } from "@/lib/live";
import { STATUS_LABEL, STATUS_COLOR, DIFFICULTY_LABEL, confidenceColor } from "@/lib/constants";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { ConfirmDialog } from "@/components/ui/dialog";
import { ConfidenceBar } from "@/components/room/ConfidenceBar";
import { cn, relTime, userInk } from "@/lib/utils";
import { useTick } from "@/lib/use-tick";
import { checkFlagFormat } from "@/lib/flag-format";
import {
  STOPPED, clearTimer, elapsed, formatElapsed, isRunning, loadTimer, pause, saveTimer, start, type TimerState,
} from "@/lib/timer";
import type { NotesTemplate } from "@/lib/templates";
import {
  MessageSquare, Lock, Trash2, Hand, X, ChevronDown, ChevronRight, Send, ShieldX, Play, Pause, RotateCcw,
} from "lucide-react";
import type { Question } from "@/components/room/QuestionColumn";
import type { Me, RoomFetch } from "@/components/room/RoomShell";
import type { Member } from "@/components/room/PresenceList";
import { apiPath } from "@/lib/api-path";

// tiptap + yjs only work client-side; dynamic import avoids SSR attempting to initialize
const CollabEditor = dynamic(
  () => import("@/components/editor/CollabEditor").then((m) => m.CollabEditor),
  { ssr: false, loading: () => <div className="h-6 bg-bg-deep border border-border animate-pulse" /> }
);

type Submission = {
  id: string;
  user_fingerprint: string;
  display_name: string;
  color: string;
  value: string;
  confidence: number;
  status: "proposed" | "dismissed" | "accepted";
  updated_at: string;
};

type AnswerGroup = {
  value_normalized: string;
  display_value: string;
  agreer_count: number;
  avg_confidence: number;
  team_confidence: number;
  submissions: Array<{
    fingerprint: string;
    name: string;
    color: string;
    confidence: number;
    submission_id: string;
  }>;
};

type Strike = { id: string; submission_id: string; user_fingerprint: string };

type DiscussionMsg = {
  id: string;
  user_fingerprint: string;
  display_name: string;
  color: string;
  body: string;
  created_at: string;
};

export function QuestionCard({
  question,
  me,
  claimer,
  roomFetch,
  template,
  onRemoved,
  onUpdated,
}: {
  question: Question;
  me: Me;
  claimer?: Member;
  roomFetch: RoomFetch;
  template?: NotesTemplate | null;
  onRemoved: () => void;
  onUpdated: (patch: Partial<Question>) => void;
}) {
  const [expanded, setExpanded] = useState(question.status !== "solved");
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [groups, setGroups] = useState<AnswerGroup[]>([]);
  const [strikes, setStrikes] = useState<Strike[]>([]);
  const [showDiscuss, setShowDiscuss] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const mySubmission = submissions.find((s) => s.user_fingerprint === me.fingerprint);

  const loadAnswers = useCallback(async () => {
    const res = await fetch(apiPath(`/api/answers?question_id=${question.id}`)).catch(() => null);
    if (!res?.ok) return;
    const data = (await res.json()) as {
      submissions: Submission[];
      groups: AnswerGroup[];
      strikes: Strike[];
    };
    setSubmissions(data.submissions);
    setGroups(data.groups);
    setStrikes(data.strikes);
  }, [question.id]);

  useEffect(() => { loadAnswers(); }, [loadAnswers]);

  // live-update when other users submit/change/strike. a deleted row comes
  // with nothing but its id, so that is looked up in what's on screen.
  const shown = useRef({ submissions, strikes });
  useEffect(() => {
    shown.current = { submissions, strikes };
  }, [submissions, strikes]);
  useEffect(() => {
    const offs = [
      onRows("answer_submissions", (change) => {
        const ours =
          change.type === "DELETE"
            ? shown.current.submissions.some((s) => s.id === change.id)
            : change.row.question_id === question.id;
        if (ours) loadAnswers();
      }),
      onRows("answer_strikes", (change) => {
        const ours =
          change.type === "DELETE"
            ? shown.current.strikes.some((s) => s.id === change.id)
            : shown.current.submissions.some((s) => s.id === change.row.submission_id);
        if (ours) loadAnswers();
      }),
      onBack(loadAnswers),
    ];
    return () => offs.forEach((off) => off());
  }, [question.id, loadAnswers]);

  // each write reloads this card itself; the live feed keeps everyone else in sync
  async function submitAnswer(value: string, confidence: number) {
    await roomFetch("/api/answers", {
      method: "PUT",
      body: JSON.stringify({ question_id: question.id, value, confidence }),
    });
    await loadAnswers();
  }

  async function clearMyAnswer() {
    await roomFetch(`/api/answers?question_id=${question.id}`, { method: "DELETE" });
    await loadAnswers();
  }

  async function toggleStrike(submissionId: string) {
    await roomFetch("/api/answers/strike", {
      method: "POST",
      body: JSON.stringify({ submission_id: submissionId }),
    });
    await loadAnswers();
  }

  async function lockAnswer(value: string) {
    const res = await roomFetch("/api/answers/lock", {
      method: "POST",
      body: JSON.stringify({ question_id: question.id, value }),
    });
    if (res.ok) onUpdated({ status: "solved", flag: value, solved_at: new Date().toISOString() });
    await loadAnswers();
  }

  async function patchQuestion(patch: Record<string, unknown>) {
    const res = await roomFetch(`/api/questions/${question.id}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
    if (res.ok) {
      const data = (await res.json()) as { question: Question };
      onUpdated(data.question);
    }
  }

  async function removeQuestion() {
    setConfirmDelete(false);
    const res = await roomFetch(`/api/questions/${question.id}`, { method: "DELETE" });
    if (!res.ok) return;
    clearTimer(question.id);
    onRemoved();
  }

  // only a real change is worth telling everyone about. tabbing through the
  // field used to write back what this card last showed, over a teammate's
  // newer number.
  function savePoints(field: HTMLInputElement) {
    const points = Math.min(10000, Math.max(0, Math.round(Number(field.value) || 0)));
    field.value = String(points);
    if (points !== question.points) patchQuestion({ points });
  }

  const user = { name: me.display_name, color: me.color };
  const topGroup = groups.slice().sort((a, b) => b.team_confidence - a.team_confidence)[0];
  const canLock = topGroup && topGroup.team_confidence >= 75 && topGroup.display_value;

  return (
    <article className="panel card-glow transition-colors">
      {/* meta row */}
      <header className="px-3 py-2 border-b border-border flex flex-wrap items-center gap-x-3 gap-y-1.5 font-mono text-[11px]">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="-m-1.5 p-1.5 touch:-m-2.5 touch:p-2.5 flex items-center gap-1 text-text-secondary hover:text-accent-cyan"
          aria-label={expanded ? "Collapse question" : "Expand question"}
          aria-expanded={expanded}
        >
          {expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
        </button>
        <span
          className="status-dot"
          style={{ background: STATUS_COLOR[question.status] }}
          aria-hidden
        />
        <StatusPicker status={question.status} onChange={(s) => patchQuestion({ status: s })} />
        <span className="text-text-dim">·</span>
        <span className="uppercase tracking-wider text-[10px] text-text-dim">
          {DIFFICULTY_LABEL[question.difficulty]}
        </span>
        <label className="flex items-center gap-1 text-text-dim ml-2">
          pts
          <input
            // a new number from a teammate replaces the one shown
            key={question.points}
            type="number"
            inputMode="numeric"
            min={0}
            max={10000}
            defaultValue={question.points}
            onBlur={(e) => savePoints(e.target)}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
            }}
            className="w-14 bg-bg-deep border border-border px-1.5 py-0.5 text-text-primary text-[11px] font-mono"
          />
        </label>
        <QuestionTimer questionId={question.id} solved={question.status === "solved"} />
        <div className="ml-auto flex items-center">
          <ClaimButton claimed={Boolean(question.claimed_by)} by={claimer} me={me} onToggle={(c) => patchQuestion({ claim: c })} />
          <button
            type="button"
            onClick={() => setShowDiscuss((v) => !v)}
            className="text-text-secondary hover:text-accent-cyan p-1.5 touch:p-2.5"
            title="discussion"
            aria-label="Discussion"
            aria-expanded={showDiscuss}
          >
            <MessageSquare size={12} />
          </button>
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            className="text-text-secondary hover:text-accent-red p-1.5 touch:p-2.5"
            title="delete"
            aria-label="Delete question"
          >
            <Trash2 size={12} />
          </button>
        </div>
      </header>

      {expanded && (
        <div className="p-3 space-y-3">
          {/* prompt */}
          <div>
            <Label>Prompt</Label>
            <div className="mt-1 bg-bg-deep border border-border px-2 py-1.5 min-h-[2.25rem] text-[13px]">
              <CollabEditor
                questionId={question.id}
                field="prompt"
                label="Prompt"
                placeholder="what it asks, in your own words"
                user={user}
              />
            </div>
          </div>

          {/* team notes */}
          <div>
            <Label>Team notes / scratchpad</Label>
            <div className="mt-1 bg-bg-deep border border-border px-2 py-1.5 min-h-[3rem] text-[13px]">
              <CollabEditor
                questionId={question.id}
                field="notes"
                label="Team notes"
                placeholder="findings, ideas, useful commands"
                user={user}
                emptyAction={template ? { label: `Insert ${template.title}`, html: template.html } : undefined}
                showStatus
              />
            </div>
          </div>

          {/* answer voting */}
          <AnswerSection
            question={question}
            me={me}
            submissions={submissions}
            groups={groups}
            strikes={strikes}
            onSubmit={submitAnswer}
            onClearMine={clearMyAnswer}
            onStrike={toggleStrike}
            onLock={lockAnswer}
            mySubmission={mySubmission}
            canLock={Boolean(canLock)}
            topGroupValue={topGroup?.display_value ?? ""}
          />

          {/* locked answer view */}
          {question.status === "solved" && question.flag && (
            <div className="px-3 py-2 border border-accent-green/50 bg-accent-green/5 flex items-center gap-3 font-mono text-xs">
              <Lock size={12} className="text-accent-green" />
              <span className="text-text-dim">locked:</span>
              <span className="min-w-0 break-words text-accent-green">{question.flag}</span>
              {question.solved_at && (
                <span className="ml-auto flex-none text-[10px] text-text-dim">
                  {relTime(question.solved_at)}
                </span>
              )}
            </div>
          )}

          {showDiscuss && <Discussion questionId={question.id} roomFetch={roomFetch} />}
        </div>
      )}

      <ConfirmDialog
        open={confirmDelete}
        title="Delete this question?"
        message="Its notes, answers and discussion go with it, for everyone in the room."
        onConfirm={removeQuestion}
        onClose={() => setConfirmDelete(false)}
      />
    </article>
  );
}

// ---------- per-question stopwatch ----------

// lives in this browser only (localStorage), so it's "how long have I been
// on this one", not a team clock. a solved question stops it.
function QuestionTimer({ questionId, solved }: { questionId: string; solved: boolean }) {
  const [state, setState] = useState<TimerState>(() =>
    typeof window === "undefined" ? STOPPED : loadTimer(questionId)
  );
  const [, setTick] = useState(0);

  // re-render once a second while running
  useEffect(() => {
    if (!isRunning(state)) return;
    const id = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [state]);

  useEffect(() => {
    if (!solved) return;
    setState((cur) => {
      if (!isRunning(cur)) return cur;
      const next = pause(cur);
      saveTimer(questionId, next);
      return next;
    });
  }, [solved, questionId]);

  function update(next: TimerState) {
    setState(next);
    saveTimer(questionId, next);
  }

  const ms = elapsed(state);
  const running = isRunning(state);

  return (
    <span
      className="inline-flex items-center gap-0.5"
      title="Your own stopwatch for this question (this browser only)"
      data-timer
    >
      <button
        type="button"
        onClick={() => update(running ? pause(state) : start(state))}
        className="p-1.5 touch:p-2.5 text-text-secondary hover:text-accent-cyan"
        aria-label={running ? "Pause timer" : "Start timer"}
        aria-pressed={running}
      >
        {running ? <Pause size={11} /> : <Play size={11} />}
      </button>
      <span
        className={cn(
          "tabular-nums",
          running ? "text-text-primary" : ms > 0 ? "text-text-secondary" : "text-text-dim"
        )}
      >
        {formatElapsed(ms)}
      </span>
      {!running && ms > 0 && (
        <button
          type="button"
          onClick={() => update(STOPPED)}
          className="p-1.5 touch:p-2.5 text-text-dim hover:text-accent-red"
          aria-label="Reset timer"
        >
          <RotateCcw size={10} />
        </button>
      )}
    </span>
  );
}

// ---------- answer voting ----------

function AnswerSection({
  question,
  me,
  submissions,
  groups,
  strikes,
  onSubmit,
  onClearMine,
  onStrike,
  onLock,
  mySubmission,
  canLock,
  topGroupValue,
}: {
  question: Question;
  me: Me;
  submissions: Submission[];
  groups: AnswerGroup[];
  strikes: Strike[];
  onSubmit: (value: string, confidence: number) => Promise<void>;
  onClearMine: () => Promise<void>;
  onStrike: (submissionId: string) => Promise<void>;
  onLock: (value: string) => Promise<void>;
  mySubmission?: Submission;
  canLock: boolean;
  topGroupValue: string;
}) {
  const [value, setValue] = useState(mySubmission?.value ?? "");
  const [confidence, setConfidence] = useState<number>(mySubmission?.confidence ?? 70);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setValue(mySubmission?.value ?? "");
    setConfidence(mySubmission?.confidence ?? 70);
  }, [mySubmission?.id, mySubmission?.value, mySubmission?.confidence]);

  const strikesBySub = strikes.reduce<Record<string, number>>((acc, s) => {
    acc[s.submission_id] = (acc[s.submission_id] ?? 0) + 1;
    return acc;
  }, {});

  const sortedGroups = groups.slice().sort((a, b) => b.team_confidence - a.team_confidence);
  const leader = sortedGroups[0];

  // says something only when the value is clearly meant to be an NCL flag
  const flag = checkFlagFormat(value);
  const suggestion = flag.kind === "fix" ? flag.suggestion : null;

  async function save() {
    if (!value.trim() || saving) return;
    setSaving(true);
    await onSubmit(value.trim(), confidence);
    setSaving(false);
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <Label className="flex-none">Team confidence</Label>
        {leader ? (
          <span className="min-w-0 truncate font-mono text-[11px] text-text-dim">
            leader: <span style={{ color: confidenceColor(leader.team_confidence) }}>
              {leader.display_value}
            </span>
          </span>
        ) : (
          <span className="font-mono text-[11px] text-text-dim">no answers submitted yet</span>
        )}
        {canLock && question.status !== "solved" && (
          <Button
            size="sm"
            variant="green"
            className="ml-auto flex-none"
            onClick={() => onLock(topGroupValue)}
          >
            <Lock size={12} /> Lock as final
          </Button>
        )}
      </div>

      {leader && (
        <ConfidenceBar value={leader.team_confidence} label={`${leader.agreer_count} agree`} />
      )}

      {/* submission grid */}
      {sortedGroups.length > 0 && (
        <div className="space-y-1 font-mono text-[12px]">
          {sortedGroups.map((g) => (
            <div key={g.value_normalized} className="border border-border">
              <div className="flex items-center gap-2 px-2 py-1 border-b border-border bg-bg-elevated">
                <span
                  className="truncate flex-1"
                  style={{ color: confidenceColor(g.team_confidence) }}
                >
                  {g.display_value || <em className="text-text-dim">(empty)</em>}
                </span>
                <span className="text-[10px] text-text-dim">
                  {g.agreer_count} vote{g.agreer_count === 1 ? "" : "s"}
                </span>
                <span
                  className="font-mono text-[10px] tabular-nums"
                  style={{ color: confidenceColor(g.team_confidence) }}
                >
                  {Math.round(g.team_confidence)}%
                </span>
              </div>
              <ul className="px-2 py-1 space-y-0.5">
                {g.submissions.map((s) => {
                  const strikeCount = strikesBySub[s.submission_id] ?? 0;
                  const mine = s.fingerprint === me.fingerprint;
                  return (
                    <li
                      key={s.submission_id}
                      className={`flex items-center gap-2 text-[11px] ${
                        strikeCount >= 2 ? "opacity-50 line-through" : ""
                      }`}
                    >
                      <span className="status-dot" style={{ background: s.color }} />
                      <span className={mine ? "text-accent-cyan" : "text-text-primary"}>
                        {s.name}{mine && " (you)"}
                      </span>
                      <span className="text-text-dim">· {s.confidence}%</span>
                      {!mine && (
                        <button
                          type="button"
                          onClick={() => onStrike(s.submission_id)}
                          className="ml-auto -my-1 p-1.5 touch:-my-2 touch:p-2.5 inline-flex items-center text-text-dim hover:text-accent-red"
                          title={strikeCount > 0 ? `${strikeCount} strike${strikeCount === 1 ? "" : "s"}` : "mark as wrong"}
                          aria-label={`Mark ${s.name}'s answer as wrong`}
                        >
                          <ShieldX size={11} />
                          {strikeCount > 0 && <span className="ml-1 text-[10px]">{strikeCount}</span>}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      )}

      {/* your submission */}
      <div className="border border-border p-2 space-y-2 bg-bg-deep/60">
        <div className="flex items-center gap-2">
          <span className="status-dot" style={{ background: me.color }} />
          <Label className="text-accent-cyan">Your answer</Label>
          {mySubmission && (
            <button
              type="button"
              onClick={() => onClearMine()}
              className="ml-auto -my-1 py-1.5 text-[10px] text-text-dim hover:text-accent-red flex items-center gap-1"
              title="clear your vote"
            >
              <X size={10} /> clear
            </button>
          )}
        </div>
        <Input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              save();
            }
          }}
          aria-label="Your answer"
          maxLength={2000}
          placeholder="e.g. SKY-ABCD-1234"
          className="text-accent-green"
        />
        {flag.kind === "ok" && (
          <p className="font-mono text-[10px] text-accent-green" data-flag-check="ok">
            well-formed NCL flag
          </p>
        )}
        {flag.kind === "fix" && (
          <p className="font-mono text-[10px] text-accent-amber flex flex-wrap items-center gap-x-2" data-flag-check="fix">
            <span>{flag.hint}</span>
            {suggestion && (
              <button
                type="button"
                onClick={() => setValue(suggestion)}
                className="text-accent-cyan hover:underline decoration-dotted underline-offset-2"
              >
                use {suggestion}
              </button>
            )}
          </p>
        )}
        <div className="flex items-center gap-3">
          <span className="font-mono text-[10px] uppercase tracking-wider text-text-dim">
            confidence
          </span>
          <Slider
            label="Confidence"
            value={[confidence]}
            min={0}
            max={100}
            step={5}
            onValueChange={(v) => setConfidence(v[0] ?? 0)}
            className="flex-1"
          />
          <span
            className="font-mono text-[11px] tabular-nums min-w-[3ch] text-right"
            style={{ color: confidenceColor(confidence) }}
          >
            {confidence}%
          </span>
          <Button size="sm" variant="primary" onClick={save} disabled={saving || !value.trim()}>
            {saving ? "saving…" : mySubmission ? "update" : "submit"}
          </Button>
        </div>
      </div>
    </div>
  );
}

// ---------- status picker ----------

function StatusPicker({
  status,
  onChange,
}: {
  status: Question["status"];
  onChange: (s: Question["status"]) => void;
}) {
  return (
    <select
      value={status}
      aria-label="Status"
      onChange={(e) => onChange(e.target.value as Question["status"])}
      className="bg-transparent text-text-primary font-mono text-[11px]"
    >
      {(["not_started", "in_progress", "solved"] as const).map((s) => (
        <option key={s} value={s} className="bg-bg-panel">
          {STATUS_LABEL[s]}
        </option>
      ))}
    </select>
  );
}

// ---------- claim ----------

function ClaimButton({
  claimed,
  by,
  me,
  onToggle,
}: {
  claimed: boolean;
  by?: Member;
  me: Me;
  onToggle: (claim: boolean) => void;
}) {
  const who = !by ? "a teammate" : by.user_fingerprint === me.fingerprint ? "you" : by.display_name;
  const label = claimed ? `Claimed by ${who}. Release it` : "Claim it (I'm working on it)";
  return (
    <button
      type="button"
      onClick={() => onToggle(!claimed)}
      className={`p-1.5 touch:p-2.5 inline-flex items-center gap-1 ${
        claimed ? "text-accent-cyan" : "text-text-secondary hover:text-accent-cyan"
      }`}
      title={label}
      aria-label={label}
    >
      <Hand size={12} />
      {claimed && <span className="truncate max-w-[7rem]">{who}</span>}
    </button>
  );
}

// ---------- discussion ----------

function Discussion({ questionId, roomFetch }: { questionId: string; roomFetch: RoomFetch }) {
  const [messages, setMessages] = useState<DiscussionMsg[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);
  const [body, setBody] = useState("");
  const list = useRef<HTMLUListElement>(null);
  useTick();

  useEffect(() => {
    let stopped = false;
    async function load() {
      const res = await fetch(apiPath(`/api/discussion?question_id=${questionId}`)).catch(() => null);
      const data = res?.ok ? ((await res.json().catch(() => null)) as { messages: DiscussionMsg[] } | null) : null;
      if (stopped) return;
      setLoadFailed(!data);
      if (data) setMessages(data.messages);
    }
    load();

    const offRows = onRows("discussion_messages", (change) => {
      if (change.type !== "INSERT" || change.row.question_id !== questionId) return;
      const msg = change.row as unknown as DiscussionMsg;
      setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
    });
    const offBack = onBack(load);
    return () => {
      stopped = true;
      offRows();
      offBack();
    };
  }, [questionId]);

  // the newest message is at the bottom of a box that only shows a few
  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [messages.length]);

  async function send() {
    const text = body.trim();
    if (!text) return;
    setBody("");
    const res = await roomFetch("/api/discussion", {
      method: "POST",
      body: JSON.stringify({ question_id: questionId, body: text }),
    });
    if (!res.ok) {
      setBody(text); // give the text back so it isn't lost
      return;
    }
    const data = (await res.json()) as { message: DiscussionMsg };
    setMessages((prev) => (prev.some((m) => m.id === data.message.id) ? prev : [...prev, data.message]));
  }

  return (
    <div className="border-t border-border pt-3">
      <div className="font-mono text-[10px] uppercase tracking-wider text-text-dim mb-2">
        discussion
      </div>
      <ul ref={list} className="space-y-1 max-h-48 overflow-y-auto scroll-thin font-mono text-[12px]">
        {messages.length === 0 && (
          <li className="text-[11px] text-text-dim">
            {loadFailed ? "couldn't load the messages" : "no messages yet"}
          </li>
        )}
        {messages.map((m) => (
          <li key={m.id} className="flex gap-2">
            <span className="status-dot mt-1.5 flex-none" style={{ background: m.color }} />
            <div className="min-w-0">
              <span className="user-ink" style={userInk(m.color)}>{m.display_name}</span>{" "}
              <span className="text-text-dim text-[10px]">{relTime(m.created_at)}</span>
              <div className="text-text-primary whitespace-pre-wrap break-words">{m.body}</div>
            </div>
          </li>
        ))}
      </ul>
      <div className="mt-2 flex gap-2">
        <Input
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
          placeholder="type and hit enter"
          aria-label="Message"
          maxLength={2000}
        />
        <Button size="sm" variant="primary" onClick={send} disabled={!body.trim()} aria-label="Send message">
          <Send size={12} />
        </Button>
      </div>
    </div>
  );
}
