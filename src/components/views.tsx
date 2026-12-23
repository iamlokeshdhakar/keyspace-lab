"use client";
import type { Dict } from "@/engine/dict";
import type { KV, MiniRedis } from "@/engine/redis";
import { fmtBytes, intsetWidth, kvobjBase, LP_EOF, LP_HDR, lpBytes, lpEntry, sdsHdrSize, sdsReqType, sizeClass } from "@/engine/sizes";
import type { SkipList, TraceHop } from "@/engine/skiplist";
import { fmtDouble, fromBytes } from "@/engine/util";
import { size, type Inner, type Leaf, type ZNode, type ZTree } from "@/engine/zbtree";
import { Fragment, type ReactNode } from "react";
import { StreamNodes } from "./StreamNodes";

/** One printable character per byte, or two hex digits. */
const face = (c: string) => {
  const n = c.charCodeAt(0);
  return n >= 33 && n <= 126 ? c : n === 32 ? "␣" : n.toString(16).padStart(2, "0");
};
export const show = (s: string, max = 24) => {
  const t = fromBytes(s);
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};

/** One sentence that says how to read a picture. */
function How({ children }: { children: ReactNode }) {
  return (
    <p className="small muted" style={{ margin: "0 0 8px" }}>
      {children}
    </p>
  );
}
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en")} ${n === 1 ? one : many}`;

/** `n` bytes of one kind. `at` draws byte number i, so a long value costs nothing until it is shown. */
type Seg = { cls: string; n: number; at: (i: number) => string; name: string };
const HEAD = 120;
const TAIL = 16;
function Alloc({ title, segs, size, asked }: { title: string; segs: Seg[]; size: number; asked?: number }) {
  const total = segs.reduce((n, s) => n + s.n, 0);
  const cut = total > HEAD + TAIL + 8 ? total - HEAD - TAIL : 0;
  const cell = (pos: number) => {
    let i = pos;
    for (const s of segs) {
      if (i < s.n)
        return (
          <span key={pos} className={`byte ${s.cls}`} title={`${s.name}, byte ${i + 1} of ${s.n}`}>
            {s.at(i)}
          </span>
        );
      i -= s.n;
    }
    return null;
  };
  const cells = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => cell(from + i));
  return (
    <div className="alloc">
      <div className="alloc-h">
        <b>{title}</b>
        <span>
          {asked === undefined ? `a block of ${plural(size, "byte")}` : `Redis asked for ${plural(asked, "byte")} and got a block of ${size.toLocaleString("en")}`}
        </span>
      </div>
      <div className="bytes" role="img" aria-label={`${title}: ${segs.filter((s) => s.n).map((s) => `${s.name}, ${plural(s.n, "byte")}`).join("; ")}`}>
        {cells(0, cut ? HEAD : total)}
        {cut > 0 && <span className="byte more">… {plural(cut, "more byte")} …</span>}
        {cut > 0 && cells(total - TAIL, total)}
      </div>
    </div>
  );
}

const run = (cls: string, name: string, n: number, c = ""): Seg => ({ cls, name, n: Math.max(0, n), at: () => c });
const text = (cls: string, name: string, s: string): Seg => ({ cls, name, n: s.length, at: (i) => face(s[i]) });
const ZERO = run("nul", "Zero byte that marks the end", 1, "\\0");

