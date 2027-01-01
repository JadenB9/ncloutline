"use client";

import { useEffect, useMemo, useSyncExternalStore } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";
import Collaboration from "@tiptap/extension-collaboration";
import CollaborationCursor from "@tiptap/extension-collaboration-cursor";
import { ListChecks } from "lucide-react";
import { getSharedDoc } from "@/lib/shared-doc";

export type CollabEditorProps = {
  // one Y.Doc per question: named fragments inside it hold the prompt and the
  // notes, so one bytea column on the questions table is enough
  questionId: string;
  field: "prompt" | "notes";
  label: string;
  placeholder?: string;
  user: { name: string; color: string };
  // offered under an empty editor: one click drops this html in (a category
  // checklist for the notes, see lib/templates.ts)
  emptyAction?: { label: string; html: string };
  // one of the two editors says how loading and saving go
  showStatus?: boolean;
};

type CursorUser = { name?: unknown; color?: unknown };

// name and colour of a teammate's cursor come from the teammate's browser, and
// the colour ends up in a style attribute. take nothing but a colour there.
function cursorColor(user: CursorUser) {
  return typeof user.color === "string" && /^#[0-9a-f]{6}$/i.test(user.color) ? user.color : "#FFB800";
}

function drawCursor(user: CursorUser) {
  const caret = document.createElement("span");
  caret.className = "collaboration-cursor__caret";
  caret.style.borderColor = cursorColor(user);
  const label = document.createElement("div");
  label.className = "collaboration-cursor__label";
  label.style.backgroundColor = cursorColor(user);
  label.textContent = String(user.name ?? "").slice(0, 24);
  caret.append(label);
  return caret;
}

function drawSelection(user: CursorUser) {
  return { nodeName: "span", class: "ProseMirror-yjs-selection", style: `background-color: ${cursorColor(user)}70` };
}

export function CollabEditor({
  questionId,
  field,
  label,
  placeholder,
  user,
  emptyAction,
  showStatus,
}: CollabEditorProps) {
  const shared = useMemo(() => getSharedDoc(questionId), [questionId]);
  const status = useSyncExternalStore(shared.subscribe, shared.getStatus, shared.getStatus);

  useEffect(() => {
    shared.retain();
    return () => shared.release();
  }, [shared]);

  const editor = useEditor(
    {
      extensions: [
        StarterKit.configure({ history: false }),
        Placeholder.configure({ placeholder: placeholder ?? "" }),
        Collaboration.configure({ document: shared.doc, field }),
        CollaborationCursor.configure({
          provider: shared,
          user,
          render: drawCursor,
          selectionRender: drawSelection,
        }),
      ],
      immediatelyRender: false,
      editorProps: {
        attributes: {
          class: "outline-none",
          role: "textbox",
          "aria-multiline": "true",
          "aria-label": label,
        },
      },
    },
    [shared, field]
  );

  // insertContent goes through the shared Y.Doc, so the whole team gets the
  // checklist, not just this tab
  function insertTemplate() {
    if (!editor || !emptyAction) return;
    editor.chain().focus().insertContent(emptyAction.html).run();
  }

  return (
    <>
      <EditorContent editor={editor} className="tiptap-editor" />
      {emptyAction && editor && status.loaded && editor.isEmpty && (
        <button
          type="button"
          onClick={insertTemplate}
          className="mt-1.5 inline-flex items-center gap-1 font-mono text-[11px] text-accent-cyan hover:underline decoration-dotted underline-offset-2"
        >
          <ListChecks size={12} aria-hidden /> {emptyAction.label}
        </button>
      )}
      {showStatus && (
        <div role="status" className="font-mono text-[11px] text-accent-amber">
          {status.loaded === false && (
            <p className="mt-1.5">
              Couldn&apos;t load what the team wrote.{" "}
              <button type="button" onClick={shared.load} className="text-accent-cyan hover:underline">
                Try again
              </button>
            </p>
          )}
          {status.problem && <p className="mt-1.5">{status.problem}</p>}
        </div>
      )}
    </>
  );
}
