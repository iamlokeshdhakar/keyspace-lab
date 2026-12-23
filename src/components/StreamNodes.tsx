"use client";
import { show } from "@/components/views";
import { entryBytes, entryElements, idText, live, masterElements, nodeBytes, type StreamNode, type StreamVal } from "@/engine/ext/stream-model";

/** What each element of an entry is, in the order streamAppendItem writes them. */
function names(n: StreamNode, same: boolean, count: number): string[] {
  const nf = same ? count - 4 : (count - 5) / 2;
  const body = same ? n.fields.map((f) => `value of ${show(f, 10)}`) : ["fields", ...Array.from({ length: nf }, (_, i) => [`field ${i + 1}`, `value ${i + 1}`]).flat()];
  return ["flags", "time +", "number +", ...body, "length"];
}

function Row({ label, items, captions, dead = false, alt = () => false }: { label: string; items: string[]; captions: string[]; dead?: boolean; alt?: (i: number) => boolean }) {
  return (
    <div className={`st-row ${dead ? "dead" : ""}`}>
      <span className="cap">{label}</span>
      <div className="lp">
        {items.slice(0, 14).map((x, i) => (
          <div key={i} className={captions[i]?.startsWith("value") ? "" : alt(i) ? "alt" : "sys"}>
            <span>{show(x, 16) || '""'}</span>
            <small>{captions[i]}</small>
          </div>
        ))}
        {items.length > 14 && <div className="sys">{items.length - 14} more</div>}
      </div>
    </div>
  );
}

const SHOWN = 6;
/** The nodes of a stream: one listpack per radix tree key, with its master entry on top. */
export function StreamNodes({ s, all = false }: { s: StreamVal; all?: boolean }) {
  if (!s.nodes.length) return <p className="muted">The stream has no entries now. The key is still there, because Redis has to remember the last ID.</p>;
  const nodes = all ? s.nodes : s.nodes.slice(-4);
  return (
    <div className="stack">
      {nodes.length < s.nodes.length && <p className="muted small" style={{ margin: 0 }}>{s.nodes.length - nodes.length} older {s.nodes.length - nodes.length === 1 ? "block isn't" : "blocks aren't"} in the picture.</p>}
      {nodes.map((n) => {
        const alive = live(n);
        const gone = n.entries.length - alive;
        const master = masterElements(n);
        return (
          <div key={idText(n.master)} className="qnode st-node" tabIndex={0} role="group" aria-label={`Block ${idText(n.master)}`}>
            <span className="cap">
              Block from <b className="mono">{idText(n.master)}</b>: {alive} {alive === 1 ? "entry" : "entries"}{gone ? `, ${gone} deleted` : ""}, {nodeBytes(n)} bytes
            </span>
            <Row label="Start of the block (master entry)" items={master} captions={["entries", "deleted", "fields", ...n.fields.map(() => "field name"), "end"]} alt={(i) => i > 2 && i < master.length - 1} />
            {n.entries.length > SHOWN && <p className="muted small" style={{ margin: 0 }}>{n.entries.length - SHOWN} older entries in this block</p>}
            {n.entries.slice(-SHOWN).map((e) => {
              const items = entryElements(n, e);
              return <Row key={idText(e.id)} label={`${idText(e.id)}, ${entryBytes(n, e)} bytes${e.deleted ? ", deleted" : ""}`} items={items} captions={names(n, e.same, items.length)} dead={e.deleted} alt={(i) => !e.same && i > 3 && i % 2 === 0 && i < items.length - 1} />;
            })}
          </div>
        );
      })}
    </div>
  );
}
