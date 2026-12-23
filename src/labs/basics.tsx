"use client";
import { useState } from "react";
import { Btn, Field, LabFrame, Notes, Seg } from "@/components/ui";
import { Terminal } from "@/components/Terminal";
import { Keyspace } from "@/components/views";
import type { CommandSpec } from "@/engine/commands";
import { MiniRedis, type ExecResult } from "@/engine/redis";
import { encodeCommand, encodeReply, formatReply } from "@/engine/reply";
import { fromBytes, splitArgs } from "@/engine/util";
import { story } from "@/lib/story";
import { useRedis } from "@/lib/useRedis";

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
/** The simulator's own answer to a command that only a real server has. */
const notHere = (r: ExecResult) => (r.reply.t === "error" && r.reply.v.startsWith("LAB ")) || r.spec?.name === "help";

const SAMPLE = ["DEL user:1 visits cart:7 jobs online board", 'SET user:1 "John" EX 600', "SET visits 1024", "HSET cart:7 apples 3 pears 1", "RPUSH jobs resize:1 resize:2 email:9", "SADD online 12 7 301", "ZADD board 120 ana 150 bo 90 chen"];

/** What the notes panel says when the last command left no note. */
function quiet(last: ExecResult | null): string {
  if (!last) return "Run a command. Then you can read here what it changed in the memory of Redis.";
  if (last.reply.t === "error") return "Redis refused this command, so nothing changed.";
  if (last.reply.t === "status" && last.reply.v === "QUEUED") return "Redis put this command in the waiting line of your transaction. It runs when you type EXEC.";
  if (last.spec?.write) return "Redis is done, and it didn't have to rebuild anything in memory.";
  return "This command changed nothing.";
}
/** O(1) and its relatives, in words. */
function effort(c: string): string {
  if (c.startsWith("O(1)")) return " O(1) means that the work stays the same, however much data there is.";
  if (c.startsWith("O(log N")) return " O(log N) means that the work grows only very slowly with the amount of data.";
  if (c.startsWith("O(N")) return " O(N) means that twice as much is twice the work.";
  return "";
}
function AboutCommand({ spec }: { spec: CommandSpec }) {
  const data = !["server", "transactions", "connection"].includes(spec.group);
  return (
    <div className="panel small">
      <h4>{spec.name.toUpperCase()}</h4>
      {spec.summary}.{spec.name !== "help" && ` Work for Redis: ${spec.complexity}.${effort(spec.complexity)}`}
      {data && (spec.write ? " This command can change data. So a real server also sends it to its copies (replicas) and to the append-only file, if you use them." : " This command only reads data.")}
    </div>
  );
}
/** The way of the last command through the server. */
function Story({ last }: { last: ExecResult }) {
  return (
    <div className="panel small">
      <h4>What the server did with {last.argv[0]?.toUpperCase()}</h4>
      <ol style={{ margin: 0 }}>
        {story(last).map((p) => (
          <li key={p.title}>
            <strong>{p.title}.</strong> {p.text}
          </li>
        ))}
      </ol>
    </div>
  );
}
const ahead = (ms: number) => {
  const s = ms / 1000;
  const h = Math.floor(s / 3600);
  const rest = s % 3600;
  return [h && plural(h, "hour"), rest && plural(rest, "second")].filter(Boolean).join(" and ");
};

const FIRST_LINE: Record<string, string> = { settings: "CONFIG GET maxmemory", strings: "SET word keyboard", limit: "INCR visits:ana", queue: "RPUSH mails:todo m1 m2 m3", hash: "HSET cart:42 lamp 1 book 2", set: "SADD likes:7 ana ben", zset: "ZADD game 120 ana 150 bo", ttl: "SET offer lamp EX 60", stream: "XADD door * who ana" };