/** The bytes of a string key: one block when the value is embedded, two when it is raw. */
export function StringBytes({ kv }: { kv: KV }) {
  const v = kv.value;
  if (v.type !== "string") return null;
  const kt = sdsReqType(kv.key.length);
  const expire = kv.expireAt !== null || kv.key.length >= 128;
  const int = v.enc === "int";
  const head: Seg[] = [
    ...(expire ? [run("exp", "Time when the key expires", 8, "T")] : []),
    run("obj", "Object header", int ? 8 : 16, "·"),
    ...(int ? [run("val", "The number, inside the object header", 8, "n")] : []),
    run("khdr", "Notes about the key", 1, "t"),
    run("khdr", "Length of the key", sdsHdrSize(kt), "#"),
    text("key", "Key", kv.key),
    ZERO,
  ];
  const base = kvobjBase(kv.key.length, kv.expireAt !== null);
  if (v.enc !== "raw" || !v.sds) {
    const emb: Seg[] = int ? [] : [run("vhdr", "Length of the value", 1, "#"), run("vhdr", "Room for the value", 1, "+"), run("vhdr", "Type of the value's header", 1, "t"), text("val", "Value", v.s), ZERO];
    const asked = base + (int ? 0 : v.s.length + 4);
    const size = sizeClass(asked);
    return (
      <div>
        <How>Each box is one byte of memory. {int ? "The number needs no block of its own: it sits inside the object header." : "The key and the value share one block."}</How>
        <Alloc title={int ? "One block: header with the number, and key" : "One block: header, key and value"} asked={asked} size={size} segs={[...head, ...emb, run("free", "Not used", size - asked)]} />
        <ByteLegend expire={expire} int={int} len={int ? undefined : v.s.length} room={int ? undefined : v.s.length} />
      </div>
    );
  }
  const s = v.sds;
  const h = sdsHdrSize(s.type);
  const size = sizeClass(base);
  const w = (h - 1) / 2;
  return (
    <div>
      <How>Each box is one byte of memory. The value has a block of its own. The object header holds the address of that block.</How>
      <Alloc title="Block 1: header and key" asked={base} size={size} segs={[...head, run("free", "Not used", size - base)]} />
      <Alloc
        title={`Block 2: the value (header type sdshdr${s.type})`}
        size={s.bytes}
        segs={[
          ...(s.type === 5 ? [run("vhdr", "Length of the value", 1, "#")] : [run("vhdr", "Length of the value", w, "#"), run("vhdr", "Room for the value", w, "+"), run("vhdr", "Type of the value's header", 1, "t")]),
          text("val", "Value", v.s),
          ZERO,
          run("free", s.type === 5 ? "Not used" : "Free room", s.bytes - h - 1 - s.len),
        ]}
      />
      <ByteLegend expire={expire} len={s.len} room={s.type === 5 ? undefined : s.alloc} />
    </div>
  );
}
function L({ v, children }: { v: string; children: ReactNode }) {
  return (
    <span>
      <i style={{ background: `var(${v})` }} />
      {children}
    </span>
  );
}
function ByteLegend({ expire, int = false, len, room }: { expire: boolean; int?: boolean; len?: number; room?: number }) {
  return (
    <div className="legend">
      {expire && <L v="--fail-soft">T: when the key expires</L>}
      <L v="--server-soft">object header: type, encoding, last use{int ? "" : ", address of the value"}</L>
      <L v="--network-soft">
        # length{len === undefined ? " of the key" : ` (value: ${len.toLocaleString("en")})`}
        {room === undefined ? "" : `, + room for text (${room.toLocaleString("en")})`}, t type and notes
      </L>
      <L v="--client-soft">key</L>
      <L v="--memory-soft">{int ? "the number, as 8 bytes" : "value"}</L>
      <span>
        <i style={{ background: "var(--panel-2)" }} />
        \0 end of a text
      </span>
      <span>
        <i style={{ border: "1px dashed var(--line-strong)" }} />
        free
      </span>
    </div>
  );
}

/** What an entry holds, in one word. */
const what = (kind: string) => (kind.endsWith("str") ? "text" : "number");
/** `group` frames the first of every so many entries, such as each field of a hash. `names` says what they are. */
export function Listpack({ items, pairs = false, group = pairs ? 2 : 0, names }: { items: string[]; pairs?: boolean; group?: number; names?: string[] }) {
  const LIMIT = 40;
  const all = lpBytes(items);
  return (
    <div>
      <How>
        This is one block of memory with all entries next to each other. The small text says how many bytes an entry takes.
        {names && ` Each box with a frame is a ${names[0]}. After it ${names.length > 2 ? "come" : "comes"} its ${names.slice(1).join(" and its ")}.`}
      </How>
      <div className="lp">
        <div className="sys">
          <span>header</span>
          <small>{LP_HDR} bytes</small>
        </div>
        {items.slice(0, LIMIT).map((s, i) => {
          const e = lpEntry(s);
          return (
            <div key={i} className={group && i % group === 0 ? "alt" : ""} title={`${plural(e.encoding, "byte")} for the type and length, ${plural(e.data, "byte")} of data, ${plural(e.backlen, "byte")} for the back length`}>
              <span>{show(s) || '""'}</span>
              <small>
                {plural(e.total, "byte")}, {what(e.kind)}
              </small>
            </div>
          );
        })}
        {items.length > LIMIT && <div className="sys">{plural(items.length - LIMIT, "more entry", "more entries")}</div>}
        <div className="sys">
          <span>end</span>
          <small>{plural(LP_EOF, "byte")}</small>
        </div>
      </div>
      <p className="small muted" style={{ margin: "8px 0 0" }}>
        Header {LP_HDR} + {items.length === 1 ? "entry" : "entries"} {(all - LP_HDR - LP_EOF).toLocaleString("en")} + end {LP_EOF} = {all.toLocaleString("en")} bytes.
      </p>
    </div>
  );
}

