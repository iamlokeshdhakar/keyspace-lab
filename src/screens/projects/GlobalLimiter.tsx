"use client";
import { useState } from "react";
import { Code } from "@/components/Code";
import { Range, Seg, Stats } from "@/components/ui";
import { Amounts, Before, big, Check, Choice, cost, Guess, List, MEMORY, num, P, Project, Stage, Table, Task, type Verdict } from "./kit";

export const PLACES = ["Frankfurt", "Virginia", "Singapore"] as const;
/** Milliseconds there and back. Round examples, and 1 ms inside one place. */
export const FAR = [[1, 90, 160], [90, 1, 220], [160, 220, 1]];
export type Design = "center" | "alone" | "split" | "home" | "share";
export type Visits = "normal" | "travel" | "attack";
/** Requests in each second for each place. */
export function requests(v: Visits, second: number): number[] {
  if (v === "normal") return [0, 1, 0];
  if (v === "attack") return [5, 5, 5];
  return [0, 1, 2].map((p) => (Math.floor(second / 20) === p ? 2 : 0));
}
/** One minute, second by second. In `share`, the places tell each other their numbers every `sync` seconds. */
export function minute(design: Design, visits: Visits, limit: number, sync: number, cut = false): { sent: number; allowed: number; unfair: number; wait: number } {
  const own = [0, 0, 0];
  let known = [0, 0, 0];
  let [sent, allowed, unfair, wait] = [0, 0, 0, 0];
  const home = visits === "normal" ? 1 : 0;
  for (let t = 0; t < 60; t++) {
    if (!cut && t % sync === 0) known = [...own];
    requests(visits, t).forEach((n, place) => {
      for (let i = 0; i < n; i++) {
        sent++;
        const others = known.reduce((a, x, p) => a + (p === place ? 0 : x), 0);
        const ok = design === "alone" ? own[place] < limit : design === "split" ? own[place] < Math.floor(limit / 3) : design === "share" ? own[place] + others < limit : allowed < limit;
        wait += design === "center" ? FAR[place][0] : design === "home" ? FAR[place][home] : 1;
        if (ok) {
          own[place]++;
          allowed++;
        } else if (allowed < limit) unfair++;
      }
    });
  }
  return { sent, allowed, unfair, wait: wait / sent };
}
const DESIGNS: [Design, string][] = [["center", "One Redis in Frankfurt"], ["alone", "Each place counts alone"], ["split", "Each place gets a third"], ["home", "Each user has a home"], ["share", "Count here, and tell the others"]];

