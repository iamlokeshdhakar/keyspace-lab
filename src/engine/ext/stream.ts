/** Stream commands, after t_stream.c. */
import { arr, bulk, err, int, NIL, OK, type Reply } from "../reply";
import type { MiniRedis } from "../redis";
import { fail, i64, num, SYNTAX, up, type Def } from "./kit";
import {
  append, cmpId, find, idText, lastLive, MAX_ID, newStream, nextId, prevId, raxNodes, remove, trim, U64_MAX, walk, ZERO,
  type Nack, type StreamConsumer, type StreamEntry, type StreamGroup, type StreamId, type StreamVal, type Trim,
} from "./stream-model";

const BAD_ID = "ERR Invalid stream ID specified as stream command argument";
const NILARRAY: Reply = { t: "nilarray" };
const stream = (r: MiniRedis, k: string, mode: "read" | "write" = "read") => r.typed(k, "stream", mode);
const old = (r: MiniRedis) => r.profile === "7.0";
const idReply = (i: StreamId) => bulk(idText(i));
const entryReply = (e: StreamEntry) => arr([idReply(e.id), arr(e.pairs.map(bulk))]);
const map = (o: [string, Reply][]): Reply => ({ t: "map", v: o.map(([k, v]) => [bulk(k), v]) });

function u64(s: string): bigint {
  if (!/^\+?\d+$/.test(s)) return fail(BAD_ID);
  const v = BigInt(s.replace("+", ""));
  return v > U64_MAX ? fail(BAD_ID) : v;
}
/** streamGenericParseIDOrReply. `auto` is told when the sequence was given as `*`. */
function parseId(s: string, missing = 0n, strict = true, auto?: () => void): StreamId {
  if (s.length > 127) return fail(BAD_ID);
  if (s === "-" || s === "+") return strict ? fail(BAD_ID) : s === "-" ? ZERO : MAX_ID;
  const dash = s.indexOf("-");
  if (dash === -1) return { ms: u64(s), seq: missing };
  const ms = u64(s.slice(0, dash));
  const tail = s.slice(dash + 1);
  if (auto && tail === "*") {
    auto();
    return { ms, seq: 0n };
  }
  return { ms, seq: u64(tail) };
}
/** One end of a range. "(" excludes the ID itself. */
function bound(s: string, end: boolean): StreamId {
  const missing = end ? U64_MAX : 0n;
  if (s.length > 1 && s[0] === "(") {
    const id = parseId(s.slice(1), missing);
    return (end ? prevId(id) : nextId(id)) ?? fail(`ERR invalid ${end ? "end" : "start"} ID for the interval`);
  }
  return parseId(s, missing, false);
}

/* -------------------------------------------------------- XADD and trimming */

