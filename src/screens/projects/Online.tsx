"use client";
import { useMemo, useState } from "react";
import { Btn, Range, Stats } from "@/components/ui";
import { Before, big, Check, Choice, cost, Guess, List, MEMORY, num, P, Project, Screen, Stage, Table, Task, Timeline, useCli, word, type Verdict } from "./kit";

/** The app closes after this many seconds. Every fourth signal gets lost, and once two in a row. */
const LEAVES = 600;
const LOST = (k: number) => k % 4 === 3 || k === 6;
/** When the dot is green: from each signal that arrives, for `gone` seconds. */
export function dots(every: number, gone: number): { signals: { at: number; ok: boolean }[]; green: [number, number][]; gaps: number; late: number } {
  const signals = Array.from({ length: Math.ceil(LEAVES / every) }, (_, k) => ({ at: k * every, ok: !LOST(k) }));
  const green: [number, number][] = [];
  for (const { at, ok } of signals) {
    if (!ok) continue;
    const last = green.at(-1);
    if (last && at <= last[1]) last[1] = at + gone;
    else green.push([at, at + gone]);
  }
  return { signals, green, gaps: green.length - 1, late: Math.max(0, green.at(-1)![1] - LEAVES) };
}
type Way = "keys" | "zset" | "bits";
type Device = "user" | "device" | "silent";
type Tell = "ask" | "push" | "open";
const SEC = 1_798_761_600 + 3 * 86_400 + 9 * 3600;

