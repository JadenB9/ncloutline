import { RoomEntry } from "@/components/landing/RoomEntry";
import { ThemeToggle } from "@/components/ThemeToggle";
import { NCL_CATEGORIES } from "@/lib/constants";

export default function LandingPage() {
  return (
    <main className="min-h-screen w-full flex flex-col">
      <header className="px-4 sm:px-6 py-3 flex items-center gap-3 border-b border-border/60">
        <span className="font-display text-[15px] font-semibold tracking-tight text-text-primary">
          NCL Arena
        </span>
        <span className="hidden sm:inline text-[13px] text-text-dim">
          National Cyber League practice
        </span>
        <ThemeToggle className="ml-auto" />
      </header>

      <section className="flex-1 flex flex-col items-center justify-center px-6 py-10">
        <div className="text-center max-w-xl animate-rise-in">
          <h1 className="font-display text-4xl font-semibold tracking-tight text-text-primary">
            Practice NCL as a team
          </h1>
          <p className="mt-4 text-[15px] leading-relaxed text-text-secondary">
            Shared notes, answer voting, and live presence for up to seven
            teammates. No accounts: create a room and share the code.
          </p>
        </div>

        <div
          className="w-full max-w-[26rem] mt-8 animate-rise-in"
          style={{ animationDelay: "90ms" }}
        >
          <RoomEntry />
        </div>

        <p
          className="mt-8 max-w-lg text-center text-[13px] leading-relaxed text-text-dim animate-rise-in"
          style={{ animationDelay: "180ms" }}
        >
          Every room starts with the nine NCL categories and wireless:{" "}
          {NCL_CATEGORIES.map((c) => c.name).join(", ")}.
        </p>
      </section>

      <footer className="px-6 py-4 border-t border-border/60 text-[12px] leading-relaxed text-text-dim">
        <p className="mb-2">
          Not affiliated with the National Cyber League. Don&apos;t use it during the
          Individual Game, and don&apos;t paste challenges or answers.
        </p>
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
          <span>Only people with the room code can get in</span>
          <nav aria-label="j4den.com" className="flex gap-4">
            <a href="https://j4den.com/terms" className="hover:text-text-secondary">Terms</a>
            <a href="https://j4den.com/privacy" className="hover:text-text-secondary">Privacy</a>
            <a href="https://j4den.com" className="hover:text-text-secondary">j4den.com</a>
          </nav>
        </div>
      </footer>
    </main>
  );
}
