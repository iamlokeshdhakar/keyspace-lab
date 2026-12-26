"use client";
import { useMemo, useState } from "react";
import { Code } from "@/components/Code";
import { Range, Stats } from "@/components/ui";
import { countStale, type Policy } from "@/sims/cacheStrategy";
import { Amounts, Before, Check, Choice, Guess, List, num, P, Project, Stage, Table, Task, Timeline, type Row, type Verdict } from "./kit";

type When = "before" | "after";
type Lost = "none" | "again" | "log";
type Lag = "none" | "primary" | "second";
type Group = "list" | "version" | "wait";
/** In milliseconds: the price changes at 0, and the copy of the database has it after `lag`. A visitor comes at `visit`. */
export function lagged(fix: Lag, lag: number, visit: number): { back: boolean; until: number } {
  // The key was deleted at 5 ms. Whoever finds nothing reads the database copy, and puts that price back.
  const back = fix !== "primary" && visit >= 5 && visit < lag;
  return { back, until: !back ? 5 : fix === "second" ? lag + 200 : Infinity };
}
export function CorrectCacheScreen() {
  const [age, setAge] = useState(60);
  const [ttl, setTtl] = useState(600);
  const [products, setProducts] = useState(20);
  const [policy, setPolicy] = useState<Policy | "">("");
  const [when, setWhen] = useState<When | "">("");
  const [lost, setLost] = useState<Lost | "">("");
  const [lag, setLag] = useState(300);
  const [visit, setVisit] = useState(100);
  const [fix, setFix] = useState<Lag | "">("");
  const [pages, setPages] = useState(40);
  const [group, setGroup] = useState<Group | "">("");

  const reads = (products * 1000) / ttl;
  const counts = useMemo(() => (["update", "delete", "versioned"] as Policy[]).map((p) => ({ p, a: countStale("reader-writer", p), b: countStale("two-writers", p) })), []);
  const of = counts.find((x) => x.p === policy);
  const l = lagged(fix || "none", lag, visit);
  const end = Math.max(lag, visit) + 600;
  const rows: Row[] = [
    { name: "Database", bars: [{ from: 0, to: end, tone: "good", text: "new price" }] },
    { name: "Its copy", bars: [{ from: 0, to: lag, tone: "bad", text: "old" }, { from: lag, to: end, tone: "good", text: "new" }] },
    { name: "Redis", bars: [{ from: 0, to: 5, tone: "bad" }, ...(l.back ? [{ from: visit, to: Math.min(end, l.until), tone: "bad" as const, text: "old" }] : [{ from: visit, to: end, tone: "good" as const, text: "new" }])], marks: fix === "second" ? [{ at: lag + 200, tone: "wait" }] : [] },
  ];
  const verdicts: Verdict[] = [
    ["An old price can't stay forever", ttl <= 3600, ttl <= 3600 ? `Whatever goes wrong, each price ends after ${num(ttl)} seconds.` : "A price can stay for more than an hour if one of the other steps fails. Choose a shorter time in step 2."],
    ["People see a new price in time", policy !== "" || ttl <= age, policy !== "" ? "Your program tells Redis about each change." : ttl <= age ? `The time to live is not longer than the ${age} seconds that you allowed.` : `Without step 3, an old price stays for up to ${num(ttl)} seconds. You allowed ${age}.`],
    ["Two programs at once don't bring an old price back", policy === "versioned" || policy === "delete", policy === "" ? "You haven't chosen what to do after a change. Go to step 3." : policy === "update" ? `In ${of!.b.stale} of ${of!.b.total} orders of two changes, the older price wins. Go back to step 3.` : policy === "delete" ? "One rare order is left. The time to live in step 2 ends it." : "Redis refuses a price with an older version."],
    ["Redis is told after the database", when === "after", when === "" ? "You haven't chosen the order. Go to step 4." : when === "after" ? "Whoever finds nothing in Redis reads the new price." : "Somebody can put the old price back before the database has the new one. Go back to step 4."],
    ["A lost message is noticed", lost === "again" || lost === "log" || (lost === "none" && ttl <= age), lost === "" ? "You haven't chosen a plan. Go to step 5." : lost === "none" ? (ttl <= age ? "Your time to live is short enough to repair it." : "If the message to Redis gets lost, the old price stays until its time is over. Go back to step 5.") : "The message is sent again until Redis has it."],
    ["A slow copy of the database doesn't matter", fix === "primary" || fix === "second", fix === "" ? "You haven't chosen. Go to step 6." : fix === "none" ? "A visitor can put the old price from the copy into Redis. Go back to step 6." : "The old price from the copy can't stay."],
    ["One change reaches all pages", group !== "", group === "" ? "You haven't chosen. Go to step 7." : { list: "Your program knows which pages show the product.", version: "All pages get a new name at once.", wait: "The pages stay old for a short time, and you decided that." }[group]],
  ];
  return (
    <Project id="correct-cache" steps={8}>
      <Before title="Two places, one price">
        <P text="The database has the true price. Redis has a copy, because it answers faster. A program that needs a price asks Redis first. If the price isn't there, it reads the database and puts a copy into Redis. This is called **cache-aside**." />
        <Code lang="redis" text={"GET price:42\nSET price:42 1990 EX 600"} />
        <P text="Now somebody changes the price in the database. Redis doesn't know about it. This is where the project begins. An old copy is also called a **stale** value." />
      </Before>

      <Stage n={1} title="Say how old a price may be">
        <p>Every cache shows old data sometimes. The question is for how long, and what it costs you.</p>
        <Range label="An old value may be shown for" value={age} min={0} max={600} step={10} unit=" s" onChange={setAge} />
        <Table label="examples" head={["Data", "Old for how long?", "Why"]} rows={[["Text about a product", "minutes or hours", "Nobody notices."], ["Price on the product page", "some seconds", "Customers complain if the next page says something else."], ["Price when somebody pays", "never", "Read it from the database, and not from Redis."]]} />
        <P text="The last line is the most important one. Where a mistake costs money, don't use the cache." />
      </Stage>

      <Stage n={2} title="First version: let every copy end">
        <P text="The simplest way is a time to live. After this time Redis deletes the price, and the next visitor brings a new one from the database. You don't have to do anything when a price changes." />
        <Task text="Choose a time that fits your answer in step 1. What happens to the number of questions to the database?" />
        <div className="row">
          <Range label="Time to live" value={ttl} min={10} max={7200} step={10} unit=" s" onChange={setTtl} />
          <Range label="Products that people look at" value={products} min={1} max={200} unit=" thousand" onChange={setProducts} />
        </div>
        <Stats items={[["An old price stays for up to", `${num(ttl)} s`, ttl > age ? "bad" : "good"], ["Questions to the database each second", reads < 10 ? reads.toFixed(1) : num(reads)]]} />
        <P muted text="If people look at every product all the time, each one is read again once in each time to live. So the questions are products ÷ seconds." />
        <P text="A short time gives fresh prices, but much work for the database. To get both, your program has to tell Redis about each change. The time to live stays as a safety net, for the case that something goes wrong." />
      </Stage>

      <Stage n={3} title="After a change: update or delete?">
        <P text="The price in the database is new. What do you do with the copy in Redis? Remember that many programs run at the same time, and that their steps can happen in any order." />
        <List items={["**A visitor** asks Redis, finds nothing, reads the database, and puts the price into Redis.", "**A program that changes the price** writes the database, and then tells Redis."]} />
        <Task text="Choose each way once, and compare how many orders end with an old price in Redis." />
        <Choice<Policy>
          label="What to do with the copy"
          value={policy}
          onChange={setPolicy}
          options={[
            ["update", "Write the new price into Redis", "Two changes at the same moment can arrive in different orders: first A then B in the database, but first B then A in Redis."],
            ["delete", "Delete the copy", "The next visitor brings the price from the database. Two changes don't matter, because nothing is written. One rare case is left: a visitor has read the old price just before the change, and puts it into Redis just after you deleted it."],
            ["versioned", "Write the price with a version", "The database counts up a version with each change. A small Lua script writes only if its version is newer than the one in Redis. This is safe in every order, but more work to build."],
          ]}
        />
        {of && <Stats items={[["A visitor and a change", `${of.a.stale} of ${of.a.total} orders`, of.a.stale ? "bad" : "good"], ["Two changes", `${of.b.stale} of ${of.b.total} orders`, of.b.stale ? "bad" : "good"]]} />}
        <P muted text="The page goes through every possible order of the steps, and counts those that end with an old price in Redis. In a real shop, most of these orders are rare. You can try each order yourself in [the lab about cache strategies](/labs/cache-strategy)." />
      </Stage>

      <Stage n={4} title="Which comes first?">
        <P text="Say you delete the copy. You have two commands: one for the database, one for Redis." />
        <Guess q="Which order is better?" options={[["Delete in Redis, then change the database", false], ["Change the database, then delete in Redis", true]]} why="If Redis is empty first, a visitor can read the old price from the database and put it back, before the database has the new one. Then the old price stays." />
        <Choice<When> label="The order of the two commands" value={when} onChange={setWhen} options={[["before", "Redis first", "Between the two commands, Redis is empty and the database still has the old price."], ["after", "Database first", "Between the two commands, Redis still has the old price. But that lasts only a moment."]]} />
        {when && (
          <Table
            label="what can happen, from top to bottom"
            head={["Who", "Does", "Redis has"]}
            rows={when === "before" ? [["Change", "`DEL price:42`", "nothing"], ["Visitor", "finds nothing, reads the old price from the database", "nothing"], ["Visitor", "`SET price:42 1990 EX 600`", "**old price**"], ["Change", "writes 1490 into the database", "**old price**, until its time is over"]] : [["Change", "writes 1490 into the database", "old price"], ["Visitor", "reads 1990 from Redis", "old price"], ["Change", "`DEL price:42`", "nothing"], ["Next visitor", "finds nothing, reads 1490 from the database", "new price"]]}
          />
        )}
      </Stage>

      <Stage n={5} title="What if the message to Redis is lost?">
        <P text="The database has the new price. Then your program crashes, or the network fails. The `DEL` never reaches Redis. The database and Redis can't do something together in one step, so this can always happen." />
        <Choice<Lost>
          label="A plan for lost messages"
          value={lost}
          onChange={setLost}
          options={[
            ["none", "Rely on the time to live", `The old price stays for up to ${num(ttl)} seconds. That is fine if you allowed it in step 1.`],
            ["again", "Write down what has to be deleted", "In the same transaction as the price, you save a line in the database: \"delete price:42\". Another program reads these lines, deletes the keys in Redis, and removes the line only after that. This table is often called an outbox."],
            ["log", "Read the log of the database", "Most databases write each change into a log. A program follows this log and deletes the right keys. Then it doesn't matter who changed the price, also not if somebody did it by hand. It is one more program that you have to run."],
          ]}
        />
      </Stage>

      <Stage n={6} title="The database has a copy too">
        <P text="Many shops read from a copy of the database, because the main one is busy. The copy gets each change a little later. In normal times that is a few milliseconds, and under heavy load it can be seconds." />
        <Task text="Move the visitor. When does the old price come back into Redis? Then try the two ways that help." />
        <div className="row">
          <Range label="The copy is behind by" value={lag} min={10} max={2000} step={10} unit=" ms" onChange={setLag} />
          <Range label="A visitor comes after" value={visit} min={10} max={2000} step={10} unit=" ms" onChange={setVisit} />
        </div>
        <Timeline label={l.back ? `The visitor reads the old price from the copy after ${visit} milliseconds and puts it into Redis.${fix === "second" ? " The second delete removes it." : " It stays there."}` : "Redis gets the new price."} rows={rows} end={end} unit="ms" legend={[["good", "new price"], ["bad", "old price"], ...(fix === "second" ? [["wait", "second delete", "mark"] as ["wait", string, "mark"]] : [])]} />
        <p aria-live="polite" className={`verdict ${l.back && l.until === Infinity ? "no" : "ok"}`}>
          {l.back ? (l.until === Infinity ? `The old price is back in Redis, and stays there for up to ${num(ttl)} seconds.` : `The old price was back for ${num(l.until - visit)} ms. Then the second delete removed it.`) : "Redis has the new price."}
        </p>
        <Choice<Lag> label="What you do about the slow copy" value={fix} onChange={setFix} options={[["none", "Nothing", "Then the time to live has to repair it."], ["primary", "Read from the main database", "If Redis has nothing, ask the main database and not its copy. This works only if there aren't too many of these questions."], ["second", "Delete a second time", "Delete the key at once, and again a little later, when the copy surely has the new price. Here that is 200 ms after the copy. In real life you have to guess this time."]]} />
      </Stage>

      <Stage n={7} title="One price on many pages">
        <P text={"Often you don't store single prices, but finished pages. Product 42 is on its own page, in lists, in search results and in \"Others also bought\". One new price makes all of them old."} />
        <Range label="Pages that show product 42" value={pages} min={1} max={2000} onChange={setPages} />
        <Amounts label="Keys that have to be made again after one change" items={[{ name: "A list of pages", n: pages, text: num(pages) }, { name: "A new version", n: 50_000, text: "all, here 50,000", bad: group === "version" }, { name: "Wait", n: 0, text: "none at once" }]} />
        <P muted text="Keys that are gone after one price change, and have to be made again by the next visitors. The shop has 50,000 pages." />
        <Choice<Group>
          label="How to reach all pages"
          value={group}
          onChange={setGroup}
          options={[
            ["list", "Remember which pages show it", "When you save a page, you also run `SADD pages-of:42 page:/shoes`. After a change, you read this set and delete these pages. The sets need memory, and they have to be kept clean."],
            ["version", "Put a version into every key", "The keys are called `v7:page:/shoes`. After a change, `INCR version` makes it 8, and nobody asks for the old keys any more. They end by themselves. It is very simple, but all pages have to be made again. Good for rare changes, for example a new design."],
            ["wait", "Do nothing, with a short time to live", "Pages get 30 seconds, and only the price in the basket is always read fresh."],
          ]}
        />
        <P text="After such a deletion, many visitors find nothing at the same moment, and all of them ask the database. [The lab about stampedes](/labs/stampede) shows what helps: only one of them asks, and the others wait." />
      </Stage>

      <Stage n={8} title="Check your design">
        <Check verdicts={verdicts} done="Your design works. The most important part is the simplest one: the time to live. It repairs every mistake that you didn't think of." next={["Compare some keys in Redis with the database now and then, and count how many are old. Otherwise you never find out.", "If your web servers also keep copies in their own memory, Redis can tell them about changes. [Client-side caching](/learn/net-client-caching) shows how.", "Don't put data of one user into a key that others read. An old price is a small problem, and a strange person's address is a big one."]} />
      </Stage>
    </Project>
  );
}
