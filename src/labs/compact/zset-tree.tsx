"use client";
import { useMemo, useState } from "react";
import { Btn, Field, LabFrame, Notes, Pick, Range, Seg, Stats } from "@/components/ui";
import { TreePages } from "@/components/views";
import { compareStores, type Order } from "@/sims/zset-compare";
import { hash32 } from "@/engine/util";
import { ZTree, type Leaf, type ZNode } from "@/engine/zbtree";

export function ZsetTreeLab({ variant = "tree" }: { variant?: string }) {
  return variant === "compare" ? <CompareLab /> : <TreeLab />;
}

/* ------------------------------------------------------------- one tree */

const START: [number, string][] = [[120, "ana"], [150, "bo"], [180, "chen"], [210, "dev"], [260, "eli"], [300, "fay"], [340, "gus"], [410, "hana"], [430, "ivy"], [470, "jo"]];
interface TreeState {
  tree: ZTree;
  leafMax: string;
  next: number;
  text: string;
  notes: string[];
  path: ZNode[];
  hit: string[];
}
function boot(leafMax = "4"): TreeState {
  const tree = new ZTree({ leafMax: Number(leafMax), innerMax: leafMax === "96" ? 32 : 4 });
  for (const [s, e] of START) tree.insert(s, e);
  return { tree, leafMax, next: 1, text: "Ten players, sorted by score. Choose one and press Find the position (ZRANK).", notes: [], path: [], hit: [] };
}
/** Collects what the tree says about splits and joins while `f` runs. */
function watch(tree: ZTree, f: () => void): string[] {
  const notes: string[] = [];
  tree.onEvent = (t) => notes.push(t);
  f();
  tree.onEvent = null;
  return [...new Set(notes)].slice(-6);
}
const f = (n: number) => n.toLocaleString("en");
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function TreeLab() {
  const [s, setS] = useState(() => boot());
  const [name, setName] = useState("kai");
  const [score, setScore] = useState("225");
  const [who, setWho] = useState("fay");
  const [from, setFrom] = useState("4");
  const { tree } = s;
  const all = tree.toArray();
  const sel = all.find((x) => x.ele === who)?.ele ?? all[0]?.ele ?? "";
  const levels = tree.levels();
  const leaves = tree.leaves();
  const upd = (p: Partial<TreeState>) => setS((x) => ({ ...x, notes: [], path: [], hit: [], ...p }));

  const zadd = () => {
    const n = Number(score);
    const ele = name.trim();
    if (!ele || !Number.isFinite(n)) return upd({ text: "Type a name and a number for the score, for example kai and 225." });
    if (tree.length >= 600) return upd({ text: "The lab stops at 600 members. Press Reset to start again." });
    let text = "";
    const notes = watch(tree, () => {
      if (tree.score(ele) === undefined) {
        const leaf = tree.insert(n, ele);
        text = `${ele} is now in leaf ${leaf.id}, which holds ${plural(leaf.items.length, "member")}.`;
      } else {
        const how = tree.update(ele, n);
        text = how === "in-place" ? `${ele} stays between the same neighbours, so Redis only changed the number.` : how === "same-leaf" ? `${ele} has a new place in the same leaf. The index of names didn't have to change.` : `${ele} moved to another leaf. The index of names now says so.`;
      }
    });
    upd({ text, notes, hit: [ele] });
  };
  const bulk = (random: boolean) => {
    const top = Math.ceil(all[all.length - 1]?.score ?? 0);
    const added = Array.from({ length: 10 }, (_, i) => `p${s.next + i}`);
    const notes = watch(tree, () => added.forEach((e, i) => tree.insert(random ? 100 + (hash32(e) % 400) : top + 10 * (i + 1), e)));
    upd({ next: s.next + 10, notes, hit: added, text: random ? "Ten players with mixed scores are new. Leaves that were full had to be split." : "Ten players are new, each with a higher score than the one before. Full leaves stay full, and Redis starts a new one at the end." });
  };
  const rank = () => {
    const path: ZNode[] = [];
    const parts: number[] = [];
    const r = tree.rank(sel, path, parts);
    upd({ path, hit: [sel], text: `The index of names says that ${sel} is in leaf ${(path[0] as Leaf).id}. Before ${sel} there ${parts[0] === 1 ? "is" : "are"} ${parts[0]} in this leaf.${parts.length > 1 ? ` Then Redis goes up. On each level it adds the members to the left: ${parts.slice(1).join(", then ")}. Together: ${parts.join(" + ")} = ${r}.` : ""} ZRANK answers ${r}.` });
  };
  const range = (by: "rank" | "score") => {
    const n = Number(from);
    if (!Number.isFinite(n)) return upd({ text: "Type a number in the field Start, for example 4." });
    const path: ZNode[] = [];
    const start = by === "rank" ? tree.atRank(n, path) : tree.seekScore(n, false, path);
    const down = path.length;
    const got = tree.walk(start, 5, path);
    if (!got.length) return upd({ path, text: by === "rank" ? `There is no place ${n}. The last one is ${tree.length - 1}.` : `Nobody has ${n} points or more.` });
    const how = by === "rank" ? "From the top, Redis used the numbers of members to find the first one" : "From the top, Redis used the highest scores to find the first one";
    upd({ path, hit: got.map((x) => x.ele), text: `${how}. It read ${plural(down, "block")} on the way. ${path.length > down ? `Then it followed the links to ${plural(path.length - down, "more leaf", "more leaves")}` : "All the others are in the same leaf"}. The answer: ${got.map((x) => x.ele).join(", ")}.` });
  };
  return (
    <LabFrame id="zset-tree" onReset={() => (setS(boot()), setWho("fay"), setName("kai"), setScore("225"), setFrom("4"))}>
      <div className="row end">
        <Field label="Member" size="w-s" value={name} maxLength={20} onChange={(e) => setName(e.target.value)} />
        <Field label="Score" size="w-s" value={score} inputMode="decimal" onChange={(e) => setScore(e.target.value)} />
        <Btn kind="primary" onClick={zadd}>
          Add (ZADD)
        </Btn>
        <Btn onClick={() => bulk(false)} disabled={tree.length > 580}>
          Add 10 at the end
        </Btn>
        <Btn onClick={() => bulk(true)} disabled={tree.length > 580}>
          Add 10 at mixed places
        </Btn>
      </div>
      <div className="row end">
        <Pick label="Player" size="w-s" value={sel} options={all.map((x) => x.ele)} onChange={setWho} />
        <Btn onClick={() => sel && upd({ path: [tree.leafOf(sel) as Leaf], hit: [sel], text: `The index of names says that ${sel} is in leaf ${tree.leafOf(sel)?.id}. Redis read the score there: ${tree.score(sel)}. It needed no other block of the tree.` })}>Read the score (ZSCORE)</Btn>
        <Btn onClick={() => sel && rank()}>Find the position (ZRANK)</Btn>
        <Btn onClick={() => sel && upd({ notes: watch(tree, () => tree.delete(sel)), text: `Redis removed ${sel}.` })}>Remove (ZREM)</Btn>
      </div>
      <div className="row end">
        <Field label="Start" size="w-s" value={from} inputMode="decimal" onChange={(e) => setFrom(e.target.value)} />
        <Btn onClick={() => range("rank")}>Read 5 from this place</Btn>
        <Btn onClick={() => range("score")}>Read 5 from this score</Btn>
        <Pick label="Members in one leaf" size="w-s" value={s.leafMax} options={["4", "8", "96"]} onChange={(x) => setS(boot(x))} />
      </div>
      <p style={{ margin: 0 }} aria-live="polite">
        {s.text}
      </p>
      <TreePages tree={tree} path={s.path} hit={s.hit} />
      <Stats
        items={[
          ["Members", tree.length],
          ["Leaves", leaves.length],
          ["Levels", levels.length],
          ["How full the leaves are", leaves.length ? `${Math.round((100 * tree.length) / (leaves.length * tree.leafMax))}%` : "0%"],
        ]}
      />
      <Notes items={s.notes} empty="The last step didn't split, join or add a block." />
    </LabFrame>
  );
}