export function TerminalLab({ variant, full = false }: { variant?: string; full?: boolean }) {
  const h = useRedis();
  const [sel, setSel] = useState<string | null>(null);
  const [n, setN] = useState(0);
  const [skipped, setSkipped] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const spec = h.last?.spec;
  const skip = (ms: number) => (h.skip(ms), setSkipped(skipped + ms));
  const load = () => (SAMPLE.forEach(h.run), setLoaded(true), setSel(null));
  const size = h.redis.db.size;
  return (
    <LabFrame id="terminal" title={full ? "Playground" : undefined} onReset={() => (h.reset(), setN(n + 1), setSel(null), setSkipped(0), setLoaded(false))}>
      <div className="lab-split">
        <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 10, alignContent: "start" }}>
          <Terminal key={n} handle={h} intro={`This is a simulated Redis 8.12. Type ${FIRST_LINE[variant ?? ""] ?? "SET name Ana"} and press Enter. HELP lists all commands.`} onRun={() => setSel(null)} />
          <div className="row">
            <Btn onClick={() => skip(10_000)}>Skip 10 seconds</Btn>
            <Btn onClick={() => skip(3_600_000)}>Skip an hour</Btn>
            <Btn onClick={load}>Load sample data</Btn>
          </div>
          <p className="small muted" style={{ margin: 0 }} aria-live="polite">
            {skipped ? `The clock of this server is now ${ahead(skipped)} ahead. ` : "The two Skip buttons move the clock of this server forward, so that you can see keys reach the end of their time. "}
            {loaded && "Six keys are ready: user:1, visits, cart:7, jobs, online and board. Try GET visits or TYPE board."}
          </p>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 12, alignContent: "start" }}>
          <Notes items={h.last?.notes ?? []} empty={quiet(h.last)} />
          {full ? spec && <AboutCommand spec={spec} /> : h.last && h.last.argv.length > 0 && !notHere(h.last) && <Story last={h.last} />}
        </div>
      </div>
      <div className="panel">
        <h4>All keys in this Redis (the keyspace){size > 0 ? `: ${size.toLocaleString("en-US")}` : ""}</h4>
        <Keyspace key={h.version} redis={h.redis} selected={sel ?? h.last?.argv[1] ?? null} onSelect={setSel} />
      </div>
    </LabFrame>
  );
}