interface AddArgs {
  trim: Trim | null;
  noMk: boolean;
  id: StreamId | null;
  seqAuto: boolean;
  next: number;
}
const NEWER = ["KEEPREF", "DELREF", "ACKED", "IDMP", "IDMPAUTO"];
function parseAdd(r: MiniRedis, a: string[], xadd: boolean): AddArgs {
  const out: AddArgs = { trim: null, noMk: false, id: null, seqAuto: false, next: a.length };
  let limit = -1n;
  let i = 2;
  for (; i < a.length; i++) {
    const more = a.length - 1 - i;
    const o = up(a[i]);
    if (xadd && a[i] === "*") break;
    if ((o === "MAXLEN" || o === "MINID") && more) {
      if (out.trim) fail("ERR syntax error, MAXLEN and MINID options at the same time are not compatible");
      const approx = more >= 2 && a[i + 1] === "~";
      if (more >= 2 && (approx || a[i + 1] === "=")) i++;
      if (o === "MAXLEN") {
        const n = num(a[++i]);
        if (n < 0) fail("ERR The MAXLEN argument must be >= 0.");
        out.trim = { by: "MAXLEN", maxlen: n, approx, limit: 0 };
      } else out.trim = { by: "MINID", minid: parseId(a[++i]), approx, limit: 0 };
    } else if (o === "LIMIT" && more) {
      limit = i64(a[++i]);
      if (limit < 0n) fail("ERR The LIMIT argument must be >= 0.");
    } else if (xadd && o === "NOMKSTREAM") out.noMk = true;
    else if (!old(r) && NEWER.includes(o)) fail(`LAB ${o} is real, but this simulator doesn't implement it`);
    else if (xadd) {
      out.id = parseId(a[i], 0n, true, () => (out.seqAuto = true));
      break;
    } else fail(SYNTAX);
  }
  if (limit > 0n && !out.trim) fail("ERR syntax error, LIMIT cannot be used without specifying a trimming strategy");
  if (!xadd && !out.trim) fail("ERR syntax error, XTRIM must be called with a trimming strategy");
  if (out.trim) {
    if (limit >= 0n && !out.trim.approx) fail("ERR syntax error, LIMIT cannot be used without the special ~ option");
    // Without LIMIT, "~" may visit a hundred full nodes and no more.
    if (out.trim.approx) out.trim.limit = limit >= 0n ? Number(limit) : Math.min(1e6, 100 * r.cfg("stream-node-max-entries") || 10000);
  } else if (limit >= 0n) fail("ERR syntax error, LIMIT cannot be used without the special ~ option");
  out.next = i + 1;
  return out;
}
function runTrim(r: MiniRedis, s: StreamVal, t: Trim): number {
  const res = trim(s, t, old(r));
  if (res.nodesFreed) r.note(`Redis removed the oldest entries and freed the memory of ${res.nodesFreed} whole ${res.nodesFreed === 1 ? "block (node)" : "blocks (nodes)"}.`);
  if (res.marked) r.note(`Your limit falls in the middle of a block (node). So Redis only marked ${res.marked} ${res.marked === 1 ? "entry" : "entries"} there as deleted, and their bytes stay in memory for now.`);
  if (!res.deleted && t.approx) r.note("Redis removed nothing. With ~ it deletes only whole blocks (nodes), and the oldest block still holds entries that have to stay.");
  return res.deleted;
}
function xadd(r: MiniRedis, a: string[]): Reply {
  const p = parseAdd(r, a, true);
  const pairs = a.slice(p.next);
  if (pairs.length < 2 || pairs.length % 2) return err("ERR wrong number of arguments for 'xadd' command");
  if (p.id && !p.seqAuto && cmpId(p.id, ZERO) === 0) return err("ERR The ID specified in XADD must be greater than 0-0");
  let s = stream(r, a[1], "write");
  if (!s) {
    if (p.noMk) return NIL;
    s = newStream();
    r.put(a[1], s);
  }
  if (cmpId(s.last, MAX_ID) === 0) return err("ERR The stream has exhausted the last possible ID, unable to add more items");
  const small = "ERR The ID specified in XADD is equal or smaller than the target stream top item";
  let id: StreamId;
  if (p.id) {
    id = p.id;
    if (p.seqAuto && s.last.ms === id.ms) {
      if (s.last.seq === U64_MAX) return err(small);
      id = { ms: id.ms, seq: s.last.seq + 1n };
    }
  } else {
    const now = BigInt(Math.floor(r.now()));
    id = now > s.last.ms ? { ms: now, seq: 0n } : (nextId(s.last) as StreamId);
    if (now <= s.last.ms) r.note("The clock shows no later time than the last ID. So Redis kept the time of the last ID and added 1 to the number after the dash. IDs never go back.");
  }
  if (cmpId(id, s.last) <= 0) return err(small);
  const res = append(s, id, pairs, { maxBytes: r.cfg("stream-node-max-bytes"), maxEntries: r.cfg("stream-node-max-entries") });
  if (res.opened) r.note(res.opened === "first" ? "Redis created the first block (node) of this stream. It saved the field names once at the start of the block, in the so-called master entry." : `The last block (node) has reached its limit of ${res.opened === "bytes" ? "bytes" : "entries"}, so Redis started a new one. It saves the field names once at the start of the block, in the so-called master entry.`);
  else r.note(res.same ? "This entry has the same field names as the start of its block (the master entry). So Redis stored only the values." : "This entry has other field names than the start of its block (the master entry). So Redis stored the names with it.");
  r.changed(a[1]);
  if (p.trim) runTrim(r, s, p.trim);
  return idReply(id);
}

/* ----------------------------------------------------------------- groups */

