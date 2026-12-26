"use client";
import { useMemo, useState } from "react";
import { Btn, Range, Stats } from "@/components/ui";
import { Amounts, Before, big, Check, Choice, cost, Guess, List, MEMORY, num, P, Project, Screen, Stage, Table, Task, useCli, type Verdict } from "./kit";

type Join = "live" | "inbox" | "both" | "last";
/** Messages 1 and 2 come while Mia is away, 3 comes just while her page loads, and 4 when it is open. */
export function shown(join: Join): number[] {
  // Each way is a list of what the page does, in order. Message 3 is saved and sent between the first and the second thing.
  const saved = [1, 2];
  const out: number[] = [];
  if (join === "live") return [3, 4];
  if (join === "inbox") return [...saved, 4];
  if (join === "both") {
    out.push(3); // It listens already, so 3 arrives live.
    for (const x of [...saved, 3]) if (!out.includes(x)) out.push(x);
    out.push(4);
    return out.sort();
  }
  // From the last ID that it has seen, the stream gives everything newer, saved or new.
  return [...saved, 3, 4];
}
type Order = "send" | "send-save" | "save-send";
type Route = "all" | "user" | "shard";
type Fan = "write" | "read" | "mix";
const TEXTS = ["Leo answered your comment", "Ada likes your picture", "Ben invited you"];

