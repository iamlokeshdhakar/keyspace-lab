"use client";
import { useMemo, useState } from "react";
import { Code } from "@/components/Code";
import { Btn, Range, Seg, Stats } from "@/components/ui";
import { Amounts, Before, big, Check, Choice, cost, Guess, List, MEMORY, num, P, Project, Screen, Stage, Table, Task, useCli, type Verdict } from "./kit";

const LETTERS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
export function base62(n: number): string {
  let out = "";
  do {
    out = LETTERS[n % 62] + out;
    n = Math.floor(n / 62);
  } while (n > 0);
  return out;
}
const YEARS = 10;
/** All links of ten years, and the part of all codes of this length that they use up. */
export const used = (perDay: number, length: number) => (perDay * 365 * YEARS) / 62 ** length;

/** A few links get most of the visits: the link in place n gets 1/n as many as the first one. The same visits every time. */
export function visits(total: number, links: number, robot: boolean): number[] {
  const sums: number[] = [];
  let sum = 0;
  for (let i = 1; i <= links; i++) sums.push((sum += 1 / i));
  let seed = 7;
  const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
  return Array.from({ length: total }, (_, i) => {
    if (robot && i % 2) return ((i - 1) / 2) % links;
    const x = rnd() * sum;
    let [lo, hi] = [0, links - 1];
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (sums[mid] < x) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  });
}
/** How many of these visits find their link in a cache that has room for `room` links. */
export function hits(list: number[], room: number, rule: "lru" | "lfu"): number {
  const cache = new Map<number, number>();
  let n = 0;
  for (const link of list) {
    const count = cache.get(link);
    if (count !== undefined) {
      n++;
      cache.delete(link);
    } else if (cache.size >= room) {
      // The first one in the map was used longest ago. For lfu, the first of those with the fewest uses goes.
      let out = cache.keys().next().value!;
      if (rule === "lfu") for (const [k, c] of cache) if (c < cache.get(out)!) out = k;
      cache.delete(out);
    }
    cache.set(link, (count ?? 0) + 1);
  }
  return n;
}
const LINKS = 1000;
const VISITS = 8000;
/** Codes that look random. The third one is the same as the first, so that you see what happens then. */
const RANDOM = ["k7Qp2Z", "Xw04bT", "k7Qp2Z", "9rLmVe", "aH3cN8", "Qy61sD"];
const ADDRESSES = ["https://shop.example/summer/shoes?size=42", "https://news.example/2027/01/04/long-story", "https://music.example/albums/1984/side-b", "https://maps.example/route?from=home&to=work"];

