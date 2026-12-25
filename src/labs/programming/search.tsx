"use client";
import { IndexBench } from "./search-index";
import { Semantic } from "./search-semantic";
import { TextBench } from "./search-text";
import { HybridBench, VectorBench } from "./search-vectors";

export function SearchLab({ variant = "" }: { variant?: string }) {
  if (variant === "text") return <TextBench />;
  if (variant === "vector") return <VectorBench />;
  if (variant === "hybrid") return <HybridBench />;
  return variant === "semantic" ? <Semantic /> : <IndexBench />;
}
