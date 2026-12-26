"use client";
import { useMemo, useState } from "react";
import { Code } from "@/components/Code";
import { Btn, Range, Seg, Stats } from "@/components/ui";
import { MiniRedis } from "@/engine/redis";
import { Before, big, Check, Choice, cost, Guess, List, MEMORY, num, P, Project, Screen, Stage, Table, Task, useCli, word, type Verdict } from "./kit";

const PEOPLE = [100, 1_000, 10_000, 50_000];
/** What PFCOUNT answers after this many different visitors. */
export function estimated(n: number): { count: number; bytes: number } {
  const r = new MiniRedis({ now: () => 0 });
  for (let i = 0; i < n; i += 1000) r.call(["PFADD", "people", ...Array.from({ length: Math.min(1000, n - i) }, (_, j) => `visitor-${i + j}`)]);
  return { count: Number((r.exec("PFCOUNT people").reply as { v: bigint }).v), bytes: r.keyMemory(r.lookup("people", "peek")!) };
}
const id = (i: number) => `v${(i * 7919 + 100003).toString(16).padStart(15, "0")}`;
type Way = "set" | "bits" | "hll";
const NAMES = ["Mia", "Leo", "Ada"];

export function VisitorCounterScreen() {
  const [need, setNeed] = useState<"exact" | "about" | "">("");
  const [seen, setSeen] = useState<string[]>([]);
  const cli = useCli();
  const [size, setSize] = useState(2);
  const [users, setUsers] = useState(5);
  const [way, setWay] = useState<Way | "">("");
  const days = useCli(["PFADD people:mon Mia Leo", "PFADD people:tue Mia Ada", "PFADD people:wed Mia Leo Ada"]);
  const [week, setWeek] = useState<"sum" | "merge" | "">("");
  const live = useCli();
  const [minute, setMinute] = useState(0);
  const [views, setViews] = useState(60);
  const [servers, setServers] = useState(10);
  const [collect, setCollect] = useState<"each" | "collect" | "">("");
  const [down, setDown] = useState<"wait" | "skip" | "">("");
  const [articles, setArticles] = useState(200);

  const n = PEOPLE[size];
  const hll = useMemo(() => estimated(n), [n]);
  const perSet = useMemo(() => cost(`SADD people ${Array.from({ length: 2000 }, (_, i) => id(i)).join(" ")}`) / 2000, []);
  const smallSet = useMemo(() => cost(`SADD people ${Array.from({ length: 100 }, (_, i) => id(i)).join(" ")}`), []);
  const bytes: Record<Way, number> = { set: n === 100 ? smallSet : perSet * n, bits: (users * 1e6) / 8, hll: hll.bytes };
  const off = ((hll.count - n) / n) * 100;
  const minuteKey = (m: number) => `people:09:${String(m).padStart(2, "0")}`;
  const read = (who: string) => {
    live.run(`PFADD ${minuteKey(minute)} ${who}`, `EXPIRE ${minuteKey(minute)} 600`);
  };
  const last = Array.from({ length: Math.min(5, minute + 1) }, (_, i) => minuteKey(minute - i));
  const commands = collect === "collect" ? servers : views * 1000;
  const verdicts: Verdict[] = [
    ["You count people, and not only clicks", way !== "", way === "" ? "Visits are counted with `INCR`. For people, choose a way in step 3." : "Somebody who comes back is not counted again."],
    ["The number is as exact as you need", way !== "" && (need === "about" || (need === "exact" && way !== "hll")), need === "" ? "You haven't said what the number is for. Go to step 1." : way === "" ? "Choose a way in step 3." : need === "exact" && way === "hll" ? "You need an exact number, but a HyperLogLog only estimates it. Go back to step 3." : need === "exact" ? "Sets and bitmaps count exactly." : way === "hll" ? "The estimate is usually less than 1% away, and that is fine for you." : "This is more exact than you need. Look at the memory in step 8."],
    ["A week is counted correctly", week === "merge", week === "" ? "You haven't chosen how to count several days. Go to step 4." : week === "merge" ? "Redis combines the days, so a person counts once." : "Somebody who comes every day is counted seven times. Go back to step 4."],
    ["No key gets too many commands", collect === "collect" || views <= 50, collect === "collect" ? `Each server sends its number once a second. That is ${servers} commands a second for this article.` : views <= 50 ? `${views} thousand commands a second for one key is a lot, but one server can usually do it.` : `${views} thousand commands a second go to one key, and so to one server. Go to step 6.`],
    ["The page works without the counter", down === "skip", down === "" ? "You haven't chosen what happens when Redis is down. Go to step 7." : down === "skip" ? "Readers don't notice when the counter is down." : "Every reader waits for a number that isn't important. Go back to step 7."],
  ];
  return (
    <Project id="visitor-counter" steps={9}>
      <Before title="Two different numbers">
        <List items={["**Visits:** how often was the page opened? If Mia opens it three times, that is 3.", "**Visitors:** how many different people opened it? Mia is one person, so that is 1."]} />
        <P text="To know that a visitor was here before, you need an ID for each one. For people with a login, take their user number. For others, a random number in a cookie. Ask your visitors first if the law in your country says so." />
      </Before>

      <Stage n={1} title="Say what the number is for">
        <Choice label="What the number is for" value={need} onChange={setNeed} options={[["about", "To show it on the page", "Nobody minds if the page says 50,120 and the truth is 50,000."], ["exact", "To write a bill", "An advertiser pays for each person who saw the page. Then the number has to be exact, and you have to be able to prove it."]]} />
      </Stage>

      <Stage n={2} title="Count visits with one number">
        <P text="`INCR` adds 1 to a number in Redis. It is one command, so no visit gets lost, however many servers count at the same time." />
        <Task text="Let the three people read the article, some of them more than once. Then compare the two numbers." />
        <div className="row">
          {NAMES.map((x) => (
            <Btn key={x} onClick={() => (cli.run("INCR visits:article-7"), setSeen([...seen, x]))}>
              {x} opens the page
            </Btn>
          ))}
          <Btn onClick={() => (cli.reset(), setSeen([]))}>Start again</Btn>
        </div>
        <Screen cli={cli} />
        <div aria-live="polite">
          <Stats items={[["Visits that Redis counted", seen.length], ["Different people", new Set(seen).size]]} />
        </div>
        <P text="The counter for visits is right. But it can't tell you how many people there were, because it forgets who came." />
      </Stage>

      <Stage n={3} title="Count people: three ways">
        <List
          items={[
            "**A set** keeps every ID once. `SADD` adds an ID, and `SCARD` counts them. It is exact, and you can ask whether Mia was here.",
            "**A bitmap** has one bit, a 0 or a 1, for each user number. `SETBIT` switches the bit of a user on, and `BITCOUNT` counts all bits that are on. It is exact, but it needs numbers from 1 up, and room for all users, also for those who never came.",
            "**A HyperLogLog** keeps no IDs. It turns each ID into a number that looks random, and remembers only how unusual these numbers were. From that it estimates how many there are. `PFADD` adds an ID, and `PFCOUNT` counts.",
          ]}
        />
        <Task text="Try all four numbers of people, and watch how the memory of each way changes." />
        <Seg label="Different people" value={String(size)} options={PEOPLE.map((x, i) => [String(i), num(x)] as const)} onChange={(v) => setSize(Number(v))} />
        <div style={{ height: 14 }} />
        <Range label="Users with a number, for the bitmap" value={users} min={1} max={100} unit=" million" onChange={setUsers} />
        <Table
          label="three ways to count people"
          head={["Way", "Answer", "Memory for one page and day"]}
          pick={way === "" ? undefined : ["set", "bits", "hll"].indexOf(way)}
          rows={[["Set", num(n), big(bytes.set)], ["Bitmap", num(n), `up to ${big(bytes.bits)}`], ["HyperLogLog", `${num(hll.count)} (${off >= 0 ? "+" : ""}${off.toFixed(1)}%)`, big(bytes.hll)]]}
        />
        <P text="The docs give a standard error of 0.81% for a HyperLogLog. That means: about two of three estimates are closer than that, and some are further away. It never needs more than 12 KB for its data, also with a billion people. In the table it is a little more, because Redis gets memory only in blocks of certain sizes." />
        <Choice<Way> label="Your way to count people" value={way} onChange={setWay} options={[["set", "Set", "Choose it for exact numbers, and when there are not too many people. You also store who read what. Think about whether you want to know that."], ["bits", "Bitmap", "Choose it when users have numbers and a large part of them comes every day."], ["hll", "HyperLogLog", "Choose it for many pages with many visitors. You can't get the IDs back, and you can't remove a visitor."]]} />
      </Stage>

      <Stage n={4} title="Count a whole week">
        <P text="Each day has a key of its own. On Monday Mia and Leo came, on Tuesday Mia and Ada, and on Wednesday all three." />
        <Guess q="PFCOUNT answers 2, 2 and 3. How many people came in these three days?" options={[["7", false], ["3", true]]} why="Mia is in all three days. If you add the numbers, she counts three times. You need one count over all days." />
        <Task text="Press both buttons and compare the answers." />
        <div className="row">
          <Btn onClick={() => {
            const sum = days.run("PFCOUNT people:mon", "PFCOUNT people:tue", "PFCOUNT people:wed").reduce((a, r) => a + Number(word(r)), 0);
            days.say(`Your server adds them: ${sum}.`);
          }}>
            Add the three days
          </Btn>
          <Btn kind="primary" onClick={() => days.run("PFCOUNT people:mon people:tue people:wed")}>
            Count them together
          </Btn>
        </div>
        <Screen cli={days} />
        <Choice label="How to count a week" value={week} onChange={setWeek} options={[["sum", "Add the days", "Right for visits, wrong for people."], ["merge", "Combine the days", "`PFCOUNT` takes several keys and counts everybody once. `PFMERGE people:week people:mon people:tue` saves the result, so that you don't have to calculate it again. For sets there is `SUNIONSTORE`, and for bitmaps `BITOP OR`."]]} />
      </Stage>

      <Stage n={5} title="How many are here right now?">
        <P text={"\"Now\" needs a meaning. Say: everybody who opened the page in the last five minutes. So you make a key for each minute, and count the last five keys together. Each key gets a time to live of ten minutes, and Redis deletes it by itself."} />
        <Task text="Let Mia and Leo read, and count. Then let some minutes pass while only Leo reads, and count again until Mia is gone." />
        <div className="row">
          <Btn onClick={() => read("Mia")}>Mia reads</Btn>
          <Btn onClick={() => read("Leo")}>Leo reads</Btn>
          <Btn onClick={() => (live.skip(60_000, `It is 09:${String(minute + 1).padStart(2, "0")} now.`), setMinute(minute + 1))}>One minute later</Btn>
          <Btn kind="primary" onClick={() => live.run(`PFCOUNT ${last.join(" ")}`)}>
            Count the last five minutes
          </Btn>
        </div>
        <Screen cli={live} empty="It is 09:00. Press a button." />
        <P text="This number changes only once a minute at its end. If that is too rough, use keys for ten seconds. To know who is here, and not only how many, see [Who is online](/system-design/who-is-online)." />
      </Stage>

      <Stage n={6} title="When everybody reads the same article">
        <P text="An article is suddenly famous. All its visits change the same key, and one key lives on one Redis server. More servers don't help this key." />
        <div className="row">
          <Range label="Visits each second" value={views} min={1} max={300} unit=" thousand" onChange={setViews} />
          <Range label="Your web servers" value={servers} min={2} max={100} onChange={setServers} />
        </div>
        <Choice label="How the visits get to Redis" value={collect} onChange={setCollect} options={[["each", "One command for each visit", "Simple. For most pages this is the right way."], ["collect", "Each server collects for one second", "Each web server counts in its own memory. Once a second it sends the sum: `INCRBY visits:article-7 6000`. For people, it sends one `PFADD` with many IDs. If a web server crashes, the visits of about one second are lost."]]} />
        <Stats items={[["Commands for this key each second", num(commands), commands > 50_000 ? "bad" : "good"], ["Visits lost if one web server crashes", collect === "collect" ? `up to ${num((views * 1000) / servers)}` : "0"]]} />
        <P muted text="From 50 thousand commands a second on, this page marks the number red. That is a careful example. What your server can do, you have to measure." />
      </Stage>

      <Stage n={7} title="What if Redis is down?">
        <Choice label="What the page does when Redis is down" value={down} onChange={setDown} options={[["wait", "Wait for Redis", "Every reader waits until your program gives up, perhaps some seconds. A small number stops the whole site."], ["skip", "Show the article without the number", "Send the article first, and count afterwards. Wait for Redis only a few milliseconds. If it doesn't answer, forget this visit."]]} />
        <P text="If you write bills with this number, losing visits isn't fine. Then write each visit to a file or a database too, and calculate the bill from there. Redis shows the quick number, and the file has the exact one." />
      </Stage>

      <Stage n={8} title="Calculate the memory">
        <Range label="Articles that are read each day" value={articles} min={10} max={5000} step={10} onChange={setArticles} />
        <P text={`You keep each day for a month. All articles have ${num(n)} visitors a day here, as you chose in step 3.`} />
        <Stats items={(["set", "bits", "hll"] as Way[]).map((w) => [{ set: "With sets", bits: "With bitmaps, up to", hll: "With HyperLogLogs" }[w], big(bytes[w] * articles * 30)] as [string, string])} />
        <P text="In practice most articles have few readers. Small sets and small HyperLogLogs need much less memory, so the real numbers are lower." />
        <Code lang="redis" text={"PFADD people:article-7:2027-01-04 v000000000018ab3\nEXPIRE people:article-7:2027-01-04 2678400"} />
        <P muted text={MEMORY} />
      </Stage>

      <Stage n={9} title="Check your design">
        <Check verdicts={verdicts} done="Your design works. Go back to step 1 and choose the other purpose. Which choices would you change?" next={["Robots open pages too. Leave out the ones that say who they are, or your numbers are too high.", "Tell your readers what you count, and don't keep IDs longer than you need them.", "Compare your numbers with another tool in the first week. Every tool counts a little differently."]} />
      </Stage>
    </Project>
  );
}
