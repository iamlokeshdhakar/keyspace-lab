"use client";
import { useState } from "react";
import { Code } from "@/components/Code";
import { Btn, Range, Seg, Stats } from "@/components/ui";
import { Amounts, Before, big, Check, Choice, cost, Guess, List, MEMORY, num, P, Project, Screen, Stage, Table, Task, useCli, word, type Verdict } from "./kit";

const START = ["ZADD board 340 Ada 310 Ben 295 Caro 260 Dev 240 Eli 215 Finn 190 Gus 150 Mia"];
const ROUNDS = [90, 170, 120, 260];
/** Three players reach 120 points. The time is in seconds after the season began. */
export const TIED: [string, number][] = [["Zoe", 5000], ["Ben", 1200], ["Leo", 3000]];
const SEASON = 10_000_000;
/** Points in front, and behind them the time that was left. Whoever was earlier has more time left, so a higher number. */
export const joined = (points: number, at: number) => points * SEASON + (SEASON - at);
export const byName = () => TIED.map((x) => x[0]).sort().reverse();
export const byTime = () => [...TIED].sort((a, b) => joined(120, b[1]) - joined(120, a[1])).map((x) => x[0]);
const LIMITS = [1_000, 100_000, 10_000_000, 900_000_000, 10_000_000_000];

