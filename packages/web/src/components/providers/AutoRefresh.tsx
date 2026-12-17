"use client";

import { useEffect } from "react";
import { useSWRConfig } from "swr";

const TEN_MINUTES_MS = 10 * 60 * 1000;

export function AutoRefresh() {
  const { mutate } = useSWRConfig();

  useEffect(() => {
    const timer = setInterval(() => {
      // Revalidate active SWR cache in background without blanking the screen
      mutate(() => true).catch(() => { });
    }, TEN_MINUTES_MS);

    return () => clearInterval(timer);
  }, [mutate]);

  return null;
}
