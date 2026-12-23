"use client";
import { useState } from "react";
import { Btn, LabFrame, Range, Stats } from "@/components/ui";
import { defragEffort, hint, initDefrag, REGS, runAll, stats, step, type DefragState } from "@/sims/defrag";

const SEED = 7;
const PAGES = 12;

/** Pages of equal blocks, a walk that moves some of them, and how much time Redis may take for it. */
export function MemoryDefragLab() {
  const [seed, setSeed] = useState(SEED);
  const [s, setS] = useState<DefragState>(() => initDefrag(PAGES, 0.35, SEED));
  const [frag, setFrag] = useState(30);
  const [gaps, setGaps] = useState(400);
  const st = stats(s);
  const next = s.order[s.cursor];
  const at = next === undefined ? -1 : s.slabs.findIndex((x) => x?.includes(next));
  const done = at < 0;
  const e = defragEffort(frag, gaps);
  const fresh = (n: number) => (setSeed(n), setS(initDefrag(PAGES, 0.35, n)));
  return (
    <LabFrame id="memory" title="Move the blocks together" onReset={() => (fresh(SEED), setFrag(30), setGaps(400))}>
      <p style={{ margin: 0 }}>Each box is one page with room for {REGS} blocks of the same size. Many keys were deleted, so there are gaps everywhere. Redis now checks one block after the other.</p>
      <div className="row">
        <Btn kind="primary" onClick={() => setS(step(s))} disabled={done}>
          Check the next block
        </Btn>
        <Btn onClick={() => setS(runAll(s))} disabled={done}>
          Check all blocks
        </Btn>
        <Btn onClick={() => fresh(seed + 1)}>Start with other gaps</Btn>
      </div>
      <Stats
        items={[
          ["Pages in use", `${st.held} of ${PAGES}`, st.held < PAGES ? "good" : undefined],
          ["Blocks with data", st.live],
          ["Blocks moved", s.hits],
          ["Blocks that stayed", s.misses],
        ]}
      />
      <div className="heap" role="img" aria-label={`${st.held} pages in use, ${st.live} blocks with data.`}>
        {s.slabs.map((slab, i) => (
          <div key={i}>
            <span className="small muted">
              page {i + 1}
              {i === s.cur ? ", new blocks" : ""}
            </span>
            <div className={`pg ${slab ? "" : "freed"} ${i === s.cur ? "cur" : ""}`}>
              {Array.from({ length: REGS }, (_, r) => {
                const b = slab?.[r] ?? null;
                return <i key={r} className={b === null ? "off" : b === next ? "next" : ""} />;
              })}
            </div>
          </div>
        ))}
      </div>
      <p style={{ margin: 0 }} aria-live="polite">
        {s.last && <>Last step: {s.last} </>}
        {done ? "All blocks are checked." : `Next is the block on page ${at + 1} that has another colour. ${hint(s, at).move ? "Will it move?" : "Will it stay?"}`}
      </p>
      <p className="small muted" style={{ margin: 0 }}>
        The page with the thick border is the one where new blocks go. A dashed page is empty and goes back to the operating system.
      </p>
      <h4 style={{ margin: 0 }}>Does Redis start this work at all?</h4>
      <div className="row end">
        <Range label="Gaps, compared with the data" value={frag} min={0} max={120} step={5} unit="%" onChange={setFrag} />
        <Range label="Gaps in total" value={gaps} min={0} max={1000} step={20} unit=" MB" onChange={setGaps} />
      </div>
      <p style={{ margin: 0 }} className={e.starts ? "verdict ok" : "verdict no"} aria-live="polite">
        {e.starts ? `Yes. It may use about ${e.cpu}% of the time of the main thread: half a millisecond of work, then a break of about ${e.delayMs} ms.` : `No. ${e.reason}`}
      </p>
    </LabFrame>
  );
}
