"use client";
import { useState, type ReactNode } from "react";
import { LabelRow, PageHead, Title } from "@/components/brand";
import { Code } from "@/components/Code";
import { Inline } from "@/components/Markdown";
import { Btn, Range, Seg, Stats } from "@/components/ui";
import { ValueView } from "@/components/views";
import { SCRIPTS } from "@/data/limiter-scripts";
import { MiniRedis } from "@/engine/redis";
import { fmtBytes } from "@/engine/sizes";
import { useRedis } from "@/lib/useRedis";
import { runLimiter, runRace, traffic, type Algo, type Pattern } from "@/sims/ratelimit";

const ALGOS: [Algo, string][] = [["fixed", "Fixed window"], ["log", "Sliding log"], ["counter", "Sliding counter"], ["bucket", "Token bucket"]];
type Atomic = "getset" | "incr" | "lua";
type Fail = "open" | "closed" | "local";

const STEPS = 9;
function Stage({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <section className="stage" aria-label={`Step ${n}: ${title}`}>
      <LabelRow left={`Step ${n} of ${STEPS}`} />
      <h2>
        <Title text={title} />
      </h2>
      {children}
    </section>
  );
}
function P({ text, muted = false }: { text: string; muted?: boolean }) {
  return (
    <p className={muted ? "small muted" : undefined}>
      <Inline text={text} />
    </p>
  );
}
/** What to press in a step, and what to look at. */
const Task = ({ text }: { text: string }) => <P text={`**Do this:** ${text}`} />;

/** The small example in step 3: a limit of 3 a minute, and six requests, in seconds after 12:00:00. */
export const EXAMPLE = { limit: 3, windowMs: 60_000, times: [50, 55, 58, 62, 65, 85] };
const clock = (s: number) => `12:0${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
const HOW: { a: Algo; how: string; example: string; weak: string }[] = [
  {
    a: "fixed",
    how: "Redis has one counter for each minute. Every request adds 1. When the counter is above the limit, the request is refused. The next minute has a new counter.",
    example: "The counter of 12:00 goes up to 3. At 12:01 a new counter starts at 0, so the next three requests are allowed too.",
    weak: "Six requests get through in 35 seconds, although the limit is 3 a minute. This can happen each time a new window starts. In return, it needs only one number for each user.",
  },
  {
    a: "log",
    how: "Redis keeps a list with the time of every allowed request. For each new request it first deletes the times that are 60 seconds old or older. Then it counts what is left.",
    example: "At 12:01:02, all three times from 12:00 are still in the list, so the request is refused. The next request is allowed at 12:01:50, because then the first time is 60 seconds old.",
    weak: "This way is exact. But it needs memory for every single request, not only for a number.",
  },
  {
    a: "counter",
    how: "Redis keeps two counters: one for this minute and one for the minute before. The last 60 seconds cover all of this minute so far and a part of the minute before. So the old counter counts only in part.",
    example: "At 12:01:02, 58 seconds of the minute before are still inside the last 60 seconds. So its 3 requests count as 3 × 58 / 60 = 2.9. With the new request that makes 3.9. This is more than 3, so it is refused. At 12:01:25 they count as 3 × 35 / 60 = 1.75. With the new request that makes 2.75, so it is allowed.",
    weak: "This is an estimate. It assumes that the old requests were spread evenly over their minute. Here they all came at the end of the minute, so the request at 12:01:25 is allowed too early. In return, it needs only two numbers.",
  },
  {
    a: "bucket",
    how: "Think of a bucket that holds 3 tokens, like small coins. Every request takes one token out. If there is no whole token, the request is refused. New tokens come in slowly, here one every 20 seconds (60 / 3), until the bucket is full again.",
    example: "The first three requests take the 3 tokens. At 12:01:02, 12 seconds after the first request, only 12 / 20 = 0.6 of a token has come in. So the request is refused. At 12:01:25 it is 35 / 20 = 1.75 tokens, so the request is allowed.",
    weak: "This is the fourth request in 35 seconds, although the limit is 3 a minute. A token bucket allows a full bucket and also the tokens that come in meanwhile. In one minute that can be up to twice the limit. Choose it when many requests at once are normal for your users, and only the average matters.",
  },
];

/** An example call of each script: its keys, and what comes after the limit and the window. */
const CALL: Record<Algo, { keys: string[]; extra: string }> = {
  fixed: { keys: ["rl:{user:42}:29333333"], extra: "" },
  log: { keys: ["rl:{user:42}"], extra: " req-100001" },
  counter: { keys: ["rl:{user:42}:29333333", "rl:{user:42}:29333332"], extra: " 5000" },
  bucket: { keys: ["rl:{user:42}"], extra: "" },
};

/** Memory one busy user costs, worked out by filling the simulator with that user's state. */
export function stateBytes(algo: Algo, limit: number): number {
  const r = new MiniRedis({ now: () => 1_760_000_000_000 });
  if (algo === "fixed") r.exec(`SET rl:{user:42}:29333333 ${limit} EX 60`);
  if (algo === "counter") for (const w of [29333332, 29333333]) r.exec(`SET rl:{user:42}:${w} ${limit} EX 60`);
  if (algo === "log") r.call(["ZADD", "rl:{user:42}", ...Array.from({ length: limit }, (_, i) => [String(1_760_000_000_000 + i * 37), `req-${String(100000 + i)}`]).flat()]);
  if (algo === "bucket") r.exec("HSET rl:{user:42} tokens 3.4166666666666665 at 1760000000000");
  if (algo === "log" || algo === "bucket") r.exec("EXPIRE rl:{user:42} 60");
  return [...r.db.values()].reduce((n, k) => n + r.keyMemory(k), 0);
}

/** Memory for many users, in units of 1,000, so that the reader can check it in their head. */
const mb = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${(n / 1e6).toFixed(1)} MB`);

