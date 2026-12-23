/** Pub/Sub delivery and output buffers (pubsub.c, networking.c), and what a publish costs on the cluster bus (cluster_legacy.c). */
import { globMatch } from "@/engine/util";
import { keySlot, SLOTS } from "./cluster";

export const HARD = 32 * 1024; // client-output-buffer-limit pubsub 32mb 8mb 60, in KB
export const SOFT = 8 * 1024;
export const SOFT_SECONDS = 60;
export type Line = { at: number; text: string; kind: "info" | "good" | "bad" };
export interface Subscriber {
  name: string;
  channels: string[];
  patterns: string[];
  online: boolean;
  /** Stopped reading its socket. */
  stuck: boolean;
  got: string[];
  /** Replies waiting on the server, in KB. */
  buffer: number;
  softSince: number | null;
}
export interface PubsubState {
  now: number;
  next: number;
  subs: Subscriber[];
  receivers: number | null;
  /** The same messages, also added to a stream with one reader. */
  stream: string[];
  reader: { online: boolean; last: number };
  log: Line[];
}
const sub = (name: string, channels: string[], patterns: string[] = []): Subscriber => ({ name, channels, patterns, online: true, stuck: false, got: [], buffer: 0, softSince: null });
export const initPubsub = (): PubsubState => ({
  now: 0,
  next: 1,
  subs: [sub("mail", ["orders"]), sub("audit", [], ["ord*"]), sub("both", ["orders"], ["ord*"])],
  receivers: null,
  stream: [],
  reader: { online: true, last: 0 },
  log: [],
});
export type PubsubAction = { type: "publish"; channel: string; kb: number; times?: number } | { type: "online"; name: string } | { type: "stuck"; name: string } | { type: "reader" } | { type: "tick"; seconds: number } | { type: "reset" };

/** checkClientOutputBufferLimits for the pubsub class. The first look over the soft limit only starts the clock. */
export function overLimit(x: Subscriber, now: number): { softSince: number | null; close: "hard" | "soft" | null } {
  const softSince = x.buffer >= SOFT ? (x.softSince ?? now) : null;
  if (x.buffer >= HARD) return { softSince, close: "hard" };
  return { softSince, close: softSince !== null && now - softSince > SOFT_SECONDS ? "soft" : null };
}

export function pubsubReducer(s: PubsubState, a: PubsubAction): PubsubState {
  const line = (text: string, kind: Line["kind"] = "info"): Line => ({ at: s.now, text, kind });
  const police = (subs: Subscriber[], now: number, log: Line[]) =>
    subs.map((x) => {
      if (!x.online) return x;
      const { softSince, close } = overLimit(x, now);
      if (!close) return { ...x, softSince };
      log.push({ at: now, text: `${x.name} was disconnected: its buffer ${close === "hard" ? "reached 32 MB" : "stayed over 8 MB for more than 60 seconds"}. Whatever was waiting is lost.`, kind: "bad" });
      return { ...x, online: false, stuck: false, buffer: 0, softSince: null };
    });
  switch (a.type) {
    case "reset":
      return initPubsub();
    case "publish": {
      let { subs, stream, reader } = s;
      const log = [...s.log];
      let receivers = 0;
      let next = s.next;
      for (let i = 0; i < (a.times ?? 1); i++) {
        const msg = `#${next++}`;
        receivers = 0;
        subs = subs.map((x) => {
          if (!x.online) return x;
          // Once per matching subscription: a channel and a pattern give two copies.
          const copies = x.channels.filter((c) => c === a.channel).length + x.patterns.filter((p) => globMatch(p, a.channel)).length;
          receivers += copies;
          if (!copies) return x;
          return x.stuck ? { ...x, buffer: x.buffer + copies * a.kb } : { ...x, got: [...x.got, ...Array.from({ length: copies }, () => msg)] };
        });
        subs = police(subs, s.now, log);
        stream = [...stream, msg];
        if (reader.online) reader = { ...reader, last: stream.length };
      }
      log.push(line(`PUBLISH ${a.channel}: (integer) ${receivers}.${receivers === 0 ? " Nobody was listening, and the message is gone." : ""}`, receivers === 0 ? "bad" : "info"));
      return { ...s, next, subs, stream, reader, receivers, log: log.slice(-60) };
    }
    case "online":
      return { ...s, subs: s.subs.map((x) => (x.name === a.name ? { ...x, online: !x.online, stuck: false, buffer: 0, softSince: null } : x)), log: [...s.log, line(s.subs.find((x) => x.name === a.name)?.online ? `${a.name} lost its connection.` : `${a.name} is back and subscribed again. It hears only what comes next.`)] };
    case "stuck":
      return {
        ...s,
        // Reading again drains the buffer: everything in it arrives, late.
        subs: s.subs.map((x) => (x.name === a.name && x.online ? { ...x, stuck: !x.stuck, buffer: 0, softSince: null } : x)),
        log: [...s.log, line(s.subs.find((x) => x.name === a.name)?.stuck ? `${a.name} reads again and received everything that was waiting.` : `${a.name} stopped reading. Redis keeps its messages in memory.`)],
      };
    case "reader":
      return s.reader.online
        ? { ...s, reader: { ...s.reader, online: false }, log: [...s.log, line(`The stream reader left at entry ${s.reader.last}.`)] }
        : { ...s, reader: { online: true, last: s.stream.length }, log: [...s.log, line(`The stream reader came back, asked for everything after entry ${s.reader.last}, and got ${s.stream.length - s.reader.last}.`, "good")] };
    case "tick": {
      const now = s.now + a.seconds;
      const log = [...s.log];
      return { ...s, now, subs: police(s.subs, now, log), log };
    }
  }
}

/* ------------------------------------------------------------- sharded */

export interface Shape {
  shards: number;
  replicas: number;
}
/** Bus messages caused by one publish: every other node, or only the rest of the shard. */
export const busCopies = ({ shards, replicas }: Shape, sharded: boolean) => (sharded ? replicas : shards * (1 + replicas) - 1);
export const shardOfSlot = (slot: number, shards: number) => Math.min(shards - 1, Math.floor((slot * shards) / SLOTS));
export const shardOfChannel = (channel: string, shards: number) => shardOfSlot(keySlot(channel), shards);
/** What a node answers to SSUBSCRIBE or SPUBLISH for this channel. */
export function shardedReply(channel: string, node: number, shards: number): { ok: boolean; text: string } {
  const owner = shardOfChannel(channel, shards);
  return owner === node ? { ok: true, text: "OK" } : { ok: false, text: `MOVED ${keySlot(channel)} server-${owner + 1}` };
}