/** A list as its user sees it: values in a row with their positions, counted from both ends. */
export function ListRow({ items, lit = null }: { items: string[]; lit?: readonly [number, number] | null }) {
  const cut = items.length > 14 ? items.length - 12 : 0;
  const shown = items.map((s, i) => [s, i] as const).filter(([, i]) => !cut || i < 8 || i >= items.length - 4);
  return (
    <div>
      <How>The number above a value is its position from the front. The number below counts from the back.</How>
      <ol className="positions" aria-label="The list from front to back">
        {shown.map(([s, i]) => (
          <Fragment key={i}>
            {cut > 0 && i === items.length - 4 && <li className="more">{plural(cut, "more value")}</li>}
            <li className={lit && i >= lit[0] && i <= lit[1] ? "lit" : ""}>
              <small>{i}</small>
              <b>{show(s, 12) || '""'}</b>
              <small>{i - items.length}</small>
            </li>
          </Fragment>
        ))}
      </ol>
    </div>
  );
}

export function Quicklist({ nodes }: { nodes: string[][] }) {
  // A very long list has thousands of nodes. The ends are what the commands touch.
  const cut = nodes.length > 14 ? nodes.length - 12 : 0;
  const shown = nodes.map((n, i) => [n, i] as const).filter(([, i]) => !cut || i < 8 || i >= nodes.length - 4);
  return (
    <div>
      <How>Each frame is one node: a block that holds some of the values. The arrows ⇄ mean that each node knows its two neighbours.</How>
      <div className="quick">
        <span className="arrow">front (head) →</span>
        {shown.map(([n, i]) => (
          <Fragment key={i}>
            {i > 0 && (
              <span className="arrow" aria-hidden>
                ⇄
              </span>
            )}
            {cut > 0 && i === nodes.length - 4 && (
              <>
                <span className="arrow">{plural(cut, "more node")}</span>
                <span className="arrow" aria-hidden>
                  ⇄
                </span>
              </>
            )}
            <div className="qnode">
              <span className="cap">
                node {i + 1}: {plural(n.length, "value")}, {plural(lpBytes(n), "byte")}
              </span>
              <div className="lp">
                {n.slice(0, 16).map((s, j) => (
                  <div key={j}>
                    <span>{show(s, 14) || '""'}</span>
                  </div>
                ))}
                {n.length > 16 && <div className="sys">{plural(n.length - 16, "more value")}</div>}
              </div>
            </div>
          </Fragment>
        ))}
        <span className="arrow">← back (tail)</span>
      </div>
    </div>
  );
}

export function DictTables({ dict, label, hit }: { dict: Dict<unknown>; label?: (e: { key: string; val: unknown }) => string; hit?: string }) {
  const tables = [0, 1] as const;
  return (
    <div>
      <How>
        Each row is one bucket, with its number on the left. An arrow joins entries that share a bucket.
        {dict.rehashing && " There are two tables now. The marked row is the next bucket that moves to the new table."}
      </How>
      <div className="dict">
        {tables
          .filter((t) => dict.ht[t].length > 0)
          .map((t) => (
            <div key={t}>
              <p className="cap">
                {dict.rehashing ? (t === 0 ? "Old table" : "New table") : "Table"}: {plural(dict.ht[t].length, "bucket")}, {plural(dict.used[t], "entry", "entries")}
              </p>
              {dict.ht[t].slice(0, 32).map((b, i) => (
                <div key={i} className={`bucket ${t === 0 && dict.rehashing ? (i === dict.rehashidx ? "cur" : i < dict.rehashidx ? "moved" : "") : ""}`}>
                  <span className="i">{i}</span>
                  {b.length === 0 ? (
                    <span className="nil">{t === 0 && dict.rehashing && i < dict.rehashidx ? "moved" : "empty"}</span>
                  ) : (
                    b.map((e, j) => (
                      <Fragment key={e.key}>
                        {j > 0 && <span aria-hidden>→</span>}
                        <span className={`ent ${hit === e.key ? "hit" : ""}`}>{label ? label(e) : show(e.key)}</span>
                      </Fragment>
                    ))
                  )}
                </div>
              ))}
              {dict.ht[t].length > 32 && <p className="small muted">and {plural(dict.ht[t].length - 32, "more bucket")}</p>}
            </div>
          ))}
      </div>
    </div>
  );
}

