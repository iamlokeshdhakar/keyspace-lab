"use client";
import { useState } from "react";
import { Area, Btn, Field, LabFrame, Pick, Stats } from "@/components/ui";
import type { ScriptResult } from "@/engine/lua/script";
import { sha1hex } from "@/engine/lua/sha1";
import { toBytes } from "@/engine/util";
import { ScriptCluster } from "./script-cluster";
import { Keys, Outcome, useBench, words } from "./script-parts";

export function ScriptLab({ variant = "" }: { variant?: string }) {
  if (variant === "functions") return <Functions />;
  if (variant === "cluster" || variant === "slow") return <ScriptCluster key={variant} slow={variant === "slow"} />;
  return <Eval key={variant} cache={variant === "cache"} />;
}

const EVALS: Record<string, { code: string; keys: string; args: string }> = {
  "Sell something": {
    keys: "stock:7",
    args: "1",
    code: `local left = tonumber(redis.call('GET', KEYS[1]) or '0')
if left < tonumber(ARGV[1]) then
  return redis.error_reply('SOLDOUT only ' .. left .. ' left')
end
return redis.call('DECRBY', KEYS[1], ARGV[1])`,
  },
  "Give a lock back": {
    keys: "lock:7",
    args: "token-a",
    code: `if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0`,
  },
  "Answers that change": { keys: "", args: "", code: `return {3.99, 'text', true, false, {ok='FINE'}, nil, 'lost'}` },
  "Fails halfway": {
    keys: "half name",
    args: "",
    code: `redis.call('SET', KEYS[1], 'written')
redis.call('INCR', KEYS[2])
redis.call('SET', KEYS[1], 'never reached')`,
  },
  "Catch the mistake": {
    keys: "name",
    args: "",
    code: `local r = redis.pcall('INCR', KEYS[1])
if type(r) == 'table' and r.err then
  return 'caught: ' .. r.err
end
return r`,
  },
  "Dice and time": {
    keys: "prize",
    args: "60",
    code: `redis.call('SET', KEYS[1], math.random(1000))
redis.call('EXPIRE', KEYS[1], ARGV[1])
return redis.call('GET', KEYS[1])`,
  },
};
const EVAL_SETUP = ["SET stock:7 3", "SET lock:7 token-a", "SET name ana"];
const FIRST = "Sell something";

function Eval({ cache }: { cache: boolean }) {
  const b = useBench(EVAL_SETUP);
  const [preset, setPreset] = useState(FIRST);
  const [f, setF] = useState(EVALS[FIRST]);
  const [out, setOut] = useState<ScriptResult | null>(null);
  const sha = sha1hex(toBytes(f.code));
  const cached = b.engine.scripts.has(sha);
  const run = (cmd: "EVAL" | "EVALSHA") => {
    const keys = words(f.keys);
    setOut(b.call([cmd, cmd === "EVAL" ? f.code : sha, String(keys.length), ...keys, ...words(f.args)]));
  };
  const choose = (p: string) => (setPreset(p), setF(EVALS[p]), setOut(null));
  return (
    <LabFrame id="script" title={cache ? "Send it once, call it often" : "Write and run a script"} onReset={() => (b.reset(), choose(FIRST))}>
      <Pick label="Example" size="grow" value={preset} options={Object.keys(EVALS)} onChange={choose} />
      <Area label="Script" value={f.code} rows={8} onChange={(e) => setF({ ...f, code: e.target.value })} />
      <div className="row end">
        <Field label="KEYS, with spaces between" value={f.keys} onChange={(e) => setF({ ...f, keys: e.target.value })} />
        <Field label="ARGV, with spaces between" value={f.args} onChange={(e) => setF({ ...f, args: e.target.value })} />
      </div>
      <div className="row">
        <Btn kind="primary" onClick={() => run("EVAL")}>
          EVAL
        </Btn>
        {cache && (
          <>
            <Btn onClick={() => run("EVALSHA")}>EVALSHA</Btn>
            <Btn onClick={() => setOut(b.call(["SCRIPT", "LOAD", f.code]))}>SCRIPT LOAD</Btn>
          </>
        )}
        {cache && <Btn onClick={() => (b.restart(), setOut(null))}>Restart the server</Btn>}
      </div>
      <Stats
        items={[
          ...(cache
            ? ([
                ["Short name (SHA1)", `${sha.slice(0, 10)}...`],
                ["Does the server know it?", cached ? "yes" : "no", cached ? "good" : undefined],
                ["Scripts in its memory", b.engine.scripts.size],
              ] as [string, string | number, "good" | undefined][])
            : []),
          ["Commands inside the script", out ? out.calls.length : 0],
        ]}
      />
      {out ? <Outcome r={out} /> : <p className="muted" style={{ margin: 0 }}>Run it, or change it first. There are three keys: a stock, a lock and a name.</p>}
      <Keys keys={b.keys} />
    </LabFrame>
  );
}