interface WireLine {
  text: string;
  note?: string;
  /** True for a line that announces what comes, such as $3. */
  head: boolean;
}
/** Splits a RESP message into lines and says what each one means. */
export function explainWire(raw: string, request: boolean): WireLine[] {
  const out: WireLine[] = [];
  let i = 0;
  const value = (part: number, of: number) => {
    const end = raw.indexOf("\r\n", i);
    const text = raw.slice(i, end);
    const kind = text[0];
    const n = Number(text.slice(1));
    i = end + 2;
    const head = (note: string) => out.push({ text, note, head: true });
    if (kind === "$" || kind === "=") {
      if (n === -1) return head("there is no value");
      head(request ? `the next part has ${plural(n, "byte")}` : `a text with ${plural(n, "byte")} comes next`);
      const lines = raw.slice(i, i + n).split("\r\n");
      lines.forEach((t, k) => out.push({ text: t, note: k ? undefined : request ? (part === 1 ? "part 1, the command" : `part ${part} of ${of}`) : n ? "the text" : "the empty text", head: false }));
      i += n + 2;
    } else if (kind === "*" || kind === "~" || kind === "%") {
      if (n === -1) return head("there is no value");
      const kids = kind === "%" ? n * 2 : n;
      head(request ? `the command has ${plural(n, "part")}` : kind === "%" ? `${plural(n, "pair")} of a name and a value` : kind === "~" ? `a set with ${plural(n, "value")}` : `a list with ${plural(n, "value")}`);
      for (let k = 1; k <= kids; k++) value(k, kids);
    } else head({ "+": "a short status message", "-": "an error message", ":": "a whole number", ",": "a number that can have a decimal point", _: "there is no value", "#": "true or false" }[kind] ?? "");
  };
  while (i < raw.length) value(1, 1);
  return out;
}
function Wire({ text, request = false }: { text: string; request?: boolean }) {
  return (
    <div className="wire">
      {explainWire(text, request).map((l, i) => (
        <div key={i}>
          <span className={l.head ? "len" : ""}>{fromBytes(l.text)}</span>
          <span className="crlf"> \r\n</span>{" "}
          {l.note && (
            <span className="muted" style={{ font: "13px/1.4 var(--font-text)", marginLeft: 6 }}>
              {l.note}
            </span>
          )}
        </div>
      ))}
    </div>
  );
}
const RESP_SETUP = ["SET user:1 John", "HSET cart apples 3 pears 1", "ZADD board 12.5 ana", "SADD tags db cache"];
const RESP_EXAMPLES: [string, string][] = [
  ["SET user:1 John", "The answer +OK is a status: a short message that says it worked."],
  ["GET user:1", "The answer is a text. Its length comes first."],
  ["GET user:99", "This key doesn't exist. See how Redis says that there is no value, in RESP2 and in RESP3."],
  ["INCR visits", "The answer is a whole number. It starts with a colon."],
  ["INCR user:1", "The answer is an error, because John is not a number. It starts with a minus sign."],
  ["HGETALL cart", "A hash holds names with values. RESP2 sends one long list. RESP3 says that these are pairs."],
  ["ZSCORE board ana", "The answer is Ana's score. RESP2 sends it as a text, RESP3 as a number."],
  ["SMEMBERS tags", "The answer is a set. RESP2 sends it as a list. RESP3 marks it as a set."],
  ['SET greeting "olá 👋"', "The length counts bytes, not letters. The text has 5 characters but 9 bytes, because á needs 2 and 👋 needs 4."],
];
export function RespLab() {
  const [line, setLine] = useState("SET user:1 John");
  const [proto, setProto] = useState<"2" | "3">("2");
  const argv = splitArgs(line);
  const req = argv?.length ? encodeCommand(argv) : "";
  let res: ExecResult | null = null;
  if (argv?.length) {
    const redis = new MiniRedis({ now: () => 0 });
    for (const l of RESP_SETUP) redis.exec(l);
    res = redis.call(argv);
  }
  const reply = res ? encodeReply(res.reply, proto === "3" ? 3 : 2) : "";
  const about = RESP_EXAMPLES.find(([c]) => c === line.trim())?.[1];
  return (
    <LabFrame id="resp" onReset={() => (setLine("SET user:1 John"), setProto("2"))}>
      <div className="row end">
        <Field label="Command" value={line} onChange={(e) => setLine(e.target.value)} />
        <Seg label="Version of RESP" value={proto} onChange={setProto} options={[["2", "RESP2"], ["3", "RESP3"]]} />
      </div>
      <div className="presets" role="group" aria-label="Examples">
        {RESP_EXAMPLES.map(([p]) => (
          <button key={p} type="button" onClick={() => setLine(p)}>
            {p}
          </button>
        ))}
      </div>
      <p className="small" style={{ margin: 0 }} aria-live="polite">
        {about ?? "Press an example to see what is special about it."}
      </p>
      {argv === null ? (
        <p className="verdict no">There is an opening quote without a closing one. Add the missing quote.</p>
      ) : !argv.length || !res ? (
        <p className="verdict no">Type a command, for example GET user:1.</p>
      ) : (
        <div className="cols2">
          <div>
            <h4 style={{ marginBottom: 8 }}>The client sends {plural(req.length, "byte")}</h4>
            <Wire text={req} request />
          </div>
          <div>
            <h4 style={{ marginBottom: 8 }}>Redis answers with {plural(reply.length, "byte")}</h4>
            {notHere(res) ? (
              <p className="small muted" style={{ margin: 0 }}>
                This lab doesn&apos;t have the command {argv[0].toUpperCase()}, so it can&apos;t show the answer of a real server.
              </p>
            ) : (
              <>
                <Wire text={reply} />
                {proto === "2" && (
                  <p className="small muted" style={{ margin: "8px 0 0", whiteSpace: "pre-wrap" }}>
                    redis-cli shows this as: <span className="mono">{formatReply(res.reply)}</span>
                  </p>
                )}
              </>
            )}
          </div>
        </div>
      )}
      <p className="small muted" style={{ margin: 0 }}>
        <span className="mono">\r\n</span> stands for the two bytes that end a line. Before every command, the server has the same four keys: <span className="mono">user:1</span> (a text), <span className="mono">cart</span> (a hash), <span className="mono">board</span> (a sorted set) and <span className="mono">tags</span> (a set).
      </p>
    </LabFrame>
  );
}