export function RateLimiterScreen() {
  const [limit, setLimit] = useState(10);
  const [win, setWin] = useState(60);
  const [strict, setStrict] = useState<"hard" | "soft">("hard");
  const [algo, setAlgo] = useState<Algo>("fixed");
  const [pattern, setPattern] = useState<Pattern>("boundary");
  const [atomic, setAtomic] = useState<Atomic>("getset");
  const [servers, setServers] = useState(4);
  const [fail, setFail] = useState<Fail | "">("");
  const [users, setUsers] = useState(100);
  const [guess, setGuess] = useState<"" | "yes" | "no">("");
  const h = useRedis();
  const soft = Math.floor(limit * 1.5);
  const windowMs = win * 1000;
  const times = traffic(pattern, limit, windowMs);
  const results = ALGOS.map(([a, name]) => ({ a, name, r: runLimiter(a, times, limit, windowMs) }));
  const cur = results.find((x) => x.a === algo) ?? results[0];
  const most = (a: Algo) => results.find((x) => x.a === a)!.r.worstWindow;
  const span = Math.max(times[times.length - 1] * 1.05, windowMs * 1.2);
  const race = runRace(atomic, servers, limit - 1, limit);
  const key = "rl:{user:42}:29333333";
  const kv = h.redis.lookup(key, "peek");
  const count = kv?.value.type === "string" ? Number(kv.value.s) : 0;
  const enough = count > limit + 20;
  const bytes = stateBytes(algo, limit);
  const accepted = strict === "hard" ? limit : soft;
  const okWindow = cur.r.worstWindow <= accepted;
  const verdicts: [string, boolean, string][] = [
    [
      `Never more than ${accepted} requests in any ${win} seconds`,
      okWindow,
      okWindow
        ? `With the requests that you chose in step 3, "${cur.name}" let at most ${cur.r.worstWindow} through in any ${win} seconds.`
        : `"${cur.name}" let ${cur.r.worstWindow} requests through within ${win} seconds. Choose another way to count in step 3${strict === "hard" ? ", or say in step 1 that a few more are fine" : ""}.`,
    ],
    [
      "Safe with several servers",
      atomic !== "getset",
      atomic === "getset" ? "With GET and then SET, several servers can read the same old number. Choose another way in step 5." : "Checking and counting happen in one step inside Redis, so no other server can get in between.",
    ],
    [
      "Works in a Redis cluster",
      true,
      "In a cluster, several servers share the keys. All keys of one user contain the same part in curly brackets, `{user:42}`. This keeps them on the same server, so one script can use them all. You can read more in [the lesson about slots](/learn/cluster-slots).",
    ],
    [
      "There is a plan for when Redis is down",
      fail !== "",
      fail === ""
        ? "You haven't chosen one yet. Go to step 7."
        : {
            open: "All requests are allowed while Redis is down. The service behind the limiter must be able to handle that.",
            closed: "All requests are refused while Redis is down. So when Redis stops working, your service stops working too.",
            local: "Each server counts for itself while Redis is down, with a smaller limit. The total is then not exact. For a short time that is usually fine.",
          }[fail],
    ],
  ];
  const incrOnly = atomic === "incr" && algo !== "fixed";
  const secs = (ms: number) => Number((ms / 1000).toFixed(ms < 10_000 ? 1 : 0));
  return (
    <div className="wrap page" style={{ maxWidth: 940 }}>
      <PageHead label="Project 1 / Rate limiter" right="Nine steps" title="Build a rate limiter" light="Step by step">
        A rate limiter is a rule that stops somebody from sending too many requests. For example: each user may send 10 requests a minute. On this page you choose how to count the requests, and you see what each choice lets through.
      </PageHead>

      <section className="stage" aria-label="What a rate limiter does">
        <LabelRow left="Before you start" />
        <h2>
          <Title text="What a rate limiter does" />
        </h2>
        <p>Imagine a shop with a login page. A program tries 1,000 passwords a minute for the same user. A rate limiter allows the first 10 tries and refuses all others until the minute is over.</p>
        <p>This is what happens with every request:</p>
        <ol>
          <li>The request arrives at your server.</li>
          <li>Your server asks Redis: how many requests has this user sent in the last minute?</li>
          <li>If the number is below the limit, your server does its work and answers.</li>
          <li>
            If not, your server refuses the request. It answers with the error <code>429 Too Many Requests</code>.
          </li>
        </ol>
        <P text="Why is the number in Redis? A busy website has several servers, and they all need the same number. Redis is quick, and all servers can use the same number there. Step 4 shows what can still go wrong." />
        <P text="One more word: the time that the rule is about is called the **window**. If the rule is 10 requests a minute, the window is one minute." />
      </section>

      <Stage n={1} title="Choose the limit">
        <P text="How many requests may one user send, and in how much time? All numbers on this page follow from these two." />
        <Task text="Leave both sliders as they are for the first time. You can come back and change them at any time." />
        <div className="row">
          <Range label="Requests allowed" value={limit} min={3} max={50} onChange={setLimit} />
          <Range label="Length of the window" value={win} min={10} max={120} step={10} unit=" s" onChange={setWin} />
        </div>
        <p style={{ margin: "16px 0 8px" }}>What happens if a few more requests get through?</p>
        <Seg label="How strict the limit is" value={strict} options={[["hard", "That must never happen"], ["soft", "That is fine"]]} onChange={setStrict} />
        <p style={{ marginTop: 12 }} aria-live="polite">
          {strict === "hard"
            ? `This is right for a login page, or for something that people pay for. The check in step 9 will accept at most ${limit} requests in any ${win} seconds.`
            : `This is right when you only want to protect a server from too much work. The check in step 9 will accept up to ${soft} requests in any ${win} seconds.`}
        </p>
      </Stage>

      <Stage n={2} title="Count with one number">
        <P text="The simplest way is one counter for each user and each window. Redis has a command for this: `INCR` adds 1 to a number and answers with the new number. If the key doesn't exist yet, it starts at 0." />
        <Code lang="redis" text={`INCR ${key}\nEXPIRE ${key} ${win}`} />
        <ul>
          <li>
            <Inline text="`rl` is short for rate limiter, and `{user:42}` is the user." />
          </li>
          <li>
            <Inline text="`29333333` is the number of the window. Your server calculates it from the clock, for example the number of minutes since 1970. So every window has its own key." />
          </li>
          <li>
            <Inline text={`\`EXPIRE\` tells Redis to delete the counter after ${win} seconds. Your server sends it only with the first request of a window.`} />
          </li>
        </ul>
        <Task text={`Press "Send a request" ${limit + 1} times and look at the answer next to the buttons. Then press "Start a new window".`} />
        <div className="row">
          <Btn
            kind="primary"
            disabled={enough}
            onClick={() => {
              h.run(`INCR ${key}`);
              if (count === 0) h.run(`EXPIRE ${key} ${win}`);
            }}
          >
            Send a request
          </Btn>
          <Btn onClick={h.reset}>Start a new window</Btn>
          <span aria-live="polite">
            {count === 0 ? "No requests yet." : count <= limit ? `Request ${count} is allowed. ${limit - count} left.` : `Request ${count} is refused with the error 429.`}
            {enough && " These are enough requests. Start a new window."}
          </span>
        </div>
        {kv ? (
          <div style={{ marginTop: 16 }}>
            <p className="small muted">This is what Redis has in memory now:</p>
            <ValueView kv={kv} />
            <P muted text={`This counter takes ${fmtBytes(h.redis.keyMemory(kv))} of memory. That is the key, the number and what Redis needs to manage them.`} />
          </div>
        ) : (
          <P muted text="A new window has a new key, so there is no counter in memory until the first request." />
        )}
      </Stage>

      <Stage n={3} title="Choose how to count">
        <P text="The counter from step 2 is called a fixed window. It has a weak point, so people use three other ways too. Here are all four with the same small example." />
        <P text="**The example:** the limit is 3 requests a minute. A user sends six requests, at 12:00:50, 12:00:55, 12:00:58, 12:01:02, 12:01:05 and 12:01:25." />
        {HOW.map((x, i) => (
          <div key={x.a} style={{ marginTop: 26 }}>
            <h3>
              {i + 1}. {ALGOS.find((y) => y[0] === x.a)![1]}
            </h3>
            <P text={x.how} />
            <details className="reveal" open={i === 0}>
              <summary>What happens in the example</summary>
              <P text={x.example} />
            </details>
            <P text={x.weak} />
          </div>
        ))}
        <p style={{ marginTop: 26 }}>The same example in one table:</p>
        <div className="scroll" tabIndex={0} role="group" aria-label="Table: which requests are allowed in the example">
          <table>
            <thead>
              <tr>
                <th>Request at</th>
                {ALGOS.map(([a, name]) => (
                  <th key={a}>{name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {EXAMPLE.times.map((t, i) => (
                <tr key={t}>
                  <td>{clock(t)}</td>
                  {ALGOS.map(([a]) => (
                    <td key={a}>{runLimiter(a, EXAMPLE.times.map((x) => x * 1000), EXAMPLE.limit, EXAMPLE.windowMs).decisions[i].allowed ? "allowed" : "refused"}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <h3 style={{ marginTop: 34 }}>Try them with your own limit</h3>
        <P text={`Now the limit is yours again: ${limit} requests in ${win} seconds. The same requests go through all four.`} />
        <Task text="Choose how the requests arrive. For each way of counting, look at the bold number. It says how many requests got through in the busiest window. Red means more than your limit." />
        <Seg label="How the requests arrive" value={pattern} options={[["boundary", "Around the start of a new window"], ["burst", "Many at once"], ["steady", "Spread out"]]} onChange={setPattern} />
        <p style={{ marginTop: 12 }} aria-live="polite">
          {
            {
              boundary: `${times.length} requests within ${secs(times[times.length - 1] - times[0])} seconds. Half of them come just before a new window starts, and half just after.`,
              burst: `${times.length} requests within ${secs(times[times.length - 1] - times[0])} seconds, in the middle of a window.`,
              steady: `${times.length} requests, spread evenly over ${secs(times[times.length - 1] - times[0])} seconds. That is more than the limit allows.`,
            }[pattern]
          }
        </p>
        <p className="small muted">In each picture, time goes from left to right. A mark in the upper row is an allowed request, and a mark in the lower row is a refused one. A new window starts at the dashed line.</p>
        <div style={{ marginTop: 14 }}>
          {results.map(({ a, name, r }) => (
            <div key={a}>
              <div className="alloc-h">
                <b>{name}</b>
                <span>
                  {r.allowed} of {times.length} allowed. Most in {win} s: <strong style={{ color: r.worstWindow > limit ? "var(--fail)" : "var(--persist)" }}>{r.worstWindow}</strong>
                  {r.worstWindow > limit ? " (too many)" : ""}. Redis keeps {r.peakState} {r.peakState === 1 ? "number" : a === "log" ? "entries" : "numbers"}
                </span>
              </div>
              <div className="dots" role="img" aria-label={`${name}: ${r.allowed} allowed, ${times.length - r.allowed} refused`}>
                <em style={{ left: `${(windowMs / span) * 100}%` }} />
                {r.decisions.map((d, i) => (
                  <i key={i} className={d.allowed ? "" : "no"} style={{ left: `${(d.t / span) * 100}%` }} />
                ))}
              </div>
            </div>
          ))}
        </div>
        <ul aria-live="polite">
          {most("fixed") > limit && <li>{`Why does the fixed window let ${most("fixed")} through? There are two counters. ${limit} requests fit into the old window and ${limit} into the new one.`}</li>}
          {most("counter") > limit && <li>{`Why does the sliding counter let ${most("counter")} through? It assumes that the old requests were spread evenly, but they all came at the end of the window.`}</li>}
          {most("bucket") > limit && (
            <li>
              {`Why does the token bucket let ${most("bucket")} through, when the limit is ${limit}? The bucket is full at the start: ${limit} tokens. One more token comes in every ${Number((win / limit).toFixed(1))} seconds. ${most("bucket") - limit === 1 ? "One of these was" : `${most("bucket") - limit} of these were`} used as well, so ${limit} + ${most("bucket") - limit} = ${most("bucket")}.`}
            </li>
          )}
          {results.every((x) => x.r.worstWindow <= limit) && <li>With these requests, all four stay inside the limit. Try the other ways in which requests can arrive.</li>}
        </ul>
        <p>Which one do you want to build? The next steps use your choice.</p>
        <Seg label="Your way to count" value={algo} options={ALGOS} onChange={setAlgo} />
        <p style={{ marginTop: 12 }} aria-live="polite">
          {
            {
              fixed: "This is the simplest way, and it needs the least memory. Choose it if it doesn't matter that up to twice the limit can get through around the start of a new window.",
              log: "This way is always exact, but it needs the most memory. Choose it for small limits, such as login tries.",
              counter: "This way is almost exact, and it needs only two numbers. It is a good choice for many websites.",
              bucket: "This way allows many requests at once, and after that only as many as new tokens come in. Choose it if the average matters, and not every single minute.",
            }[algo]
          }
        </p>
      </Stage>

      <Stage n={4} title="Now there are several servers">
        <P text={`Say a programmer doesn't use \`INCR\`. The server reads the number with \`GET\`, compares it with the limit, and writes the new number with \`SET\`.`} />
        <p>
          One request is left: the number is {limit - 1} and the limit is {limit}. Now {servers} servers each get a request at the same moment. Can more than one of these requests get through?
        </p>
        <Task text="Think about it, then press an answer." />
        <Range label="Servers" value={servers} min={2} max={8} onChange={setServers} />
        <div className="row" style={{ marginTop: 10 }}>
          <Btn onClick={() => setGuess("yes")}>Yes</Btn>
          <Btn onClick={() => setGuess("no")}>No, Redis runs one command at a time</Btn>
        </div>
        <div aria-live="polite">
          {guess && (
            <p style={{ marginTop: 12 }} className={`verdict ${guess === "yes" ? "ok" : "no"}`}>
              {guess === "yes" ? "Right. " : "Yes, it can happen. "}
              Redis runs one command at a time, but GET and SET are two commands. Between them, all the other servers can read the same old number. This kind of mistake is called a race condition.
            </p>
          )}
        </div>
      </Stage>

      <Stage n={5} title="Make counting safe">
        <P text="The check and the new number must happen in one step. There are two ways to do that. One is `INCR`, which adds and answers in one command. The other is a **Lua script**: a small program that you send to Redis. Redis runs it from start to end, and runs nothing else in between." />
        <Task text='Press the three buttons one after another and look at "Were allowed". Only 1 request should get through.' />
        <Seg label="How the count is updated" value={atomic} options={[["getset", "GET, then SET"], ["incr", "INCR first, then compare"], ["lua", "One Lua script"]]} onChange={setAtomic} />
        <p className="small muted" style={{ marginTop: 14 }}>
          What Redis does, from top to bottom, when {servers} servers ask at the same moment:
        </p>
        <ol className="log" style={{ margin: "8px 0 14px", maxHeight: "none" }}>
          {race.steps.map((s) => (
            <li key={s.at}>
              <span className="at" style={{ minWidth: 60 }}>
                {s.server}
              </span>
              <span className={`mono small ${s.bad ? "bad" : ""}`}>{s.text}</span>
            </li>
          ))}
        </ol>
        <Stats items={[["Should be allowed", 1], ["Were allowed", race.allowed, race.allowed > 1 ? "bad" : "good"], ["Number in Redis at the end", race.final]]} />
        <p style={{ marginTop: 14 }} aria-live="polite">
          {
            {
              getset: `This is wrong. Every server read the number ${limit - 1}, so each one thought that one request was left.`,
              incr: "This is right. Each server gets a different number back, so only one of them sees that it is still inside the limit. The refused requests also raise the number. That does no harm in a fixed window, because the counter is soon deleted.",
              lua: "This is right. Redis finishes one script before it starts the next, so nobody can read the number between the check and the change. A script also works for all four ways to count.",
            }[atomic]
          }
        </p>
      </Stage>

      <Stage n={6} title="Read the code">
        {atomic === "getset" ? (
          <p className="verdict no">The choice in step 5 is GET and then SET. That isn&apos;t safe with more than one server, so there is no code for it here. Choose one of the other two ways in step 5.</p>
        ) : (
          <>
            <P text={`This script does all of the work for your choice, "${cur.name}". You don't have to understand every line. The lines that start with \`--\` say what happens.`} />
            {incrOnly && <p>In step 5 you chose INCR alone. That is enough only for the fixed window. {cur.name} has to read and change more than one thing, so it needs a script.</p>}
            <Code lang="lua" text={SCRIPTS[algo].script} />
            <P text="Your server sends the script with the command `EVAL`. After the script come the number of keys, the keys, and then the other values:" />
            <Code lang="redis" text={`EVAL "the script above" ${CALL[algo].keys.length} ${CALL[algo].keys.join(" ")} ${limit} ${windowMs}${CALL[algo].extra}`} />
            <ul>
              <li>
                The script finds the keys in <code>KEYS</code>: <code>{SCRIPTS[algo].keys}</code>.
              </li>
              <li>
                <Inline
                  text={`It finds the other values in \`ARGV\`: the limit (${limit})${algo === "log" || algo === "counter" ? "," : " and"} the window in milliseconds (${windowMs.toLocaleString("en-US")})${algo === "log" ? ", and an ID that is different for every request" : algo === "counter" ? ", and how many milliseconds of this window are already over (here 5,000)" : ""}.`}
                />
              </li>
              <li>The answer is 1 if the request is allowed and 0 if it is refused.</li>
            </ul>
            {algo === "fixed" && (
              <>
                <P text="Since Redis 8.8 there is one command that does the same as this script:" />
                <Code lang="redis" text={`INCREX rl:{user:42}:29333333 UBOUND ${limit} EX ${win} ENX`} />
                <P text="`UBOUND` is the highest number allowed. `EX` is the time to live in seconds, and `ENX` sets it only if the key doesn't have one yet. The answer has two numbers: the count, and how much was added. If 0 was added, the request is refused." />
                <P muted text="We read this in the source code of Redis 8.12.2 (`t_string.c`). The simulated Redis on this site can't run this command." />
              </>
            )}
          </>
        )}
      </Stage>

      <Stage n={7} title="What if Redis doesn't answer?">
        <P text="Redis can be out of reach for some seconds, for example when the network has a problem or the server restarts. Then your limiter can't ask for the number. What should your server do with the requests?" />
        <Task text="Choose one, and read what it means." />
        <Seg label="What to do when Redis doesn't answer" value={fail as Fail} options={[["open", "Allow all requests"], ["closed", "Refuse all requests"], ["local", "Count on each server"]]} onChange={setFail} />
        <p style={{ marginTop: 12 }} aria-live="polite">
          {fail && verdicts[3][2]}
        </p>
        <P text="There is one more thing to know. If a Redis server breaks and a copy of it takes over, the last few changes can be missing. Then some users get a few more requests than allowed. For a rate limiter that is usually fine. For money it isn't. [The lesson about failover](/learn/replication-failover) explains why." />
      </Stage>

      <Stage n={8} title="Calculate the memory">
        <P text="Redis keeps everything in memory, so check how much your choice needs." />
        <Task text='Move the slider to the number of users that you expect. Then go back to step 3, choose "Sliding log", and look at the numbers here again.' />
        <Range label="Users in one window" value={users} min={10} max={5000} step={10} unit=" thousand" onChange={setUsers} />
        <div style={{ height: 12 }} />
        <Stats
          items={[
            ["For one user", fmtBytes(bytes)],
            ["For all users", mb(bytes * users * 1000)],
            ["Trips to Redis for each request", 1],
          ]}
        />
        <p style={{ marginTop: 14 }}>For one user, the four ways need: {ALGOS.map(([a, n]) => `${n.toLowerCase()} ${fmtBytes(stateBytes(a, limit))}`).join(", ")}. The sliding log needs more memory when the limit is higher. The others don&apos;t.</p>
        <P muted text="These numbers are calculated from the sizes in the Redis source code, for users who have used up their limit. A real server needs a little more, for example for the tables in which it finds the keys. How many requests a second Redis can handle isn't shown here. Measure that on your own server with the program `redis-benchmark`." />
      </Stage>

      <Stage n={9} title="Check your design">
        <p>A ✓ is good. A ✕ means that something is still missing, and the text says which step to go back to.</p>
        <ul className="goals">
          {verdicts.map(([name, ok, why]) => (
            <li key={name}>
              <span className={`g ${ok ? "ok" : ""}`} aria-hidden>
                {ok ? "✓" : "✕"}
              </span>
              <span>
                <strong>{name}.</strong>
                <span className="sr">{ok ? " Good." : " Still missing."}</span> <Inline text={why} />
              </span>
            </li>
          ))}
        </ul>
        <p>{verdicts.every((v) => v[1]) ? "Your design works for the requests that you tried. Go back to step 3, let the requests arrive in another way, and see whether it still works." : "Your design isn't ready yet. Go back to the steps with a ✕."}</p>
        <p>Before real users depend on it, three more things help:</p>
        <ul>
          <li>
            <Inline text="Tell the user how many requests are left, and when to try again. For the second there is a standard line in the answer of a web server: `Retry-After: 30` asks the user to wait 30 seconds." />
          </li>
          <li>Watch how many requests are refused. If the number suddenly goes up, somebody may be attacking you, or your limit is too low.</li>
          <li>Give your own programs a limit of their own, so that they don&apos;t use up the limit of a user.</li>
        </ul>
      </Stage>
    </div>
  );
}
