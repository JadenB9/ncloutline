"use client";

import { Button } from "@/components/ui/button";

// what someone sees when the page itself breaks, instead of a blank one
export default function PageError({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="min-h-screen grid place-items-center px-6">
      <div role="alert" className="panel shadow-soft p-6 max-w-md w-full space-y-4">
        <h1 className="font-display text-lg font-semibold text-text-primary">Something broke on this page</h1>
        <p className="text-sm leading-relaxed text-text-secondary">
          Everything the team saved is still there. Try again, and reload the page if that doesn&apos;t help.
        </p>
        <Button variant="primary" onClick={reset}>
          Try again
        </Button>
      </div>
    </main>
  );
}