const byName = (x: { name: string }, y: { name: string }) => (x.name < y.name ? -1 : 1);
const consumerOf = (g: StreamGroup, name: string) => g.consumers.find((c) => c.name === name);
function touchConsumer(g: StreamGroup, name: string, now: number, active: boolean): StreamConsumer {
  let c = consumerOf(g, name);
  if (!c) {
    c = { name, seen: now, active: -1 };
    g.consumers.push(c);
    g.consumers.sort(byName);
  }
  c.seen = now;
  if (active) c.active = now;
  return c;
}
const pelOf = (g: StreamGroup, name: string) => g.pel.filter((n) => n.consumer === name);
function pelAdd(g: StreamGroup, n: Nack): void {
  const at = g.pel.findIndex((x) => cmpId(x.id, n.id) > 0);
  g.pel.splice(at === -1 ? g.pel.length : at, 0, n);
}
const pelDrop = (g: StreamGroup, id: StreamId) => {
  const at = g.pel.findIndex((x) => cmpId(x.id, id) === 0);
  if (at >= 0) g.pel.splice(at, 1);
  return at >= 0;
};

function tombstoneIn(s: StreamVal, from: StreamId): boolean {
  if (!s.length || cmpId(s.maxDeleted, ZERO) === 0 || cmpId(s.first, s.maxDeleted) > 0) return false;
  return cmpId(from, s.maxDeleted) <= 0;
}
/** streamEstimateDistanceFromFirstEverEntry: how many entries came up to this ID, or -1 if unknowable. */
function distance(s: StreamVal, id: StreamId): number {
  if (!s.added) return 0;
  const top = cmpId(id, s.last);
  if (!s.length && top < 1) return s.added;
  if (top === 0) return s.added;
  if (top > 0) return -1;
  if (cmpId(s.maxDeleted, ZERO) === 0 || cmpId(s.maxDeleted, s.first) < 0) {
    const c = cmpId(id, s.first);
    if (c < 0) return s.added - s.length;
    if (c === 0) return s.added - s.length + 1;
  }
  return -1;
}
function lag(r: MiniRedis, s: StreamVal, g: StreamGroup): Reply {
  if (!s.added) return int(0);
  if (!old(r)) {
    if (!s.length) return int(0);
    if (cmpId(g.last, s.first) < 0 && cmpId(s.maxDeleted, s.first) < 0) return int(s.length);
  }
  const read = g.read !== -1 && !tombstoneIn(s, g.last) ? g.read : distance(s, g.last);
  return read === -1 ? NIL : int(s.added - read);
}
const noGroup = (g: string, k: string) => err(`NOGROUP No such consumer group '${g}' for key name '${k}'`);

/** streamReplyWithRange with a group: moves the group forward and records who got what. */
function deliver(r: MiniRedis, s: StreamVal, g: StreamGroup, who: StreamConsumer, from: StreamId, count: number, noack: boolean): Reply[] {
  const out: Reply[] = [];
  for (const e of walk(s, from)) {
    if (cmpId(e.id, g.last) > 0) {
      if (g.read !== -1 && !tombstoneIn(s, e.id)) g.read++;
      else if (s.added) g.read = distance(s, e.id);
      g.last = e.id;
    }
    out.push(entryReply(e));
    if (!noack) {
      const had = g.pel.find((n) => cmpId(n.id, e.id) === 0);
      if (had) Object.assign(had, { consumer: who.name, time: r.now(), count: 1 });
      else pelAdd(g, { id: e.id, consumer: who.name, time: r.now(), count: 1 });
    }
    if (count && out.length === count) break;
  }
  return out;
}
function history(r: MiniRedis, s: StreamVal, g: StreamGroup, who: StreamConsumer, from: StreamId, count: number): Reply[] {
  const out: Reply[] = [];
  for (const n of pelOf(g, who.name)) {
    if (cmpId(n.id, from) < 0) continue;
    if (count && out.length >= count) break;
    const e = find(s, n.id);
    if (e) {
      n.time = r.now();
      n.count++;
      out.push(entryReply(e));
    } else out.push(arr([idReply(n.id), NILARRAY]));
  }
  return out;
}

