"use client";

import { apiPath } from "@/lib/api-path";

// one socket to the room for everything that happens in it: the rows teammates
// change, and what they type into the notes. the components pick out what they
// care about.

export type LiveTable =
  | "sections"
  | "questions"
  | "answer_submissions"
  | "answer_strikes"
  | "discussion_messages"
  | "activity_events"
  | "room_members";

export type RowChange =
  | { type: "INSERT" | "UPDATE"; row: Record<string, unknown> & { id: string } }
  | { type: "DELETE"; id: string };

export type DocEvent = "message" | "awareness" | "reload";

// a connection can die without a word (a phone in a tunnel, a laptop that
// slept). the server answers every ping, so a missing answer gives it away.
const PING_MS = 25_000;
const ANSWER_MS = 8_000;
const RETRY_MS = [500, 1_000, 3_000, 8_000, 15_000];

type Timer = ReturnType<typeof setTimeout>;

let socket: WebSocket | null = null;
let wanted = false;
let up = false;
let wasUp = false;
let failures = 0;
let retry: Timer | undefined;
let pinging: Timer | undefined;
let unanswered: Timer | undefined;

const rowListeners = new Map<LiveTable, Set<(change: RowChange) => void>>();
const docListeners = new Map<string, (event: DocEvent, data: string) => void>();
const linkListeners = new Set<(up: boolean) => void>();
const backListeners = new Set<() => void>();

export function onRows(table: LiveTable, fn: (change: RowChange) => void) {
  const set = rowListeners.get(table) ?? new Set();
  rowListeners.set(table, set);
  set.add(fn);
  return () => {
    set.delete(fn);
  };
}

// the connection was gone for a while. nothing that happened in between is
// sent again, so load it anew.
export function onBack(fn: () => void) {
  backListeners.add(fn);
  return () => {
    backListeners.delete(fn);
  };
}

// every time the connection comes or goes, and right away when it's there
export function onLink(fn: (up: boolean) => void) {
  linkListeners.add(fn);
  if (up) fn(true);
  return () => {
    linkListeners.delete(fn);
  };
}

// what the others send about the notes of one question
export function onDoc(question: string, fn: (event: DocEvent, data: string) => void) {
  docListeners.set(question, fn);
  return () => {
    if (docListeners.get(question) === fn) docListeners.delete(question);
  };
}

export function sendDoc(question: string, event: DocEvent, data = "") {
  if (up) socket?.send(JSON.stringify({ doc: question, event, data }));
}

function receive(text: string) {
  const message = JSON.parse(text);
  if (message.doc) docListeners.get(message.doc)?.(message.event, message.data);
  else rowListeners.get(message.table)?.forEach((fn) => fn(message));
}

function open() {
  clearTimeout(retry);
  const ws = new WebSocket(new URL(apiPath("/api/live"), window.location.href.replace(/^http/, "ws")).href);
  socket = ws;
  ws.onopen = () => {
    if (ws !== socket) return;
    up = true;
    failures = 0;
    pinging = setInterval(ping, PING_MS);
    linkListeners.forEach((fn) => fn(true));
    if (wasUp) backListeners.forEach((fn) => fn());
    wasUp = true;
  };
  ws.onmessage = ({ data }) => {
    if (ws !== socket) return;
    clearTimeout(unanswered);
    unanswered = undefined;
    if (data !== "pong") receive(data);
  };
  ws.onclose = () => {
    if (ws === socket) lost();
  };
}

function lost() {
  const old = socket;
  socket = null;
  clearInterval(pinging);
  clearTimeout(unanswered);
  unanswered = undefined;
  old?.close();
  if (up) {
    up = false;
    linkListeners.forEach((fn) => fn(false));
  }
  // not everybody at the same moment when it was the server that went away
  if (wanted) retry = setTimeout(open, RETRY_MS[Math.min(failures++, RETRY_MS.length - 1)]! * (0.5 + Math.random()));
}

function ping() {
  if (!up || unanswered) return;
  socket?.send("ping");
  unanswered = setTimeout(lost, ANSWER_MS);
}

// back in front, or back on the network: don't wait for the next try
function wake() {
  if (document.hidden) return;
  if (up) ping();
  else if (!socket) open();
}

export function connectRoom() {
  wanted = true;
  wasUp = false;
  open();
  document.addEventListener("visibilitychange", wake);
  window.addEventListener("online", wake);
  return () => {
    wanted = false;
    clearTimeout(retry);
    document.removeEventListener("visibilitychange", wake);
    window.removeEventListener("online", wake);
    lost();
  };
}
