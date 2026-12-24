import { LAYERS, type Layer } from "@/data/architecture/types.ts";

/** A small sign for each group, so that colour is never the only difference. */
const SIGN: Record<Layer, string> = {
  access: "M1 5h10M8 2l3 3-3 3M11 9H1M4 6L1 9l3 3",
  engine: "M6 1.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9zM6 3.5V6l2 1.5",
  keyspace: "M1.5 2h9v8h-9zM1.5 6h9M5 2v8",
  types: "M1 1.5h4v4H1zM7 1.5h4v4H7zM1 7.5h4v3H1zM7 7.5h4v3H7z",
  memory: "M2 3h8v6H2zM4 1v2M8 1v2M4 9v2M8 9v2",
  disk: "M1 3c0-2 10-2 10 0v6c0 2-10 2-10 0zM1 3c0 2 10 2 10 0",
  servers: "M6 1.5v3M6 4.5L2.5 8M6 4.5L9.5 8M1 8h3v3H1zM8 8h3v3H8z",
  programs: "M4 2L1 6l3 4M8 2l3 4-3 4",
};
export const Glyph = ({ layer }: { layer: Layer }) => (
  <svg className="arch-glyph" width="13" height="13" viewBox="0 0 12 12" aria-hidden>
    <path d={SIGN[layer]} fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
export const Tag = ({ layer }: { layer: Layer }) => (
  <span className={`arch-tag l-${layer}`}>
    <Glyph layer={layer} />
    {LAYERS[layer].name}
  </span>
);