function xread(r: MiniRedis, a: string[], grouped: boolean): Reply {
  let count = 0;
  let at = 0;
  let group: string | null = null;
  let who = "";
  let noack = false;
  for (let i = 1; i < a.length; i++) {
    const more = a.length - i - 1;
    const o = up(a[i]);
    if (o === "BLOCK" && more) return err("LAB BLOCK isn't simulated: there is only one client here, so nobody could wake it");
    else if (o === "COUNT" && more) count = Math.max(0, num(a[++i]));
    else if (!old(r) && more && ["CLAIM", "MAXCOUNT", "MAXSIZE"].includes(o)) return err(`LAB ${o} is real, but this simulator doesn't implement it`);
    else if (o === "STREAMS" && more) {
      at = i + 1;
      if ((a.length - at) % 2)
        return err(old(r) ? "ERR Unbalanced XREAD list of streams: for each stream key an ID or '$' must be specified." : `ERR Unbalanced '${grouped ? "xreadgroup" : "xread"}' list of streams: for each stream key an ${grouped ? "ID or '>'" : "ID, '+', or '$'"} must be specified.`);
      break;
    } else if (o === "GROUP" && more >= 2) {
      if (!grouped) return err("ERR The GROUP option is only supported by XREADGROUP. You called XREAD instead.");
      group = a[i + 1];
      who = a[i + 2];
      i += 2;
    } else if (o === "NOACK") {
      if (!grouped) return err("ERR The NOACK option is only supported by XREADGROUP. You called XREAD instead.");
      noack = true;
    } else return err(SYNTAX);
  }
  if (!at) return err(SYNTAX);
  if (grouped && group === null) return err("ERR Missing GROUP option for XREADGROUP");
  const n = (a.length - at) / 2;
  const want = Array.from({ length: n }, (_, i) => {
    const key = a[at + i];
    const id = a[at + n + i];
    const s = stream(r, key);
    const g = group === null ? undefined : s?.groups.find((x) => x.name === group);
    if (group !== null && !g) return fail(`NOGROUP No such key '${key}' or consumer group '${group}' in XREADGROUP with GROUP option`);
    if (id === "$" || (id === "+" && !old(r))) {
      if (grouped) return fail(`ERR The ${id} ID is meaningless in the context of XREADGROUP: you want to read the history of this consumer by specifying a proper ID, or use the > ID to get new messages. The ${id} ID would just return an empty result set.`);
      return { key, s, g, id: !s ? ZERO : id === "$" ? s.last : s.length ? (prevId(lastLive(s)) ?? ZERO) : ZERO };
    }
    if (id === ">") return grouped ? { key, s, g, id: MAX_ID } : fail("ERR The > ID can be specified only when calling XREADGROUP using the GROUP <group> <consumer> option.");
    return { key, s, g, id: parseId(id) };
  });
  const out: Reply[] = [];
  for (const w of want) {
    if (!w.s) continue;
    const fresh = w.g && cmpId(w.id, MAX_ID) === 0;
    const from = fresh && w.g ? w.g.last : w.id;
    const serve = (w.g && !fresh) || (w.s.length > 0 && cmpId(lastLive(w.s), from) > 0);
    if (w.g && !old(r)) touchConsumer(w.g, who, r.now(), false);
    if (!serve) continue;
    const start = nextId(from) ?? ZERO;
    let got: Reply[];
    if (w.g) {
      const c = touchConsumer(w.g, who, r.now(), false);
      got = fresh ? deliver(r, w.s, w.g, c, start, count, noack) : history(r, w.s, w.g, c, start, count);
      if (got.length) c.active = r.now();
      r.changed(w.key);
    } else {
      got = [];
      for (const e of walk(w.s, start)) {
        got.push(entryReply(e));
        if (count && got.length === count) break;
      }
    }
    out.push(arr([bulk(w.key), arr(got)]));
  }
  return out.length ? arr(out) : NILARRAY;
}

