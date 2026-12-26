"use client";
import { useState } from "react";
import { Btn, Range, Seg, Stats } from "@/components/ui";
import { keySlot, SLOTS } from "@/sims/cluster";
import { Amounts, Before, big, Check, Choice, Guess, num, P, Project, Stage, Task, type Verdict, plural } from "./kit";

type Way = "none" | "local" | "copies" | "replicas";
export const HOT = "concert:7";
/** In a cluster with equal parts, the server that has this key. */
export const serverOf = (key: string, servers: number) => Math.min(servers - 1, Math.floor(keySlot(key) / (SLOTS / servers)));
/** Requests each second for every server, in thousands. */
export function loads(p: { total: number; hot: number; servers: number; way: Way; copies: number; replicas: number; web: number }): { busiest: number[]; local: number } {
  const hot = (p.total * p.hot) / 100;
  const even = (p.total - hot) / p.servers;
  const out = Array.from({ length: p.servers }, () => even);
  if (p.way === "local") out[serverOf(HOT, p.servers)] += p.web / 1000;
  else if (p.way === "copies") for (let i = 1; i <= p.copies; i++) out[serverOf(`${HOT}:copy${i}`, p.servers)] += hot / p.copies;
  else out[serverOf(HOT, p.servers)] += hot;
  // With replicas, every server shares its reading with its copies.
  return { busiest: p.way === "replicas" ? out.map((x) => x / (1 + p.replicas)) : out, local: p.way === "local" ? hot - p.web / 1000 : 0 };
}
/** How many of 6,000 keys end in each half minute, when all were saved at the same moment with 600 seconds, give or take. */
export function ends(jitter: number): number[] {
  const out = new Array<number>(28).fill(0);
  let seed = 11;
  for (let i = 0; i < 6000; i++) {
    seed = (seed * 48271) % 2147483647;
    const at = 600 + (seed / 2147483647 - 0.5) * 2 * (jitter / 100) * 600;
    out[Math.min(out.length - 1, Math.floor(at / 30))]++;
  }
  return out;
}
type Down = "copy" | "limit" | "none";
type Full = "wait" | "old" | "error";

