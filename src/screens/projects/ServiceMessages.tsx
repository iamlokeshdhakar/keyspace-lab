"use client";
import { useMemo, useState } from "react";
import { Code } from "@/components/Code";
import { Btn, Range, Stats } from "@/components/ui";
import { Before, big, Check, Choice, cost, Guess, List, MEMORY, num, P, Project, Screen, Stage, Table, Task, Timeline, useCli, word, type Row, type Verdict } from "./kit";

export const SERVICES = ["stock", "mail", "sales"] as const;
export type Way = "list" | "pubsub" | "stream";
/** Which orders each program has got. `off` are the moments (numbers of orders) at which the mail program was stopped; `on` says whether it runs at the end. */
export function deliver(way: Way, orders: { mailOn: boolean }[], mailOnNow: boolean): Record<string, number[]> {
  const got: Record<string, number[]> = { stock: [], mail: [], sales: [] };
  let turn = 0;
  orders.forEach((o, i) => {
    const running = SERVICES.filter((s) => s !== "mail" || o.mailOn);
    if (way === "list") got[running[turn++ % running.length]].push(i + 1);
    else for (const s of SERVICES) if (running.includes(s) || (way === "stream" && mailOnNow)) got[s].push(i + 1);
  });
  return got;
}
/** Messages that a stopped program can't read any more, because the stream has deleted them. */
export const missed = (perSec: number, hours: number, keep: number) => Math.max(0, Math.round(perSec * 3600 * hours - keep));

type Sent = "db" | "redis" | "outbox";
type Lane = "one" | "many" | "parts";
const JOBS: [string, number][] = [["created", 3], ["paid", 7], ["cancelled", 4]];
/** Three messages about order 17 and one about order 18, for two workers. */
export function lanes(lane: Lane): { rows: Row[]; order: string[]; end: number } {
  const a: Row = { name: "Worker 1", bars: [] };
  const b: Row = { name: "Worker 2", bars: [] };
  const done: [string, number][] = [];
  const put = (r: Row, from: number, i: number) => {
    const [name, takes] = JOBS[i];
    r.bars!.push({ from, to: from + takes, tone: "good", text: name });
    done.push([name, from + takes]);
    return from + takes;
  };
  if (lane === "many") {
    put(a, 0, 0);
    put(b, 1, 1);
    put(a, 3, 2);
  } else {
    let t = 0;
    for (let i = 0; i < 3; i++) t = put(a, t, i);
    if (lane === "parts") b.bars!.push({ from: 0, to: 9, tone: "calm", text: "order 18" });
  }
  return { rows: lane === "one" ? [a] : [a, b], order: done.sort((x, y) => x[1] - y[1]).map((x) => x[0]), end: 14 };
}