function xgroup(r: MiniRedis, a: string[]): Reply {
  const sub = up(a[1]);
  const arity: Record<string, number> = { CREATE: -5, SETID: -5, DESTROY: 4, CREATECONSUMER: 5, DELCONSUMER: 5 };
  const need = arity[sub];
  if (need === undefined) return err(sub === "HELP" ? "LAB XGROUP HELP isn't simulated. Try HELP XGROUP." : `ERR unknown subcommand '${a[1]}'. Try XGROUP HELP.`);
  if (need > 0 ? a.length !== need : a.length < -need) return err(`ERR wrong number of arguments for 'xgroup|${sub.toLowerCase()}' command`);
  const odd = err(`ERR unknown subcommand or wrong number of arguments for '${a[1]}'. Try XGROUP HELP.`);
  let mk = false;
  let read = -1;
  for (let i = 5; i < a.length; i++) {
    const o = up(a[i]);
    if (sub === "CREATE" && o === "MKSTREAM") mk = true;
    else if ((sub === "CREATE" || sub === "SETID") && o === "ENTRIESREAD" && a[i + 1] !== undefined) {
      read = num(a[++i]);
      if (read < -1) return err("ERR value for ENTRIESREAD must be positive or -1");
    } else return odd;
  }
  let s = stream(r, a[2], "write");
  if (!s && !mk) return err("ERR The XGROUP subcommand requires the key to exist. Note that for CREATE you may want to use the MKSTREAM option to create an empty stream automatically.");
  const g = s?.groups.find((x) => x.name === a[3]);
  if (!g && ["SETID", "CREATECONSUMER", "DELCONSUMER"].includes(sub)) return noGroup(a[3], a[2]);
  if (sub === "CREATE") {
    if (a.length > 8) return odd;
    const id = a[4] === "$" ? (s?.last ?? ZERO) : parseId(a[4]);
    if (!s) {
      s = newStream();
      r.put(a[2], s);
    }
    if (g) return err("BUSYGROUP Consumer Group name already exists");
    s.groups.push({ name: a[3], last: id, read, pel: [], consumers: [] });
    s.groups.sort(byName);
    r.changed(a[2]);
    r.note(`The group will read what comes after the ID ${idText(id)}. A group doesn't copy the stream. It only remembers how far it has read, and which entries nobody has confirmed yet (pending).`);
    return OK;
  }
  if (!s) return int(0);
  if (sub === "DESTROY") {
    s.groups = s.groups.filter((x) => x !== g);
    if (g) r.changed(a[2]);
    return int(!!g);
  }
  if (!g) return noGroup(a[3], a[2]);
  if (sub === "SETID") {
    if (a.length !== 5 && a.length !== 7) return odd;
    g.last = a[4] === "$" ? s.last : parseId(a[4], 0n, false);
    g.read = read;
    r.changed(a[2]);
    return OK;
  }
  if (sub === "CREATECONSUMER") {
    if (consumerOf(g, a[4])) return int(0);
    touchConsumer(g, a[4], r.now(), false);
    r.changed(a[2]);
    return int(1);
  }
  const pending = pelOf(g, a[4]).length;
  if (consumerOf(g, a[4])) {
    g.consumers = g.consumers.filter((c) => c.name !== a[4]);
    g.pel = g.pel.filter((n) => n.consumer !== a[4]);
    if (pending) r.note(`This consumer still had ${pending} ${pending === 1 ? "entry" : "entries"} to confirm (pending). Redis has now forgotten that, and the group won't hand ${pending === 1 ? "it" : "them"} out again.`);
    r.changed(a[2]);
  }
  return int(pending);
}

function xpending(r: MiniRedis, a: string[]): Reply {
  if (a.length !== 3 && (a.length < 6 || a.length > 9)) return err(SYNTAX);
  let idle = 0;
  let at = 3;
  let count = 0;
  let from = ZERO;
  let to = MAX_ID;
  if (a.length >= 6) {
    if (up(a[3]) === "IDLE") {
      idle = num(a[4]);
      if (a.length < 8) return err(SYNTAX);
      at = 5;
    }
    count = Math.max(0, num(a[at + 2]));
    from = bound(a[at], false);
    to = bound(a[at + 1], true);
  }
  const g = stream(r, a[1])?.groups.find((x) => x.name === a[2]);
  if (!g) return err(`NOGROUP No such key '${a[1]}' or consumer group '${a[2]}'`);
  if (a.length === 3) {
    if (!g.pel.length) return arr([int(0), NIL, NIL, NILARRAY]);
    const per = g.consumers.map((c) => [c.name, pelOf(g, c.name).length] as const).filter(([, n]) => n > 0);
    return arr([int(g.pel.length), idReply(g.pel[0].id), idReply(g.pel[g.pel.length - 1].id), arr(per.map(([c, n]) => arr([bulk(c), bulk(String(n))])))]);
  }
  const who = a[at + 3];
  const now = r.now();
  const list = (who === undefined ? g.pel : pelOf(g, who)).filter((n) => cmpId(n.id, from) >= 0 && cmpId(n.id, to) <= 0 && (!idle || now - n.time >= idle));
  return arr(list.slice(0, count).map((n) => arr([idReply(n.id), bulk(n.consumer ?? ""), int(Math.max(0, Math.floor(now - n.time))), int(n.count)])));
}

