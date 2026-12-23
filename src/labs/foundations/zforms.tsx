"use client";
import { useState } from "react";
import { Btn, Field, LabFrame, Notes, Seg, Stats } from "@/components/ui";
import { DictTables, Listpack, SkipLanes, TreePages } from "@/components/views";
import { fmtBytes } from "@/engine/sizes";
import { q } from "@/lib/useRedis";
import { Ran } from "../shared";
import { useBench } from "../useBench";

const SETUP = ["ZADD game 120 ana 150 bo 180 chen"];
const NAMES = ["dev", "eli", "fay", "gus", "hana", "ivy", "jo", "kai", "lena", "max", "nia", "otto"];
const LIMIT = 4;
const MAX = 14;

export function ZsetForms() {
  const [version, setVersion] = useState<"8.12" | "8.10">("8.12");
  const [round, setRound] = useState(0);
  return (
    <LabFrame id="skiplist" title="Small and large sorted sets" onReset={() => (setVersion("8.12"), setRound(round + 1))}>
      <Seg label="Version of the server" value={version} onChange={setVersion} options={[["8.12", "Redis 8.12"], ["8.10", "Redis 8.10 and older"]]} />
      <Forms key={`${version} ${round}`} old={version === "8.10"} />
    </LabFrame>
  );
}
function Forms({ old }: { old: boolean }) {
  const h = useBench(SETUP, { config: { "zset-max-listpack-entries": String(LIMIT) }, skiplist: old });
  const [name, setName] = useState("dev");
  const [score, setScore] = useState("135");
  const kv = h.redis.lookup("game", "peek");
  const v = kv?.value.type === "zset" ? kv.value : null;
  const all = v ? (v.enc === "listpack" ? v.items : v.enc === "btree" ? v.tree.toArray() : v.zsl.toArray()) : [];
  const run = (line: string) => {
    h.run(line);
    const next = NAMES.find((n) => n !== name && !all.some((x) => x.ele === n));
    if (line.startsWith("ZADD") && next) {
      setName(next);
      setScore(String(125 + ((NAMES.indexOf(next) * 37) % 90)));
    }
  };
  return (
    <>
      <div className="row end">
        <Field label="Member" size="w-m" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
        <Field label="Score" size="w-s" value={score} inputMode="decimal" onChange={(e) => setScore(e.target.value)} />
        <Btn kind="primary" disabled={all.length >= MAX || !name.trim() || !score.trim()} onClick={() => run(`ZADD game ${q(score)} ${q(name)}`)}>
          Add (ZADD)
        </Btn>
        <Btn disabled={!all.length} onClick={() => run("ZPOPMAX game")}>
          Take out the highest (ZPOPMAX)
        </Btn>
      </div>
      {all.length >= MAX && <p className="small muted" style={{ margin: 0 }}>This lab stops at {MAX} members.</p>}
      <Ran last={h.last} />
      <Stats
        items={[
          ["Encoding (how it is stored)", v?.enc ?? "none"],
          ["Members", all.length],
          ["Limit of the small form", `${LIMIT} members`],
          ["Memory for the whole key", fmtBytes(kv ? h.redis.keyMemory(kv) : 0)],
        ]}
      />
      {!v ? (
        <p className="muted">The last member is gone, so Redis has deleted the key too. Add a member to create it again.</p>
      ) : v.enc === "listpack" ? (
        <Listpack items={v.items.flatMap((i) => [i.ele, String(i.score)])} pairs names={["member", "score"]} />
      ) : v.enc === "btree" ? (
        <TreePages tree={v.tree} />
      ) : (
        <>
          <SkipLanes zsl={v.zsl} />
          <DictTables dict={v.dict} label={(e) => e.key} />
        </>
      )}
      <Notes items={h.last?.notes ?? []} empty="The last command didn't change how the sorted set is stored." />
    </>
  );
}