/* --------------------------------------------------- beside the skip list */

function CompareLab() {
  const [n, setN] = useState(1000);
  const [want, setWant] = useState(100);
  const [order, setOrder] = useState<Order>("random");
  const r = useMemo(() => compareStores(n, order, want), [n, order, want]);
  return (
    <LabFrame id="zset-tree" title="Skip list and B+ tree with the same members" onReset={() => (setN(1000), setWant(100), setOrder("random"))}>
      <Range label="Members" value={n} min={200} max={5000} step={200} onChange={setN} />
      <Range label="Members that you read in one range" value={want} min={1} max={200} onChange={setWant} />
      <Seg label="In which order the members arrive" value={order} onChange={setOrder} options={[["random", "Mixed"], ["sorted", "From low to high"]]} />
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>Blocks of memory that Redis reads</th>
              <th>Skip list</th>
              <th>B+ tree</th>
            </tr>
          </thead>
          <tbody>
            {r.reads.map((x) => (
              <tr key={x.op}>
                <td>{x.op}</td>
                <td>{x.skip}</td>
                <td>{x.tree}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Stats
        items={[
          ["Skip list: bytes for each member (about)", r.skipBytes],
          ["B+ tree: bytes for each member (about)", r.treeBytes, "good"],
          ["Skip list: all blocks", f(r.skipBlocks)],
          ["B+ tree: all blocks", f(r.treeBlocks)],
          ["How full the leaves are", `${r.fill}%`],
        ]}
      />
      <p style={{ margin: 0 }} aria-live="polite">
        {order === "sorted" ? "When the members arrive in order, Redis leaves full leaves behind it." : "When the members arrive mixed, Redis splits full leaves in the middle, so the leaves are only partly full."} The tree needs {f(r.treeBlocks)} blocks of memory, and the skip list needs {f(r.skipBlocks)}.
      </p>
    </LabFrame>
  );
}