const LIBS: Record<string, { code: string; fn: string; keys: string; args: string }> = {
  "A library for the stock": {
    fn: "take",
    keys: "stock:7",
    args: "1",
    code: `#!lua name=stock

local function left(key)
  return tonumber(redis.call('GET', key) or '0')
end

redis.register_function('take', function(keys, args)
  if left(keys[1]) < tonumber(args[1]) then
    return redis.error_reply('SOLDOUT')
  end
  return redis.call('DECRBY', keys[1], args[1])
end)

redis.register_function{
  function_name = 'peek',
  callback = function(keys) return left(keys[1]) end,
  flags = { 'no-writes' }
}`,
  },
  "Writes while it loads": { fn: "x", keys: "", args: "", code: `#!lua name=early\n\nredis.call('SET', 'loaded', 'yes')\nredis.register_function('x', function() return 1 end)` },
  "Says no-writes, but writes": {
    fn: "sneaky",
    keys: "stock:7",
    args: "",
    code: `#!lua name=sneak

redis.register_function{
  function_name = 'sneaky',
  callback = function(keys) return redis.call('INCR', keys[1]) end,
  flags = { 'no-writes' }
}`,
  },
};
const LIB = "A library for the stock";

function Functions() {
  const b = useBench(EVAL_SETUP);
  const [preset, setPreset] = useState(LIB);
  const [f, setF] = useState(LIBS[LIB]);
  const [replace, setReplace] = useState(false);
  const [out, setOut] = useState<ScriptResult | null>(null);
  const libs = [...b.engine.libraries];
  const call = (cmd: "FCALL" | "FCALL_RO") => {
    const keys = words(f.keys);
    setOut(b.call([cmd, f.fn, String(keys.length), ...keys, ...words(f.args)]));
  };
  const choose = (p: string) => (setPreset(p), setF(LIBS[p]), setOut(null));
  return (
    <LabFrame id="script" title="Load a library, call a function" onReset={() => (b.reset(), choose(LIB), setReplace(false))}>
      <Pick label="Example" size="grow" value={preset} options={Object.keys(LIBS)} onChange={choose} />
      <Area label="Library" value={f.code} rows={12} onChange={(e) => setF({ ...f, code: e.target.value })} />
      <div className="row">
        <Btn kind="primary" onClick={() => setOut(b.call(["FUNCTION", "LOAD", ...(replace ? ["REPLACE"] : []), f.code]))}>
          FUNCTION LOAD
        </Btn>
        <label className="check">
          <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} /> with REPLACE
        </label>
        <Btn onClick={() => (b.restart(), setOut(null))}>Restart the server</Btn>
      </div>
      <div className="row end">
        <Field label="Function" size="w-s" value={f.fn} onChange={(e) => setF({ ...f, fn: e.target.value })} />
        <Field label="Keys" size="w-m" value={f.keys} onChange={(e) => setF({ ...f, keys: e.target.value })} />
        <Field label="Arguments" size="w-m" value={f.args} onChange={(e) => setF({ ...f, args: e.target.value })} />
        <Btn onClick={() => call("FCALL")}>FCALL</Btn>
        <Btn onClick={() => call("FCALL_RO")}>FCALL_RO</Btn>
      </div>
      <div className="panel">
        <h4>Libraries on the server</h4>
        <div className="chips">
          {libs.map(([name, l]) => (
            <span key={name} className="chip server">
              {name}: {[...l.functions.values()].map((x) => `${x.name}${x.flags.size ? ` (${[...x.flags].join(", ")})` : ""}`).join(", ")}
            </span>
          ))}
          {!libs.length && <span className="muted small">none</span>}
        </div>
      </div>
      {out && <Outcome r={out} />}
      <Keys keys={b.keys} />
    </LabFrame>
  );
}