export function ServiceMessagesScreen() {
  const [way, setWay] = useState<Way>("list");
  const [orders, setOrders] = useState<{ mailOn: boolean }[]>([]);
  const [mail, setMail] = useState(true);
  const cli = useCli(SERVICES.map((s) => `XGROUP CREATE orders ${s} 0 MKSTREAM`));
  const [added, setAdded] = useState(0);
  const [tried, setTried] = useState(false);
  const [sent, setSent] = useState<Sent | "">("");
  const [twice, setTwice] = useState<"none" | "id" | "">("");
  const [lane, setLane] = useState<Lane | "">("");
  const [rate, setRate] = useState(20);
  const [hours, setHours] = useState(8);
  const [keep, setKeep] = useState(100);
  const [trim, setTrim] = useState<"len" | "time" | "acked" | "">("");

  const got = deliver(way, orders, mail);
  const l = lanes(lane || "many");
  const wrong = l.order.join() !== "created,paid,cancelled";
  const gone = trim === "len" ? missed(rate, hours, keep * 1000) : 0;
  const one = useMemo(() => cost(...Array.from({ length: 200 }, (_, i) => `XADD orders ${1_798_761_600_000 + i * 50}-0 type order.paid order ${81000 + i} customer ${100000 + i} amount 4990`)) / 200, []);
  const kept = trim === "len" ? keep * 1000 : trim === "time" ? rate * 3600 * 24 * 3 : rate * 3600 * hours;
  const read = (s: string) => {
    const [r] = cli.run(`XREADGROUP GROUP ${s} ${s}-1 COUNT 1 STREAMS orders >`);
    const parts = word(r).split(" ");
    if (parts.length < 4) return cli.say(`The ${s} program has read everything.`);
    cli.run(`XACK orders ${s} ${parts[1]}`);
    setTried(true);
  };
  const verdicts: Verdict[] = [
    ["Every program gets every order", way === "stream", way === "stream" ? "Each program has its own group, and Redis remembers how far each one has read." : way === "list" ? "Each order goes to only one program. Go back to step 2." : "A program that is stopped misses the orders of that time. Go back to step 2."],
    ["No order gets lost before it is in the stream", sent === "outbox", sent === "" ? "You haven't chosen how an order gets into the stream. Go to step 4." : sent === "outbox" ? "The order and its message are saved together in the database." : sent === "db" ? "After a crash in between, the order exists, but no program hears about it. Go back to step 4." : "After a crash in between, the programs work on an order that doesn't exist. Go back to step 4."],
    ["A message that comes twice does no harm", twice === "id", twice === "" ? "You haven't chosen. Go to step 5." : twice === "id" ? "Each program remembers the numbers of the messages that it has handled." : "The stock goes down twice for one order. Go back to step 5."],
    ["Messages about one order stay in order", lane === "one" || lane === "parts", lane === "" ? "You haven't chosen how many workers there are. Go to step 6." : lane === "many" ? "Two workers can finish the messages in the wrong order. Go back to step 6." : lane === "one" ? "One worker does one thing after another. Check that it is quick enough." : "All messages about one order go to the same part of the stream."],
    ["A program can be away for some hours", trim !== "" && gone === 0, trim === "" ? "You haven't chosen how the stream gets shorter. Go to step 7." : gone ? `After ${hours === 1 ? "one hour" : `${hours} hours`}, ${num(gone)} messages would be gone before the mail program reads them. Go back to step 7.` : trim === "acked" ? "Redis keeps each message until all programs are done with it. Watch the memory if one is away for days." : `Everything that comes in ${hours === 1 ? "one hour" : `${hours} hours`} is still there.`],
  ];
  return (
    <Project id="service-messages" steps={9}>
      <Before title="Why the programs don't call each other">
        <P text="The shop could call the mail program directly after each order. But if the mail program is down, the order fails too, or the shop has to try again later. And for each new program, somebody has to change the shop." />
        <P text={"Instead, the shop writes down what has happened: \"Order 17 was paid.\" It doesn't know who reads that. Every program reads these messages at its own speed. Such a message about something that has happened is called an **event**."} />
      </Before>

      <Stage n={1} title="Write down who needs what">
        <Table label="the three programs" head={["Program", "Does", "If it misses a message", "If it gets one twice"]} rows={[["Stock", "takes the goods out of the list", "You sell something that is gone.", "One thing too few is in the list."], ["Mail", "sends a confirmation", "The customer worries.", "The customer gets two emails."], ["Sales", "counts sales for a report", "The report is too low.", "The report is too high."]]} />
        <P text="All three need every message. They also have to handle one that comes twice. Keep this table in mind for the next steps." />
      </Stage>

      <Stage n={2} title="Compare three ways to pass on a message">
        <Task text="For each way: send two orders, stop the mail program, send two more, and start it again. Which program has all four orders?" />
        <Choice<Way>
          label="How messages get to the programs"
          value={way}
          onChange={(v) => (setWay(v), setOrders([]), setMail(true))}
          options={[
            ["list", "One list for all", "All programs take messages from the same list. Whoever takes one, has it alone."],
            ["pubsub", "Pub/Sub", "Redis sends each message to all programs that are listening at this moment."],
            ["stream", "A stream with a group for each program", "The stream keeps the messages. For each group, Redis remembers how far it has read."],
          ]}
        />
        <div className="row">
          <Btn kind="primary" disabled={orders.length >= 12} onClick={() => setOrders([...orders, { mailOn: mail }])}>
            New order
          </Btn>
          <Btn onClick={() => setMail(!mail)}>{mail ? "Stop the mail program" : "Start the mail program"}</Btn>
          <Btn onClick={() => (setOrders([]), setMail(true))}>Start again</Btn>
        </div>
        <div aria-live="polite">
          <Table label="which orders each program has" head={["Program", "Orders that it got", "Missing"]} rows={SERVICES.map((s) => [s === "mail" && !mail ? "mail (stopped)" : s, got[s].join(", ") || "none", orders.length ? orders.map((_, i) => i + 1).filter((i) => !got[s].includes(i)).join(", ") || "nothing" : "nothing"])} />
        </div>
        <P text="A list is right when each piece of work is done by one worker, as in [the job queue](/system-design/job-queue). Here every program needs every message, so a stream fits." />
      </Stage>

      <Stage n={3} title="Look at the stream">
        <Code lang="redis" text={"XGROUP CREATE orders stock 0 MKSTREAM\nXGROUP CREATE orders mail 0 MKSTREAM\nXGROUP CREATE orders sales 0 MKSTREAM"} />
        <P muted text="`0` means: start with the oldest message. `MKSTREAM` makes the stream if it doesn't exist yet. The page has run these commands already." />
        <Task text={'Add some orders. Let the stock program read them all, and the mail program only one. Then press "Who is behind?".'} />
        <div className="row">
          <Btn
            kind="primary"
            onClick={() => {
              cli.run(`XADD orders * type order.paid order ${17 + added}`);
              setAdded(added + 1);
            }}
          >
            Add an order
          </Btn>
          {SERVICES.map((s) => (
            <Btn key={s} disabled={!added} onClick={() => read(s)}>
              The {s} program reads one
            </Btn>
          ))}
          <Btn
            disabled={!added}
            onClick={() => {
              const [r] = cli.run("XINFO GROUPS orders");
              const all = r.t === "array" ? r.v.map((g) => word(g).split(" ")) : [];
              cli.say(all.map((g) => `${g[1]}: ${g[g.indexOf("lag") + 1] || 0} still to read`).join(". ") + ".");
            }}
          >
            Who is behind?
          </Btn>
        </div>
        <Screen cli={cli} />
        <P live text={tried ? "One program reading a message doesn't take it away from the others. `XACK` says that this program is done with it. `lag` is the number of messages that a group hasn't read yet." : "`XREADGROUP` with the sign `>` gives a group its next new messages."} />
        <P text="Watch `lag` for each program. If it grows all day, this program is too slow or stopped." />
      </Stage>

      <Stage n={4} title="Get the order into the stream">
        <P text="The shop saves the order in its database and adds a message to the stream. These are two different systems. The shop can crash between the two steps." />
        <Guess q="Can you put both steps into one transaction with MULTI and EXEC?" options={[["Yes", false], ["No", true]]} why="`MULTI` works only for commands inside Redis. The database doesn't take part in it." />
        <Choice<Sent>
          label="How an order gets into the stream"
          value={sent}
          onChange={setSent}
          options={[
            ["db", "First the database, then the stream", "After a crash in between, the order is saved, but nobody sends an email or changes the stock."],
            ["redis", "First the stream, then the database", "After a crash in between, the customer gets an email about an order that doesn't exist."],
            ["outbox", "Only the database, with an outbox", "In one transaction, the shop saves the order and a line with the message. Another small program reads these lines, adds them to the stream, and marks them as sent. If it crashes before the mark, it sends the message again. So a message can come twice, but never gets lost."],
          ]}
        />
      </Stage>

      <Stage n={5} title="Handle a message twice">
        <P text="A program can change the stock and crash before its `XACK`. After the restart it gets the message again. That is good, because Redis can't know what was done. But now one order would take two things out of the stock." />
        <Choice label="What a program does with a message that it knows" value={twice} onChange={setTwice} options={[["none", "It handles it again", "Fine only if the result is the same, for example \"set the status to paid\"."], ["id", "It remembers what it has done", "The stock program saves the number of the message in its own database, in the same transaction as the new stock. If the number is there already, it does nothing and sends only `XACK`. For the mail program, a key in Redis is enough: `SET mailed:order-17 1 NX EX 604800`."]]} />
        <P muted text="Don't use the ID of the stream for this. If the outbox sends the same line twice, the stream gives it two IDs. Put a number of your own into the message." />
      </Stage>

      <Stage n={6} title="Keep the right order">
        <P text="Order 17 is created, paid and then cancelled. That makes three messages. One worker is too slow for the whole shop, so you start a second one in the same group. Each message goes to only one of them." />
        <Choice<Lane>
          label="How many workers"
          value={lane}
          onChange={setLane}
          options={[
            ["one", "One worker", "Everything happens in the right order. But this worker has to do all the work alone."],
            ["many", "Two workers for one stream", "Whoever is free takes the next message. \"Paid\" takes longer than \"cancelled\", so the customer pays for an order that is already cancelled."],
            ["parts", "Two streams, one worker each", "The number of the order decides the stream: `orders:0` or `orders:1`. All messages about order 17 go to the same stream, and different orders are handled at the same time. To add streams later is difficult, so start with some more than you need."],
          ]}
        />
        <Timeline label={`The messages about order 17 are finished in this order: ${l.order.join(", ")}.`} rows={l.rows} end={l.end} unit="s" />
        <p aria-live="polite" className={`verdict ${wrong ? "no" : "ok"}`}>
          Order 17 is finished in this order: {l.order.join(", ")}. {wrong ? "That is wrong." : "That is right."}
        </p>
      </Stage>

      <Stage n={7} title="What if a program is away for hours?">
        <P text="The mail program breaks in the evening, and somebody repairs it in the morning. In the meantime, the stream grows. You can't keep all messages forever, so something deletes old ones. Is it quicker than the repair?" />
        <div className="row">
          <Range label="Messages each second" value={rate} min={1} max={500} onChange={setRate} />
          <Range label="The program is away for" value={hours} min={1} max={72} unit={hours === 1 ? " hour" : " hours"} onChange={setHours} />
          <Range label="Length of the stream" value={keep} min={10} max={5000} step={10} unit=" thousand" onChange={setKeep} />
        </div>
        <Choice
          label="How the stream gets shorter"
          value={trim}
          onChange={setTrim}
          options={[
            ["len", "Keep a number of messages", `\`XADD orders MAXLEN ~ ${keep * 1000} * ...\`. The memory stays the same. But Redis deletes the oldest messages, also if nobody has read them.`],
            ["time", "Keep three days", "A program runs `XTRIM orders MINID ~ 1798502400000` with the time three days ago. Then you know how long a repair may take. On a busy day, the stream needs more memory."],
            ["acked", "Keep what is not done yet", `\`XTRIM orders MAXLEN ~ ${keep * 1000} ACKED\` deletes only messages that all groups have read and finished. This exists since Redis 8.2. If one program is away for a week, the stream grows for a week.`],
          ]}
        />
        <Stats items={[["Messages while it was away", num(rate * 3600 * hours)], ["Deleted before it could read them", trim ? num(gone) : "choose first", gone ? "bad" : undefined]]} />
        <P text="A program that comes back has a lot to read. Read many messages at once with `COUNT 100`, and check whether old ones still matter. Nobody wants a parking reminder from yesterday." />
      </Stage>

      <Stage n={8} title="Calculate the memory">
        <Stats items={[["For one message", `${Math.round(one)} B`], ["Messages that you keep", trim ? num(kept) : "choose in step 7"], ["Together", trim ? big(kept * one) : "choose in step 7"]]} />
        <P text="A message costs little, because Redis packs many of them into one block and stores the names of the fields only once in each block. This works when all messages have the same fields." />
        <List items={["Write into each message what kind it is and which version of the format it has, for example `type order.paid` and `v 2`.", "Only add fields. If you change or remove one, a program that wasn't updated yet can break.", "Don't put everything about the customer into it. The number of the order is enough to look up the rest."]} />
        <P text="Redis has to keep these messages after a restart. Switch on the append-only file (AOF). With an outbox, you can also send the messages of the last minutes again." />
        <P muted text={MEMORY} />
      </Stage>

      <Stage n={9} title="Check your design">
        <Check verdicts={verdicts} done="Your design works. Now think of a fourth program that sends the goods. What do you have to change? Only one new group." next={["Put messages that fail again and again into a stream of their own, as in [the job queue](/system-design/job-queue).", "Give each message a number that goes with it through all programs. Then you can see where order 17 is stuck.", "Write a list of all kinds of messages, who sends them and who reads them. Otherwise nobody dares to change one after a year."]} />
      </Stage>
    </Project>
  );
}