export function Intset({ ints, width }: { ints: bigint[]; width?: number }) {
  const w = width ?? ints.reduce((m, v) => Math.max(m, intsetWidth(v)), 2);
  return (
    <div>
      <How>Each box is one member. They are sorted, from small to large, and all boxes have the same size: {w} bytes.</How>
      <div className={`ints w${w}`}>
        {ints.slice(0, 60).map((v) => (
          <span key={String(v)}>{String(v)}</span>
        ))}
        {ints.length > 60 && <span>{ints.length - 60} more</span>}
      </div>
      <p className="small muted" style={{ margin: "8px 0 0" }}>
        Header 8 + {plural(ints.length, "member")} × {w} = {(8 + w * ints.length).toLocaleString("en")} bytes.
      </p>
    </div>
  );
}

/** Lanes top to bottom, nodes left to right. `trace` lights the path of a search. */
export function SkipLanes({ zsl, trace = [], upto = Infinity, found }: { zsl: SkipList; trace?: TraceHop[]; upto?: number; found?: string }) {
  const nodes = zsl.toArray();
  const hops = trace.slice(0, upto);
  const on = new Set<string>();
  const peek = new Set<string>();
  const index = new Map([[0, -1], ...nodes.map((n, i) => [n.id, i] as [number, number])]);
  const lit = new Set<string>();
  for (const h of hops) {
    on.add(`${h.from}:${h.level}`);
    if (h.to === null) continue;
    if (h.moved) {
      on.add(`${h.to}:${h.level}`);
      for (let i = (index.get(h.from) ?? -1) + 1; i <= (index.get(h.to) ?? -1); i++) lit.add(`${i}:${h.level}`);
    } else peek.add(`${h.to}:${h.level}`);
  }
  const rows = Array.from({ length: zsl.level }, (_, i) => zsl.level - 1 - i);
  return (
    <div>
      <How>Each column is one member, in the order of the scores. +3 means that this arrow jumps 3 places to the right. &quot;end&quot; means that nothing comes after it.</How>
      <div className="sl" tabIndex={0} role="group" aria-label={`Skip list with ${plural(nodes.length, "member")} on ${plural(zsl.level, "level")}`}>
      <table>
        <tbody>
          {rows.map((l) => (
            <tr key={l}>
              <th scope="row">level {l + 1}</th>
              <td>
                <span className={`cell head ${on.has(`0:${l}`) ? "on" : ""}`}>
                  {zsl.header.level[l].forward ? `+${zsl.header.level[l].span}` : "end"}
                </span>
              </td>
              {nodes.map((n, i) => (
                <td key={n.id} className={lit.has(`${i}:${l}`) ? "lit" : ""}>
                  {n.level[l] && (
                    <span className={`cell ${on.has(`${n.id}:${l}`) ? "on" : peek.has(`${n.id}:${l}`) ? "peek" : ""}`} title={n.level[l].forward ? `${show(n.ele)}, level ${l + 1}: the next member on this level is ${plural(n.level[l].span, "place")} ahead` : `${show(n.ele)}, level ${l + 1}: no member comes after it on this level`}>
                      {n.level[l].forward ? `+${n.level[l].span}` : "end"}
                    </span>
                  )}
                </td>
              ))}
            </tr>
          ))}
          <tr className="base">
            <td />
            <td>start</td>
            {nodes.map((n) => (
              <td key={n.id}>
                <b style={found === n.ele ? { color: "var(--accent)" } : undefined}>{show(n.ele, 10)}</b>
                {fmtDouble(n.score)}
              </td>
            ))}
          </tr>
        </tbody>
      </table>
      </div>
    </div>
  );
}

