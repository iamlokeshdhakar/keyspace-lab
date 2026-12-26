import type { Arrow, Box, Frame, Layer, Rect, View } from "./types.ts";

/* Two grids. Wide: six columns, for tablets and computers. Tall: three columns, for phones. Rows and columns may be fractions. */
const W = (c: number, r: number, span = 1): Rect => [12 + 148 * c, 36 + 84 * r, 118 + 148 * (span - 1), 48];
const T = (c: number, r: number, span = 1): Rect => [12 + 116 * c, 34 + 72 * r, 104 + 116 * (span - 1), 50];
/** The middle of a column, and the gap before it. Rows count in the same way. For the points that a line goes through. */
const X = (c: number) => 12 + 148 * c + 59, G = (c: number) => 12 + 148 * c - 15, Y = (r: number) => 36 + 84 * r + 24, H = (r: number) => 36 + 84 * r - 18;
type At = [c: number, r: number, span?: number];
const around = (a: Rect, b: Rect, pad: number): Rect => [a[0] - pad, a[1] - pad - 18, b[0] + b[2] - a[0] + 2 * pad, b[1] + b[3] - a[1] + 2 * pad + 18];
const box = (key: string, wide: At, tall: At, more: { part?: string; label?: string } = {}): Box => ({ key, part: key, ...more, wide: W(...wide), tall: T(...tall) });
const frame = (name: string, layer: Layer, w: [At, At], t: [At, At], pad = 9): Frame => ({ name, layer, wide: around(W(...w[0]), W(...w[1]), pad), tall: around(T(...t[0]), T(...t[1]), Math.min(pad, 6)) });
/** "a>b" is an arrow. A trailing ! leaves it out on a phone. */
const arrows = (list: string, via: Record<string, Pick<Arrow, "wide" | "tall">> = {}): Arrow[] =>
  list.trim().split(/\s+/).map((s) => {
    const plain = s.replace("!", ""), [from, to] = plain.split(">") as [string, string];
    return { from, to, ...via[plain], ...(s.endsWith("!") && { wideOnly: true as const }) };
  });
const size = (rows: number, tall: number): View["size"] => ({ wide: [882, 36 + 84 * rows + 48 + 24], tall: [360, 34 + 72 * tall + 50 + 20] });

