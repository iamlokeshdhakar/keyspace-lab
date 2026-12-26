import ready from "./ready.generated.json";

/**
 * The whole learning path. A lesson is ready when content/ has a file for it, and only then gets an
 * `id` here. All lessons are there. One without a file would be shown as not ready, instead of as an empty page.
 */
export interface LessonStub {
  id?: string;
  title: string;
  /** Not in the original brief; added while reading the source and the docs. */
  added?: boolean;
}
export interface Module {
  n: number;
  slug: string;
  title: string;
  summary: string;
  lab: string;
  labIds: string[];
  lessons: LessonStub[];
}
export interface Level {
  n: number;
  title: string;
  audience: "Beginner" | "Intermediate" | "Advanced" | "Expert";
  modules: Module[];
}

type L = [string, string] | { added: [string, string] };
const READY = new Set(ready);
const lessons = (xs: L[]): LessonStub[] =>
  xs.map((x) => {
    const [id, title] = Array.isArray(x) ? x : x.added;
    return { ...(READY.has(id) ? { id } : {}), title, ...(Array.isArray(x) ? {} : { added: true }) };
  });
const mod = (n: number, slug: string, title: string, summary: string, lab: string, labIds: string[], ls: L[]): Module => ({ n, slug, title, summary, lab, labIds, lessons: lessons(ls) });