/** Pages top to bottom, sorted left to right. `path` lights the pages an operation read, `hit` a member. */
export function TreePages({ tree, path = [], hit = [], max = 28 }: { tree: ZTree; path?: ZNode[]; hit?: string[]; max?: number }) {
  const leaves = tree.leaves();
  if (!tree.root) return <p className="muted">The tree is empty.</p>;
  const shown = new Set<ZNode>(leaves.length <= max ? leaves : [...leaves.slice(0, max - 2), ...leaves.slice(-2)]);
  return (
    <div>
      <How>{tree.root.leaf ? "This is one block of memory (a leaf). It holds the members with their scores, in order." : "Each box is one block of memory. The blocks at the bottom (leaves) hold the members with their scores, in order. A block above them says how many members are in each block below it, and their highest score."}</How>
      <div className="bt" tabIndex={0} role="group" aria-label={`B+ tree with ${plural(tree.length, "member")} in ${plural(leaves.length, "leaf", "leaves")}`}>
      <Page n={tree.root} lit={new Set(path)} hit={new Set(hit)} shown={shown} />
      </div>
    </div>
  );
}
interface PageProps {
  lit: Set<ZNode>;
  hit: Set<string>;
  shown: Set<ZNode>;
}
const anyShown = (n: ZNode, shown: Set<ZNode>): boolean => (n.leaf ? shown.has(n) : n.kids.some((k) => anyShown(k, shown)));
function Page({ n, ...p }: { n: ZNode } & PageProps) {
  return n.leaf ? <LeafPage n={n} {...p} /> : <InnerPage n={n} {...p} />;
}
function InnerPage({ n, ...p }: { n: Inner } & PageProps) {
  const kids = n.kids.filter((k) => anyShown(k, p.shown));
  const cut = n.kids.length - kids.length;
  return (
    <div className="bt-sub">
      <div className={`bt-inner ${p.lit.has(n) ? "on" : ""}`}>
        <small>{plural(size(n), "member")} below</small>
        <div>
          {n.kids.slice(0, 12).map((k, i) => (
            <span key={k.leaf ? `l${k.id}` : `i${k.id}`} title={`Block ${i + 1} below: ${plural(n.counts[i], "member")}, highest score ${fmtDouble(n.maxes[i])}`}>
              <b>{n.counts[i]}</b>≤ {fmtDouble(n.maxes[i])}
            </span>
          ))}
          {n.kids.length > 12 && <span>{n.kids.length - 12} more</span>}
        </div>
      </div>
      <div className="bt-kids">
        {kids.map((k) => (
          <Page key={k.leaf ? `l${k.id}` : `i${k.id}`} n={k} {...p} />
        ))}
        {cut > 0 && <span className="bt-cut">{plural(cut, "more block")}</span>}
      </div>
    </div>
  );
}
function LeafPage({ n, lit, hit }: { n: Leaf } & PageProps) {
  const LIMIT = 12;
  const cut = n.items.length - LIMIT;
  const items = cut <= 0 ? n.items : n.items.filter((x, i) => i < LIMIT / 2 || i >= n.items.length - LIMIT / 2 || hit.has(x.ele)).slice(0, LIMIT + 4);
  return (
    <div className={`bt-leaf ${lit.has(n) ? "on" : ""}`}>
      <small>
        leaf {n.id}: {plural(n.items.length, "member")}
      </small>
      {items.map((x) => (
        <span key={x.ele} className={hit.has(x.ele) ? "hit" : ""}>
          <b>{fmtDouble(x.score)}</b> {show(x.ele, 12)}
        </span>
      ))}
      {cut > 0 && <span className="muted">and {n.items.length - items.length} more between them</span>}
    </div>
  );
}