type Truth = "both" | "saved" | "plain";
type Unknown = "none" | "no" | "bloom";
export function ShortLinksScreen() {
  const [perDay, setPerDay] = useState(100);
  const [secret, setSecret] = useState<"open" | "secret">("open");
  const [length, setLength] = useState(6);
  const [way, setWay] = useState<"counter" | "random" | "">("");
  const [made, setMade] = useState({ counter: 0, random: 0 });
  const cli = useCli(["SET link:last 125000"]);
  const [room, setRoom] = useState(100);
  const [robot, setRobot] = useState<"people" | "robot">("people");
  const [rule, setRule] = useState<"lru" | "lfu">("lru");
  const [truth, setTruth] = useState<Truth | "">("");
  const [unknown, setUnknown] = useState<Unknown | "">("");
  const [redirect, setRedirect] = useState<"301" | "302" | "">("");
  const [clicks, setClicks] = useState(0);
  const [cached, setCached] = useState(10);
  const [long, setLong] = useState(80);

  const share = used(perDay * 1000, length);
  const enough = share < (way === "random" ? 0.01 : 1);
  const list = useMemo(() => visits(VISITS, LINKS, robot === "robot"), [robot]);
  const found = { lru: hits(list, room, "lru"), lfu: hits(list, room, "lfu") };
  const pct = (n: number) => `${Math.round((n / VISITS) * 100)}%`;
  const shorten = (how: "counter" | "random") => {
    const url = ADDRESSES[made[how] % ADDRESSES.length];
    if (how === "counter") {
      const n = Number((cli.run("INCR link:last")[0] as { v: bigint }).v);
      cli.say(`${num(n)} written with 62 letters and digits is ${base62(n)}.`);
      cli.run(`SET link:${base62(n)} "${url}" NX`);
    } else {
      const code = RANDOM[made.random % RANDOM.length];
      const [r] = cli.run(`SET link:${code} "${url}" NX`);
      cli.say(r.t === "nil" ? `The code ${code} is taken, so Redis changed nothing. The website makes a new code and tries again.` : `The code ${code} was free.`);
    }
    setMade({ ...made, [how]: made[how] + 1 });
  };
  const one = cost(`SET link:k7Qp2Z ${"x".repeat(long)} EX 86400`);
  const verdicts: Verdict[] = [
    ["There are enough codes", enough, `After ten years, your links use ${share < 0.0001 ? "less than 0.01" : (share * 100).toFixed(share < 0.1 ? 2 : 0)}% of all codes with ${length} letters.${enough ? "" : way === "random" ? " Random codes need much more room, or too many are taken. Choose longer codes in step 2." : " Choose longer codes in step 2."}`],
    ["Codes fit your links", way !== "" && !(secret === "secret" && way === "counter"), way === "" ? "You haven't chosen how to make a code. Go to step 2." : secret === "secret" && way === "counter" ? "In step 1 you said that some links are private. But codes from a counter follow each other, so people can find the next one. Choose random codes in step 2." : way === "random" ? "Nobody can work out a random code from another one." : "Everybody may see your links, so it does no harm that the codes follow each other."],
    ["No link gets lost", truth === "both" || truth === "saved", truth === "" ? "You haven't chosen where the links are kept. Go to step 4." : truth === "plain" ? "After a crash of Redis, all links are gone, and old links on posters and in emails stop working. Go back to step 4." : truth === "both" ? "The database has every link. Redis has only copies, and it fills again after a crash." : "Redis writes every change into a file. After a crash of the computer, about the last second can be missing."],
    ["Wrong codes don't stop the database", unknown === "bloom" || truth === "saved", truth === "saved" ? "There is no database behind Redis, so a wrong code is only one quick question to Redis." : unknown === "" ? "You haven't chosen what to do with wrong codes. Go to step 5." : unknown === "bloom" ? "Almost every wrong code is refused before it reaches the database." : "A program that tries a new code each time still reaches your database every time. Go back to step 5."],
    ["You can count visits and change a link", redirect === "302", redirect === "" ? "You haven't chosen the kind of answer. Go to step 6." : redirect === "302" ? "Every visit comes to your server first." : "Browsers may remember the answer 301 and never ask you again. Go back to step 6."],
  ];
  return (
    <Project id="short-links" steps={8}>
      <Before title="What a service for short links does">
        <p>It has two jobs. The first one happens rarely, and the second one happens all the time.</p>
        <List ordered items={["Somebody gives you a long address. You make a short code, save both together, and give back the short link.", "Somebody opens the short link. You look up the code and send the browser on to the long address."]} />
        <P text="Looking something up by its name is what Redis does best. The name is called a **key**, here `link:k7Qp2Z`, and the address is its value." />
      </Before>

      <Stage n={1} title="Say what you need">
        <p>How many new links do people make each day? You want to keep all of them for ten years.</p>
        <Range label="New links each day" value={perDay} min={10} max={5000} step={10} unit=" thousand" onChange={setPerDay} />
        <p style={{ marginTop: 12 }}>That makes {num((perDay * 365 * YEARS) / 1000)} million links in ten years.</p>
        <P text="Some people use a short link for a private photo album or a contract. They think that nobody can find it. May others find your links?" />
        <Choice label="Who may find a link" value={secret} onChange={setSecret} options={[["open", "Everybody may", "Then it doesn't matter if somebody can guess a code."], ["secret", "Some links are private", "Then nobody should be able to work out the code of another link. A long random code helps, but it doesn't replace a password."]]} />
      </Stage>

      <Stage n={2} title="Make the code">
        <P text="A code uses the digits 0 to 9, the letters a to z, and the letters A to Z. That is 62 different signs. So there are 62 codes with one letter, 62 × 62 = 3,844 with two, and so on." />
        <Table
          label="codes of each length"
          head={["Length", "Different codes", "Used after ten years"]}
          pick={length - 4}
          rows={[4, 5, 6, 7, 8].map((n) => [String(n), num(62 ** n), used(perDay * 1000, n) > 1 ? "not enough" : `${(used(perDay * 1000, n) * 100).toFixed(used(perDay * 1000, n) < 0.0001 ? 4 : 2)}%`])}
        />
        <Range label="Length of your codes" value={length} min={4} max={8} unit=" letters" onChange={setLength} />
        <p style={{ marginTop: 16 }}>Now, which code does the next link get? There are two common ways.</p>
        <List items={["**A counter:** `INCR` adds 1 to a number in Redis and answers with the new number. You write this number with the 62 signs. Every number comes only once, so no code is ever taken.", "**Random letters:** you make a code by chance and try to save it. `NX` tells Redis to save only if the key doesn't exist yet."]} />
        <Task text="Press each button a few times. Look at the codes: what do you notice? Then press the random one until a code is taken." />
        <div className="row">
          <Btn kind="primary" onClick={() => shorten("counter")}>
            Shorten with the counter
          </Btn>
          <Btn onClick={() => shorten("random")}>Shorten with a random code</Btn>
        </div>
        <Screen cli={cli} />
        <P muted text="The random codes here are a fixed list, and one of them comes twice, so that you can see it. The codes from the counter are shorter, because this counter starts at 125,000." />
        <Guess q="The counter gave you the code WWA. Which code did the link before it get?" options={[["Nobody can know that", false], ["WW9", true]]} why="The codes follow each other like numbers. So a program can open all links one after another. With random codes, it would have to try very many codes to find one." />
        <p style={{ marginTop: 22 }}>Which way do you choose?</p>
        <Choice label="How to make a code" value={way} onChange={setWay} options={[["counter", "A counter", "This is simple and needs only one try. Everybody can see how many links you have, and can find the others."], ["random", "Random letters", "A code can already be taken. How often depends on how full the codes are: if 1% of all codes are used, 1 of 100 tries has to be repeated. So choose the length with a lot of room."]]} />
      </Stage>

      <Stage n={3} title="Answer popular links from memory">
        <P text="Say all links are in a database on a disk. In the first version, every visit asks this database. It works, but a popular link asks the same question thousands of times. So you keep copies of some links in Redis. This is called a **cache**. If a link isn't there, you ask the database and save a copy." />
        <Code lang="redis" text={"GET link:k7Qp2Z\nSET link:k7Qp2Z \"https://shop.example/summer/shoes?size=42\" EX 86400"} />
        <P muted text="`EX 86400` deletes the copy after one day, which is 86,400 seconds." />
        <P text={`You don't need room for all links. Here are ${num(VISITS)} visits to ${num(LINKS)} links. A few links are very popular, and most are almost never opened.`} />
        <Task text={'Start with room for 100 links and move the slider. Then choose "Also a robot", which opens all links one after another, and compare the two rules.'} />
        <Range label="Links in Redis" value={room} min={10} max={500} step={10} unit={` of ${num(LINKS)}`} onChange={setRoom} />
        <div style={{ height: 14 }} />
        <Seg label="Who visits" value={robot} options={[["people", "Only people"], ["robot", "Also a robot"]]} onChange={setRobot} />
        <p style={{ marginTop: 16 }}>When the cache is full, a rule says which copy has to go:</p>
        <Choice label="Which copy goes" value={rule} onChange={setRule} options={[["lru", "The one not used for the longest time", "In Redis this rule is called `allkeys-lru`. A robot that opens each link once pushes popular links out."], ["lfu", "The one used the fewest times", "In Redis this rule is called `allkeys-lfu`. A link that was opened only once goes first, so popular links stay."]]} />
        <Stats items={[["Answered by Redis", pct(found[rule]), "good"], ["Questions to the database", num(VISITS - found[rule])], ["With the other rule", pct(found[rule === "lru" ? "lfu" : "lru"])]]} />
        <P muted text="Redis itself doesn't compare all keys. It looks at a few and picks the best of them, so its result is a little different. [The lesson about these rules](/learn/eviction-policies) shows how." />
      </Stage>

      <Stage n={4} title="Decide where the links are safe">
        <P text="A short link on a poster has to work for years. What happens to your links when the computer with Redis loses its power? Redis keeps its data in memory, and memory is empty after that." />
        <Task text="Choose one, and read what is left after a crash." />
        <Choice<Truth>
          label="Where the links are kept"
          value={truth}
          onChange={setTruth}
          options={[
            ["both", "A database, and copies in Redis", "**After the crash:** all links are in the database. Redis is empty, so for some minutes most visits ask the database. Check that the database can handle that."],
            ["saved", "Only Redis, with a file of all changes", "**After the crash:** Redis reads its append-only file (AOF) and has the links again. With the normal setting, up to about one second of new links can be missing. All links have to fit into memory, which costs more than a disk."],
            ["plain", "Only Redis, without saving", "**After the crash:** every link is gone. This is fine for copies, but not for the only place where a link is."],
          ]}
        />
      </Stage>

      <Stage n={5} title="What if somebody tries wrong codes?">
        <P text="A program tries codes to find links. Most of these codes don't exist. They are never in Redis, so each one asks the database, and the cache doesn't help at all." />
        <Amounts
          label="Questions to the database for 10,000 wrong codes"
          full={10_000}
          items={[
            { name: "The same wrong code", n: unknown === "no" ? 1 : unknown === "bloom" ? 0 : 10_000, text: unknown === "no" ? "1" : unknown === "bloom" ? "0, rarely all" : "10,000", bad: !unknown || unknown === "none" },
            { name: "A new code each time", n: unknown === "bloom" ? 100 : 10_000, text: unknown === "bloom" ? "about 100" : "10,000", bad: unknown !== "bloom" },
          ]}
        />
        <P muted text="Questions that reach the database when a program sends 10,000 wrong codes." />
        <Choice<Unknown>
          label="What to do with wrong codes"
          value={unknown}
          onChange={setUnknown}
          options={[
            ["none", "Nothing", "Every wrong code reaches the database."],
            ["no", "Remember that it doesn't exist", "You save an empty value for a short time, for example `SET link:zzzzzz \"\" EX 60`. This helps against the same wrong code. It doesn't help when each code is new, and each one takes some memory."],
            ["bloom", "Ask a Bloom filter first", "A Bloom filter is a very small list of all codes that exist. It can say \"certainly not\" or \"probably\". If you allow it to be wrong for 1 of 100, about 100 of 10,000 new wrong codes get through. If one of these is sent again, it gets through again. No link that exists is ever refused, if you add every new code to the filter."],
          ]}
        />
        <P text="A limit on requests helps as well. That is [the first project](/system-design/rate-limiter)." />
      </Stage>

      <Stage n={6} title="Send the browser on">
        <P text="Your server doesn't show a page. It answers with a number and the long address, and the browser opens that address. There are two numbers for this. `301` means: this address has moved for good. `302` means: go there this time." />
        <Task text={'Choose 301 and press "Open the link" four times, as the same person. Then do the same with 302.'} />
        <Choice label="Which answer" value={redirect} onChange={(v) => (setRedirect(v), setClicks(0))} options={[["301", "301, for good", "The browser may remember this answer. Then it goes to the long address without asking you. That saves you work, but you don't see the visit, and a changed address doesn't reach this person."], ["302", "302, this time", "Browsers don't remember this answer unless you ask them to. So every visit comes to you. You can count it, and you can change where the link leads."]]} />
        <div className="row">
          <Btn kind="primary" disabled={!redirect} onClick={() => setClicks(clicks + 1)}>
            Open the link
          </Btn>
          {!redirect && <span className="muted">Choose an answer first.</span>}
        </div>
        <div aria-live="polite">
          <Stats items={[["Times that the person opened it", clicks], ["Visits that you counted", redirect === "301" ? Math.min(1, clicks) : clicks, redirect === "301" && clicks > 1 ? "bad" : undefined]]} />
        </div>
        <P muted text="To count, your server runs `INCR visits:k7Qp2Z` for each visit. [The visitor counter](/system-design/visitor-counter) is a project of its own." />
      </Stage>

      <Stage n={7} title="Calculate the memory">
        <Task text="Move the sliders to the number of links that you want to have in Redis, and to a usual length of a long address." />
        <div className="row">
          <Range label="Links in Redis" value={cached} min={1} max={200} unit=" million" onChange={setCached} />
          <Range label="Length of the long address" value={long} min={30} max={400} step={10} unit=" letters" onChange={setLong} />
        </div>
        <div style={{ height: 12 }} />
        <Stats items={[["For one link", `${one} B`], ["For these links", big(one * cached * 1e6)], ["For all links of ten years", big(one * perDay * 1000 * 365 * YEARS)]]} />
        <P text="The last number shows why most services keep only the popular links in memory." />
        <P muted text={MEMORY} />
      </Stage>

      <Stage n={8} title="Check your design">
        <Check
          verdicts={verdicts}
          done="Your design works. Go back to step 1, make the links private or choose more of them, and see which of your choices still fit."
          next={["Let people report bad links. Short links hide where they lead, so they are often used for fraud.", "Don't let somebody shorten a link to your own service, or two links can lead to each other without end.", "When somebody changes a link, delete its copy in Redis with `DEL`. [Keeping a cache correct](/system-design/correct-cache) shows what can still go wrong."]}
        />
      </Stage>
    </Project>
  );
}
