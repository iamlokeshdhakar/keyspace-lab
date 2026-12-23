/**
 * How a program finds the primary: the three steps from the rules for Sentinel clients
 * (ask a Sentinel, connect, check with ROLE), against a program with a fixed address.
 */
export type Mode = "fixed" | "sentinel";
export interface FindState {
  mode: Mode;
  primary: "A" | "B";
  /** What the first Sentinel believes. It can be out of date for a moment. */
  belief: "A" | "B";
  aUp: boolean;
  step: "ask" | "connect" | "check" | "ready";
  addr: "A" | "B" | null;
  ok: number;
  failed: number;
  log: { text: string; kind: "info" | "good" | "bad" }[];
}
export const initFind = (mode: Mode = "sentinel"): FindState => ({
  mode, primary: "A", belief: "A", aUp: true, step: mode === "fixed" ? "connect" : "ask", addr: mode === "fixed" ? "A" : null, ok: 0, failed: 0,
  log: [{ text: mode === "fixed" ? "The settings of the program contain the address of server A." : "The settings of the program contain the addresses of three Sentinels and the name shop.", kind: "info" }],
});
export type FindAction = { type: "mode"; mode: Mode } | { type: "step" } | { type: "write" } | { type: "failover"; late: boolean } | { type: "news" } | { type: "return" };

export function findReducer(s: FindState, a: FindAction): FindState {
  const say = (x: Partial<FindState>, text: string, kind: "info" | "good" | "bad" = "info"): FindState => ({ ...s, ...x, log: [...s.log, { text, kind }].slice(-30) });
  const again = s.mode === "fixed" ? ("connect" as const) : ("ask" as const);
  const up = (id: "A" | "B") => id === "B" || s.aUp;
  switch (a.type) {
    case "mode":
      return initFind(a.mode);
    case "step":
      if (s.step === "ask") return say({ step: "connect", addr: s.belief }, `SENTINEL GET-MASTER-ADDR-BY-NAME shop. The Sentinel answers: server ${s.belief}.`);
      if (s.step === "connect") {
        if (!up(s.addr!)) return say({ step: again, failed: s.failed + 1 }, `Server ${s.addr} doesn't answer. ${s.mode === "fixed" ? "The program knows no other address, so it tries the same one again." : "The program asks a Sentinel again."}`, "bad");
        return say({ step: s.mode === "fixed" ? "ready" : "check" }, `Connected to server ${s.addr}.`, s.mode === "fixed" ? "good" : "info");
      }
      if (s.step === "check") {
        if (s.addr === s.primary || s.addr === s.belief) {
          const right = s.addr === s.primary;
          return right ? say({ step: "ready" }, `ROLE. Server ${s.addr} answers: master. That's the right one.`, "good") : say({ step: "ask", failed: s.failed + 1 }, `ROLE. Server ${s.addr} answers: slave. The Sentinel didn't know the news yet. The program waits a moment and asks again.`, "bad");
        }
        return say({ step: "ask" }, "ROLE. This is not the primary, so the program asks again.", "bad");
      }
      return s;
    case "write": {
      if (s.step !== "ready") return s;
      if (!up(s.addr!)) return say({ step: again, failed: s.failed + 1 }, `SET fails: the connection to server ${s.addr} is broken.`, "bad");
      if (s.addr !== s.primary) return say({ failed: s.failed + 1 }, `SET on server ${s.addr}: READONLY You can't write against a read only replica.`, "bad");
      return say({ ok: s.ok + 1 }, `SET on server ${s.addr}: OK.`, "good");
    }
    case "failover":
      if (s.primary === "B") return s;
      return say({ primary: "B", aUp: false, belief: a.late ? "A" : "B" }, `Server A breaks, and the Sentinels make server B the primary.${a.late ? " One Sentinel hasn't heard of it yet." : ""}`, "bad");
    case "news":
      return s.belief === s.primary ? s : say({ belief: s.primary }, "Now this Sentinel knows it, too.");
    case "return":
      return s.aUp ? s : say({ aUp: true }, "Server A runs again. The Sentinels have made it a replica of B.");
  }
}