/** A compact hash: the shared names once, then this key's values in the same order. */
export function TemplateHash({ tmpl, values, packed }: { tmpl: { id: number; fields: string[] }; values: string[]; packed: boolean }) {
  return (
    <div className="stack">
      <div>
        <p className="cap">Template {tmpl.id}: the field names. Redis stores them once, for all keys that use them</p>
        <div className="chips">
          {tmpl.fields.slice(0, 40).map((f) => (
            <span key={f} className="chip">
              {show(f, 16)}
            </span>
          ))}
        </div>
      </div>
      <div>
        <p className="cap">This key: {packed ? "the number of the template, then its values, in one block" : "one address for each value, and each value in a block of its own"}</p>
        {packed ? (
          <Listpack items={[String(tmpl.id), ...values]} />
        ) : (
          <div className="chips">
            {values.slice(0, 40).map((v, i) => (
              <span key={tmpl.fields[i]} className="chip">
                {show(v, 16)}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/** Picks the right picture for any value. */
export function ValueView({ kv }: { kv: KV }) {
  const v = kv.value;
  if (v.type === "string") return <StringBytes kv={kv} />;
  if (v.type === "list") return v.enc === "listpack" ? <Listpack items={v.items} /> : <Quicklist nodes={v.nodes} />;
  if (v.type === "hash" && (v.enc === "template-listpack" || v.enc === "template-array")) return <TemplateHash tmpl={v.tmpl} values={v.values} packed={v.enc === "template-listpack"} />;
  if (v.type === "hash" && v.enc === "listpackex") return <Listpack items={v.pairs.flatMap(([f, x]) => [f, x, String(v.ttl.get(f) ?? 0)])} group={3} names={["field name", "value", "expiry time (0 means none)"]} />;
  if (v.type === "set" && v.enc === "listpackex") return <Listpack items={v.items.flatMap((m) => [m, String(v.ttl.get(m) ?? 0)])} pairs names={["member", "expiry time (0 means none)"]} />;
  if (v.type === "hash") return v.enc === "listpack" ? <Listpack items={v.pairs.flat()} pairs names={["field name", "value"]} /> : <DictTables dict={v.dict} label={(e) => `${show(e.key, 12)}: ${show(String(e.val), 12)}`} />;
  if (v.type === "set") return v.enc === "intset" ? <Intset ints={v.ints} width={v.width} /> : v.enc === "listpack" ? <Listpack items={v.items} /> : <DictTables dict={v.dict} />;
  if (v.type === "stream") return <StreamNodes s={v} />;
  return v.enc === "listpack" ? <Listpack items={v.items.flatMap((i) => [i.ele, fmtDouble(i.score)])} pairs names={["member", "score"]} /> : v.enc === "btree" ? <TreePages tree={v.tree} /> : <SkipLanes zsl={v.zsl} />;
}

/** The whole keyspace as a table, with one key opened up. */
export function Keyspace({ redis, selected, onSelect }: { redis: MiniRedis; selected: string | null; onSelect: (k: string) => void }) {
  const keys = [...redis.db.values()];
  const now = redis.now();
  if (!keys.length) return <p className="muted small" style={{ margin: 0 }}>There are no keys yet. Type a command that saves something, such as SET user:1 John.</p>;
  const open = keys.find((k) => k.key === selected) ?? keys[keys.length - 1];
  const LIMIT = 40;
  // The newest keys come last. The open key is always drawn, however old it is.
  const recent = keys.slice(-LIMIT);
  const drawn = recent.includes(open) ? recent : [open, ...recent.slice(1)];
  return (
    <div>
      {keys.length > LIMIT && <How>These are the newest {LIMIT} keys. {plural(keys.length - LIMIT, "older key is", "older keys are")} not shown.</How>}
      <div className="grid-keys" style={{ marginBottom: 16 }}>
        {drawn.map((k) => {
          const dead = k.expireAt !== null && k.expireAt < now;
          return (
            <button key={k.key} type="button" className={`kcard ${k.expireAt !== null ? "ttl" : ""} ${dead ? "dead" : ""} ${k === open ? "cand" : ""}`} aria-pressed={k === open} onClick={() => onSelect(k.key)}>
              <b>{show(k.key, 26)}</b>
              {k.value.type}, {k.value.enc}
              <br />
              {fmtBytes(redis.keyMemory(k))}
              {dead ? ", expired" : k.expireAt !== null ? ", has a TTL" : ""}
            </button>
          );
        })}
      </div>
      <h4 style={{ marginBottom: 8, fontSize: 16 }}>
        What is inside <span className="mono">{show(open.key, 40)}</span>
      </h4>
      <ValueView kv={open} />
    </div>
  );
}