function claim(r: MiniRedis, g: StreamGroup, n: Nack, name: string, time: number, count: number | null): void {
  touchConsumer(g, name, r.now(), true);
  n.consumer = name;
  n.time = time;
  if (count !== null) n.count = count;
}
function xclaim(r: MiniRedis, a: string[]): Reply {
  const s = stream(r, a[1]);
  const g = s?.groups.find((x) => x.name === a[2]);
  if (!s || !g) return err(`NOGROUP No such key '${a[1]}' or consumer group '${a[2]}'`);
  const idle = Math.max(0, num(a[4], "ERR Invalid min-idle-time argument for XCLAIM"));
  const ids: StreamId[] = [];
  let j = 5;
  for (; j < a.length; j++) {
    try {
      ids.push(parseId(a[j]));
    } catch {
      break;
    }
  }
  const now = r.now();
  let time = now;
  let retry = -1;
  let force = false;
  let just = false;
  let last = ZERO;
  for (; j < a.length; j++) {
    const o = up(a[j]);
    const more = j + 1 < a.length;
    if (o === "FORCE") force = true;
    else if (o === "JUSTID") just = true;
    else if (o === "IDLE" && more) time = now - num(a[++j], "ERR Invalid IDLE option argument for XCLAIM");
    else if (o === "TIME" && more) time = num(a[++j], "ERR Invalid TIME option argument for XCLAIM");
    else if (o === "RETRYCOUNT" && more) retry = num(a[++j], "ERR Invalid RETRYCOUNT option argument for XCLAIM");
    else if (o === "LASTID" && more) last = parseId(a[++j]);
    else return err(`ERR Unrecognized XCLAIM option '${a[j]}'`);
  }
  if (cmpId(last, g.last) > 0) g.last = last;
  if (time < 0 || time > now) time = now;
  if (!old(r)) touchConsumer(g, a[3], now, false);
  const out: Reply[] = [];
  for (const id of ids) {
    let n = g.pel.find((x) => cmpId(x.id, id) === 0);
    const e = find(s, id);
    if (!e) {
      if (n) pelDrop(g, id);
      continue;
    }
    if (!n && force) {
      n = { id, consumer: null, time: now, count: 1 };
      pelAdd(g, n);
    }
    if (!n || (n.consumer !== null && idle && now - n.time < idle)) continue;
    claim(r, g, n, a[3], time, retry >= 0 ? retry : just ? null : n.count + 1);
    out.push(just ? idReply(id) : entryReply(e));
  }
  r.changed(a[1]);
  return arr(out);
}
function xautoclaim(r: MiniRedis, a: string[]): Reply {
  const idle = Math.max(0, num(a[4], "ERR Invalid min-idle-time argument for XAUTOCLAIM"));
  const from = bound(a[5], false);
  let count = 100;
  let just = false;
  for (let j = 6; j < a.length; j++) {
    const o = up(a[j]);
    if (o === "COUNT" && j + 1 < a.length) {
      count = num(a[++j], "ERR COUNT must be > 0");
      if (count < 1) return err("ERR COUNT must be > 0");
    } else if (o === "JUSTID") just = true;
    else return err(SYNTAX);
  }
  const s = stream(r, a[1]);
  const g = s?.groups.find((x) => x.name === a[2]);
  if (!s || !g) return err(`NOGROUP No such key '${a[1]}' or consumer group '${a[2]}'`);
  if (!old(r)) touchConsumer(g, a[3], r.now(), false);
  const out: Reply[] = [];
  const gone: Reply[] = [];
  let tries = count * 10;
  let i = g.pel.findIndex((n) => cmpId(n.id, from) >= 0);
  if (i === -1) i = g.pel.length;
  while (tries-- > 0 && count > 0 && i < g.pel.length) {
    const n = g.pel[i];
    const e = find(s, n.id);
    if (!e) {
      g.pel.splice(i, 1);
      gone.push(idReply(n.id));
      count--;
      continue;
    }
    i++;
    if (idle && r.now() - n.time < idle) continue;
    claim(r, g, n, a[3], r.now(), just ? null : n.count + 1);
    out.push(just ? idReply(n.id) : entryReply(e));
    count--;
  }
  r.changed(a[1]);
  return arr([idReply(g.pel[i]?.id ?? ZERO), arr(out), arr(gone)]);
}

/* ------------------------------------------------------------------ XINFO */