export function BusyCacheScreen() {
  const [total, setTotal] = useState(600);
  const [can, setCan] = useState(100);
  const [size, setSize] = useState(2);
  const [servers, setServers] = useState(4);
  const [hot, setHot] = useState(50);
  const [way, setWay] = useState<Way>("none");
  const [copies, setCopies] = useState(8);
  const [replicas, setReplicas] = useState(2);
  const [day, setDay] = useState(0);
  const [db, setDb] = useState(20);
  const [down, setDown] = useState<Down | "">("");
  const [jitter, setJitter] = useState(0);
  const [split, setSplit] = useState<"whole" | "parts" | "zip" | "">("");
  const [full, setFull] = useState<Full | "">("");
  const [data, setData] = useState(200);
  const [room, setRoom] = useState(64);

  const WEB = 50;
  const { busiest, local } = loads({ total, hot, servers, way, copies, replicas, web: WEB });
  // Step 2 is the first version, so it shows the work without the choice of step 3.
  const plain = loads({ total, hot, servers, way: "none", copies, replicas, web: WEB }).busiest;
  const top = Math.max(...busiest);
  const fits = top <= can;
  const missing = total / servers;
  const reaches = down === "copy" ? 0 : down === "limit" ? Math.min(db, missing) : missing;
  const wave = ends(jitter);
  const peak = Math.max(...wave) / 30;
  const gbit = (total * 1000 * size * 1000 * 8) / 1e9;
  const sent = split === "parts" ? gbit / 5 : split === "zip" ? gbit / 4 : gbit;
  const byData = Math.ceil(data / room);
  const machines = servers * (1 + (way === "replicas" ? replicas : down === "copy" ? 1 : 0));
  const verdicts: Verdict[] = [
    ["No server has more work than it can do", fits, fits ? `The busiest server gets ${num(top)} thousand requests a second, and can do ${num(can)}.` : `The busiest server gets ${num(top)} thousand requests a second, but can do only ${num(can)}. Go back to steps 2 and 3.`],
    ["The popular key is shared", way !== "none", way === "none" ? "One server alone answers everybody who wants the concert. Go to step 3." : { local: "Each web server keeps the value for one second.", copies: `The value is stored under ${copies} names.`, replicas: `Each server has ${replicas} ${replicas === 1 ? "copy" : "copies"} that also answer.` }[way]],
    ["The database survives when a server breaks", down !== "" && reaches <= db, down === "" ? "You haven't chosen a plan. Go to step 4." : down === "copy" ? "A copy takes over, and it has almost all keys." : down === "limit" ? "Only as many questions get through as the database can answer." : `${num(missing)} thousand questions a second go to a database that can answer ${num(db)}. Go back to step 4.`],
    ["Keys don't end all at once", jitter >= 10, jitter >= 10 ? `The busiest moment has ${num(peak)} new questions a second for the database.` : "Many keys end in the same moment. Add some chance to their time to live in step 5."],
    ["The network is wide enough", sent / servers <= 8, sent / servers <= 8 ? `Each server sends about ${(sent / servers).toFixed(1)} Gbit a second.` : `Each server would have to send ${(sent / servers).toFixed(1)} Gbit a second. Many computers have 10, and it shouldn't be full. Go to step 6.`],
    ["All data have a place", servers >= byData, servers >= byData ? `${plural(servers, "server")} with ${room} GB ${servers === 1 ? "is" : "each are"} enough for ${num(data)} GB.` : `You need at least ${plural(byData, "server")} for ${num(data)} GB. Go to step 8.`],
    ["Too many visitors don't break everything", full === "old" || full === "error", full === "" ? "You haven't chosen what happens then. Go to step 7." : full === "wait" ? "All visitors wait, and new ones make it worse. Go back to step 7." : "Most people still get an answer quickly."],
  ];
  return (
    <Project id="busy-cache" steps={9}>
      <Before title="Why more servers are not the whole answer">
        <P text="When one Redis server isn't enough, you use several. This is called a **cluster**. Each key belongs to one of 16,384 slots, and each server has a part of the slots. So every server has other keys, and the work is shared." />
        <P text="But one key is only on one server. If half of your visitors want the same key, half of the work stays on this server, however many others you add." />
      </Before>

      <Stage n={1} title="Write down your numbers">
        <P text="A ticket shop sells concerts. On most days it has few visitors. Today the tickets for a famous band are sold." />
        <Range label="Requests each second, for all servers" value={total} min={50} max={3000} step={50} unit=" thousand" onChange={setTotal} />
        <Range label="What one server can do" value={can} min={20} max={300} step={10} unit=" thousand a second" onChange={setCan} />
        <P text={`Without anything special, that is at least ${Math.ceil(total / can)} ${Math.ceil(total / can) === 1 ? "server" : "servers"}: ${num(total)} divided by ${num(can)}.`} />
        <P muted text="What one server can do depends on the computer, the commands and the size of the values. Measure it with `redis-benchmark`, and use commands like your own." />
      </Stage>

      <Stage n={2} title="First version: add servers">
        <Task text={`Add servers and watch the bars. The server that has the concert gets ${hot}% of all requests for this one key.`} />
        <div className="row">
          <Range label="Redis servers" value={servers} min={1} max={16} onChange={setServers} />
          <Range label="Requests for the famous concert" value={hot} min={0} max={90} step={5} unit=" %" onChange={setHot} />
        </div>
        <Bars busiest={plain} can={can} />
        <P live text={Math.max(...plain) > can ? "The server with the concert is red. It stays red, however many servers you add, if this one key alone is too much for it." : "No bar is red now."} />
        <Guess q="You have twice as many servers now. What happens to the requests for the concert?" options={[["They are shared by all servers", false], ["They all stay on one server", true]]} why="The key `concert:7` has one slot, and this slot is on one server. New servers take over other keys, but this one is still alone with the concert." />
        <P text="A key like this is called a **hot key**. You find it with `redis-cli --hotkeys` if your eviction policy is an LFU one. Since Redis 8.6 there is also the command `HOTKEYS`. [The lesson about hot keys](/learn/perf-hotkeys) shows both." />
      </Stage>

      <Stage n={3} title="Share the famous key">
        <P text="There are three common ways. The bars show the work of each server with your choice." />
        <Choice<Way>
          label="What you do with the famous key"
          value={way}
          onChange={setWay}
          options={[
            ["none", "Nothing", "One server has to answer all requests for the concert."],
            ["local", "Each web server remembers it", `Your ${WEB} web servers keep the value in their own memory for one second. So each of them asks Redis only once a second for this key. In return, the value can be one second old, and two visitors can see different values.`],
            ["copies", "Save it under several names", "You save the same value as `concert:7:copy1`, `concert:7:copy2` and so on. Different names have different slots, so they are on different servers, if you are lucky. Each request picks one name by chance. When the value changes, you have to write all copies."],
            ["replicas", "Read from copies of the servers", "Each server gets some replicas, which have the same data. Reading is shared between them. They get changes a moment later, and you pay for more computers."],
          ]}
        />
        {way === "copies" && <Range label="Names for the value" value={copies} min={2} max={32} onChange={setCopies} />}
        {way === "replicas" && <Range label="Replicas for each server" value={replicas} min={1} max={5} onChange={setReplicas} />}
        <Bars busiest={busiest} can={can} />
        <Stats items={[["Busiest server", `${num(top)} thousand`, fits ? "good" : "bad"], ["Answered without Redis", way === "local" ? `${num(local)} thousand` : "0"]]} />
        <P text={"For a page with a picture and a description, one second old is fine. For the number of free seats, show \"few left\" from the cache, and check the exact number in the database when somebody buys."} />
      </Stage>

      <Stage n={4} title="What if a server breaks?">
        <P text={`${servers === 1 ? "Your only server stops, and with it all keys" : `One of ${servers} servers stops, and with it 1/${servers} of all keys`}. Every request for these keys now finds nothing and asks the database.`} />
        <Range label="What the database can answer" value={db} min={5} max={200} step={5} unit=" thousand a second" onChange={setDb} />
        <Amounts label="Questions to the database in the first second" items={[{ name: "The database can answer", n: db, text: `${num(db)} thousand` }, { name: "Questions with your choice", n: reaches, text: `${num(reaches)} thousand`, bad: reaches > db }]} />
        <Choice<Down>
          label="A plan for a broken server"
          value={down}
          onChange={setDown}
          options={[
            ["none", "Let the database answer", "In normal times that works. Today the database gets far more questions than it can answer, so it fails too."],
            ["copy", "A replica takes over", "Each server has at least one replica. When the server breaks, the others choose the replica as the new one. In a cluster this takes some seconds."],
            ["limit", "Let only some questions through", "Your web servers count how many questions are open at the database. When there are too many, a visitor gets an older page or a short message. You need this limit even if you have replicas."],
          ]}
        />
      </Stage>

      <Stage n={5} title="Don't let all keys end together">
        <P text="At ten o'clock a program saves 6,000 pages into Redis, each with a time to live of 600 seconds. What happens at ten past ten?" />
        <Task text="Move the slider and watch how the wave gets flat." />
        <Range label="Add or take away by chance" value={jitter} min={0} max={30} step={5} unit=" %" onChange={setJitter} />
        <div className="p-bars" role="img" aria-label={`Keys that end in each half minute. The highest number is ${num(Math.max(...wave))}.`}>
          {wave.map((n, i) => (
            <i key={i} style={{ height: `${Math.max(1, (n / 6000) * 100)}%` }} className={n / 30 > 60 ? "bad" : ""} />
          ))}
        </div>
        <P muted text="Each bar is half a minute, from ten o'clock to 14 minutes past ten. Its height is the number of keys that end in this time." />
        <Stats items={[["Pages to make again each second, at the busiest time", num(peak), peak > 60 ? "bad" : "good"]]} />
        <P text={jitter === 0 ? "All pages end in the same half minute. In fact they end in the same few seconds, so it is even worse than the number says." : `A page now lives between ${num(600 * (1 - jitter / 100))} and ${num(600 * (1 + jitter / 100))} seconds. Each one gets its own time, for example \`SET page:17 "..." EX ${num(600 * (1 - jitter / 200))}\`.`} />
        <P text="For the famous page that isn't enough. When it ends, thousands of visitors find nothing in the same moment. Let one of them make the page new, while the others still get the old one. [The lesson about stampedes](/learn/cache-stampedes) shows how." />
      </Stage>

      <Stage n={6} title="Look at the size of the values">
        <P text="Redis can answer very quickly, but the answer also has to go through the network. Large values fill it long before Redis is busy." />
        <Range label="Size of one value" value={size} min={1} max={100} unit=" KB" onChange={setSize} />
        <Choice
          label="What you do with large values"
          value={split}
          onChange={setSplit}
          options={[
            ["whole", "Send them whole", "Simple, and fine for small values."],
            ["parts", "Split them", "The page needs only the name and the price from a large value. So you save the parts in a hash and read two fields with `HMGET`. The page calculates with a fifth of the size."],
            ["zip", "Make them smaller", "Your web server packs the text before it saves it. Text often gets four times smaller. In return, your web servers have more to do."],
          ]}
        />
        <Stats items={[["All servers send", `${sent.toFixed(1)} Gbit/s`], ["Each server sends", `${(sent / servers).toFixed(1)} Gbit/s`, sent / servers > 8 ? "bad" : "good"]]} />
        <P muted text={`Calculated as requests × size × 8 bits: ${num(total * 1000)} × ${size} KB × 8${split === "parts" ? ", divided by 5" : split === "zip" ? ", divided by 4" : ""}. The famous key makes one server send more than the others.`} />
      </Stage>

      <Stage n={7} title="What if even more people come?">
        <P text="All plans have a limit. Decide now what happens behind it." />
        <Choice<Full> label="When there is too much" value={full} onChange={setFull} options={[["wait", "Everybody waits", "Requests pile up. People press \"Reload\", and each press is one more request. So it gets worse."], ["old", "Show an older page", "The web server keeps the last good page and shows it when Redis is too slow. Nobody notices a page that is one minute old."], ["error", "Refuse some visitors early", "A waiting room lets in only as many people as the shop can handle. The others see their place in the line. That is honest, and those who are in can buy."]]} />
        <P text="Set a short limit for each question to Redis, for example 50 milliseconds. A web server that waits for seconds has no time for anybody else." />
      </Stage>

      <Stage n={8} title="Calculate the cost">
        <div className="row">
          <Range label="All data in the cache" value={data} min={10} max={2000} step={10} unit=" GB" onChange={setData} />
          <Range label="Memory for data on each server" value={room} min={8} max={256} step={8} unit=" GB" onChange={setRoom} />
        </div>
        <Stats items={[["Servers for the requests, at least", Math.ceil(total / can)], ["Servers for the data, at least", byData, servers < byData ? "bad" : undefined], ["You chose", servers], ["Computers with replicas", machines]]} />
        <P text="The larger of the two numbers counts. If the data need more servers than the requests, a shorter time to live or smaller values can save money. If it is the other way round, copies in your web servers help more." />
        <P text="Leave about a third of the memory free. Redis needs it while it saves a snapshot, and for the moments when a server is lost." />
        <Seg label="Look at it again with" value={String(day)} options={[["0", "This day"], ["1", "A normal day"]]} onChange={(v) => (setDay(Number(v)), setTotal(v === "1" ? 60 : 600))} />
        <P muted text={day ? `On a normal day there are 60 thousand requests a second. Then ${Math.ceil(60 / can)} ${Math.ceil(60 / can) === 1 ? "server is" : "servers are"} enough for the requests, but the data still need ${byData}.` : `This is the day of the famous concert. All data take ${big(data * 1e9)}.`} />
      </Stage>

      <Stage n={9} title="Check your design">
        <Check verdicts={verdicts} done="Your design works. Now let 90% of the requests go to the concert in step 2. Which of the three ways still holds?" next={["Try the big day before it comes: send test traffic with the same share for one key.", "Fill the cache before the doors open. An empty cache on the big day sends everybody to the database.", "Watch the busiest server and not the average. The average looks fine while one server is failing."]} />
        <Btn onClick={() => setHot(90)}>Send 90% to the concert</Btn>
      </Stage>
    </Project>
  );
}
function Bars({ busiest, can }: { busiest: number[]; can: number }) {
  const at = serverOf(HOT, busiest.length);
  return <Amounts label="Requests each second for each server, in thousands" items={busiest.map((n, i) => ({ name: `Server ${i + 1}${i === at ? " (concert)" : ""}`, n, text: `${num(n)} thousand`, bad: n > can }))} />;
}
