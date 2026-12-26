"use client";
import { useState } from "react";
import { Code } from "@/components/Code";
import { Btn, Range, Seg, Stats } from "@/components/ui";
import { Before, Check, Choice, Guess, num, P, Project, Screen, Stage, Table, Task, Timeline, useCli, type Row, type Verdict } from "./kit";

/** Server 1 has the lock from 0 on and works for `job` seconds. Server 2 wants it all the time. A crash stops server 1. */
export function nights(job: number, ttl: number, renew: boolean, crash: number | null): { held: number; worked: number; second: number; both: number } {
  const worked = crash === null ? job : Math.min(job, crash);
  // With renewal, the lock always has its full time to live again, until the server is gone.
  const held = renew ? (crash !== null && crash < job ? crash + ttl : job) : crash !== null && crash < job ? ttl : Math.min(job, ttl);
  return { held, worked, second: held, both: Math.max(0, worked - held) };
}
type Del = "del" | "check";
type Done = "again" | "date";
type Guard = "none" | "number" | "rule";
type Store = "one" | "five" | "wait";

export function LocksScreen() {
  const [harm, setHarm] = useState<"waste" | "harm" | "">("");
  const cli = useCli();
  const [night, setNight] = useState<"" | "got" | "crashed" | "next">("");
  const [job, setJob] = useState(40);
  const [ttl, setTtl] = useState(30);
  const [renew, setRenew] = useState<"no" | "yes">("no");
  const [crash, setCrash] = useState<"no" | "yes">("no");
  const [done, setDone] = useState<Done | "">("");
  const [del, setDel] = useState<Del | "">("");
  const [guard, setGuard] = useState<Guard | "">("");
  const [store, setStore] = useState<Store | "">("");
  const [servers, setServers] = useState(10);
  const [every, setEvery] = useState(200);

  const n = nights(job, ttl, renew === "yes", crash === "yes" ? Math.round(job / 2) : null);
  const end = Math.max(n.held + job, n.worked, ttl) + 5;
  const rows: Row[] = [
    { name: "Lock", bars: [{ from: 0, to: n.held, tone: "calm", text: "server 1" }, { from: n.second, to: n.second + job, tone: "wait", text: "server 2" }] },
    { name: "Server 1", bars: [{ from: 0, to: Math.min(n.worked, n.held), tone: "good" }, ...(n.both ? [{ from: n.held, to: n.worked, tone: "bad" as const }] : [])], marks: crash === "yes" ? [{ at: n.worked, tone: "bad" }] : [] },
    { name: "Server 2", bars: [...(n.both ? [{ from: n.second, to: n.second + n.both, tone: "bad" as const }] : []), { from: n.second + n.both, to: n.second + job, tone: "good" }] },
  ];
  const steps: [string, string, string][] =
    del === "del"
      ? [["1", "`SET lock:invoices t81 NX EX 30`", "Yes. It has the lock for 30 seconds."], ["1", "stops for 40 seconds", "The lock ends."], ["2", "`SET lock:invoices k07 NX EX 30`", "Yes. Now server 2 has the lock."], ["1", "`DEL lock:invoices`", "Deleted. But this was the lock of server 2."], ["3", "`SET lock:invoices m55 NX EX 30`", "Yes. Servers 2 and 3 work at the same time."]]
      : [["1", "`SET lock:invoices t81 NX EX 30`", "Yes. It has the lock for 30 seconds."], ["1", "stops for 40 seconds", "The lock ends."], ["2", "`SET lock:invoices k07 NX EX 30`", "Yes. Now server 2 has the lock."], ["1", "`DELEX lock:invoices IFEQ t81`", "0, nothing deleted. The lock has the value k07."], ["3", "`SET lock:invoices m55 NX EX 30`", "No. Server 2 still has the lock."]];
  const asks = (servers - 1) * (1000 / every);
  const strict = harm === "harm";
  const verdicts: Verdict[] = [
    ["A crash doesn't block the job forever", night === "next", night === "next" ? "You have seen why. The lock has a time to live, so Redis deletes it." : "Try what happens without a time to live. Go to step 2."],
    ["The lock lasts as long as the work", n.both === 0, n.both === 0 ? (renew === "yes" ? "The server makes the lock last longer while it works." : "The time to live is longer than the job, as you set it in step 3.") : `For ${n.both} seconds, two servers work at the same time. Go back to step 3.`],
    ["The invoices of one night are sent once", done === "date", done === "" ? "You haven't chosen how the others see that the job is done. Go to step 4." : done === "date" ? "The key has the date in its name and stays after the job." : "The next server gets the free lock and starts again. Go back to step 4."],
    ["Nobody deletes the lock of somebody else", del === "check", del === "" ? "You haven't chosen how to free the lock. Go to step 5." : del === "check" ? "Redis compares the value first, in the same step." : "A slow server can delete a lock that belongs to another one by now. Go back to step 5."],
    [
      "The result is right even if the lock fails",
      !strict ? guard !== "" : guard === "number" || guard === "rule",
      guard === "" ? "You haven't chosen. Go to step 6." : guard === "none" ? (strict ? "In step 1 you said that a second run does harm. A lock with a time to live can't rule this out alone. Go back to step 6." : "A second run is only wasted work for you, so the lock alone is enough.") : guard === "rule" ? "The database refuses a second invoice for the same customer and month." : "The database refuses writes with an old number.",
    ],
    ["You know what a failure of Redis does", store !== "", store === "" ? "You haven't chosen. Go to step 7." : store === "one" ? `Two servers can have the lock after a failover. ${strict && guard !== "number" && guard !== "rule" ? "Without step 6, that does harm." : "Your other choices make that harmless."}` : store === "wait" ? "The risk is smaller, but it isn't gone." : "One broken server of five doesn't matter. In return you run five servers."],
  ];
  return (
    <Project id="locks" steps={8}>
      <Before title="What a lock does">
        <P text={"Three servers run the same program, so that the website works even if one of them breaks. At two o'clock at night, each of them wants to send the invoices. A **lock** is a note in a place that all three can see: \"Server 1 is doing it.\" Whoever finds the note does nothing."} />
        <P text="Redis is such a place. It runs one command at a time, so two servers can never write the first note at the same moment." />
      </Before>

      <Stage n={1} title="Say what happens without a lock">
        <Choice label="If two servers do the job" value={harm} onChange={setHarm} options={[["waste", "It is only wasted work", "For example, both calculate the same statistics. Then a simple lock is fine, even if it fails once a year."], ["harm", "It does harm", "For example, customers get two invoices. Then a lock alone is not enough. Step 6 shows what else you need."]]} />
      </Stage>

      <Stage n={2} title="First version: one key">
        <P text="`SET` with `NX` saves a key only if it doesn't exist yet. The first server gets `OK`. The others get an empty answer, and know that they are too late." />
        <Task text="Press the three buttons from left to right. Is there a lock problem in the next night?" />
        <div className="row">
          <Btn
            kind="primary"
            disabled={night !== ""}
            onClick={() => {
              cli.run("SET lock:invoices server-1 NX", "SET lock:invoices server-2 NX", "SET lock:invoices server-3 NX");
              cli.say("Server 1 works. When it is done, it would delete the key.");
              setNight("got");
            }}
          >
            Two o&apos;clock
          </Btn>
          <Btn kind="danger" disabled={night !== "got"} onClick={() => (cli.say("Server 1 loses its power in the middle of the work."), setNight("crashed"))}>
            Crash server 1
          </Btn>
          <Btn
            disabled={night !== "crashed"}
            onClick={() => {
              cli.skip(86_400_000, "The next night, two o'clock.");
              cli.run("SET lock:invoices server-2 NX", "SET lock:invoices server-3 NX", "TTL lock:invoices");
              setNight("next");
            }}
          >
            The next night
          </Btn>
          <Btn onClick={() => (cli.reset(), setNight(""))}>Start again</Btn>
        </div>
        <Screen cli={cli} />
        <div aria-live="polite">{night === "next" && <P text="Nobody sends invoices any more. The key of server 1 is still there, and `TTL` answers -1, which means that it never ends. So a lock needs a time to live: `SET lock:invoices server-1 NX EX 30`. Both options are in one command, so no crash can come between them." />}</div>
      </Stage>

      <Stage n={3} title="Choose how long the lock lasts">
        <P text="Now Redis deletes the lock by itself. But how long should it last? Server 2 asks for the lock again and again, and starts as soon as it gets it." />
        <Task text="First look at the picture as it is. Then make the lock last longer than the job. Then let server 1 crash, and see how long server 2 has to wait." />
        <div className="row">
          <Range label="The job takes" value={job} min={5} max={120} step={5} unit=" s" onChange={setJob} />
          <Range label="The lock lasts" value={ttl} min={5} max={120} step={5} unit=" s" onChange={setTtl} />
        </div>
        <div className="row" style={{ marginTop: 14 }}>
          <Seg named label="Server 1 makes it last longer" value={renew} options={[["no", "No"], ["yes", "Yes, while it works"]]} onChange={setRenew} />
          <Seg named label="Server 1 crashes" value={crash} options={[["no", "No"], ["yes", "In the middle of the job"]]} onChange={setCrash} />
        </div>
        <Timeline
          label={`The lock of server 1 ends after ${n.held} seconds. Server 1 works for ${n.worked} seconds. ${n.both ? `For ${n.both} seconds, both servers work.` : "They never work at the same time."}`}
          rows={rows}
          end={end}
          unit="s"
          legend={[["calm", "server 1 has the lock"], ["wait", "server 2 has the lock"], ["good", "works"], ...(n.both ? [["bad", "two servers work at once"] as ["bad", string]] : []), ...(crash === "yes" ? [["bad", "crash", "mark"] as ["bad", string, "mark"]] : [])]}
        />
        <p aria-live="polite" className={`verdict ${n.both ? "no" : "ok"}`}>
          {n.both ? `The lock ends after ${n.held} s, but server 1 works on until ${n.worked} s. For ${n.both} seconds, both work.` : crash === "yes" ? `Server 1 is gone after ${n.worked} s. Server 2 waits until the lock ends, ${n.held - n.worked} seconds more.` : "The servers never work at the same time."}
        </p>
        <P text="A long time to live is safe for slow work, but after a crash everybody waits longer. If the server makes its lock last longer every few seconds, you get both: a short time to live, and enough time for the work. Before each extension it has to check that the lock is still its own." />
      </Stage>

      <Stage n={4} title="A lock is not a list of finished work">
        <P text="The clocks of your servers are not exactly the same. Server 1 starts at two o'clock, needs 40 seconds, and deletes its lock. The clock of server 3 is one minute late. Its two o'clock comes now." />
        <Guess q="What does server 3 do?" options={[["It sees that the invoices are sent", false], ["It gets the lock and sends them again", true]]} why="The lock was deleted, so it is free. It says only that nobody is working now. It doesn't say that the work is done." />
        <Choice<Done> label="How the others see that the job is done" value={done} onChange={setDone} options={[["again", "Delete the lock after the job", "Good for a job that should run again and again, as often as possible. Here the invoices are sent twice."], ["date", "Put the date into the key and leave it there", "`SET invoices:2027-01-04 server-1 NX EX 172800`. Every night has its own key, and Redis deletes it after two days. But think of a crash: then the key says \"done\", and nobody sends the rest. So keep the short lock for the work, and set the key with the date only at the end. Each server checks this key after it got the lock."]]} />
      </Stage>

      <Stage n={5} title="Give the lock back">
        <P text="When the work is done, the server deletes the lock. But is it still its own lock? Each server writes a random text as the value, here `t81`, `k07` and `m55`. This text shows whose lock it is." />
        <Choice<Del> label="How to free the lock" value={del} onChange={setDel} options={[["del", "Delete the key", "The server doesn't look whose lock it is."], ["check", "Delete it only if it is still mine", "Since Redis 8.4, `DELEX` with `IFEQ` compares and deletes in one command. In older versions, a small Lua script does the same."]]} />
        {del ? <Table label="what the servers do, from top to bottom" head={["Server", "Does", "Answer"]} rows={steps} /> : null}
        {del === "check" && <Code lang="lua" text={"-- For older versions: one step, because nothing else runs during a script.\nif redis.call('GET', KEYS[1]) == ARGV[1] then\n  return redis.call('DEL', KEYS[1])\nend\nreturn 0"} />}
        <P muted text="GET and then DEL as two commands is not enough. Between them, the lock can end and another server can get it." />
      </Stage>

      <Stage n={6} title="What if a server falls asleep?">
        <P text="Server 1 checks that it has the lock. Then its program stops for a minute, for example because the computer has too little memory. The lock ends, and server 2 does the job. Now server 1 wakes up. It doesn't know that time has passed, and it writes its result too." />
        <P text="No time to live can prevent this, because the check and the write are two different moments. The place where the result is stored has to help." />
        <Choice<Guard>
          label="What protects the result"
          value={guard}
          onChange={setGuard}
          options={[
            ["none", "Only the lock", "Fine if a second run is only wasted work."],
            ["number", "A number that always grows", "With each lock, the server gets a new number from `INCR lock:invoices:number`. It sends the number with every write. The database remembers the highest number, and refuses a write with a smaller one. This is called a fencing token."],
            ["rule", "A rule in the database", "The database allows only one invoice for each customer and month. The second one is refused, whoever sends it. If you can write such a rule, it is the simplest protection."],
          ]}
        />
        <P text="With a rule like this, the lock is only there to save work. Then it doesn't have to be perfect. [The lesson about fencing](/learn/lock-fencing) shows each step." />
      </Stage>

      <Stage n={7} title="What if Redis breaks?">
        <P text="Redis has a copy on a second server. The copy gets every change a moment later. Server 1 gets the lock, and the first Redis breaks before the lock is copied. The second one takes over, and it knows nothing about a lock. So server 2 gets it too." />
        <Choice<Store>
          label="Where the lock is kept"
          value={store}
          onChange={setStore}
          options={[
            ["one", "One Redis with a copy", "Simple, and enough if step 6 protects the result."],
            ["wait", "One Redis, and wait for the copy", "After `SET`, the server runs `WAIT 1 100`. Redis answers how many copies have the change after at most 100 milliseconds. If the answer is 0, delete the lock and try again. The docs say that this makes a loss less likely, but not impossible."],
            ["five", "Five Redis servers without copies", "A server has the lock only if at least three of five say yes. This way is called Redlock. It keeps working if two of the five break. Experts disagree about whether it is safe when clocks jump or programs stop. The protection from step 6 is still needed."],
          ]}
        />
        <P text="If Redis doesn't answer at all, nobody gets the lock. For invoices this is fine: send them an hour later. Decide it now, and let the program tell somebody." />
        <p style={{ marginTop: 22 }}>And how much work is a lock for Redis? All servers that wait ask again and again.</p>
        <div className="row">
          <Range label="Servers that want the lock" value={servers} min={2} max={500} onChange={setServers} />
          <Range label="Each one asks again after" value={every} min={10} max={2000} step={10} unit=" ms" onChange={setEvery} />
        </div>
        <Stats items={[["Questions each second", num(asks), asks > 10_000 ? "bad" : undefined], ["A server waits too long by up to", `${every} ms`]]} />
        <P text="Add a small random time to each pause. Otherwise all servers ask at the same moment. The memory for a lock is less than 100 bytes, so it doesn't matter here." />
      </Stage>

      <Stage n={8} title="Check your design">
        <Check verdicts={verdicts} done="Your design works. Now ask yourself whether you still need the lock, or whether the rule from step 6 is enough." next={["Write down when each server got the lock and gave it back. Without this, mistakes are very hard to find.", "Lock as little as possible. A lock for each customer lets several servers work at the same time.", "Look for a way without a lock first. For example, one server puts the job into [a queue](/system-design/job-queue), and any worker does it."]} />
      </Stage>
    </Project>
  );
}