function xinfoStream(r: MiniRedis, s: StreamVal, a: string[]): Reply {
  const odd = err(`ERR unknown subcommand or wrong number of arguments for '${a[1]}'. Try XINFO HELP.`);
  const full = a.length > 3;
  let count = 10;
  if (full) {
    if ((a.length !== 4 && a.length !== 6) || up(a[3]) !== "FULL" || (a.length === 6 && up(a[4]) !== "COUNT")) return odd;
    if (a.length === 6) count = num(a[5]);
    if (count < 0) count = 10;
  }
  const take = <T>(xs: T[]) => (count ? xs.slice(0, count) : xs);
  // Up to 8.8 every key also had a leaf node of its own.
  const treeNodes = raxNodes(s).length + (old(r) ? s.nodes.length : 0);
  const head: [string, Reply][] = [
    ["length", int(s.length)],
    ["radix-tree-keys", int(s.nodes.length)],
    ["radix-tree-nodes", int(treeNodes)],
    ["last-generated-id", idReply(s.last)],
    ["max-deleted-entry-id", idReply(s.maxDeleted)],
    ["entries-added", int(s.added)],
    ["recorded-first-entry-id", idReply(s.first)],
  ];
  if (!old(r)) for (const [k, v] of [["idmp-duration", 100], ["idmp-maxsize", 100], ["pids-tracked", 0], ["iids-tracked", 0], ["iids-added", 0], ["iids-duplicates", 0]] as const) head.push([k, int(v)]);
  if (!full) {
    const one = (rev: boolean) => {
      const e = walk(s, ZERO, MAX_ID, rev).next().value as StreamEntry | undefined;
      return e ? entryReply(e) : NIL;
    };
    return map([...head, ["groups", int(s.groups.length)], ["first-entry", one(false)], ["last-entry", one(true)]]);
  }
  const ms = (t: number) => int(Math.floor(t));
  const groups = s.groups.map((g) =>
    map([
      ["name", bulk(g.name)],
      ["last-delivered-id", idReply(g.last)],
      ["entries-read", g.read === -1 ? NIL : int(g.read)],
      ["lag", lag(r, s, g)],
      ["pel-count", int(g.pel.length)],
      ...(old(r) ? [] : [["nacked-count", int(0)] as [string, Reply]]),
      ["pending", arr(take(g.pel).map((n) => arr([idReply(n.id), bulk(n.consumer ?? ""), ms(n.time), int(n.count)])))],
      ["consumers", arr(g.consumers.map((c) => map([
        ["name", bulk(c.name)],
        ["seen-time", ms(c.seen)],
        ...(old(r) ? [] : [["active-time", ms(c.active)] as [string, Reply]]),
        ["pel-count", int(pelOf(g, c.name).length)],
        ["pending", arr(take(pelOf(g, c.name)).map((n) => arr([idReply(n.id), ms(n.time), int(n.count)])))],
      ])))],
    ]),
  );
  return map([...head, ["entries", arr(take([...walk(s)]).map(entryReply))], ["groups", arr(groups)]]);
}
function xinfo(r: MiniRedis, a: string[]): Reply {
  const sub = up(a[1]);
  const arity: Record<string, number> = { STREAM: -3, GROUPS: 3, CONSUMERS: 4 };
  const need = arity[sub];
  if (need === undefined) return err(sub === "HELP" ? "LAB XINFO HELP isn't simulated. Try HELP XINFO." : `ERR unknown subcommand '${a[1]}'. Try XINFO HELP.`);
  if (need > 0 ? a.length !== need : a.length < -need) return err(`ERR wrong number of arguments for 'xinfo|${sub.toLowerCase()}' command`);
  const s = stream(r, a[2]);
  if (!s) return err("ERR no such key");
  if (sub === "STREAM") return xinfoStream(r, s, a);
  if (sub === "GROUPS")
    return arr(
      s.groups.map((g) =>
        map([
          ["name", bulk(g.name)], ["consumers", int(g.consumers.length)], ["pending", int(g.pel.length)], ["last-delivered-id", idReply(g.last)],
          ["entries-read", g.read === -1 ? NIL : int(g.read)], ["lag", lag(r, s, g)],
        ]),
      ),
    );
  const g = s.groups.find((x) => x.name === a[3]);
  if (!g) return noGroup(a[3], a[2]);
  const since = (t: number) => int(t === -1 ? -1 : Math.max(0, Math.floor(r.now() - t)));
  return arr(g.consumers.map((c) => map([["name", bulk(c.name)], ["pending", int(pelOf(g, c.name).length)], ["idle", since(c.seen)], ...(old(r) ? [] : [["inactive", since(c.active)] as [string, Reply]])])));
}

/* -------------------------------------------------------------- the table */

