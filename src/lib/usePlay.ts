"use client";
import { useEffect, useRef, useState } from "react";

/** Calls `step` every `ms` while playing. */
export function usePlay(step: () => void, ms: number): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(false);
  const fn = useRef(step);
  useEffect(() => {
    fn.current = step;
  });
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => fn.current(), ms);
    return () => clearInterval(t);
  }, [on, ms]);
  return [on, setOn];
}