export function GlobalLimiterScreen() {
  const [limit, setLimit] = useState(100);
  const [over, setOver] = useState(20);
  const [slow, setSlow] = useState(20);
  const [visits, setVisits] = useState<Visits>("normal");
  const [design, setDesign] = useState<Design | "">("");
  const [sync, setSync] = useState(5);
  const [cut, setCut] = useState<"open" | "closed" | "third" | "">("");
  const [users, setUsers] = useState(200);

  const run = (d: Design, v: Visits = visits) => minute(d, v, limit, sync);
  const rows = DESIGNS.map(([d, name]) => {
    const r = run(d);
    return [name, `${r.allowed} of ${r.sent}${r.allowed > limit ? " (too many)" : ""}`, r.unfair ? `**${r.unfair}**` : "0", `${Math.round(r.wait)} ms`];
  });
  const all = design ? (["normal", "travel", "attack"] as Visits[]).map((v) => run(design, v)) : [];
  const most = Math.max(0, ...all.map((r) => r.allowed));
  const waits = Math.max(0, ...all.map((r) => r.wait));
  const unfair = Math.max(0, ...all.map((r) => r.unfair));
  const accepted = Math.round(limit * (1 + over / 100));
  const gaps = [1, 2, 5, 10, 20, 30].map((s) => ({ s, n: minute("share", "attack", limit, s).allowed }));
  const one = cost("SET rl:{user:100482}:29333333 57 EX 120");
  const verdicts: Verdict[] = [
    ["Not many more than the limit get through", design !== "" && most <= accepted, design === "" ? "You haven't chosen a design. Go to step 3." : most <= accepted ? `In the worst of the three cases, ${most} requests got through. You accept ${accepted}.` : `With an attack from all places, ${most} requests got through. You accept ${accepted}. Go back to step ${design === "share" ? "4" : "3"}.`],
    ["Users don't wait long for the answer", design !== "" && waits <= slow, design === "" ? "Go to step 3." : waits <= slow ? `The counter adds about ${Math.round(waits)} ms on average.` : `On average, the counter adds up to ${Math.round(waits)} ms. You accept ${slow}. Choose another design in step 3, or accept more in step 1.`],
    ["Nobody is refused too early", design !== "" && unfair === 0, design === "" ? "Go to step 3." : unfair === 0 ? "Users can use their whole limit from every place." : `Up to ${unfair} requests were refused although the user was still below the limit. Go back to step 3.`],
    ["There is a plan for a broken line", cut !== "", cut === "" ? "Go to step 5." : { open: "Each place goes on with the last numbers that it knows.", closed: "Without the others, a place refuses everything. That is safe, but your service is down there.", third: "While the line is broken, each place allows only a third." }[cut]],
  ];
  return (
    <Project id="global-limiter" steps={7}>
      <Before title="What changes when servers are far apart">
        <P text="[The first project](/system-design/rate-limiter) builds a limit with one Redis close to your servers. Do that one first. A question to Redis takes less than a millisecond there." />
        <P text="Now your servers are on three continents. A signal needs time to cross an ocean, and no better computer can change that. So you can't have all three: a quick answer, an exact count, and a service that goes on when the line between the places breaks." />
        <Table label="milliseconds there and back" head={["From", ...PLACES]} rows={PLACES.map((p, i) => [p, ...FAR[i].map((ms) => `${ms} ms`)])} />
        <P muted text="These are round examples. Measure your own with `redis-cli --latency -h` and the name of a server." />
      </Before>

      <Stage n={1} title="Say what you can accept">
        <div className="row">
          <Range label="Requests each minute for a user" value={limit} min={30} max={200} step={10} onChange={setLimit} />
          <Range label="Too many requests that you accept" value={over} min={0} max={200} step={10} unit=" %" onChange={setOver} />
          <Range label="Time that the counter may add" value={slow} min={1} max={200} unit=" ms" onChange={setSlow} />
        </div>
        <P text={`So at most ${accepted} requests a minute may get through, and the counter may make an answer ${slow} ms slower.`} />
        <P text="For most services, a few too many are fine. The limit protects your servers, and they don't notice 10% more. It is different when each request costs money." />
      </Stage>

      <Stage n={2} title="First version: one counter for the whole world">
        <P text="The simplest way: all servers ask the same Redis, which is in Frankfurt. The count is exact. But every request from Singapore first has to go to Frankfurt and back, before your service even begins to work." />
        <Amounts label="Time that the counter adds" items={PLACES.map((p, i) => ({ name: p, n: FAR[i][0], text: `${FAR[i][0]} ms`, bad: FAR[i][0] > slow }))} />
        <Guess q="Redis can have a copy in Singapore. Does it help to count there?" options={[["Yes, the copy is near", false], ["No, not with a copy", true]]} why="A copy, called a replica, is only for reading. To add 1, the server has to ask the one in Frankfurt. And the number in the copy is always a little old." />
      </Stage>

      <Stage n={3} title="Compare five designs">
        <List items={["**One Redis in Frankfurt**, as in step 2.", "**Each place counts alone.** Three Redis servers that don't know about each other.", "**Each place gets a third** of the limit.", "**Each user has a home.** The place where users registered counts for them. A request from another place asks there.", "**Count here, and tell the others.** Each place decides with its own number, plus the last numbers that it got from the others."]} />
        <Task text="Look at the table for each kind of user. For which design is no column bad?" />
        <Seg label="What the user does" value={visits} options={[["normal", "Works from Virginia"], ["travel", "Changes the place"], ["attack", "Sends from all places at once"]]} onChange={setVisits} />
        <p style={{ marginTop: 12 }} aria-live="polite">
          {{ normal: "60 requests in a minute, all from Virginia.", travel: "120 requests in a minute. After 20 seconds they come from the next place, as with a program that runs in several places.", attack: "900 requests in a minute, 300 from each place, all spread evenly." }[visits]}
        </p>
        <Table label="five designs with the same requests" head={["Design", "Allowed", "Refused too early", "Added time, on average"]} rows={rows} pick={design === "" ? undefined : DESIGNS.findIndex((x) => x[0] === design)} />
        <P muted text={`The limit is ${limit}. "Refused too early" counts requests that were refused although the user was still below the limit. In the last design, the places tell each other their numbers every ${sync === 1 ? "second" : `${sync} seconds`}.`} />
        <Choice<Design>
          label="Your design"
          value={design}
          onChange={setDesign}
          options={[
            ["center", "One Redis in Frankfurt", "Exact, but slow for everybody who is far away. If Frankfurt is down, nobody can count."],
            ["alone", "Each place counts alone", "Quick and very simple. A user who sends to all three places gets three times the limit. Often that is good enough."],
            ["split", "Each place gets a third", "Never too many. But a normal user works from one place, and is refused after a third of the limit."],
            ["home", "Each user has a home", "Exact, and quick for users who stay near home. Travellers wait longer. Your server has to know the home of each user, for example from the login."],
            ["share", "Count here, and tell the others", "Quick in every place. The numbers of the others are a little old, so some more requests can get through. Step 4 shows how many."],
          ]}
        />
      </Stage>

      <Stage n={4} title="How often do the places talk?">
        <P text="In the last design, a small program in each place sends the new requests of each user to the other places. There it adds them with `INCRBY`. Between two messages, no place knows what the others allow." />
        <Range label="The places tell each other every" value={sync} min={1} max={30} unit=" s" onChange={setSync} />
        <Amounts label="Requests that get through during an attack" items={gaps.map((g) => ({ name: `every ${g.s} s`, n: g.n, text: String(g.n), bad: g.n > accepted }))} />
        <P text={`An attack sends 15 requests a second, 5 in each place. With your ${sync === 1 ? "one second" : `${sync} seconds`}, ${minute("share", "attack", limit, sync).allowed} get through. The limit is ${limit}.`} />
        <Code lang="redis" text={"INCR rl:{user:42}:29333333:here\nGET rl:{user:42}:29333333:others"} />
        <P muted text="Two keys for each user and minute: one for this place, and one that the program fills with the numbers of the others. In a script, both are read and changed in one step." />
        <P text="There are also ready-made databases for this. Redis Software and Redis Cloud, two products that cost money, have Active-Active databases. Each place writes to its own copy, and the counters add up what all places have counted. This is not part of the open-source Redis that this course is about. Here too, a number from far away arrives a little later." />
      </Stage>

      <Stage n={5} title="What if the line between the places breaks?">
        <P text="Singapore can't reach the others for ten minutes. Users there still want to work. What does the limiter in Singapore do?" />
        <Choice
          label="When a place is alone"
          value={cut}
          onChange={setCut}
          options={[
            ["open", "Go on with the last numbers", `The place counts for itself. In the next minute it knows nothing about the others. With an attack from everywhere, up to ${minute("share", "attack", limit, sync, true).allowed} of 900 requests get through.`],
            ["third", "Allow only a third", `Never more than ${Math.floor(limit / 3) * 3} in total. Normal users reach their limit earlier while the line is broken.`],
            ["closed", "Refuse everything", "Exact, but then a broken line stops your service. This is hardly ever right for a rate limiter."],
          ]}
        />
        <P text="The first design has this problem all the time: without the line to Frankfurt, Singapore can't count at all. So it needs a plan as well." />
      </Stage>

      <Stage n={6} title="Use the same minute, and calculate the cost">
        <Guess q="The clock in Virginia is five seconds late. When does it start to count for the next minute?" options={[["At the same time as Frankfurt", false], ["Five seconds later", true]]} why="Each server works out the number of the minute from its own clock. For five seconds, the two places write to different keys. With clocks that are set over the network, the difference is usually only some milliseconds, and that doesn't matter here." />
        <P text="Always work with the time in seconds since 1970. It is the same number everywhere, whatever the time zone is." />
        <Range label="Active users in one minute" value={users} min={10} max={5000} step={10} unit=" thousand" onChange={setUsers} />
        <div style={{ height: 12 }} />
        <Stats items={[["Memory in each place, for two keys and two minutes", big(one * 4 * users * 1000)], ["Numbers sent to the other places each second", num((users * 1000 * 2) / sync)], ["Data for that each second", big(((users * 1000 * 2) / sync) * 60)]]} />
        <P muted text={`At most, if every user sends requests all the time. Each number is counted with 60 bytes, for the key and the value. Send many numbers together in one message. ${MEMORY}`} />
      </Stage>

      <Stage n={7} title="Check your design">
        <Check verdicts={verdicts} done="Your design works for all three kinds of users. Go back to step 1 and accept 0% too many. Which design is left, and what does it cost?" next={["Often a mix is best: a rough limit in each place against attacks, and an exact count in one place for what costs money.", "Users with a high limit are the ones who matter. Tell the others about them more often, and skip the users with only a few requests.", "Show users which limit they have, and answer with the same text in every place."]} />
      </Stage>
    </Project>
  );
}