export function NotificationsScreen() {
  const [must, setMust] = useState<"must" | "nice" | "">("");
  const [online, setOnline] = useState(true);
  const [sent, setSent] = useState(0);
  const [got, setGot] = useState(0);
  const cli = useCli();
  const [order, setOrder] = useState<Order | "">("");
  const [join, setJoin] = useState<Join | "">("");
  const [read, setRead] = useState<"count" | "mark" | "">("");
  const [box, setBox] = useState<{ ids: string[]; last: string }>({ ids: [], last: "0" });
  const bell = useCli();
  const [rate, setRate] = useState(20);
  const [servers, setServers] = useState(20);
  const [route, setRoute] = useState<Route | "">("");
  const [fans, setFans] = useState(500);
  const [posts, setPosts] = useState(5);
  const [fan, setFan] = useState<Fan | "">("");
  const [keep, setKeep] = useState(100);
  const [users, setUsers] = useState(2);

  const one = useMemo(() => cost(...Array.from({ length: 100 }, (_, i) => `XADD inbox:100482 ${1_798_761_600_000 + i * 60_000}-0 kind answer from ${2000 + i} post 81723${i}`)) / 100, []);
  const passes = route === "all" ? rate * 1000 * servers : rate * 1000;
  const push = () => {
    const text = TEXTS[sent % TEXTS.length];
    cli.show(`PUBLISH user:mia "${text}"`, `(integer) ${online ? 1 : 0}`);
    cli.say(online ? "Mia sees it at once." : "Nobody is listening, so Redis forgets the message.");
    setSent(sent + 1);
    if (online) setGot(got + 1);
  };
  const strict = must === "must";
  const verdicts: Verdict[] = [
    ["A message is not lost when Mia is away", order === "save-send" || (order !== "" && !strict), order === "" ? "You haven't chosen what the server does first. Go to step 3." : order === "save-send" ? "The message is in her inbox before anybody tries to show it." : strict ? "In step 1 you said that messages must arrive. Go back to step 3." : "You said that a lost message is fine."],
    ["Coming back shows everything, once", join === "both" || join === "last", join === "" ? "You haven't chosen what the page does when it opens. Go to step 4." : join === "live" ? "The page never shows messages 1 and 2. Go back to step 4." : join === "inbox" ? "Message 3 falls between the two steps. Go back to step 4." : "All four messages are shown, each one once."],
    ["The number on the bell is right on all devices", read === "mark", read === "" ? "You haven't chosen how to count. Go to step 5." : read === "mark" ? "The page counts the messages after the last one that she has seen." : "Two devices and lost commands make the counter wrong, and nothing repairs it. Go back to step 5."],
    ["Web servers don't get messages for others", route === "user" || route === "shard", route === "" ? "You haven't chosen the channels. Go to step 6." : route === "all" ? `Every web server gets every message: ${num(passes)} deliveries a second. Go back to step 6.` : "A message goes only to the server where Mia is connected."],
    ["One famous person doesn't stop everything", fan === "mix" || (fan === "write" && fans <= 10), fan === "" ? "You haven't chosen. Go to step 7." : fan === "mix" ? "Normal messages are written into each inbox, and posts of famous people are looked up." : fan === "write" ? (fans <= 10 ? "With at most ten thousand followers, writing each inbox is fine." : `One post makes ${num(fans * 1000)} writes. Go back to step 7.`) : "Every visit has to ask about all people that the user follows. Go back to step 7."],
  ];
  return (
    <Project id="notifications" steps={9}>
      <Before title="Two ways to get a message">
        <P text="Mia uses a website. Its page keeps a connection open to one of the web servers, so that this server can send something at any time. If the page is open, a notification should appear at once. If it is closed, the notification has to wait until she comes back." />
        <P text="Redis stands between the web servers. Leo's answer arrives at server 3, but Mia is connected to server 8. Redis passes the message on." />
      </Before>

      <Stage n={1} title="Say whether a message may get lost">
        <Choice label="May a message get lost" value={must} onChange={setMust} options={[["must", "No, it must arrive", "For example, an answer to a question or a warning from the bank. Mia has to see it, even if it is tomorrow."], ["nice", "Yes, now and then", "For example, \"Leo is typing\". After a few seconds, nobody needs it any more. Then the simple way in step 2 is enough."]]} />
      </Stage>

      <Stage n={2} title="First version: send it to whoever listens">
        <P text="Redis has channels, like a radio. A web server that has Mia's page listens to the channel `user:mia` with `SUBSCRIBE`. Another server sends with `PUBLISH`. This is called Pub/Sub. The answer of `PUBLISH` says how many were listening." />
        <Task text="Send a message while Mia is there. Then close her page and send two more. Open it again: does she see them?" />
        <div className="row">
          <Btn kind="primary" onClick={push}>
            Send Mia a message
          </Btn>
          <Btn onClick={() => (cli.say(online ? "Mia closes the page." : "Mia opens the page again. The channel starts now and has no old messages."), setOnline(!online))}>{online ? "Close Mia's page" : "Open Mia's page"}</Btn>
          <Btn onClick={() => (cli.reset(), setSent(0), setGot(0), setOnline(true))}>Start again</Btn>
        </div>
        <Screen cli={cli} />
        <div aria-live="polite">
          <Stats items={[["Sent", sent], ["Mia saw", got], ["Lost", sent - got, sent > got ? "bad" : undefined]]} />
        </div>
      </Stage>

      <Stage n={3} title="Give everybody an inbox">
        <P text="So the server also saves each message. A **stream** fits well: Redis gives each message an ID made of the time and a number, and keeps them in this order." />
        <List items={["`XADD inbox:mia MAXLEN ~ 100 * from leo kind answer` saves the message, and keeps about the newest 100.", "`PUBLISH user:mia new` tells the web server that something is there."]} />
        <Guess q="The server crashes between the two commands. Which order is better?" options={[["First PUBLISH, then XADD", false], ["First XADD, then PUBLISH", true]]} why="If the message is saved first, Mia sees it at the latest when she opens the page again. The other way round, she sees it for a moment, and then it is nowhere." />
        <Choice<Order> label="What the server does" value={order} onChange={setOrder} options={[["send", "Only send", "Whoever is away gets nothing."], ["send-save", "Send, then save", "After a crash in between, the message is gone from the inbox."], ["save-send", "Save, then send", "After a crash in between, the message only comes later."]]} />
      </Stage>

      <Stage n={4} title="Come back without a gap">
        <P text="Mia opens the page. Messages 1 and 2 came while she was away. Message 3 comes in just this moment, while the page is loading. Message 4 comes a minute later." />
        <Task text="Choose each way once, and look at which messages the page shows. One of them goes missing easily." />
        <Choice<Join>
          label="What the page does when it opens"
          value={join}
          onChange={setJoin}
          options={[
            ["live", "Listen to the channel", "The page never looks into the inbox."],
            ["inbox", "Read the inbox, then listen", "Message 3 came after the reading and before the listening. This happens rarely, so it is hard to find in tests."],
            ["both", "Listen, then read the inbox", "Message 3 can now come twice: live and from the inbox. Both have the same ID, so the page shows it only once."],
            ["last", "Ask for everything after the last ID", "The page remembers the ID of the last message that it has. The server asks with `XREAD BLOCK 30000 STREAMS inbox:mia 1798761600000-0`. Redis gives all newer messages at once, or waits up to 30 seconds for the next one. You don't need a channel. But a connection that waits can do nothing else, so a web server with many users needs many connections."],
          ]}
        />
        {join && <Table label="which messages the page shows" head={["Message", "Came", "Shown"]} rows={[1, 2, 3, 4].map((m) => [String(m), m < 3 ? "while she was away" : m === 3 ? "while the page was loading" : "a minute later", shown(join).includes(m) ? "yes" : "**no**"])} />}
      </Stage>

      <Stage n={5} title="Count what is new">
        <P text="The bell shows how many messages are new. You could count up with `INCR` for each message, and set the counter to 0 when Mia opens the list. Or you remember which message she saw last, and count the ones after it." />
        <Task text="Send some messages, open the list, and send another one. The number comes from the inbox itself." />
        <div className="row">
          <Btn
            onClick={() => {
              const [r] = bell.run(`XADD inbox:mia * text "${TEXTS[box.ids.length % TEXTS.length]}"`);
              if (r.t === "bulk") setBox({ ...box, ids: [...box.ids, r.v] });
            }}
          >
            Send Mia a message
          </Btn>
          <Btn disabled={!box.ids.length} onClick={() => (bell.run(`SET seen:mia ${box.ids.at(-1)}`), setBox({ ...box, last: box.ids.at(-1)! }))}>
            Mia opens the list
          </Btn>
          <Btn
            kind="primary"
            onClick={() => {
              const [r] = bell.run(`XRANGE inbox:mia ${box.last === "0" ? "-" : `(${box.last}`} + COUNT 100`);
              bell.say(`The bell shows ${r.t === "array" ? r.v.length : 0}.`);
            }}
          >
            What is new?
          </Btn>
        </div>
        <Screen cli={bell} />
        <P muted text="The bracket in front of the ID means: only messages after this one." />
        <Choice label="How the bell counts" value={read} onChange={setRead} options={[["count", "A counter for each user", "Quick to read. But if the server crashes between saving and counting, the number is wrong. And it stays wrong."], ["mark", "The ID of the last seen message", "The number is worked out from the inbox, so it is always right. All devices use the same mark. For the bell it is enough to count to 100 and then show \"99+\"."]]} />
      </Stage>

      <Stage n={6} title="Find the right web server">
        <P text="There are many web servers, and Mia is connected to one of them. How does a message get there?" />
        <div className="row">
          <Range label="Notifications each second" value={rate} min={1} max={200} unit=" thousand" onChange={setRate} />
          <Range label="Web servers" value={servers} min={2} max={200} onChange={setServers} />
        </div>
        <Amounts label="Deliveries each second" items={[{ name: "One channel for all", n: rate * servers * 1000, text: num(rate * servers * 1000), bad: true }, { name: "One channel each", n: rate * 1000, text: num(rate * 1000) }]} />
        <Choice<Route>
          label="Which channels"
          value={route}
          onChange={setRoute}
          options={[
            ["all", "One channel for everybody", "Each web server gets each message, and throws most of them away."],
            ["user", "A channel for each user", "A web server listens only to the channels of the users that it has. When Mia leaves, it stops listening to hers. In a Redis Cluster, every Redis server still passes each message on to all others."],
            ["shard", "The same, with shard channels", "`SPUBLISH` and `SSUBSCRIBE` exist since Redis 7.0. In a cluster, each channel then belongs to one part of the cluster, and the message stays there. Choose this if you have a cluster and many messages."],
          ]}
        />
      </Stage>

      <Stage n={7} title="Somebody has a million followers">
        <P text="A singer writes a post. All followers should get a notification. If the server writes into every inbox, one post makes very many commands." />
        <div className="row">
          <Range label="Followers" value={fans} min={1} max={5000} unit=" thousand" onChange={setFans} />
          <Range label="Posts each day" value={posts} min={1} max={50} onChange={setPosts} />
        </div>
        <Stats items={[["Writes for one post", num(fans * 1000), fans > 10 ? "bad" : undefined], ["Writes each day", num(fans * 1000 * posts)], ["Time for one post, at 50,000 writes a second", fans * 1000 < 50_000 ? "about 1 s" : `${num((fans * 1000) / 50_000)} s`]]} />
        <Choice<Fan>
          label="Where the post is saved"
          value={fan}
          onChange={setFan}
          options={[
            ["write", "In the inbox of each follower", "Reading is easy, because everything is in one place. Most of this work is for people who don't come today."],
            ["read", "Once, with the singer", "The post is saved once. When Mia opens the list, the server asks for the newest posts of all people that she follows. If she follows 300 people, that is a lot of work each time."],
            ["mix", "Both", "Messages from normal people go into each inbox. For the few famous people, the post is saved once, and Mia's page looks there too."],
          ]}
        />
        <P text="Give this work to [a job queue](/system-design/job-queue), so that the singer doesn't have to wait until all inboxes are written." />
      </Stage>

      <Stage n={8} title="Calculate the memory, and stop slow readers">
        <div className="row">
          <Range label="Messages in each inbox" value={keep} min={10} max={1000} step={10} onChange={setKeep} />
          <Range label="Users" value={users} min={1} max={100} unit=" million" onChange={setUsers} />
        </div>
        <Stats items={[["For one message", `${Math.round(one)} B`], ["For one inbox", big(one * keep)], ["For all users", big(one * keep * users * 1e6)]]} />
        <P text="Many users never come back. Give each inbox a time to live, for example 90 days, and set it again with each visit. Save only short facts in Redis, such as who and what. The text for the page can be made later." />
        <P text="And one danger: a web server that reads its channel too slowly. Redis keeps the messages for it in memory. With the normal settings, Redis closes this connection when 32 MB are waiting, or more than 8 MB for 60 seconds. The messages in between are lost. That is one more reason for the inbox. [The lesson about buffers](/learn/net-buffers) explains the setting." />
        <P muted text={MEMORY} />
      </Stage>

      <Stage n={9} title="Check your design">
        <Check verdicts={verdicts} done="Your design works. Try to explain to somebody why message 3 was the difficult one." next={["Let people choose what they want to hear about, and at which hours.", "Put similar messages together: \"Leo and 11 others like your picture\".", "Give each message an ID that says what happened, for example like:8172:leo. Then a message that is sent twice is shown once."]} />
      </Stage>
    </Project>
  );
}