type Kind = "best" | "sum";
type Tie = "name" | "time" | "same";
export function LeaderboardScreen() {
  const [kind, setKind] = useState<Kind | "">("");
  const [players, setPlayers] = useState(1000);
  const [round, setRound] = useState(0);
  const [last, setLast] = useState("");
  const [guard, setGuard] = useState<"no" | "id">("no");
  const cli = useCli(START);
  const [tie, setTie] = useState<Tie | "">("");
  const [most, setMost] = useState(1);
  const [week, setWeek] = useState<"one" | "each" | "">("");
  const weeks = useCli(["ZADD board:w1 120 Ada 90 Ben", "ZADD board:w2 80 Ada 150 Ben"]);
  const [changes, setChanges] = useState(40);
  const [limit, setLimit] = useState(100);
  const [parts, setParts] = useState(1);
  const [fail, setFail] = useState<"db" | "copy" | "none" | "">("");

  const play = (again: boolean) => {
    const p = ROUNDS[round % ROUNDS.length];
    const cmd = again ? last : kind === "best" ? `ZADD board GT ${p} Mia` : `ZINCRBY board ${p} Mia`;
    if (!again) cli.say(`Mia finished a round with ${p} points.`);
    else cli.say("The game server got no answer, so it sends the same command once more.");
    const id = `round:${8731 + (again ? round - 1 : round)}`;
    // With an ID for each round, the points are added only if Redis hasn't seen this round yet.
    if (kind === "sum" && guard === "id" && cli.run(`SET ${id} 1 NX EX 86400`)[0].t === "nil") cli.say("This round was counted already, so the points are not added again.");
    else cli.run(cmd, "ZREVRANK board Mia WITHSCORE");
    if (!again) setRound(round + 1);
    setLast(cmd);
  };
  const list = word(cli.redis.exec("ZRANGE board 0 -1 REV WITHSCORES").reply).split(" ");
  const rows = Array.from({ length: list.length / 2 }, (_, i) => [String(i + 1), list[2 * i], list[2 * i + 1]]);
  const n = players * 1000;
  const top = LIMITS[most];
  const exact = joined(top, 0) <= Number.MAX_SAFE_INTEGER;
  const each = changes / parts;
  const order = tie === "time" ? byTime() : byName();
  const per = cost(`ZADD board ${Array.from({ length: 1000 }, (_, i) => `${i * 37} player:${100000 + i}`).join(" ")}`) / 1000;
  const verdicts: Verdict[] = [
    ["A message that comes twice does no harm", kind === "best" || (kind === "sum" && guard === "id"), kind === "" ? "You haven't said what a score means. Go to step 1." : kind === "best" ? "`ZADD` with `GT` only ever keeps the better round, so the same message can come twice." : guard === "id" ? "Each round has an ID, and Redis counts an ID only once." : "`ZINCRBY` adds the points again. Give each round an ID in step 3, or choose the best round in step 1."],
    ["Players with the same points have a clear order", tie === "same" || (tie === "time" && exact), tie === "" ? "You haven't chosen one. Go to step 4." : tie === "name" ? "The name decides who is first. Players will complain. Go back to step 4." : tie === "same" ? "They share a place." : exact ? "Whoever reached the points first is in front." : "Your numbers are too long, so Redis can't keep them exactly. Choose a smaller highest score in step 4."],
    ["Old weeks can still be seen", week === "each", week === "" ? "You haven't chosen how a new week begins. Go to step 5." : week === "each" ? "Every week has its own key, and Redis deletes it after some time." : "The results are gone as soon as you empty the board. Go back to step 5."],
    ["No server has too many changes", each <= limit, each <= limit ? `Each part gets about ${num(each)} thousand changes a second, and you said that a server can handle ${num(limit)} thousand.` : `One part gets ${num(each)} thousand changes a second. That is more than the ${num(limit)} thousand that you allowed. Use more parts in step 6.`],
    ["The board comes back after a failure", fail === "db" || fail === "copy", fail === "" ? "You haven't chosen a plan. Go to step 7." : fail === "none" ? "Without a plan, all places are lost with the server. Go back to step 7." : fail === "db" ? "The points are in your database too, so you can build the board again." : "A copy takes over. The last few changes can be missing, which matters if there are prizes."],
  ];
  return (
    <Project id="leaderboard" steps={9}>
      <Before title="What a leaderboard has to answer">
        <List items={["**The best ten:** everybody looks at this list.", "**Your own place:** you are number 48,213 of a million.", "**Your neighbours:** who is just in front of you? People like to catch up with somebody near."]} />
        <P text="Redis has a type for this, the **sorted set**. Each member, here a player, has a number called the score. Redis keeps all members in the order of their scores, and puts a player in the right place after each change." />
      </Before>

      <Stage n={1} title="Say what a score means">
        <p>Mia plays three rounds and gets 90, 170 and 120 points. Which number should stand on the board?</p>
        <Choice<Kind> label="What a score means" value={kind} onChange={(v) => (setKind(v), cli.reset(), setRound(0), setLast(""))} options={[["best", "Her best round: 170", "Use `ZADD` with the option `GT`, short for \"greater than\". Redis then changes the score only if the new one is higher."], ["sum", "All rounds together: 380", "Use `ZINCRBY`. It adds the points to the score that is there already."]]} />
      </Stage>

      <Stage n={2} title="Why not ask the database?">
        <P text="The points are probably in a database already. To find your place there, the database has to count everybody who has more points than you. Even with an index, which is a sorted list of the points, it goes through all of these entries." />
        <P text="A sorted set also stores how many members it can jump over at each step. So it finds a place in few steps. If the number of players doubles, it needs about one step more. In the docs this is written as O(log N)." />
        <Range label="Players" value={players} min={10} max={10000} step={10} unit=" thousand" onChange={setPlayers} />
        <Amounts label="Work to find the place of a player in the middle" items={[{ name: "Database, counting", n: n / 2, text: num(n / 2), bad: true }, { name: "Sorted set", n: Math.log2(n), text: `about ${Math.ceil(Math.log2(n))}` }]} />
        <P muted text="Entries that are looked at to find the place of a player in the middle of the list. The number for Redis is the logarithm of the players to base 2. The real number of steps is of this size, but not exactly this." />
        <P text="For a game with a few hundred players, the database is quick enough. Then you don't need Redis for this." />
      </Stage>

      <Stage n={3} title="Play some rounds">
        <Task text={'Press "Mia plays a round" a few times and look for Mia in the table. Then press "Send the last message again", as a server does when it got no answer.'} />
        <div className="row">
          <Btn kind="primary" disabled={!kind} onClick={() => play(false)}>
            Mia plays a round
          </Btn>
          <Btn disabled={!last} onClick={() => play(true)}>
            Send the last message again
          </Btn>
          <Btn onClick={() => (cli.reset(), setRound(0), setLast(""))}>Start again</Btn>
          {!kind && <span className="muted">Choose in step 1 first.</span>}
        </div>
        <Screen cli={cli} />
        <P muted text="`ZREVRANK` answers with the place and the score. Redis counts places from 0, so place 0 is the first one. The page adds 1." />
        <Table label="the board" head={["Place", "Player", "Points"]} rows={rows} pick={rows.findIndex((r) => r[1] === "Mia")} />
        <P live text={!last ? "The list of the best ten comes from one command: `ZRANGE board 0 9 REV WITHSCORES`." : kind === "best" ? "Sending the message twice changes nothing: 170 isn't greater than 170." : guard === "id" ? "The second message changes nothing, because the ID of the round is known." : "Sending the message twice adds the points twice. Nobody sees this mistake, except perhaps the other players."} />
        {kind === "sum" && (
          <Choice label="What protects you from a message that comes twice" value={guard} onChange={(v) => (setGuard(v), cli.reset(), setRound(0), setLast(""))} options={[["no", "Nothing", "Try it: send the last message again."], ["id", "An ID for each round", "Before the points, the server runs `SET round:8731 1 NX EX 86400`. Only the first message gets `OK`. If the server crashes between the two commands, the points are missing. A script that does both in one step prevents that."]]} />
        )}
      </Stage>

      <Stage n={4} title="Decide who wins with the same points">
        <p>Three players have 120 points. Ben had them first, then Leo, then Zoe.</p>
        <Guess q="In which order does Redis show them, best first, if the score is only 120?" options={[["Ben, Leo, Zoe", false], ["Zoe, Leo, Ben", true], ["In any order", false]]} why="With the same score, Redis sorts by the name of the member. In a list with the highest first, the names go backwards too, so Zoe comes before Ben. The time plays no part." />
        <Choice<Tie>
          label="Who is in front with the same points"
          value={tie}
          onChange={setTie}
          options={[
            ["name", "Leave it to Redis", "The name decides. That is simple, but it isn't fair."],
            ["time", "Whoever was first", "Put the time into the score: points × 10,000,000, plus the seconds that are left in the season. The points stay in front, and an earlier player has more seconds left."],
            ["same", "They share a place", "Show the same place for the same points. To find it, count how many have more: `ZCOUNT board (120 +inf`, and add 1. The bracket means \"more than 120\"."],
          ]}
        />
        <Table label="players with the same points" head={["Place", "Player", "Score in Redis"]} rows={order.map((name, i) => [tie === "same" ? "1" : String(i + 1), name, tie === "time" ? num(joined(120, TIED.find((x) => x[0] === name)![1])) : "120"])} />
        {tie === "time" && (
          <>
            <P text="There is a limit. A score is a number with a decimal point, and it is exact only up to 9,007,199,254,740,992. With longer numbers, Redis rounds, and the time gets lost." />
            <Seg named label="Highest score in your game" value={String(most)} options={LIMITS.map((x, i) => [String(i), num(x)] as const)} onChange={(v) => setMost(Number(v))} />
            <p aria-live="polite" className={`verdict ${exact ? "ok" : "no"}`}>
              {num(top)} points become {num(joined(top, 0))}. {exact ? "That fits." : "That is too long to be exact."}
            </p>
            {kind === "sum" && <P text="You add up all rounds. Then the new score depends on the old points, so `ZINCRBY` alone isn't enough. Your server or a script has to read the points, add the new ones and write both parts again, in one step. [The lesson about scripts](/learn/tx-scripts) shows how." />}
          </>
        )}
      </Stage>

      <Stage n={5} title="Start a new week">
        <p>Every Monday, the board starts empty, so that new players have a chance.</p>
        <Choice label="How a new week begins" value={week} onChange={setWeek} options={[["one", "Empty the one board", "`DEL board` at midnight. After that, nobody can see who won. A round that ends just after midnight but began before counts for the new week."], ["each", "A key for each week", "The number of the week is in the key: `board:w2`. A new week begins by itself, because the first `ZADD` makes the key. `EXPIRE` deletes old weeks later."]]} />
        <Task text="Combine two weeks. In each week, one of the two players was better." />
        <div className="row">
          <Btn onClick={() => {
            const one = weeks.run("ZRANGE board:w1 0 -1 REV WITHSCORES", "ZRANGE board:w2 0 -1 REV WITHSCORES");
            if (one.length) weeks.show("ZUNIONSTORE board:month 2 board:w1 board:w2", "(integer) 2");
            weeks.show("ZRANGE board:month 0 -1 REV WITHSCORES", '1) "Ben"\n2) "240"\n3) "Ada"\n4) "200"');
          }}>
            Add both weeks
          </Btn>
          <Btn onClick={weeks.reset}>Start again</Btn>
        </div>
        <Screen cli={weeks} />
        <P muted text="`ZUNIONSTORE` adds the scores of each player. With `AGGREGATE MAX` it keeps the best week instead. With many players this command takes long, and all others wait. So run it once at night and not for every visitor." />
      </Stage>

      <Stage n={6} title="When one server is not enough">
        <P text="A sorted set is one key, and one key lives on one server. More servers in a cluster don't help this board. If too many rounds end in each second, you can cut the board into parts. The player's number decides the part, for example `board:3`." />
        <div className="row">
          <Range label="Rounds that end each second" value={changes} min={5} max={500} step={5} unit=" thousand" onChange={setChanges} />
          <Range label="What one server can handle" value={limit} min={20} max={200} step={10} unit=" thousand" onChange={setLimit} />
          <Range label="Parts" value={parts} min={1} max={16} onChange={setParts} />
        </div>
        <P muted text="What a server can handle depends on your computer and your commands. Measure it with `redis-benchmark`." />
        <Table
          label="the work with these parts"
          head={["What", "Commands", "How"]}
          rows={[
            ["Save a round", "1", "In the part of this player."],
            ["The best ten", String(parts), parts === 1 ? "One list." : `Get the best ten of each part. Your server puts the ${parts * 10} players in order and keeps ten.`],
            ["Your own place", String(parts), parts === 1 ? "One `ZREVRANK`." : "Count in each part who has more points, with `ZCOUNT`, and add the numbers. The other parts change meanwhile, so the place can be off by a few."],
          ]}
        />
        <P live text={each <= limit ? `Each part gets ${num(each)} thousand changes a second. That fits.` : `Each part gets ${num(each)} thousand changes a second. That is too much for one server. Use more parts.`} />
        <P text="Often this isn't needed. For place 48,213 nobody sees a mistake of ten places, so your server can also ask only once in some seconds and remember the answer." />
      </Stage>

      <Stage n={7} title="What if the server breaks?">
        <Choice label="A plan for a failure" value={fail} onChange={setFail} options={[["db", "Build the board again from the database", "Each round is saved in the database first, and then in Redis. After a failure, a program reads all points and adds them, many in each `ZADD`. Until it is ready, you show an older list."], ["copy", "A copy of the server takes over", "A second server has the same data. It gets every change a moment later, so the last changes can be missing. [The lesson about failover](/learn/replication-failover) explains why."], ["none", "No plan", "The board is empty after a failure."]]} />
        <P text="Many games do both. The copy takes over within seconds, and once a day a program compares the board with the database." />
      </Stage>

      <Stage n={8} title="Calculate the memory">
        <P text={`The number of players from step 2 is ${num(n)}. A player here is a name like \`player:100482\`.`} />
        <Stats items={[["For one player", `${Math.round(per)} B`], ["For this board", big(per * n)], ["For ten weeks", big(per * n * 10)]]} />
        <P text="Keep only the number of the player in the board. The name and the picture are in a hash of their own, for example `player:100482`. So a new name changes only one key." />
        <Code lang="redis" text={"ZRANGE board:w2 0 9 REV WITHSCORES\nHGET player:100482 name"} />
        <P muted text={MEMORY} />
      </Stage>

      <Stage n={9} title="Check your design">
        <Check verdicts={verdicts} done="Your design works. Now change what a score means in step 1, and look at which of your other choices have to change too." next={["Never believe a score that comes from the player's own phone or computer. Let your game server work it out.", "Watch for scores that are not possible, for example ten times the best one so far.", "Show the neighbours too: with place 48,212, ask for `ZRANGE board 48210 48214 REV`."]} />
      </Stage>
    </Project>
  );
}
