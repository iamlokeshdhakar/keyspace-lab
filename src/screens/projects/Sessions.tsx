"use client";
import { useState } from "react";
import { Code } from "@/components/Code";
import { Btn, Range, Seg, Stats } from "@/components/ui";
import { MiniRedis } from "@/engine/redis";
import { Amounts, Before, big, Check, Choice, cost, Guess, List, MEMORY, num, P, Project, Screen, Stage, Task, Timeline, useCli, word, type Verdict } from "./kit";

type End = "idle" | "fixed" | "both";
/** When a login ends, in minutes, for somebody who opens a page every `every` minutes until `until`. */
export function endOf(rule: End, idle: number, max: number, every: number, until: number): number {
  const last = Math.floor(until / every) * every;
  // The first pause that is longer than allowed ends the login.
  const quiet = every >= idle ? idle : last + idle;
  return rule === "fixed" ? max : rule === "idle" ? quiet : Math.min(quiet, max);
}
type Policy = "allkeys-lru" | "volatile-ttl" | "noeviction";
/** Fills a small Redis with 40 logins and then with 400 copies of pages, and counts what is left. */
export function fill(policy: Policy | "apart"): { logins: number; refused: number } {
  let t = 1_798_761_600_000;
  const r = new MiniRedis({ now: () => t, config: policy === "apart" ? {} : { maxmemory: "60000", "maxmemory-policy": policy } });
  for (let i = 0; i < 40; i++) {
    t += 10;
    r.exec(`HSET session:${100 + i} user ${i} name visitor`);
    r.exec(`EXPIRE session:${100 + i} 1800`);
  }
  let refused = 0;
  if (policy !== "apart")
    for (let i = 0; i < 400; i++) {
      t += 10;
      if (r.exec(`SET page:${i} ${"x".repeat(200)} EX 3600`).reply.t === "error") refused++;
    }
  return { logins: [...r.db.keys()].filter((k) => k.startsWith("session:")).length, refused };
}
/** Seconds until a program that tries `rate` IDs a second finds one of `logins`, on average. */
export const tries = (bits: number, logins: number, rate: number) => 2 ** bits / (2 * logins * rate);

