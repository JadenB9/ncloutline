"use client";

import { useEffect, useState } from "react";

// draws a component again every half minute, so "just now" doesn't stay there
// for an hour
export function useTick() {
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((n) => n + 1), 30_000);
    return () => clearInterval(id);
  }, []);
}
