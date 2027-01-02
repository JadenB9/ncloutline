import { HOME } from "@/lib/api-path";

export default function NotFound() {
  return (
    <main className="min-h-screen grid place-items-center px-6">
      <div className="panel shadow-soft p-6 max-w-md w-full space-y-4">
        <h1 className="font-display text-lg font-semibold text-text-primary">This page doesn&apos;t exist</h1>
        <p className="text-sm leading-relaxed text-text-secondary">
          To get into a room, enter its code on the start page.
        </p>
        <a
          href={HOME}
          className="h-10 inline-flex items-center justify-center rounded-sm bg-fill px-4 text-fill-ink text-sm font-semibold hover:bg-fill-hover"
        >
          Go to the start page
        </a>
      </div>
    </main>
  );
}
