"use client";
import { useState } from "react";
import { Code } from "@/components/Code";
import { Btn, Range, Stats } from "@/components/ui";
import { Amounts, Before, big, Check, Choice, cost, Guess, MEMORY, num, P, Project, Screen, Stage, Task, Timeline, useCli, word, type Verdict, plural } from "./kit";

type Way = "pop" | "move" | "stream";
const SETUP: Record<Way, string[]> = { pop: [], move: [], stream: ["XGROUP CREATE jobs workers 0 MKSTREAM"] };
interface Shop {
  added: number;
  done: string[];
  /** The job in the hands of the worker: its name, and its ID in the stream. */
  now: { job: string; id: string } | null;
  worker: number;
  crashed: { job: string; id: string }[];
}
const FRESH: Shop = { added: 0, done: [], now: null, worker: 1, crashed: [] };

/** Jobs that wait after an hour, when `rate` jobs come in each second and each takes `secs` seconds. */
export const backlog = (rate: number, secs: number, workers: number) => Math.max(0, Math.round((rate - workers / secs) * 3600));

export function JobQueueScreen() {
  const [harm, setHarm] = useState<"low" | "high" | "">("");
  const [way, setWay] = useState<Way>("pop");
  const [secs, setSecs] = useState(90);
  const [claim, setClaim] = useState(60);
  const [twice, setTwice] = useState<"none" | "before" | "id" | "">("");
  const [stop, setStop] = useState<"never" | "five" | "">("");
  const [tried, setTried] = useState(0);
  const [rate, setRate] = useState(20);
  const [each, setEach] = useState(4);
  const [workers, setWorkers] = useState(60);
  const [trim, setTrim] = useState<"none" | "len" | "acked" | "">("");

  const again = secs > claim;
  const wait = backlog(rate, each, workers);
  const need = Math.ceil(rate * each);
  const one = cost(...Array.from({ length: 200 }, (_, i) => `XADD jobs ${1_798_761_600_000 + i * 50}-0 file video-${100000 + i} size 1080`)) / 200;
  const day = rate * 86_400;
  const verdicts: Verdict[] = [
    ["A crash doesn't lose a job", way !== "pop", way === "pop" ? "With `RPOP`, the job is gone from Redis before the work is done. Choose another way in step 3." : way === "move" ? "The job stays in a second list until the work is done. A program of yours has to look for jobs that stay there too long." : "Redis remembers who has which job, until this worker says that it is done."],
    ["A job that runs twice does no harm", harm === "low" || twice === "id", harm === "" ? "You haven't said what happens then. Go to step 1." : harm === "low" ? "In step 1 you said that this is only wasted time." : twice === "id" ? "The other side knows the ID of the job, so it does the work once." : twice === "before" ? "If the worker crashes just after the mark, nobody does the job at all. Go back to step 4." : "A worker that is too slow loses its job to another one, and both do it. Go back to step 4."],
    ["A bad job can't stop everything", stop === "five", stop === "" ? "You haven't chosen what to do with it. Go to step 5." : stop === "five" ? "After five tries, the job goes to a list for people to look at." : "The bad job comes back forever. Go back to step 5."],
    ["There are enough workers", wait === 0, wait === 0 ? `${plural(workers, "worker")} ${workers === 1 ? "is" : "are"} enough for ${plural(rate, "job")} a second.` : `After an hour, ${num(wait)} jobs are waiting. You need at least ${plural(need, "worker")}. Go back to step 6.`],
    ["Finished jobs don't fill the memory", way !== "stream" || (trim !== "" && trim !== "none"), way !== "stream" ? "A list has only jobs that are not finished." : trim === "" || trim === "none" ? "`XACK` doesn't delete the message, so the stream grows every day. Go to step 7." : trim === "len" ? "The stream keeps only the newest messages. Make it long enough, or jobs that nobody has read yet are deleted too." : "Redis deletes a job as soon as it is finished."],
  ];
  return (
    <Project id="job-queue" steps={8}>
      <Before title="What a job queue does">
        <P text="Somebody uploads a video. Making it smaller takes minutes, and nobody wants to look at a page that loads for so long. So the website only writes down what has to be done, and answers at once. This is a **job**. Another program, the **worker**, takes one job after another." />
        <P text="The line of jobs is called a queue. Redis can keep it, because all servers can reach it, and because it gives each job to only one worker." />
      </Before>

      <Stage n={1} title="Say what must not happen">
        <P text="No queue can promise that every job runs exactly once. A worker can finish the work and crash before it can say so. Then nobody knows whether the job was done. So you have to choose: some jobs may get lost, or some jobs may run twice. For a video, twice is better." />
        <Choice label="What happens if a job runs twice" value={harm} onChange={setHarm} options={[["low", "Nothing bad", "For example, a video is made smaller twice. The result is the same, and only time is lost."], ["high", "That does harm", "For example, a customer pays twice or gets the same email twice. Then step 4 is the most important one for you."]]} />
      </Stage>

      <Stage n={2} title="First version: take a job from a list">
        <P text="A list in Redis has two ends. The website adds jobs at one end with `LPUSH`, and workers take them from the other end with `RPOP`. So the oldest job comes first." />
        <Code lang="redis" text={"LPUSH jobs video-1\nRPOP jobs"} />
        <Guess q="The worker took a job with RPOP and crashes one second later. Where is the job now?" options={[["Still in the list", false], ["Nowhere", true]]} why="`RPOP` gives the job to the worker and deletes it from the list. After that, only the worker has it, and the worker is gone." />
      </Stage>

      <Stage n={3} title="Crash the worker, and compare three ways">
        <Task text={'Add two jobs, let the worker take one, and crash it. Then press "One minute later". Do the same with all three ways.'} />
        <Choice<Way>
          label="How a worker takes a job"
          value={way}
          onChange={setWay}
          options={[
            ["pop", "RPOP: take it out", "The job leaves Redis at once. It is lost if the worker crashes."],
            ["move", "LMOVE: put it into a second list", "Redis moves the job to a list of this worker, in one step. When the work is done, the worker deletes it there. After a crash, another program finds the job in that list and moves it back."],
            ["stream", "A stream with a group", "A stream keeps all messages in order. A **consumer group** remembers which worker got which message, and since when. A worker says with `XACK` that it is done. With `XAUTOCLAIM`, another worker takes over messages that are open for too long."],
          ]}
        />
        <Workshop key={way} way={way} />
        <P muted text="In a real worker, `XREADGROUP` gets the option `BLOCK 5000`. Then Redis waits up to five seconds for a new job, and the worker doesn't have to ask all the time. For lists, `BLMOVE` does the same." />
      </Stage>

      <Stage n={4} title="A slow worker is not a dead worker">
        <P text="How long do you wait until you give a job to somebody else? Redis can't see whether a worker has crashed or is only slow. It knows only how long a job has been open." />
        <Task text="Make the job take longer than the time that you wait, and look at the picture." />
        <div className="row">
          <Range label="The job takes" value={secs} min={10} max={300} step={10} unit=" s" onChange={setSecs} />
          <Range label="Give it away after" value={claim} min={30} max={300} step={10} unit=" s" onChange={setClaim} />
        </div>
        <Timeline
          label={again ? `Both workers do the job. Worker 2 starts after ${claim} seconds, and worker 1 is ready after ${secs}.` : `Worker 1 does the job in ${secs} seconds, before it is given away.`}
          end={Math.max(secs, claim) + (again ? secs : 30)}
          unit="s"
          lines={[claim]}
          rows={[
            { name: "Worker 1", bars: [{ from: 0, to: secs, tone: "good" }] },
            { name: "Worker 2", bars: again ? [{ from: claim, to: claim + secs, tone: "bad" }] : [] },
          ]}
          legend={[["good", "does the job"], ["bad", "does the same job again"]]}
        />
        <P live text={again ? "The job runs twice, although nobody crashed. The dashed line is the moment when it was given away." : "The job is finished in time. But if you wait longer, a job also has to wait longer after a real crash."} />
        <P text="A worker can tell Redis from time to time that it is still busy. In a stream, it runs `XCLAIM` for its own message, which sets the time back to 0. That helps, but a worker can still stop for a while just at the wrong moment. So think about jobs that run twice:" />
        <Choice
          label="What you do about jobs that run twice"
          value={twice}
          onChange={setTwice}
          options={[
            ["none", "Nothing", "Fine if the result is the same, for example a smaller video under the same name."],
            ["before", "Mark the job before the work", "`SET done:17 1 NX EX 86400`, and work only if the answer is `OK`. No job runs twice now. But if the worker crashes after the mark, the job never runs."],
            ["id", "Give the ID of the job to the other side", "The payment service or your database gets the ID of the job together with the work. If it has seen this ID before, it does nothing. Many payment services offer this. In your own database, save the ID and the result in one transaction."],
          ]}
        />
      </Stage>

      <Stage n={5} title="A job that always fails">
        <P text="Video 13 is damaged, and every worker that opens it crashes. After a minute the job is given to the next worker, and this one crashes too." />
        <Task text={'Choose one, and press "Try video 13" six times.'} />
        <Choice label="What to do with a job that fails" value={stop} onChange={(v) => (setStop(v), setTried(0))} options={[["never", "Try again until it works", "Good if the reason goes away by itself, for example a network that is down for a moment."], ["five", "Give up after five tries", "A stream counts how often each message was handed out. `XPENDING jobs workers - + 10` shows this number. After five tries, the worker puts the job into a second stream, `jobs:failed`, and says `XACK`. Somebody looks at it later."]]} />
        <div className="row">
          <Btn disabled={!stop || (stop === "five" && tried >= 5)} onClick={() => setTried(tried + 1)}>
            Try video 13
          </Btn>
          <span aria-live="polite">{tried === 0 ? "No tries yet." : stop === "five" && tried >= 5 ? "Five workers crashed. The job is in jobs:failed now, and the others can work." : `${tried} ${tried === 1 ? "worker" : "workers"} crashed so far.${tried > 5 ? " This goes on all night." : ""}`}</span>
        </div>
      </Stage>

      <Stage n={6} title="Find out how many workers you need">
        <P text="One worker does one job after another. If a job takes 4 seconds, a worker does a quarter of a job each second. Do more jobs come in than all workers can do? Then the line gets longer and longer." />
        <div className="row">
          <Range label="New jobs each second" value={rate} min={1} max={100} onChange={setRate} />
          <Range label="One job takes" value={each} min={1} max={30} unit=" s" onChange={setEach} />
          <Range label="Workers" value={workers} min={1} max={500} onChange={setWorkers} />
        </div>
        <Amounts label="Jobs each second" items={[{ name: "Come in", n: rate, text: `${rate} a second` }, { name: "Get done", n: workers / each, text: `${(workers / each).toFixed(1)} a second`, bad: workers / each < rate }]} />
        <Stats items={[["Waiting after one hour", num(wait), wait ? "bad" : "good"], ["Workers needed at least", need]]} />
        <P text={`The number of workers is new jobs × seconds: ${rate} × ${each} = ${need}. Take some more, because jobs don't come in evenly. And watch how old the oldest waiting job is. That number tells you early when something is wrong.`} />
      </Stage>

      <Stage n={7} title="Calculate the memory">
        <Stats items={[["For one job", `${Math.round(one)} B`], ["Jobs in a day, from step 6", num(day)], ["All jobs of a day", big(one * day)]]} />
        <P text="In a list, a finished job is gone. In a stream it stays: `XACK` only says that the job is done. That can be useful, because you can look at old jobs. But the memory has to end somewhere." />
        <Choice label="How finished jobs leave a stream" value={trim} onChange={setTrim} options={[["none", "They stay", "The stream grows every day until the memory is full."], ["len", "Keep only the newest", "`XADD jobs MAXLEN ~ 1000000 * file video-17` adds a job and deletes the oldest ones. The sign `~` lets Redis delete whole blocks at once, which is quicker. Redis doesn't check whether a deleted job was done."], ["acked", "Delete each one when it is done", "`XACKDEL jobs workers IDS 1 1798761600000-0` says that the job is done and deletes it. This command exists since Redis 8.2. In older versions, use `XACK` and then `XDEL`."]]} />
        <P text="Put only a small text into the job, for example the name of the file. The video itself belongs on a disk." />
        <P text="And Redis itself can restart. Jobs that you can't make again need the append-only file (AOF). [The lesson about it](/learn/aof-fsync) says what can still get lost." />
        <P muted text={MEMORY} />
      </Stage>

      <Stage n={8} title="Check your design">
        <Check verdicts={verdicts} done={harm === "high" ? "Your design works, also for jobs that must not do harm when they run twice. Now make each job slower in step 6, and see how many workers you need." : "Your design works. Go back to step 1 and say that a second run does harm. Is everything still good?"} next={["Some jobs should run later, for example a reminder. Put them into a sorted set with the time as the score. Once a second, a program moves the ones whose time has come into the queue.", "Use a queue of its own for urgent jobs, so that they don't wait behind 10,000 videos.", "Let a worker finish its job before you stop it for an update."]} />
      </Stage>
    </Project>
  );
}
/** Runs real commands in the small Redis, one way at a time. */
function Workshop({ way }: { way: Way }) {
  const cli = useCli(SETUP[way]);
  const [s, setS] = useState<Shop>(FRESH);
  const add = () => {
    const job = `video-${s.added + 1}`;
    cli.run(way === "stream" ? `XADD jobs * file ${job}` : `LPUSH jobs ${job}`);
    setS({ ...s, added: s.added + 1 });
  };
  const take = () => {
    const me = `worker-${s.worker}`;
    if (way === "stream") {
      const parts = word(cli.run(`XREADGROUP GROUP workers ${me} COUNT 1 STREAMS jobs >`)[0]).split(" ");
      if (parts.length > 3) setS({ ...s, now: { id: parts[1], job: parts[3] } });
    } else {
      const job = word(cli.run(way === "pop" ? "RPOP jobs" : `LMOVE jobs work:${me} RIGHT LEFT`)[0]);
      if (job) setS({ ...s, now: { id: "", job } });
    }
  };
  const finish = () => {
    if (!s.now) return;
    if (way === "stream") cli.run(`XACK jobs workers ${s.now.id}`);
    else if (way === "move") cli.run(`LREM work:worker-${s.worker} 1 ${s.now.job}`);
    else cli.say(`${s.now.job} is done. Redis doesn't need to know.`);
    setS({ ...s, done: [...s.done, s.now.job], now: null });
  };
  const crash = () => {
    cli.say(`worker-${s.worker} crashes. A new one, worker-${s.worker + 1}, starts.`);
    setS({ ...s, now: null, worker: s.worker + 1, crashed: s.now ? [...s.crashed, s.now] : s.crashed });
  };
  const rescue = () => {
    cli.skip(60_000, "One minute later.");
    if (way === "pop") return cli.say("Nobody can find the job. It was only in the memory of the worker.");
    if (way === "move") {
      const old = Array.from({ length: s.worker - 1 }, (_, i) => `work:worker-${i + 1}`).filter((k) => cli.redis.lookup(k, "peek"));
      old.forEach((k) => cli.run(`LMOVE ${k} jobs RIGHT RIGHT`));
      if (!old.length) cli.say("No list of an old worker has a job in it.");
      return setS({ ...s, crashed: s.crashed.slice(0, s.crashed.length - old.length) });
    }
    const parts = word(cli.run(`XAUTOCLAIM jobs workers worker-${s.worker} 60000 0 COUNT 1`)[0]).split(" ");
    const id = parts.find((x) => s.crashed.some((c) => c.id === x) && x !== parts[0]) ?? parts.find((x) => s.crashed.some((c) => c.id === x));
    const job = s.crashed.find((c) => c.id === id);
    if (job) setS({ ...s, now: job, crashed: s.crashed.filter((c) => c !== job) });
  };
  const waiting = s.added - s.done.length - s.crashed.length - (s.now ? 1 : 0);
  return (
    <>
      <div className="row">
        <Btn kind="primary" onClick={add}>
          Add a job
        </Btn>
        <Btn disabled={!!s.now || !waiting} onClick={take}>
          Worker takes a job
        </Btn>
        <Btn disabled={!s.now} onClick={finish}>
          Worker is done
        </Btn>
        <Btn kind="danger" disabled={!s.now} onClick={crash}>
          Crash the worker
        </Btn>
        <Btn disabled={!s.crashed.length || !!s.now} onClick={rescue}>
          One minute later
        </Btn>
      </div>
      <Screen cli={cli} />
      <div aria-live="polite">
        <Stats items={[["Jobs added", s.added], ["Done", s.done.length, s.done.length ? "good" : undefined], ["Waiting", waiting], ["The worker has", s.now?.job ?? "nothing"], [way === "pop" ? "Lost" : "Left behind by a crash", s.crashed.length, s.crashed.length ? "bad" : undefined]]} />
      </div>
    </>
  );
}
