/** The event loop one turn at a time, after aeProcessEvents() in ae.c: sleep, file events, time events, and then beforeSleep(). */
export const PHASES = ["Wait", "Serve clients", "Regular jobs", "Send the answers"] as const;
export const CLIENTS = ["A", "B", "C"] as const;
export type Client = (typeof CLIENTS)[number];
export type State = "quiet" | "sent" | "in this turn" | "answer is ready" | "got its answer";
export interface Turn {
  phase: number;
  turns: number;
  clients: Record<Client, State>;
  due: boolean;
  /** Milliseconds until the regular job is due again. */
  left: number;
  jobs: number;
  log: { text: string; kind: "info" | "good" | "bad" }[];
}
export type TurnAction = { type: "send"; client: Client } | { type: "time" } | { type: "next" } | { type: "reset" };
export const EVERY = 100;
export const newTurn = (): Turn => ({ phase: 0, turns: 0, clients: { A: "quiet", B: "quiet", C: "quiet" }, due: false, left: EVERY, jobs: 0, log: [] });

const list = (c: Client[]) => (c.length === 1 ? `client ${c[0]}` : `clients ${c.slice(0, -1).join(", ")} and ${c.at(-1)}`);
const open = (x: State) => x === "sent" || x === "in this turn" || x === "answer is ready";
export function turn(s: Turn, a: TurnAction): Turn {
  const say = (n: Turn, text: string, kind: "info" | "good" | "bad" = "info"): Turn => ({ ...n, log: [...n.log, { text, kind }].slice(-60) });
  const who = (x: State) => CLIENTS.filter((c) => s.clients[c] === x);
  const move = (from: State, to: State) => Object.fromEntries(CLIENTS.map((c) => [c, s.clients[c] === from ? to : s.clients[c]])) as Turn["clients"];
  switch (a.type) {
    case "reset":
      return newTurn();
    case "send":
      if (open(s.clients[a.client])) return s;
      return say({ ...s, clients: { ...s.clients, [a.client]: "sent" } }, `Client ${a.client} sends GET hits.${s.phase ? " Redis is in the middle of a turn, so this message waits for the next one." : ""}`);
    case "time":
      return s.due ? s : say({ ...s, due: true, left: 0 }, `${EVERY} ms have passed. The regular job serverCron is due.`);
    case "next": {
      if (s.phase === 0) {
        const sent = who("sent");
        if (!sent.length && !s.due) return say(s, "No message and no job. Redis sleeps on and uses almost no processor time.");
        const found = [...(sent.length ? [`messages from ${list(sent)}`] : []), ...(s.due ? ["a job that is due"] : [])].join(", and ");
        return say({ ...s, phase: 1, turns: s.turns + 1, clients: move("sent", "in this turn") }, `Turn ${s.turns + 1}: Redis wakes up. It finds ${found}.`);
      }
      if (s.phase === 1) {
        const now = who("in this turn");
        const n = { ...s, phase: 2, clients: move("in this turn", "answer is ready") };
        return say(n, now.length ? `Redis reads and runs the command of ${list(now)}${now.length > 1 ? ", one after the other" : ""}. The answer waits in the output buffer.` : "No client has sent anything, so there is nothing to serve.");
      }
      if (s.phase === 2) return s.due ? say({ ...s, phase: 3, due: false, left: EVERY, jobs: s.jobs + 1 }, `Redis runs serverCron. The next time is ${EVERY} ms after its end.`, "good") : say({ ...s, phase: 3 }, "No job is due.");
      const ready = who("answer is ready");
      return say({ ...s, phase: 0, clients: move("answer is ready", "got its answer") }, ready.length ? `Redis sends the answer to ${list(ready)}. Then it waits again.` : "There is no answer to send. Redis waits again.", ready.length ? "good" : "info");
    }
  }
}