export const LEVELS: Level[] = [
  {
    n: 1,
    title: "Start here: the basics",
    audience: "Beginner",
    modules: [
      mod(1, "understanding-redis", "Understanding Redis", "What Redis is, how it differs from other databases, and when it is the wrong choice.", "One application, three designs", ["visits", "anatomy", "fit", "architectures"], [
        ["what-is-redis", "What is Redis?"],
        { added: ["server-anatomy", "What is inside a running Redis server"] },
        ["redis-vs-others", "Redis, PostgreSQL and Memcached compared"],
        { added: ["where-redis-fits", "When to use Redis, and when not to"] },
        ["cache-or-primary", "Redis as a cache, or as the main database"],
      ]),
      mod(2, "running-redis", "Installing and running Redis", "Start a Redis server, send it commands and read its replies.", "Terminal, start and stop, message inspector", ["terminal", "lifecycle", "resp"], [
        ["run-a-server", "Install and start Redis"],
        { added: ["redis-cli", "Talk to Redis: redis-cli and connections"] },
        ["first-commands", "Your first ten commands"],
        { added: ["server-settings", "Change the settings of a server"] },
        { added: ["server-lifecycle", "From start to stop: the life of a server"] },
        ["resp-wire-format", "How Redis and its clients talk: RESP"],
      ]),
      mod(3, "command-execution", "Command execution", "What Redis does from the moment a command arrives until the reply is sent.", "The journey of a command, its checks and buffers, the event loop", ["journey", "buffers", "checks", "turn", "event-loop"], [
        ["command-journey", "What happens when you send a command"],
        { added: ["receive-and-read", "How Redis receives and reads a command"] },
        { added: ["check-a-command", "Look up and check: may this command run?"] },
        { added: ["run-and-reply", "Run the command and send the answer"] },
        { added: ["client-connections", "Connections: from hello to goodbye"] },
        ["event-loop-basics", "The event loop: one worker, many clients"],
        { added: ["file-and-time-events", "File events and time events"] },
      ]),
    ],
  },
  {
    n: 2,
    title: "How Redis stores each type of data",
    audience: "Intermediate",
    modules: [
      mod(4, "strings", "Strings", "How Redis keeps text and numbers in memory, and what that costs.", "String memory map, blocks of memory", ["string", "block"], [
        { added: ["strings-basics", "What a Redis string is, and what you can do with it"] },
        ["strings-sds", "How Redis stores text: SDS"],
        { added: ["strings-memory", "Length and room: how much memory a text gets"] },
        ["strings-encodings", "Three ways to store a string: int, embstr and raw"],
        { added: ["strings-numbers", "Whole numbers: INCR, DECR and the form int"] },
        ["strings-counters", "Count with a time limit"],
      ]),
      mod(5, "lists", "Lists", "How Redis keeps values in order and adds to both ends quickly.", "List viewer, the way to one value", ["list", "list-walk"], [
        { added: ["lists-basics", "What a Redis list is, and what you can do with it"] },
        ["lists-listpack", "Small lists: the listpack"],
        ["lists-quicklist", "Long lists: the quicklist"],
        { added: ["lists-cost", "What a list costs: time and memory"] },
        { added: ["lists-queue", "A queue that loses no job"] },
      ]),
      mod(6, "hashes", "Hashes", "How Redis stores many small fields under one key.", "Hash and rehash viewer, from a name to a bucket, many keys or a few hashes", ["hash", "bucket", "pack"], [
        { added: ["hashes-basics", "What a Redis hash is, and what you can do with it"] },
        ["hashes-small", "Small hashes, and when they change form"],
        ["hashes-table", "Big hashes: how Redis finds a field"],
        { added: ["hashes-rehash", "How the hash table grows"] },
        { added: ["hashes-cost", "What a hash costs: time and memory"] },
        { added: ["hashes-compact", "Compact hashes: field names stored once"] },
        { added: ["hashes-field-ttl", "Field expiration: a TTL inside a hash"] },
      ]),
      mod(7, "sets", "Sets", "How Redis stores groups without repeats, and how it finds what two groups share.", "Set viewer, search in a sorted row", ["set", "row-search"], [
        { added: ["sets-basics", "What a Redis set is, and what you can do with it"] },
        ["sets-encodings", "Three ways to store a set"],
        { added: ["sets-intset", "Sets of numbers: the intset"] },
        ["sets-algebra", "Combining sets"],
        { added: ["sets-cost", "What a set costs: time and memory"] },
        { added: ["sets-member-ttl", "Member expiration: a TTL inside a set"] },
      ]),
      mod(8, "sorted-sets", "Sorted sets", "How Redis keeps members in order of their score, as in a list of high scores.", "Sorted set viewer, reading a part of the list, inside a B+ tree, parts of a list, inside a B+ tree", ["skiplist", "read-range", "zset-tree"], [
        { added: ["zset-basics", "What a sorted set is, and what you can do with it"] },
        { added: ["zset-forms", "Small and large sorted sets"] },
        ["zset-skiplist", "The skip list: how Redis keeps things sorted"],
        ["zset-dual", "Why a sorted set is stored twice"],
        ["zset-ranks", "Finding a rank: jumps that know their length"],
        { added: ["zset-ranges", "Reading a part of the list, page by page"] },
        { added: ["zset-btree", "The B+ tree of Redis 8.12"] },
        { added: ["zset-cost", "What a sorted set costs: time and memory"] },
      ]),
      mod(9, "other-types", "Other data types", "Streams, bitmaps, places on a map, JSON documents, vectors and more: what each is good for.", "One lab for each type", ["model", "bitmap", "hll", "geo", "stream", "json", "sketch", "array", "vector", "timeseries"], [
        { added: ["choosing-a-type", "Choose a type and name a key"] },
        ["bitmaps", "Bitmaps: one bit for each user"],
        { added: ["bitfields", "Bitfields: many small counters in one key"] },
        ["hyperloglog", "HyperLogLog: count millions in 12 KB"],
        ["geo", "Geospatial: places near you"],
        { added: ["streams-basics", "Streams: a log that everybody can read"] },
        ["streams-structure", "Inside a stream: blocks, deleting and trimming"],
        ["json", "JSON: change one part of a document"],
        ["probabilistic", "Bloom and cuckoo filters: seen before?"],
        { added: ["sketch-counts", "Count-min sketch and top-k: how often?"] },
        { added: ["arrays", "Arrays: find a value by its position"] },
        { added: ["vector-sets", "Vector sets: find similar things"] },
        { added: ["time-series", "Time series: numbers over time"] },
      ]),
    ],
  },
  {
    n: 3,
    title: "Memory",
    audience: "Intermediate",
    modules: [
      mod(10, "memory", "Memory architecture", "How many bytes a key really needs, and why the server can use more memory than your data.", "Memory ledger", ["memory"], [
        ["memory-key-cost", "How much memory one key needs"],
        { added: ["memory-estimate", "How much memory will your data need?"] },
        ["memory-fragmentation", "Why Redis can use more memory than your data"],
        ["memory-info", "Reading INFO memory and MEMORY DOCTOR"],
        ["memory-defrag", "Active defragmentation: moving data together"],
      ]),
      mod(11, "eviction", "Eviction policies", "What Redis does when it reaches its memory limit.", "Eviction arena", ["eviction"], [
        ["eviction-policies", "When memory is full: eviction"],
        { added: ["eviction-ttl", "Keys that may go, and keys that must stay"] },
        ["eviction-sampling", "How Redis picks which keys to remove"],
        { added: ["eviction-lfu", "LRU or LFU: last used, or often used?"] },
        { added: ["eviction-running", "Living with a full cache"] },
      ]),
      mod(12, "expiration", "Expiration and the keyspace", "What happens to a key when its time is over.", "Expiry timeline", ["expiration"], [
        { added: ["expiration-commands", "Giving a key an end: EXPIRE and TTL"] },
        ["expiration-lazy-active", "How expired keys are removed"],
        { added: ["expiration-messages", "A message when a key expires"] },
        ["expiration-in-practice", "Using expiry in a real system"],
      ]),
    ],
  },
  {
    n: 4,
    title: "Saving data to disk",
    audience: "Intermediate",
    modules: [
      mod(13, "rdb", "RDB snapshots", "How Redis saves all its data to one file, and what a crash can still lose.", "Snapshot and crash", ["rdb"], [
        { added: ["rdb-basics", "What is a snapshot?"] },
        ["rdb-snapshots", "Saving while the data changes: fork and copy-on-write"],
        { added: ["rdb-loss", "How much can a crash lose?"] },
        { added: ["rdb-file", "What is in the file dump.rdb?"] },
        ["rdb-recovery", "Restarting from a snapshot"],
      ]),
      mod(14, "aof", "The append-only file", "How Redis writes down every change, and how safe your last write is.", "AOF durability bench", ["aof"], [
        ["aof-write-path", "The append-only file: saving every change"],
        { added: ["aof-fsync", "How often to the disk? The setting appendfsync"] },
        { added: ["aof-log", "What does Redis write into the log?"] },
        ["aof-rewrite", "Keeping the append-only file small"],
        { added: ["aof-repair", "When the log is damaged"] },
      ]),
      mod(15, "rdb-vs-aof", "RDB, AOF or both", "How to choose between the two ways of saving data, or use both.", "Persistence chooser", ["durability"], [
        ["persistence-compare", "Comparing recovery time, loss and overhead"],
        ["persistence-both", "Running RDB and AOF together"],
        ["persistence-backups", "Backups you have actually restored"],
      ]),
    ],
  },
  {
    n: 5,
    title: "One server, many clients",
    audience: "Advanced",
    modules: [
      mod(16, "networking", "Networking", "How commands and answers travel, and what slows them down.", "Round trip visualizer", ["network"], [
        ["net-connections", "Pools and shared connections"],
        ["net-pipelining", "Pipelining and round trips"],
        { added: ["net-large-replies", "Big answers and slow lines"] },
        ["net-buffers", "Client buffers and backpressure"],
        ["net-blocking", "Commands that wait"],
        { added: ["net-client-caching", "RESP3 and client-side caching"] },
      ]),
      mod(17, "concurrency", "Event loop and concurrency", "Why one slow command makes everyone wait, and what the extra threads do.", "Main thread timeline", ["event-loop"], [
        ["loop-head-of-line", "One slow command makes everyone wait"],
        { added: ["loop-long-jobs", "Cut a long job into steps"] },
        { added: ["loop-background", "Jobs beside the main thread"] },
        ["loop-io-threads", "I/O threads: help with the network"],
      ]),
    ],
  },
  {
    n: 6,
    title: "Measuring speed and fixing slow systems",
    audience: "Advanced",
    modules: [
      mod(18, "benchmarking", "Performance and benchmarking", "How to measure the speed of Redis without fooling yourself.", "Workload playground", ["workload"], [
        ["perf-latency", "Latency, throughput and percentiles"],
        ["perf-benchmark", "redis-benchmark: measure it right"],
        { added: ["perf-limits", "What is full: processor, memory or network?"] },
        ["perf-slowlog", "The slow log and INFO commandstats"],
        { added: ["perf-monitor", "LATENCY DOCTOR, MONITOR and watching a server"] },
        { added: ["perf-hotkeys", "Find the keys that cost the most"] },
      ]),
      mod(19, "performance-problems", "Performance problems", "Very big keys, very busy keys and sudden rushes: how to spot them and fix them.", "Incident room", ["incident", "stampede"], [
        ["problem-big-keys", "Big keys"],
        ["problem-hot-keys", "Hot keys"],
        ["problem-stampede", "Cache stampede: everybody at once"],
        { added: ["problem-avalanche", "Avalanche and penetration"] },
        ["problem-connections", "No free connections"],
        { added: ["problem-overload", "Slow scripts, a full processor, a full network"] },
        ["problem-incident", "Find the cause: a call at night"],
      ]),
    ],
  },
  {
    n: 7,
    title: "Copies on other servers",
    audience: "Advanced",
    modules: [
      mod(20, "replication", "Replication", "How a second server keeps a copy of the data, and what happens when the first one stops.", "Replication bench", ["replication"], [
        { added: ["replication-basics", "Primary and replica"] },
        ["replication-psync", "PSYNC: how a replica catches up"],
        { added: ["replication-fullsync", "Full sync: copy everything"] },
        { added: ["replication-lag", "Read from replicas, and live with the lag"] },
        ["replication-failover", "When the primary stops: failover"],
        { added: ["replication-wait", "WAIT and WAITAOF: is it safe?"] },
      ]),
      mod(21, "sentinel", "Sentinel", "A helper program that notices a stopped server and puts a replica in its place.", "Sentinel simulator", ["sentinel"], [
        { added: ["sentinel-basics", "Why you need Sentinel"] },
        ["sentinel-down", "Is it really down?"],
        ["sentinel-failover", "Vote, and choose a new primary"],
        { added: ["sentinel-clients", "How programs find the new primary"] },
        ["sentinel-split-brain", "Two primaries at once"],
      ]),
    ],
  },
  {
    n: 8,
    title: "Sharing data between servers",
    audience: "Advanced",
    modules: [
      mod(22, "cluster", "Cluster architecture", "How several servers share the keys, and how a client finds the right one.", "Cluster board", ["cluster", "gossip", "slot-migration"], [
        ["cluster-slots", "How a cluster decides where a key lives"],
        { added: ["cluster-start", "Start a small cluster"] },
        ["cluster-redirects", "MOVED: the key lives on another server"],
        { added: ["cluster-ask", "ASK: while a slot is moving"] },
        ["cluster-bus", "How the servers talk to each other"],
        { added: ["cluster-slot-migration", "Move whole slots in one go"] },
      ]),
      mod(23, "cluster-failover", "Cluster replication and failover", "How a cluster decides that a server is gone, and who takes over.", "Partition simulator", ["partition", "gossip"], [
        ["cluster-failure-detection", "Which server is down?"],
        ["cluster-election", "A replica takes over"],
        ["cluster-coverage", "When does a cluster stop answering?"],
        { added: ["cluster-limits", "What a cluster doesn't promise"] },
      ]),
      mod(24, "scaling", "Scaling Redis", "When to use a bigger server, more servers, or neither.", "Growing application", ["growth"], [
        { added: ["scale-up-or-out", "A bigger server, or more servers?"] },
        ["scale-capacity", "What is full first?"],
        ["scale-read-replicas", "Read from replicas"],
        { added: ["scale-client-sharding", "Share the keys without a cluster"] },
        ["scale-resharding", "When more servers don't help"],
      ]),
    ],
  },
  {
    n: 9,
    title: "Transactions, scripts, messages and search",
    audience: "Advanced",
    modules: [
      mod(25, "transactions", "Transactions and atomicity", "How to make several changes as one step.", "Two clients, one balance", ["transactions"], [
        ["tx-multi", "MULTI and EXEC: several commands as one"],
        ["tx-watch", "WATCH: has somebody changed it?"],
        { added: ["tx-scripts", "One script instead of many commands"] },
        ["tx-guarantees", "What a transaction promises"],
      ]),
      mod(26, "scripting", "Lua and Functions", "How to run small programs inside Redis, next to the data.", "Script bench", ["script"], [
        ["lua-eval", "Your first script: EVAL"],
        { added: ["lua-cache", "Send a script only once: EVALSHA"] },
        ["lua-functions", "Functions: scripts with a name"],
        { added: ["lua-slow", "When a script never ends"] },
        ["lua-cluster", "Scripts in a cluster"],
      ]),
      mod(27, "messaging", "Pub/Sub and Streams", "Two ways to send messages: only to those who listen now, or kept for later.", "One message, two transports", ["messaging"], [
        ["pubsub", "Pub/Sub and its limits"],
        ["streams-groups", "Streams and consumer groups"],
        { added: ["streams-keep", "How long do entries stay?"] },
        ["streams-recovery", "Pending entries and recovery"],
        { added: ["pubsub-sharded", "Sharded Pub/Sub"] },
      ]),
      mod(28, "search", "Search and retrieval", "How to find data by its content, not only by its key.", "Search bench", ["search"], [
        { added: ["search-index", "An index over your hashes and JSON"] },
        { added: ["search-query", "Querying, scoring and aggregating"] },
        { added: ["search-vectors", "Vector and hybrid search"] },
        { added: ["search-semantic", "Semantic caching and retrieval"] },
      ]),
    ],
  },
  {
    n: 10,
    title: "Building and running real systems",
    audience: "Advanced",
    modules: [
      mod(29, "caching", "Caching architectures", "The main ways to use Redis in front of a slower database, and how to keep the copy correct.", "Cache strategy lab", ["cache-strategy", "stampede"], [
        ["cache-strategies", "Read and write strategies"],
        ["cache-invalidation", "Invalidation and consistency"],
        ["cache-stampedes", "Stampedes, negative caching and warming"],
      ]),
      mod(30, "building-systems", "Building systems with Redis", "How to get from a requirement to a working design.", "Who is watching?", ["watching", "model"], [
        { added: ["design-method", "From a requirement to a data model"] },
      ]),
      mod(31, "locks", "Distributed locks", "How to let only one program at a time do a job, and where that can go wrong.", "Lock contention lab", ["lock"], [
        ["lock-basics", "SET NX and safe release"],
        ["lock-fencing", "Leases, pauses and fencing tokens"],
        ["lock-redlock", "Redlock and the arguments about it"],
      ]),
      mod(32, "operations", "Production operations", "Settings, security, monitoring and upgrades.", "Operations room", ["operations"], [
        ["ops-config", "Configuration and dangerous commands"],
        ["ops-security", "ACLs, TLS and network isolation"],
        ["ops-monitoring", "Monitoring and alerts"],
        ["ops-upgrades", "Upgrades and incident response"],
      ]),
    ],
  },
  {
    n: 11,
    title: "Reading the Redis source code",
    audience: "Expert",
    modules: [
      mod(33, "source-startup", "Startup and the main loop", "Where the program starts, and the loop that runs everything.", "Annotated walkthrough", ["source"], [
        ["src-tree", "Reading the source tree"],
        ["src-init", "Server initialization"],
        ["src-ae", "ae.c line by line"],
        ["src-call", "Command tables and call()"],
        { added: ["src-modules", "How modules plug in"] },
      ]),
      mod(34, "source-structures", "Structures in C", "How strings, tables, sorted sets and lists are written in C.", "Annotated walkthrough", ["source"], [
        ["src-objects", "kvobj and sds"],
        ["src-dict", "dict and kvstore"],
        ["src-zset", "The skip list and the B+ tree"],
        ["src-listpack", "quicklist and listpack"],
      ]),
      mod(35, "source-systems", "Subsystems in C", "How expiry, saving, replication and clusters are written in C.", "Annotated walkthrough", ["source"], [
        ["src-expire-evict", "Expiry and eviction"],
        ["src-persistence", "RDB and AOF"],
        ["src-replication", "Replication"],
        ["src-cluster", "Cluster"],
      ]),
    ],
  },
];

export const MODULES: Module[] = LEVELS.flatMap((l) => l.modules);
export const READY_LESSONS = MODULES.flatMap((m) => m.lessons.filter((l) => l.id).map((l) => ({ id: l.id as string, title: l.title, module: m })));
export const isReady = (m: Module) => m.lessons.some((l) => l.id);
export const levelOf = (m: Module) => LEVELS.find((l) => l.modules.includes(m)) as Level;
export function lessonContext(id: string) {
  const i = READY_LESSONS.findIndex((l) => l.id === id);
  return i === -1 ? null : { ...READY_LESSONS[i], index: i, prev: READY_LESSONS[i - 1] ?? null, next: READY_LESSONS[i + 1] ?? null };
}