export function OnlineScreen() {
  const [wrong, setWrong] = useState(90);
  const one = useCli();
  const [way, setWay] = useState<Way | "">("");
  const [users, setUsers] = useState(200);
  const board = useCli([`ZADD online ${SEC} leo ${SEC - 20} ada ${SEC - 200} ben`]);
  const [every, setEvery] = useState(30);
  const [gone, setGone] = useState(40);
  const [device, setDevice] = useState<Device | "">("");
  const two = useCli([`ZADD online ${SEC} mia`]);
  const [friends, setFriends] = useState(50);
  const [changes, setChanges] = useState(6);
  const [tell, setTell] = useState<Tell | "">("");
  const [restart, setRestart] = useState<"empty" | "file" | "">("");

  const now = SEC + Math.floor(board.now / 1000);
  const d = dots(every, gone);
  const n = users * 1000;
  const perKey = cost("SET online:100482 1 EX 60");
  const perMember = useMemo(() => cost(`ZADD online ${Array.from({ length: 1000 }, (_, i) => `${SEC - (i % 60)} ${100000 + i}`).join(" ")}`) / 1000, []);
  const push = (n * changes * friends) / 3600;
  const ask = n / 30;
  const verdicts: Verdict[] = [
    ["The dot disappears soon enough", gone <= wrong, gone <= wrong ? `After ${gone} seconds without a signal, the dot is gone. You allowed ${wrong}.` : `The dot stays for up to ${gone} seconds, but you allowed only ${wrong}. Change step 1 or step 4.`],
    ["The dot doesn't blink", d.gaps === 0, d.gaps === 0 ? "One or two lost signals don't matter." : `The dot went out ${d.gaps} ${d.gaps === 1 ? "time" : "times"} while the user was there. Wait longer, or send signals more often, in step 4.`],
    ["You can count and list everybody quickly", way === "zset", way === "" ? "You haven't chosen how to store it. Go to step 3." : way === "zset" ? "Everybody is in one sorted set, in the order of the last signal." : way === "keys" ? "To count people, Redis would have to search all keys. That is fine only if you never need this number." : "A bitmap counts quickly, but it gives you no list. It also needs numbers as user IDs."],
    ["Two devices don't confuse the dot", device === "device" || device === "silent", device === "" ? "You haven't chosen. Go to step 5." : device === "user" ? "When Mia closes the laptop, her dot goes out, although her phone is still online. Go back to step 5." : device === "device" ? "Mia is online as long as one of her devices is there." : "Nobody says goodbye, so one device can't switch off the other. The dot just stays a little longer."],
    ["Friends learn about it without too much work", tell === "open" || (tell === "push" && push <= 50_000) || (tell === "ask" && ask <= 50_000), tell === "" ? "You haven't chosen how friends learn about it. Go to step 6." : tell === "push" && push > 50_000 ? `That makes ${num(push)} messages a second. Go back to step 6.` : tell === "ask" && ask > 50_000 ? `That makes ${num(ask)} questions a second. Go back to step 6.` : "The numbers in step 6 look fine."],
    ["You know what happens after a restart", restart !== "", restart === "" ? "Go to step 7." : restart === "empty" ? `Everybody is offline for up to ${every} seconds, and then the dots come back by themselves.` : "The old times come back from the file. Dots of people who left disappear by themselves."],
  ];
  return (
    <Project id="who-is-online" steps={8}>
      <Before title="Silence is the only sure sign">
        <P text={"When you close an app properly, it can say goodbye. But a phone in a tunnel, an empty battery or a crash can't. The server hears nothing in all three cases. So the app says \"I am here\" every few seconds. This is called a **heartbeat**. If no signal comes for some time, the server decides that you are gone."} />
        <P text={"So the green dot never means \"is here\". It means \"was here a short time ago\"."} />
      </Before>

      <Stage n={1} title="Say how wrong the dot may be">
        <p>Somebody loses the connection. For how long may the dot stay green?</p>
        <Range label="The dot may be wrong for" value={wrong} min={10} max={600} step={10} unit=" s" onChange={setWrong} />
        <p style={{ marginTop: 14 }}>In a chat, a minute or two is normal. In a game for two players, you want to know after some seconds.</p>
      </Stage>

      <Stage n={2} title="First version: a key that ends">
        <P text="Each signal saves a key with a time to live. `SET online:mia 1 EX 60` means: this key exists for 60 seconds. The next signal sets the time to 60 again. If no signal comes, Redis deletes the key by itself." />
        <Task text="Send a signal, wait, and ask whether Mia is online. Find out after which button she is gone." />
        <div className="row">
          <Btn kind="primary" onClick={() => one.run("SET online:mia 1 EX 60")}>
            Mia&apos;s phone sends a signal
          </Btn>
          <Btn onClick={() => one.skip(30_000, "30 seconds later.")}>Wait 30 seconds</Btn>
          <Btn onClick={() => one.run("EXISTS online:mia", "TTL online:mia")}>Is Mia online?</Btn>
          <Btn onClick={() => one.run("DEL online:mia")}>Mia closes the app</Btn>
        </div>
        <Screen cli={one} />
        <P muted text="`EXISTS` answers 1 for yes and 0 for no. `TTL` answers how many seconds are left, or -2 if there is no key." />
        <Guess q="Now you want to show how many people are online. What does Redis have to do with these keys?" options={[["Read one number", false], ["Go through all keys", true]]} why="There is one key for each person and no list of them. Redis would have to search all keys with `SCAN`, also those that have nothing to do with this." />
      </Stage>

      <Stage n={3} title="Choose how to store it">
        <List items={["**A key for each user**, as in step 2.", "**One sorted set** for all users. The score is the time of the last signal, in seconds since 1970. Whoever has a score from the last minute is online.", "**One bitmap for each minute.** Each user number has one bit, which is 1 if a signal came in this minute."]} />
        <Task text="Here is the sorted set. Let Mia send a signal, count, and let some time pass. Then clean up and see who is deleted." />
        <div className="row">
          <Btn kind="primary" onClick={() => board.run(`ZADD online ${now} mia`)}>
            Mia sends a signal
          </Btn>
          <Btn onClick={() => board.run(`ZCOUNT online ${now - 60} +inf`)}>How many are online?</Btn>
          <Btn onClick={() => board.run(`ZRANGE online ${now - 60} +inf BYSCORE`)}>Who is online?</Btn>
          <Btn onClick={() => board.skip(30_000, "30 seconds later.")}>Wait 30 seconds</Btn>
          <Btn onClick={() => board.run(`ZREMRANGEBYSCORE online -inf ${now - 60}`)}>Clean up</Btn>
        </div>
        <Screen cli={board} empty="Leo, Ada and Ben sent a signal 0, 20 and 200 seconds ago. Press a button." />
        <P muted text={`It is ${num(now).replaceAll(",", "")} now, in seconds since 1970. The number in the commands is the time 60 seconds ago. The members of a sorted set don't end by themselves, so a program runs the clean-up once a minute.`} />
        <Range label="People online" value={users} min={10} max={5000} step={10} unit=" thousand" onChange={setUsers} />
        <Table
          label="three ways to store who is online"
          head={["Question", "A key each", "Sorted set", "Bitmaps"]}
          rows={[
            ["Is Mia online?", "`EXISTS`", "`ZSCORE`, and compare the time", "`GETBIT`"],
            ["Which of 50 friends?", "`EXISTS` for each, sent together", "`ZMSCORE` with 50 names", "`GETBIT` for each, sent together"],
            ["How many?", "search all keys", "`ZCOUNT`", "`BITCOUNT`"],
            ["Who?", "search all keys", "`ZRANGE` with `BYSCORE`", "no list"],
            ["Memory", big(perKey * n), big(perMember * n), "1 bit for each user number"],
          ]}
        />
        <Choice<Way> label="Your way to store it" value={way} onChange={setWay} options={[["keys", "A key each", "Good if you only ask about single people. Nothing has to be cleaned up."], ["zset", "One sorted set", "Good if you want to count and list people. It is one key, so all signals go to one server. With very many users, cut it into parts, as in [the leaderboard](/system-design/leaderboard)."], ["bits", "A bitmap each minute", "Very small if most users are online at the same time. The dot can be wrong by up to a minute more."]]} />
        <P muted text={MEMORY} />
      </Stage>

      <Stage n={4} title="Find the right times">
        <P text="Two times decide everything: how often the app sends a signal, and how long the server waits before the dot goes out. Signals get lost sometimes. Here every fourth one is lost, and once two in a row. The app closes after 600 seconds." />
        <Task text="Look at the picture. The dot goes out although the user is there. Move the sliders until it doesn't, and watch how long the dot stays green after the end." />
        <div className="row">
          <Range label="A signal every" value={every} min={10} max={120} step={10} unit=" s" onChange={setEvery} />
          <Range label="Gone after" value={gone} min={10} max={360} step={10} unit=" s" onChange={setGone} />
        </div>
        <Timeline
          label={`The dot goes out ${d.gaps} times while the user is there, and stays green for ${d.late} seconds after the user has left.`}
          end={LEAVES + 360}
          unit="s"
          lines={[LEAVES]}
          rows={[
            { name: "Really here", bars: [{ from: 0, to: LEAVES, tone: "calm" }] },
            { name: "Signals", marks: d.signals.map((x) => ({ at: x.at, tone: x.ok ? "good" : "bad" })) },
            { name: "Green dot", bars: d.green.map(([from, to]) => ({ from, to, tone: "good" as const })) },
          ]}
          legend={[["calm", "the app is open"], ["good", "signal arrived", "mark"], ["bad", "signal was lost", "mark"], ["good", "the dot is green"]]}
        />
        <Stats items={[["Dot went out by mistake", d.gaps, d.gaps ? "bad" : "good"], ["Still green after the end", `${d.late} s`, d.late > wrong ? "bad" : undefined], ["Signals each second", num(n / every)]]} />
        <P text="A common rule: wait a little longer than three signals. Then two lost signals in a row don't matter. More signals make the dot more exact, but each one costs work and some battery." />
      </Stage>

      <Stage n={5} title="One person, two devices">
        <P text="Mia has the chat open on her phone and on her laptop. Both send signals. Now she closes the laptop, and the app on it says goodbye." />
        <Task text="Close the laptop and ask whether Mia is online. The phone is still on." />
        <div className="row">
          <Btn onClick={() => two.run(`ZADD online ${SEC} mia`)}>The phone sends a signal</Btn>
          <Btn kind="primary" onClick={() => (two.say("The laptop says goodbye."), two.run("ZREM online mia"))}>
            Close the laptop
          </Btn>
          <Btn
            onClick={() => {
              const [r] = two.run("ZSCORE online mia");
              two.say(word(r) ? "Her dot is green." : "Her dot is grey, although her phone is on.");
            }}
          >
            Is Mia online?
          </Btn>
        </div>
        <Screen cli={two} />
        <Choice<Device>
          label="What a member of the set is"
          value={device}
          onChange={setDevice}
          options={[
            ["user", "The user, with a goodbye", "The last device that says goodbye wins, whatever the others do."],
            ["device", "Each device", "Members are `mia:phone` and `mia:laptop`. A goodbye deletes only one of them. Mia is online if one is left. To count people, you have to count each name once."],
            ["silent", "The user, without a goodbye", "No device says goodbye, and only silence counts. That is simple. The dot stays green a little longer after everybody has really gone."],
          ]}
        />
      </Stage>

      <Stage n={6} title="Tell the friends">
        <P text="Redis knows who is online. But the dots are on the screens of the friends. How do they get there?" />
        <div className="row">
          <Range label="Friends of each user who are online" value={friends} min={1} max={500} onChange={setFriends} />
          <Range label="Times that a user comes or goes" value={changes} min={1} max={60} unit=" an hour" onChange={setChanges} />
        </div>
        <Stats items={[["Questions each second, if every app asks every 30 s", num(ask), ask > 50_000 ? "bad" : undefined], ["Messages each second, if every change is sent", num(push), push > 50_000 ? "bad" : undefined]]} />
        <P muted text={`The number of people online is ${num(n)}, from step 3. This page marks more than 50,000 a second red. That is only an example.`} />
        <Choice<Tell>
          label="How friends learn about it"
          value={tell}
          onChange={setTell}
          options={[
            ["ask", "The app asks every 30 seconds", "One question with all friends in it: `ZMSCORE online leo ada ben`. The work grows only with the number of users."],
            ["push", "The server sends every change", "Friends see the dot at once. But one person with 500 friends makes 500 messages each time, and the message goes to people who aren't looking."],
            ["open", "Only for the chats on the screen", "The app asks about the ten or twenty people that you can see now. This is the least work, and it is what most big services do in some form."],
          ]}
        />
        <P text="Redis can also send a message when a key ends. That is called a keyspace notification. Don't use it for the dots: Redis sends it when it deletes the key, which can be later, and whoever isn't listening at that moment never gets it. [This lesson](/learn/expiration-messages) shows both." />
      </Stage>

      <Stage n={7} title="What if Redis restarts?">
        <P text="These data are special: every signal writes them again. So think before you save them." />
        <Choice label="After a restart" value={restart} onChange={setRestart} options={[["empty", "Start empty", "You save nothing to disk. All dots are grey for a moment, and come back with the next signals. For this project that is often the best choice, because it is the simplest."], ["file", "Read a file", "The dots are there at once. The file costs work all the time, for data that are old after a minute."]]} />
        <P text="Something else matters more. If your app logs people out when it can't reach Redis, a short failure disturbs everybody. Let the chat work on, and only hide the dots." />
      </Stage>

      <Stage n={8} title="Check your design">
        <Check verdicts={verdicts} done="Your design works. Now go back to step 1 and allow only 20 seconds. How often does each app have to send a signal then?" next={["Let people hide that they are online. Not everybody wants to show it.", "Use the clock of your server for the score, not the clock of the phone. Phones can have the wrong time.", "Send the signals at slightly different moments. Otherwise all apps send at once after a failure of your service."]} />
      </Stage>
    </Project>
  );
}