interface Step {
  /** Where the command is during this step. */
  at: "program" | "network" | "redis";
  name: string;
  where: string;
  fn: string;
  text: (r: ExecResult) => string;
  state: (r: ExecResult) => string;
  wrong: string;
}
const badCount = (r: ExecResult) => r.reply.t === "error" && /wrong number/.test(r.reply.v);
const needs = (arity: number) => (arity === 1 ? "nothing after the name" : arity > 0 ? `exactly ${plural(arity - 1, "part")} after the name` : arity === -1 ? "any number of parts after the name" : `at least ${plural(-arity - 1, "part")} after the name`);
const bytes = (s: string) => fromBytes(s).replace(/\r\n/g, "\\r\\n\n").trimEnd();
const STEPS: Step[] = [
  {
    at: "program",
    name: "Program sends",
    where: "",
    fn: "",
    text: () => "The client library writes the command as a message in the format RESP. Then it gives the bytes to the operating system of your computer.",
    state: (r) => bytes(encodeCommand(r.argv)),
    wrong: "If the program can't connect at all, the command never leaves it. You see an error such as: Connection refused.",
  },
  {
    at: "network",
    name: "Command travels",
    where: "",
    fn: "",
    text: () => "A TCP connection carries the bytes to the other computer. TCP makes sure that all bytes arrive, and in the right order. It doesn't know where a command begins or ends.",
    state: (r) => `${plural(encodeCommand(r.argv).length, "byte")} on the way to port 6379`,
    wrong: "Opening a new connection for every command is slow, because both sides first have to exchange messages. A program should keep its connection open.",
  },
  {
    at: "redis",
    name: "Receive",
    where: "networking.c",
    fn: "readQueryFromClient()",
    text: () => "The operating system tells Redis that data has arrived. Redis copies the bytes into the query buffer of this client, a piece of memory for data that comes in.",
    state: (r) => `${plural(encodeCommand(r.argv).length, "byte")} in the query buffer`,
    wrong: "Sometimes only half of a command has arrived. Then Redis keeps that half and waits for the rest. If more than 1 GB is waiting (client-query-buffer-limit), Redis closes the connection.",
  },
  {
    at: "redis",
    name: "Read the parts",
    where: "networking.c",
    fn: "processMultibulkBuffer()",
    text: (r) => `The message says that it has ${plural(r.argv.length, "part")}, and how many bytes each part has. Redis takes the parts out one by one.`,
    state: (r) => r.argv.map((a, i) => `part ${i + 1}: ${fromBytes(a)}`).join("\n"),
    wrong: "If a length is not a valid number, Redis answers with a protocol error and closes the connection.",
  },
  {
    at: "redis",
    name: "Look up",
    where: "server.c",
    fn: "preprocessCommand() and lookupCommand()",
    text: (r) => (r.spec ? "Redis looks for the name of the command in its table of commands, and finds it. Capital letters make no difference: SET and set are the same." : `Redis looks for ${fromBytes(r.argv[0])} in its table of commands, and doesn't find it. So it prepares an error and skips the next two steps.`),
    state: (r) => (r.spec ? `name: ${r.spec.name}\nneeds: ${needs(r.spec.arity)}\ncan change data: ${r.spec.write ? "yes" : "no"}\nmay need more memory: ${r.spec.denyoom ? "yes" : "no"}` : "not in the table"),
    wrong: "If you misspell a name, the command ends here with: ERR unknown command.",
  },
  {
    at: "redis",
    name: "Check",
    where: "server.c",
    fn: "processCommand()",
    text: (r) => (badCount(r) ? "The number of parts is wrong, so Redis refuses the command before it runs." : "Redis checks whether it may run the command now. Does it have the right number of parts? Has the client logged in? Is this user allowed to do that? Is there enough memory?"),
    state: (r) => (badCount(r) ? "number of parts: wrong\nother checks: not needed any more" : "number of parts: ok\nlogin: ok\nrights of the user: ok\nmemory: ok\nnot busy with loading data: ok"),
    wrong: "These errors come from this step: ERR wrong number of arguments, NOAUTH, NOPERM, MOVED, OOM and READONLY.",
  },
  {
    at: "redis",
    name: "Run",
    where: "server.c. It starts the function of the command, for example setCommand()",
    fn: "call()",
    text: (r) => (r.reply.t === "error" ? "The command starts, finds a problem and stops with an error. It changes nothing." : ["The command does its work on the data in memory.", ...r.notes].join(" ")),
    state: (r) => (r.reply.t === "error" || !r.spec?.write ? "the data has not changed" : "if the data has changed, a copy goes\n- to the append-only file, if it is on\n- to the replicas, if there are any"),
    wrong: "WRONGTYPE and ERR syntax error come from this step. And if a command is slow, all other clients have to wait until it is finished.",
  },
  {
    at: "redis",
    name: "Prepare the reply",
    where: "networking.c",
    fn: "addReply()",
    text: () => "Redis writes the answer into the output buffer of this client, a piece of memory for data that goes out. Nothing has been sent yet.",
    state: (r) => bytes(encodeReply(r.reply)),
    wrong: "If a client reads its answers too slowly, this buffer grows and uses more and more memory.",
  },
  {
    at: "network",
    name: "Reply travels",
    where: "server.c and networking.c",
    fn: "beforeSleep() and writeToClient()",
    text: () => "Redis has now dealt with all clients that had sent something. It writes new changes to the append-only file, if that is on. Then it sends the answers to all these clients.",
    state: (r) => `${plural(encodeReply(r.reply).length, "byte")} on the way to your program`,
    wrong: "With the setting appendfsync always, Redis waits until the disk has really saved the change, and only then sends the answer. That is safer, but slower.",
  },
  {
    at: "program",
    name: "Program reads",
    where: "",
    fn: "",
    text: () => "The client library reads the bytes and turns them into a value of your programming language, for example a text or a number. Now your program goes on.",
    state: (r) => `your program gets: ${formatReply(r.reply)}`,
    wrong: "If no answer comes in time, the library reports a timeout. The command may still have run. So send it again only if running it twice does no harm.",
  },
];
const FIRST = "SET user:1 John";
/** Runs one line on a fresh server that holds only a list called queue. */
const follow = (line: string) => {
  const r = new MiniRedis({ now: () => 0 });
  r.exec("RPUSH queue a b");
  return r.exec(line);
};
export function JourneyLab() {
  const [line, setLine] = useState(FIRST);
  const [ran, setRan] = useState<ExecResult>(() => follow(FIRST));
  const [problem, setProblem] = useState("");
  const [at, setAt] = useState(0);
  // The step that refused the command. The steps between it and the reply don't happen.
  const stop = !ran.spec ? 4 : badCount(ran) ? 5 : null;
  const s = STEPS[at];
  const skipped = stop !== null && at > stop && at <= 6;
  const go = (l: string) => {
    const res = follow(l);
    const bad = !l.trim() ? "Type a command, for example GET queue." : !res.argv.length ? "There is an opening quote without a closing one. Add the missing quote." : notHere(res) ? `This lab doesn't have the command ${fromBytes(res.argv[0]).toUpperCase()}. Try one of the examples.` : "";
    setProblem(bad);
    if (bad) return;
    setRan(res);
    setAt(0);
  };
  return (
    <LabFrame id="journey" onReset={() => (setLine(FIRST), go(FIRST))}>
      <form className="row end" onSubmit={(e) => (e.preventDefault(), go(line))}>
        <Field label="Command" value={line} onChange={(e) => setLine(e.target.value)} />
        <Btn kind="primary" type="submit">
          Follow this command
        </Btn>
      </form>
      {problem && (
        <p className="verdict no" role="status" style={{ margin: 0 }}>
          {problem}
        </p>
      )}
      <div className="presets" role="group" aria-label="Examples">
        {[FIRST, "GET user:1", "INCR hits", "GET queue", "SET user:1", "SETT user:1 John"].map((p) => (
          <button key={p} type="button" onClick={() => (setLine(p), go(p))}>
            {p}
          </button>
        ))}
      </div>
      <p className="small muted" style={{ margin: 0 }}>
        The last three examples end with an error on purpose, each at a different step. The server starts with one key: <span className="mono">queue</span>, a list.
      </p>
      <div className="journey" role="group" aria-label="Steps. Press one to see what happens there">
        {(
          [
            ["program", "Your program"],
            ["network", "TCP connection"],
            ["redis", "Redis"],
          ] as const
        ).map(([place, title]) => (
          <div key={place} className={place === "redis" ? "to" : ""}>
            <h4>{title}</h4>
            <div className="stages">
              {STEPS.map((x, i) => {
                if (x.at !== place) return null;
                const off = stop !== null && i > stop && i <= 6;
                return (
                  <button key={x.name} type="button" className={off || i === stop ? "refused" : i < at ? "past" : ""} aria-current={i === at ? "step" : undefined} onClick={() => setAt(i)}>
                    {i + 1}. {x.name}
                    {(off || i === stop) && <small>{off ? "skipped" : "refused here"}</small>}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      <div className="lab-split" aria-live="polite">
        <div>
          <h4 style={{ fontSize: 19 }}>
            {at + 1}. {s.name}
          </h4>
          <p>{skipped ? "Redis skips this step, because it has already refused the command." : s.text(ran)}</p>
          <p className="small muted">
            <strong>What can go wrong here:</strong> {s.wrong}
          </p>
          <p className="small muted" style={{ margin: 0 }}>
            {s.fn ? (
              <>
                In the source code: <span className="mono">{s.fn}</span> in {s.where}
              </>
            ) : (
              "This step happens outside Redis."
            )}
          </p>
        </div>
        <div>
          <h4 style={{ fontSize: 15, marginBottom: 8 }}>What there is now</h4>
          <div className="wire" style={{ whiteSpace: "pre-wrap" }}>
            {skipped ? "nothing new" : s.state(ran)}
          </div>
        </div>
      </div>
      <div className="row">
        <Btn onClick={() => setAt(Math.max(0, at - 1))} disabled={at === 0}>
          Previous step
        </Btn>
        <Btn kind="primary" onClick={() => setAt(Math.min(STEPS.length - 1, at + 1))} disabled={at === STEPS.length - 1}>
          Next step
        </Btn>
        <span className="muted small">
          {at === STEPS.length - 1 ? "The end. The client shows: " : "At the end, the client will show: "}
          <span className="mono">{formatReply(ran.reply)}</span>
        </span>
      </div>
    </LabFrame>
  );
}