export function registerStream(def: Def): void {
  def("XADD key [NOMKSTREAM] [MAXLEN|MINID [=|~] threshold [LIMIT n]] *|id field value [field value ...]", -5, "stream", "O(1), plus trimming", "Append an entry", "wm", xadd);
  def("XLEN key", 2, "stream", "O(1)", "Number of live entries", "", (r, a) => int(stream(r, a[1])?.length ?? 0));
  const range = (rev: boolean) => (r: MiniRedis, a: string[]): Reply => {
    const from = bound(rev ? a[3] : a[2], false);
    const to = bound(rev ? a[2] : a[3], true);
    let count = -1;
    for (let i = 4; i < a.length; i += 2) {
      if (up(a[i]) !== "COUNT" || a[i + 1] === undefined) return err(SYNTAX);
      count = Math.max(0, num(a[i + 1]));
    }
    const s = stream(r, a[1]);
    if (!s) return arr([]);
    if (count === 0) return NILARRAY;
    const out: Reply[] = [];
    for (const e of walk(s, from, to, rev)) {
      out.push(entryReply(e));
      if (out.length === count) break;
    }
    return arr(out);
  };
  def("XRANGE key start end [COUNT n]", -4, "stream", "O(log N) to the start, then O(M) returned", "Read entries between two IDs", "", range(false));
  def("XREVRANGE key end start [COUNT n]", -4, "stream", "O(log N) to the start, then O(M) returned", "Read entries between two IDs, newest first", "", range(true));
  def("XREAD [COUNT n] STREAMS key [key ...] id [id ...]", -4, "stream", "O(M) entries returned", "Read what came after an ID, from one or more streams", "", (r, a) => xread(r, a, false));
  def("XDEL key id [id ...]", -3, "stream", "O(1) per entry", "Delete entries by ID", "w", (r, a) => {
    const s = stream(r, a[1], "write");
    if (!s) return int(0);
    const res = remove(s, a.slice(2).map((x) => parseId(x)));
    if (res.nodesFreed) r.note(`${res.nodesFreed === 1 ? "One block (node) has" : `${res.nodesFreed} blocks (nodes) have`} no entries left, so Redis freed the memory.`);
    else if (res.deleted) r.note("Redis only marked the entry as deleted. Its bytes stay in memory until its whole block (node) is empty.");
    if (res.deleted) r.changed(a[1]);
    return int(res.deleted);
  });
  def("XTRIM key MAXLEN|MINID [=|~] threshold [LIMIT n]", -4, "stream", "O(N) entries removed", "Drop the oldest entries", "w", (r, a) => {
    const p = parseAdd(r, a, false);
    const s = stream(r, a[1], "write");
    if (!s || !p.trim) return int(0);
    const n = runTrim(r, s, p.trim);
    if (n) r.changed(a[1]);
    return int(n);
  });
  def("XINFO STREAM key [FULL [COUNT n]] | GROUPS key | CONSUMERS key group", -2, "stream", "O(1) for STREAM", "Look inside a stream", "", xinfo);
  def("XGROUP CREATE key group id|$ [MKSTREAM] [ENTRIESREAD n] | SETID | DESTROY | CREATECONSUMER | DELCONSUMER", -2, "stream", "O(1), DESTROY is O(N) in pending entries", "Manage consumer groups", "wm", xgroup);
  def("XREADGROUP GROUP group consumer [COUNT n] [NOACK] STREAMS key [key ...] >|id [id ...]", -7, "stream", "O(M) entries returned", "Read as a member of a group", "w", (r, a) => xread(r, a, true));
  def("XACK key group id [id ...]", -4, "stream", "O(1) per ID", "Mark entries as processed", "w", (r, a) => {
    const g = stream(r, a[1])?.groups.find((x) => x.name === a[2]);
    if (!g) return int(0);
    const n = a.slice(3).map((x) => parseId(x)).filter((id) => pelDrop(g, id)).length;
    if (n) r.changed(a[1]);
    return int(n);
  });
  def("XPENDING key group [[IDLE ms] start end count [consumer]]", -3, "stream", "O(N) entries returned", "Entries delivered but not acknowledged", "", xpending);
  def("XCLAIM key group consumer min-idle-ms id [id ...] [IDLE ms] [TIME ms] [RETRYCOUNT n] [FORCE] [JUSTID]", -6, "stream", "O(log N) per ID", "Take over pending entries by ID", "w", xclaim);
  def("XAUTOCLAIM key group consumer min-idle-ms start [COUNT n] [JUSTID]", -6, "stream", "O(1) for a small COUNT", "Take over pending entries that have been idle", "w", xautoclaim);
}