const YEAR = 31_536_000;
const span = (s: number) => (s < 120 ? `${Math.max(1, Math.round(s))} s` : s < 7200 ? `${Math.round(s / 60)} minutes` : s < 172_800 ? `${Math.round(s / 3600)} hours` : s < 2 * YEAR ? `${Math.round(s / 86_400)} days` : s < 1e6 * YEAR ? `${num(s / YEAR)} years` : "more than a million years");
const SESSION = "session:9fK2vQ";
export function SessionsScreen() {
  const [place, setPlace] = useState<"server" | "redis">("server");
  const [pages, setPages] = useState(0);
  const [restarted, setRestarted] = useState(0);
  const [idle, setIdle] = useState(30);
  const [max, setMax] = useState(8);
  const cli = useCli();
  const [every, setEvery] = useState(20);
  const [rule, setRule] = useState<End | "">("");
  const [all, setAll] = useState<"scan" | "set" | "number" | "">("");
  const [count, setCount] = useState(500);
  const [bits, setBits] = useState(32);
  const [id, setId] = useState<"counter" | "random" | "">("");
  const [policy, setPolicy] = useState<Policy | "apart" | "">("");
  const [full, setFull] = useState<{ logins: number; refused: number } | null>(null);
  const [keep, setKeep] = useState<"none" | "rdb" | "aof" | "">("");
  const [fields, setFields] = useState(5);

  const server = (pages % 2) + 1;
  const known = place === "redis" || (server === 1 && restarted === 0);
  const alive = cli.redis.lookup(SESSION, "peek");
  const open = () => {
    const [r] = cli.run(`HGETALL ${SESSION}`);
    if (word(r)) cli.run(`EXPIRE ${SESSION} ${idle * 60}`);
    else cli.say("There is no such session, so the website shows the login page.");
  };
  const DAY = 24 * 60;
  const UNTIL = 14 * 60;
  const rows = (["idle", "fixed", "both"] as End[]).map((r) => ({ r, end: Math.min(DAY, endOf(r, idle, max * 60, every, UNTIL)) }));
  const seconds = tries(bits, count * 1000, 1000);
  const one = cost(`HSET session:${"a".repeat(32)} user 100482 ${Array.from({ length: fields }, (_, i) => `field${i} ${"v".repeat(12)}`).join(" ")}`, `EXPIRE session:${"a".repeat(32)} 1800`);
  const verdicts: Verdict[] = [
    ["Every server knows who is logged in", place === "redis", place === "redis" ? "All servers ask the same Redis, and a restart of one server doesn't matter." : "Only one server knows the user. Choose Redis in step 2."],
    ["Every login ends some day", rule === "both" || rule === "fixed", rule === "" ? "You haven't chosen when a login ends. Go to step 4." : rule === "idle" ? "Somebody who opens a page often enough is never logged out. This is also true for a thief with a stolen session. Go back to step 4." : rule === "fixed" ? `After ${max === 1 ? "one hour" : `${max} hours`}, everybody has to log in again. But a computer in a library stays logged in until then.` : "A login ends after a pause, and at the latest after the longest time."],
    ["A user can log out on all devices", all === "set" || all === "number", all === "" ? "You haven't chosen a way. Go to step 5." : all === "scan" ? "To find the logins of one user, Redis has to look at all keys. Go back to step 5." : "You reach all logins of one user without a search."],
    ["Nobody can guess an ID", id === "random" && bits >= 128, id === "" ? "You haven't chosen how to make the ID. Go to step 6." : id === "counter" ? "The next number is easy to guess. Go back to step 6." : bits < 128 ? `With ${bits} random bits, a program could find a login. Use 128 bits in step 6.` : "The ID has 128 random bits."],
    ["Logins don't disappear when memory is full", policy === "apart", policy === "" ? "You haven't tried it yet. Go to step 7." : policy === "apart" ? "Logins have a Redis of their own, so copies of pages can't push them out." : policy === "noeviction" ? "The logins stayed, but Redis refused new data. New users can't log in then. Go back to step 7." : `Only ${full?.logins ?? 0} of 40 logins were left. Go back to step 7.`],
    ["There is a plan for a restart", keep !== "", keep === "" ? "You haven't chosen one. Go to step 8." : keep === "none" ? "Everybody has to log in again after a restart. That is allowed, if you decided it." : keep === "rdb" ? "People who logged in after the last snapshot have to log in again." : "At most about one second of logins is lost."],
  ];
  return (
    <Project id="login-sessions" steps={9}>
      <Before title="What a session is">
        <P text="A browser doesn't stay connected to a website. Each page is a new request, and the server has to find out again who is asking. So after the login, the server makes a **session**:" />
        <List ordered items={["The server makes a long random text, the session ID.", "It saves who you are under this ID, for example in Redis.", "It sends the ID to your browser in a **cookie**, a small text that the browser sends back with every request.", "With each request, the server looks up the ID and knows who you are."]} />
        <P text="Whoever has the ID is logged in as you. That is why several steps of this project are about safety." />
      </Before>

      <Stage n={1} title="Say how long a login lasts">
        <p>Two times matter: how long may somebody do nothing, and how long may a login last in total?</p>
        <div className="row">
          <Range label="Longest pause" value={idle} min={5} max={120} step={5} unit=" minutes" onChange={setIdle} />
          <Range label="Longest login" value={max} min={1} max={20} unit={max === 1 ? " hour" : " hours"} onChange={setMax} />
        </div>
        <p style={{ marginTop: 14 }}>A bank uses a few minutes and less than an hour. A shop uses days or weeks, and asks for the password again before somebody pays.</p>
      </Stage>

      <Stage n={2} title="First version: each server remembers">
        <p>The simplest place is the memory of the server where you logged in. But a busy website has several servers, and your next request can arrive at any of them. Here there are two, and they take turns.</p>
        <Task text={'You logged in on server 1. Press "Open a page" a few times. Then choose Redis and do the same. At the end, restart server 1 in both designs.'} />
        <Seg label="Where the session is" value={place} options={[["server", "In the memory of the server"], ["redis", "In Redis"]]} onChange={(v) => (setPlace(v), setPages(0), setRestarted(0))} />
        <div className="row" style={{ marginTop: 14 }}>
          <Btn kind="primary" onClick={() => setPages(pages + 1)}>
            Open a page
          </Btn>
          <Btn onClick={() => setRestarted(restarted + 1)}>Restart server 1</Btn>
        </div>
        <p aria-live="polite" className={`verdict ${known ? "ok" : "no"}`}>
          {known ? `Server ${server} answers: Hello Mia.` : `Server ${server} answers: Please log in. ${server === 2 ? "It never heard of you, because you logged in on server 1." : "Its memory is empty after the restart."}`}
        </p>
        <P live muted text={restarted ? `Server 1 was restarted ${restarted === 1 ? "once" : `${restarted} times`}. Its own memory is empty now.` : "No server was restarted yet."} />
        <P text="You could always send a user to the same server. But then every restart still logs people out, and one server can get many more users than the other." />
      </Stage>

      <Stage n={3} title="Put the session into Redis">
        <P text="A session has several parts, so a **hash** fits well. It is one key with named fields. `EXPIRE` gives the key a time to live, and Redis deletes it by itself after that time. Each page that you open sets the time again." />
        <Task text={`Log in, open a page, and wait 20 minutes. Do this a few times. Then wait an hour. Your longest pause is ${idle} minutes.`} />
        <div className="row">
          <Btn kind="primary" disabled={!!alive} onClick={() => cli.run(`HSET ${SESSION} user 42 name Mia`, `EXPIRE ${SESSION} ${idle * 60}`)}>
            Log in
          </Btn>
          <Btn onClick={open}>Open a page</Btn>
          <Btn onClick={() => cli.skip(20 * 60_000, "20 minutes later.")}>Wait 20 minutes</Btn>
          <Btn onClick={() => cli.skip(60 * 60_000, "One hour later.")}>Wait an hour</Btn>
          <Btn onClick={() => cli.run(`DEL ${SESSION}`)}>Log out</Btn>
        </div>
        <Screen cli={cli} />
        <P muted text="If the program stops between HSET and EXPIRE, the session stays forever. So send both together with MULTI and EXEC. [The lesson about transactions](/learn/tx-multi) explains them." />
      </Stage>

      <Stage n={4} title="Decide when a login ends">
        <P text="Now look at a whole day. A user logs in and opens a page regularly for 14 hours. Or it isn't the user, but a thief who has stolen the session ID. Red is the time after the longest login that you chose in step 1." />
        <Range label="Opens a page every" value={every} min={5} max={120} step={5} unit=" minutes" onChange={setEvery} />
        <Timeline
          label={`One day. ${rows.map((x) => `${{ idle: "After a pause", fixed: "After a fixed time", both: "Both" }[x.r]}: logged in for ${(x.end / 60).toFixed(1)} hours`).join(". ")}.`}
          end={DAY / 60}
          unit="hours"
          lines={[max]}
          rows={rows.map((x) => ({ name: { idle: "After a pause", fixed: "Fixed time", both: "Both" }[x.r], bars: [{ from: 0, to: x.end / 60, tone: x.end > max * 60 ? "bad" : "good" }] }))}
          legend={[["good", "logged in"], ["bad", "longer than you wanted"]]}
        />
        <Choice<End>
          label="When a login ends"
          value={rule}
          onChange={setRule}
          options={[
            ["idle", "After a pause", "Each page sets the time to live again. An active user is never disturbed, and a thief isn't either."],
            ["fixed", "After a fixed time", "`EXPIRE` runs only once, at the login. The user is logged out at that time, also in the middle of some work."],
            ["both", "After a pause, and at the latest after a fixed time", "Save the end of the login in the hash, in a field `until`. Each page sets the time to live again, but never later than `until`. `EXPIREAT` takes a moment on the clock instead of a number of seconds."],
          ]}
        />
      </Stage>

      <Stage n={5} title="Log out on all devices">
        <p>Mia is logged in on a phone, a laptop and a computer at work. The phone is stolen. Mia presses &quot;Log out everywhere&quot;. The keys contain only random IDs, so how do you find the right three?</p>
        <Range label="All sessions in Redis" value={count} min={10} max={5000} step={10} unit=" thousand" onChange={setCount} />
        <Amounts label="Keys that Redis looks at" items={[{ name: "Search all keys", n: count * 1000, text: num(count * 1000), bad: true }, { name: "A set for each user", n: 4, text: "4" }, { name: "A number for each user", n: 1, text: "1" }]} />
        <P muted text="Keys that Redis has to look at to log out one user with three sessions." />
        <Choice
          label="How to find the sessions of a user"
          value={all}
          onChange={setAll}
          options={[
            ["scan", "Search all keys", "`SCAN` goes through all keys in small steps, and your server looks into every session. That is too slow for a button."],
            ["set", "Keep a set for each user", "At each login, `SADD user:42:sessions 9fK2vQ` adds the ID to a set. To log out everywhere, you read the set and delete these keys. You can also show Mia a list of devices. Sessions that ended by themselves stay in the set, so remove them when you read it."],
            ["number", "Keep a number for each user", "Each session remembers the number that the user had at the login. \"Log out everywhere\" adds 1 with `INCR user:42:logins`, so all old sessions have the wrong number. In return, every request reads one more key."],
          ]}
        />
        <Code lang="redis" text={"SMEMBERS user:42:sessions\nDEL session:9fK2vQ session:Lw81xe session:p0RrT4 user:42:sessions"} />
      </Stage>

      <Stage n={6} title="Make an ID that nobody can guess">
        <Guess q="Is the number from INCR a good session ID? Every number comes only once." options={[["Yes", false], ["No", true]]} why="If your ID is 8731, somebody else has 8730. Whoever sends that number is logged in as this person. An ID must be different each time, and it must also be impossible to guess." />
        <P text={`How long does a program need that tries 1,000 IDs a second? There are ${num(count * 1000)} sessions, from step 5. A **bit** is a 0 or a 1. Each additional bit doubles the number of possible IDs.`} />
        <Range label="Random bits in the ID" value={bits} min={16} max={128} step={16} onChange={setBits} />
        <div aria-live="polite">
          <Stats items={[["Until it finds a session, on average", span(seconds), seconds > 1000 * YEAR ? "good" : "bad"], ["Length, written with 0 to 9 and a to f", `${bits / 4} signs`]]} />
        </div>
        <Choice label="How to make the ID" value={id} onChange={setId} options={[["counter", "A counter", "Easy to guess, whatever its length."], ["random", "Random bits", "Take them from the random numbers that your language offers for security, not from the ones for games. The functions for games can be predicted."]]} />
        <P text="Make a new ID right after the login, even if the visitor had one before. Otherwise somebody can send you a link with an ID that they know, wait for your login, and use the same ID." />
      </Stage>

      <Stage n={7} title="What if the memory is full?">
        <p>The same Redis also keeps copies of pages. A robot opens thousands of pages, and memory gets full. A setting says what Redis may delete then.</p>
        <Task text="Press each button. There are 40 sessions at the start, and then 400 copies of pages arrive." />
        <Choice<Policy | "apart">
          label="What Redis may delete"
          value={policy}
          onChange={(v) => (setPolicy(v), setFull(fill(v)))}
          options={[
            ["allkeys-lru", "allkeys-lru", "Redis deletes keys that were not used for a long time, sessions too."],
            ["volatile-ttl", "volatile-ttl", "Redis deletes the keys that end soonest. Here a session ends after 30 minutes and a page after 60, so the sessions go first."],
            ["noeviction", "noeviction", "Redis deletes nothing and refuses to save more. The sessions stay, but new ones can't be saved either."],
            ["apart", "A Redis of its own for sessions", "The copies of pages are on another Redis server. Give the one with the sessions enough memory, and the setting `noeviction`."],
          ]}
        />
        {full && <Stats items={[["Sessions left", `${full.logins} of 40`, full.logins < 40 ? "bad" : "good"], ["Times that Redis refused to save", num(full.refused), full.refused ? "bad" : undefined]]} />}
      </Stage>

      <Stage n={8} title="Calculate the memory, and plan a restart">
        <Range label="Fields in each session" value={fields} min={2} max={30} onChange={setFields} />
        <div style={{ height: 12 }} />
        <Stats items={[["For one session", `${num(one)} B`], [`For ${num(count * 1000)} sessions`, big(one * count * 1000)], ["Trips to Redis for each page", rule === "" ? "1 or 2" : rule === "fixed" ? 1 : 2]]} />
        <P muted text={`${MEMORY} The two trips can be one if your server sends both commands together. That is called pipelining.`} />
        <p style={{ marginTop: 18 }}>Redis restarts, for example for an update. Should people stay logged in?</p>
        <Choice label="After a restart" value={keep} onChange={setKeep} options={[["none", "Everybody logs in again", "You need no files. But all users see the login page at the same moment, and checking many passwords at once is hard work for your servers."], ["rdb", "Save a snapshot now and then", "Redis writes everything into a file, for example each five minutes. Newer sessions are lost. A session that was deleted since then is back, also one that somebody ended with \"Log out\"."], ["aof", "Save every change", "Redis adds each change to the append-only file (AOF). With the normal setting it makes the file safe once a second."]]} />
      </Stage>

      <Stage n={9} title="Check your design">
        <Check verdicts={verdicts} done="Your design works. Go back to step 1, set the times for a bank, and check whether you would choose the same again." next={["Mark the cookie as `HttpOnly`, so that scripts on the page can't read it, and as `Secure`, so that it is sent only over an encrypted connection.", "Ask for the password again before something important, such as a payment or a new email address.", "Don't keep passwords or card numbers in the session."]} />
      </Stage>
    </Project>
  );
}
