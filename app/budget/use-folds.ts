"use client";

import { useState } from "react";
import { saveFold } from "@/lib/folds";

// The folded parts of a Plan view, starting from the cookie the server read
export function useFolds(initial: string[]) {
  const [folded, setFolded] = useState(() => new Set(initial));

  function toggle(key: string) {
    const fold = !folded.has(key);
    setFolded((current) => {
      const next = new Set(current);
      if (fold) {
        next.add(key);
      } else {
        next.delete(key);
      }
      return next;
    });
    saveFold(key, fold);
  }

  return { isFolded: (key: string) => folded.has(key), toggle };
}