export const VIEWS: View[] = [
  {
    id: "overview", name: "The whole server", asks: "What are the main parts?", line: "Redis in one picture. A command comes in from the client, runs in the middle, and leaves as an answer. Changes go on to the disk and to other servers.", scope: ["server", "db", "kvobj", "encoding"], size: size(5.1, 10.4),
    frames: [frame("One Redis server", "engine", [[1, 0.3], [4, 5.1]], [[0, 1.5], [2, 8]], 11), { ...frame("On the disk", "disk", [[5, 3.9], [5, 5.1]], [[0, 9.2], [1, 9.2]]), right: true }, frame("Other servers", "servers", [[5, 0.3], [5, 2.7]], [[0, 10.4], [2, 10.4]])],
    boxes: [
      box("client", [0, 1.5], [1, 0], { label: "Client" }),
      box("server", [1, 0.3], [2, 1.5]), box("loop", [2, 0.3], [0, 1.5]), box("cron", [3, 0.3], [0, 2.6], { label: "Timer" }), box("config", [4, 0.3], [2, 2.6]),
      box("conn", [1, 1.5], [1, 1.5]), box("checks", [2, 1.5], [1, 2.6], { label: "Checks" }), box("call", [3, 1.5], [1, 3.7], { label: "Run the command" }), box("propagate", [4, 1.5], [2, 3.7]),
      box("reply", [1, 2.7], [0, 3.7]), box("maxmemory", [2, 2.7], [0, 4.8]), box("db", [3, 2.7], [1, 4.8]), box("aofbuf", [4, 2.7], [2, 4.8]),
      box("pubsub", [1, 3.9], [0, 6.95], { label: "Pub/Sub" }), box("eviction", [2, 3.9], [0, 5.9]), box("keytable", [3, 3.9], [1, 5.9], { label: "Main table" }), box("child", [4, 3.9], [2, 6.95], { label: "Child process" }),
      box("lua", [1, 5.1], [0, 8]), box("bio", [2, 5.1], [2, 8]), box("kvobj", [3, 5.1], [1, 6.95], { label: "Key and value" }), box("encoding", [4, 5.1], [1, 8]),
      box("sentinel", [5, 0.3], [0, 10.4]), box("replica", [5, 1.5], [1, 10.4]), box("cluster", [5, 2.7], [2, 10.4]),
      box("aoffiles", [5, 3.9], [1, 9.2], { label: "Append-only files" }), box("rdb", [5, 5.1], [0, 9.2], { label: "Snapshot" }),
    ],
    arrows: arrows("client>conn conn>checks checks>call call>db call>propagate call>reply! reply>client! propagate>aofbuf propagate>replica! aofbuf>aoffiles! loop>conn loop>cron checks>maxmemory! maxmemory>eviction eviction>keytable! db>keytable keytable>kvobj kvobj>encoding child>rdb! child>aoffiles! sentinel>replica pubsub>reply! server>loop!", {
      "call>reply": { wide: [[X(3) - 30, H(2.7)], [X(1) + 30, H(2.7)]] },
    }),
  },
  {
    id: "request", name: "Path of a command", asks: "What happens between question and answer?", line: "A command arrives as bytes, becomes a command, is checked and runs. The answer waits in a buffer until Redis sends it.", scope: ["server"], size: size(3.9, 7.7),
    frames: [frame("Reading", "access", [[1, 0.3], [2, 1.5]], [[0, 1.2], [1, 3.4]]), frame("Checking and running", "engine", [[3, 0.3], [5, 1.5]], [[1.99, 1.2], [2, 5.5]]), frame("The event loop", "engine", [[2, 2.7], [3, 3.9]], [[0, 6.6], [2, 6.6]])],
    boxes: [
      box("client", [0, 0.3], [0, 0]), box("listener", [0, 1.5], [1, 0]), box("conn", [1, 1.5], [1, 1.2]), box("querybuf", [1, 0.3], [0, 1.2]), box("resp", [2, 0.3], [0, 2.3]), box("iothreads", [2, 1.5], [1, 2.3]),
      box("table", [3, 0.3], [2, 1.2]), box("checks", [4, 0.3], [2, 2.3], { label: "Checks" }), box("acl", [5, 0.3], [2, 3.4], { label: "Rights (ACL)" }), box("call", [4, 1.5], [1, 3.4], { label: "Run the command" }), box("observe", [5, 1.5], [2, 4.5], { label: "Measuring" }), box("blocked", [3, 1.5], [2, 5.5]),
      box("reply", [1, 2.7], [0, 4.5]), box("before", [2, 2.7], [0, 6.6], { label: "Before waiting" }), box("loop", [2, 3.9], [1, 6.6]), box("cron", [3, 3.9], [2, 6.6], { label: "Timer" }), box("propagate", [4, 2.7], [1, 4.5]), box("bio", [5, 2.7], [2, 7.7]),
    ],
    arrows: arrows("client>querybuf client>listener listener>conn conn>querybuf! querybuf>resp iothreads>resp resp>table! table>checks checks>acl checks>call call>observe! call>blocked! call>propagate call>reply! before>reply! reply>client! loop>before! loop>cron", {
      "call>reply": { wide: [[X(4) - 30, H(2.7)], [X(1) + 34, H(2.7)]] }, "reply>client": { wide: [[G(1), Y(2.7)], [G(1), Y(0.95)], [X(0) + 40, Y(0.95)]] },
    }),
  },
  {
    id: "keyspace", name: "How a key is found", asks: "How does Redis get from a name to a value?", line: "A name leads through a hash table to one block of memory. It holds the name, and the value or the way to it.", scope: ["db", "kvobj", "encoding"], size: size(3.9, 7.7),
    frames: [frame("One database", "keyspace", [[1, 0.3], [2, 3.9]], [[0, 1.2], [2, 3.4]]), frame("The value", "types", [[4, 1.5], [5, 3.9]], [[0, 5.6], [2, 7.7]])],
    boxes: [
      box("call", [0, 0.3], [0, 0], { label: "Run the command" }), box("db", [0, 1.5], [1, 0]), box("cron", [0, 2.7], [2, 0], { label: "Timer" }),
      box("keytable", [1, 0.3], [1, 1.2], { label: "Main table" }), box("dict", [2, 0.3], [2, 1.2]), box("rehash", [2, 1.5], [2, 2.3], { label: "Rehashing" }), box("expires", [1, 1.5], [0, 1.2]), box("fieldttl", [1, 2.7], [0, 2.3], { label: "Field end times" }),
      box("lazyexpire", [2, 2.7], [2, 3.4]), box("activeexpire", [1, 3.9], [0, 3.4], { label: "Background expiry" }),
      box("kvobj", [3, 0.3], [1, 4.5], { label: "Key and value" }), box("clock", [4, 0.3], [2, 4.5], { label: "Use counter" }), box("encoding", [3, 2.7], [1, 5.6]), box("allocator", [5, 0.3], [0, 4.5], { label: "Allocator" }),
      box("sds", [4, 1.5], [0, 5.6], { label: "SDS text" }), box("listpack", [4, 2.7], [0, 6.65]), box("btree", [4, 3.9], [2, 6.65]), box("string", [5, 1.5], [0, 7.7]), box("hash", [5, 2.7], [1, 7.7]), box("zset", [5, 3.9], [2, 7.7]),
    ],
    arrows: arrows("call>db db>keytable db>expires! db>fieldttl! keytable>dict expires>dict! dict>rehash cron>rehash! cron>activeexpire! activeexpire>expires! activeexpire>fieldttl lazyexpire>expires! keytable>kvobj kvobj>clock kvobj>allocator kvobj>encoding encoding>sds encoding>listpack encoding>btree! string>sds! hash>listpack! zset>btree", {
      "cron>rehash": { wide: [[X(0), H(2.7)], [X(2), H(2.7)]] }, "activeexpire>expires": { wide: [[G(2) - 2, Y(3.9) - 10], [G(2) - 2, Y(1.5) + 10]] }, "keytable>kvobj": { wide: [[X(1), H(0.3) - 2], [X(3), H(0.3) - 2]] }, "kvobj>allocator": { wide: [[X(3), H(0.3) - 2], [X(5), H(0.3) - 2]] },
    }),
  },
  {
    id: "types", name: "Data types", asks: "Which form does each type take in memory?", line: "Above and below are the types that you use. Between them are the structures that Redis builds them from. Many types share the same few structures.", scope: ["encoding"], size: size(4.2, 7.9),
    frames: [frame("Structures in memory", "types", [[0, 1.6], [5, 2.8]], [[0, 1.3], [2, 5.7]])],
    boxes: [
      box("string", [0, 0.3], [0, 0]), box("list", [1, 0.3], [1, 0]), box("hash", [2, 0.3], [2, 0]), box("set", [3, 0.3], [2, 6.8]), box("zset", [4, 0.3], [1, 6.8]), box("stream", [5, 0.3], [0, 6.8]),
      box("sds", [0, 1.6], [0, 1.3], { label: "SDS text" }), box("quicklist", [1, 1.6], [1, 1.3]), box("listpack", [2, 1.6], [1, 2.4]), box("intset", [3, 1.6], [2, 5.7]), box("btree", [4, 1.6], [1, 4.6]), box("rax", [5, 1.6], [0, 4.6]),
      box("dict", [3, 2.8], [2, 2.4]), box("skiplist", [4, 2.8], [0, 3.5]), box("slices", [1, 2.8], [1, 3.5], { label: "Slices" }), box("hnsw", [5, 2.8], [2, 3.5], { label: "Graph (HNSW)" }),
      box("array", [1, 4.2], [0, 7.9]), box("vectorset", [5, 4.2], [1, 7.9]), box("modules", [3, 4.2], [2, 7.9]),
    ],
    arrows: arrows("string>sds list>quicklist list>listpack! hash>listpack! hash>dict! set>intset set>listpack! set>dict! zset>btree zset>skiplist! zset>listpack! stream>rax quicklist>listpack rax>listpack! btree>skiplist array>slices! vectorset>hnsw! modules>vectorset", {
      "hash>dict": { wide: [[X(2) + 34, H(1.6) + 2], [G(3), H(1.6) + 2], [G(3), Y(2.8)]] }, "set>dict": { wide: [[X(3) + 40, H(1.6) + 2], [G(4), H(1.6) + 2], [G(4), Y(2.8)]] },
      "zset>skiplist": { wide: [[X(4) + 40, H(1.6) + 2], [G(5), H(1.6) + 2], [G(5), Y(2.8)]] }, "zset>listpack": { wide: [[X(4) - 45, H(1.6) - 6], [X(2) + 40, H(1.6) - 6]] }, "rax>listpack": { wide: [[X(5), H(2.8)], [X(2), H(2.8)]] },
    }),
  },
  {
    id: "memory", name: "Memory", asks: "How does memory stay within its limit?", line: "Three things keep memory in bounds: expiry removes old keys, eviction makes room at the limit, and the allocator gives blocks out again.", scope: ["server", "db", "kvobj"], size: size(3.9, 7.7),
    frames: [frame("At the limit", "memory", [[1, 0.3], [4, 0.3]], [[0, 1.2], [2, 1.2]]), frame("Keys with an end", "memory", [[0, 2.7], [1, 3.9]], [[0, 3.4], [1, 4.5]]), frame("Getting blocks back", "memory", [[3, 1.5], [5, 3.9]], [[1, 5.6], [2, 7.7]])],
    boxes: [
      box("checks", [0, 0.3], [1, 0], { label: "Checks" }), box("maxmemory", [1, 0.3], [0, 1.2]), box("eviction", [2, 0.3], [1, 1.2]), box("clock", [3, 0.3], [2, 1.2], { label: "Use counter" }), box("clientmem", [4, 0.3], [2, 0], { label: "Client memory" }), box("reply", [5, 0.3], [2, 2.3], { label: "Reply buffers" }),
      box("keytable", [2, 1.5], [1, 2.3], { label: "Main table" }), box("expires", [1, 1.5], [0, 2.3]), box("kvobj", [2, 2.7], [2, 3.4], { label: "Key and value" }),
      box("lazyexpire", [0, 2.7], [1, 3.4]), box("activeexpire", [1, 2.7], [0, 3.4], { label: "Background expiry" }), box("cron", [0, 3.9], [0, 5.6], { label: "Timer" }), box("fieldttl", [1, 3.9], [0, 4.5], { label: "Field end times" }),
      box("lazyfree", [3, 1.5], [1, 5.6]), box("bio", [4, 1.5], [2, 5.6]), box("allocator", [4, 2.7], [2, 6.65], { label: "Allocator" }), box("defrag", [4, 3.9], [1, 7.7], { label: "Active defrag" }),
    ],
    arrows: arrows("checks>maxmemory maxmemory>eviction eviction>clock eviction>keytable eviction>expires! eviction>lazyfree! clientmem>reply! checks>clientmem! keytable>kvobj! lazyexpire>expires! activeexpire>expires activeexpire>fieldttl cron>activeexpire! lazyfree>bio bio>allocator kvobj>allocator! allocator>defrag defrag>kvobj!", {
      "checks>clientmem": { wide: [[X(0), H(0.3) - 6], [X(4), H(0.3) - 6]] }, "lazyexpire>expires": { wide: [[X(0), Y(1.5)]] },
    }),
  },
  {
    id: "disk", name: "Saving to disk", asks: "How do the data survive a restart?", line: "Two ways lead to the disk. The log writes down each change. The snapshot stores everything at one moment. At the next start, Redis reads one of them.", scope: ["server", "db"], size: size(3.9, 7.7),
    frames: [frame("The log", "disk", [[1, 0.3], [3, 1.5]], [[0, 1.2], [1, 3.4]]), frame("The snapshot", "disk", [[1, 2.7], [3, 2.7]], [[0, 4.5], [1, 5.6]]), frame("On the disk", "disk", [[5, 0.9], [5, 2.7]], [[2, 2.3], [2, 5.6]])],
    boxes: [
      box("call", [0, 0.3], [0, 0], { label: "Run the command" }), box("propagate", [1, 0.3], [1, 0]), box("aofbuf", [2, 0.3], [1, 1.2]), box("fsync", [3, 0.3], [0, 1.2], { label: "fsync" }), box("bio", [4, 0.3], [0, 2.3]), box("before", [2, 1.5], [2, 1.2], { label: "Before waiting" }),
      box("cron", [0, 1.5], [0, 3.4], { label: "Timer" }), box("rewrite", [3, 1.5], [1, 3.4]), box("child", [3, 2.7], [1, 4.5], { label: "Child process" }), box("saverules", [1, 2.7], [0, 4.5]),
      box("aoffiles", [5, 0.9], [2, 2.3], { label: "Append-only files" }), box("rdb", [5, 2.7], [2, 5.6], { label: "Snapshot" }), box("loading", [4, 3.9], [1, 6.65]), box("db", [2, 3.9], [1, 7.7]),
    ],
    arrows: arrows("call>propagate propagate>aofbuf aofbuf>fsync fsync>bio fsync>aoffiles! aofbuf>aoffiles before>aofbuf cron>rewrite! cron>saverules rewrite>child saverules>child child>rdb child>aoffiles! aoffiles>loading! rdb>loading loading>db", {
      "aofbuf>aoffiles": { wide: [[X(2) + 30, H(1.5) + 2], [G(5) - 8, H(1.5) + 2]] }, "fsync>aoffiles": { wide: [[X(3), H(0.3) - 6], [X(5), H(0.3) - 6]] }, "cron>rewrite": { wide: [[G(1), H(2.7) - 4], [X(3) - 40, H(2.7) - 4]] }, "aoffiles>loading": { wide: [[G(5), Y(0.9) + 40], [G(5), Y(3.9) - 40]] },
    }),
  },
  {
    id: "copies", name: "Copies and Sentinel", asks: "What happens when a server fails?", line: "A primary sends each change to its replicas. Sentinels watch them all, agree when the primary is gone, and make a replica the new one.", scope: ["server"], size: size(4.2, 6.9),
    frames: [frame("Primary", "servers", [[1, 0.3], [2, 1.5]], [[0, 1.2], [1, 2.3]]), frame("Coming back", "servers", [[3, 0.3], [3, 1.5]], [[2, 1.2], [2, 2.3]]), frame("Replicas", "servers", [[4.4, 0.3], [4.4, 1.5]], [[0, 3.5], [2, 3.5]]), frame("Sentinels", "servers", [[0, 3], [2, 4.2]], [[0, 4.7], [2, 5.8]])],
    boxes: [
      box("client", [0, 0.3], [1, 0]), box("wait", [0, 1.5], [2, 0], { label: "WAIT" }), box("primary", [1, 0.3], [0, 1.2]), box("replid", [2, 0.3], [1, 1.2], { label: "ID and offset" }), box("backlog", [2, 1.5], [1, 2.3], { label: "Backlog" }),
      box("fullsync", [3, 0.3], [2, 1.2]), box("psync", [3, 1.5], [2, 2.3], { label: "PSYNC" }), box("replica", [4.4, 0.3], [0, 3.5], { label: "Replica 1" }), box("replica2", [4.4, 1.5], [2, 3.5], { part: "replica", label: "Replica 2" }),
      box("s1", [0, 3], [0, 4.7], { part: "sentinel", label: "Sentinel 1" }), box("s2", [1, 3], [1, 4.7], { part: "sentinel", label: "Sentinel 2" }), box("s3", [2, 3], [2, 4.7], { part: "sentinel", label: "Sentinel 3" }),
      box("quorum", [1, 4.2], [1, 5.8]), box("leader", [2, 4.2], [2, 5.8]), box("failover", [4.4, 4.2], [1, 6.9]),
    ],
    arrows: arrows("client>primary client>wait wait>replica2! primary>replid primary>backlog primary>replica primary>replica2! replica2>psync psync>backlog psync>fullsync fullsync>replica! s2>primary! s1>quorum s2>quorum s3>quorum quorum>leader leader>failover failover>replica2!", {
      "primary>replica": { wide: [[X(1), H(0.3) - 6], [X(4.4), H(0.3) - 6]] }, "primary>replica2": { wide: [[X(1) - 20, H(2.7) - 2], [X(4.4) - 30, H(2.7) - 2]] }, "wait>replica2": { wide: [[X(0), H(2.7) + 14], [X(4.4) + 10, H(2.7) + 14]] },
    }),
  },
  {
    id: "cluster", name: "Cluster", asks: "How do many servers share the keys?", line: "Every key belongs to a slot, and every slot to one primary. The servers watch each other, and clients find the right one themselves.", scope: ["cluster", "server"], size: size(4.2, 5.8),
    frames: [frame("Three primaries, each with a replica", "servers", [[2, 0.3], [4, 1.5]], [[0, 2.4], [2, 3.5]]), frame("When a server fails", "servers", [[2, 4.2], [4, 4.2]], [[0, 5.8], [2, 5.8]])],
    boxes: [
      box("cclient", [0, 0.3], [0, 0]), box("cluster", [0, 1.5], [2, 0]), box("slots", [1, 1.5], [1, 0]), box("redirect", [1, 0.3], [0, 1.1]), box("asm", [5, 0.3], [2, 1.1], { label: "Moving slots" }),
      box("a", [2, 0.3], [0, 2.4], { part: "node", label: "Server A" }), box("b", [3, 0.3], [1, 2.4], { part: "node", label: "Server B" }), box("c", [4, 0.3], [2, 2.4], { part: "node", label: "Server C" }),
      box("ra", [2, 1.5], [0, 3.5], { part: "replica", label: "Replica of A" }), box("rb", [3, 1.5], [1, 3.5], { part: "replica", label: "Replica of B" }), box("rc", [4, 1.5], [2, 3.5], { part: "replica", label: "Replica of C" }),
      box("bus", [2, 3, 3], [0, 4.6, 3]), box("failflag", [2, 4.2], [0, 5.8]), box("election", [3, 4.2], [1, 5.8], { label: "Election" }), box("epoch", [4, 4.2], [2, 5.8]),
    ],
    arrows: arrows("cclient>slots cclient>a! a>redirect! redirect>cclient cluster>slots a>ra b>rb c>rc bus>failflag failflag>election election>epoch asm>c c>bus! b>bus! a>bus! election>rb!", {
      "cclient>a": { wide: [[X(0), H(0.3) - 6], [X(2), H(0.3) - 6]] }, "a>bus": { wide: [[G(2) + 4, Y(0.3) + 30], [G(2) + 4, H(3) - 4], [X(2) - 20, H(3) - 4]] }, "b>bus": { wide: [[G(3) + 0, Y(0.9)], [G(3) + 0, H(3) - 4], [G(3) + 30, H(3) - 4]] }, "c>bus": { wide: [[G(5), Y(0.3) + 14], [G(5), H(3) - 4], [X(4) + 30, H(3) - 4]] }, "election>rb": { wide: [[X(3), H(4.2) + 4], [G(5) + 14, H(4.2) + 4], [G(5) + 14, H(3) - 14], [X(3), H(3) - 14]] },
    }),
  },
  {
    id: "programs", name: "Scripts and messages", asks: "What can run inside Redis, and how do programs hear from each other?", line: "Above are the ways to run several steps in one go. Below are the ways to pass messages on.", scope: ["server"], size: size(3.9, 6.8),
    frames: [frame("Several steps in one go", "programs", [[1, 0.3], [4, 0.3]], [[0, 1.2], [2, 2.3]]), frame("Messages", "programs", [[1, 2.7], [4, 3.9]], [[0, 4.6], [2, 5.7]])],
    boxes: [
      box("client", [0, 1.5], [1, 0], { label: "Client" }), box("multi", [1, 0.3], [0, 1.2], { label: "MULTI and EXEC" }), box("lua", [2, 0.3], [1, 1.2]), box("functions", [3, 0.3], [2, 1.2]), box("modules", [4, 0.3], [2, 2.3]), box("watch", [1, 1.5], [0, 2.3]),
      box("call", [3, 1.5], [1, 3.4], { label: "Run the command" }), box("propagate", [5, 1.5], [2, 3.4]), box("events", [3, 2.7], [1, 4.6]), box("tracking", [4, 2.7], [2, 4.6]), box("pubsub", [2, 2.7], [0, 4.6]), box("reply", [1, 2.7], [0, 5.7], { label: "Reply buffers" }),
      box("stream", [4, 3.9], [2, 5.7]), box("groups", [3, 3.9], [1, 5.7]), box("blocked", [2, 3.9], [1, 6.8]),
    ],
    arrows: arrows("client>multi client>lua! watch>multi multi>call! lua>call functions>lua modules>call! call>propagate! call>events call>tracking! events>pubsub pubsub>reply reply>client! tracking>reply! call>stream! groups>stream groups>blocked", {
      "multi>call": { wide: [[X(1) + 40, H(1.5) - 8], [X(3) - 40, H(1.5) - 8]] }, "client>lua": { wide: [[X(0) - 20, H(0.3) - 6], [X(2), H(0.3) - 6]] }, "tracking>reply": { wide: [[X(4), H(3.9)], [X(1) + 20, H(3.9)]] }, "call>stream": { wide: [[X(3) + 45, H(2.7) + 2], [G(5), H(2.7) + 2], [G(5), H(3.9) - 6]] },
    }),
  },
];
