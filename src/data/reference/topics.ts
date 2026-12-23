/** Ideas that people look up, and where this site and the official docs explain them. `doc` is a path under redis.io/docs/latest/. */
export interface Topic {
  t: string;
  what: string;
  lesson: string;
  lab?: string;
  doc: string;
}
export interface TopicGroup {
  title: string;
  items: Topic[];
}
const t = (name: string, what: string, lesson: string, doc: string, lab?: string): Topic => ({ t: name, what, lesson, doc, ...(lab ? { lab } : {}) });
const OSS = "operate/oss_and_stack/";
export const TOPICS: TopicGroup[] = [
  {
    title: "Getting around",
    items: [
      t("Install and start", "Install Redis, start the server and save your first key", "run-a-server", `${OSS}install/`, "terminal"),
      t("redis-cli", "The program in which you type commands and see the replies", "redis-cli", "develop/tools/cli/", "terminal"),
      t("RESP protocol", "The exact bytes that a client and the server send to each other", "resp-wire-format", "develop/reference/protocol-spec/", "resp"),
      t("Client libraries", "Ready-made code that connects your programming language to Redis", "net-connections", "develop/clients/"),
      t("Key names", "How to name keys so that you, and a cluster, can work with them", "choosing-a-type", "develop/using-commands/keyspace/", "model"),
      t("Choosing a data type", "Which type of value fits which task", "choosing-a-type", "develop/data-types/compare-data-types/", "model"),
    ],
  },
  {
    title: "Data types",
    items: [
      t("Strings", "A text, a number or any other bytes, up to 512 MB", "strings-basics", "develop/data-types/strings/", "string"),
      t("Lists", "Values in order. Adding and removing at both ends is quick.", "lists-basics", "develop/data-types/lists/", "list"),
      t("Hashes", "Several named fields under one key, for example a user's name and city", "hashes-basics", "develop/data-types/hashes/", "hash"),
      t("Sets", "A group of values with no order and no repeats", "sets-basics", "develop/data-types/sets/", "set"),
      t("Sorted sets", "Members with a number (the score), always kept in order of that number", "zset-basics", "develop/data-types/sorted-sets/", "skiplist"),
      t("Bitmaps", "One bit for each user or thing, for example: was this user here today?", "bitmaps", "develop/data-types/strings/bitmaps/", "bitmap"),
      t("Bitfields", "Many small numbers packed into one string", "bitfields", "develop/data-types/strings/bitfields/", "bitmap"),
      t("HyperLogLog", "Counts how many different things it has seen. It is almost exact and needs at most 12 KB.", "hyperloglog", "develop/data-types/probabilistic/hyperloglogs/", "hll"),
      t("Geospatial", "Stores places, and finds distances and what is near", "geo", "develop/data-types/geospatial/", "geo"),
      t("Streams", "A list of events that grows at the end. Groups of programs can share the work.", "streams-basics", "develop/data-types/streams/", "stream"),
      t("JSON", "Documents with named parts. You can change one part without sending the whole document.", "json", "develop/data-types/json/", "json"),
      t("Arrays", "Values at numbered positions. Positions may stay empty.", "arrays", "develop/data-types/arrays/", "array"),
      t("Bloom filter", "Tells you whether an item was certainly never added, or probably was. It needs very little memory.", "probabilistic", "develop/data-types/probabilistic/bloom-filter/", "sketch"),
      t("Cuckoo filter", "Like a Bloom filter, but you can also delete items", "probabilistic", "develop/data-types/probabilistic/cuckoo-filter/", "sketch"),
      t("Count-min sketch", "Estimates how often each item was seen, in a fixed amount of memory", "sketch-counts", "develop/data-types/probabilistic/count-min-sketch/", "sketch"),
      t("Top-K", "Keeps a list of the items that were seen most often", "sketch-counts", "develop/data-types/probabilistic/top-k/", "sketch"),
      t("t-digest", "Estimates percentiles, for example how slow the slowest 1% is, without storing every value", "perf-latency", "develop/data-types/probabilistic/t-digest/", "workload"),
      t("Time series", "Measurements over time, for example a temperature every minute, with averages per hour", "time-series", "develop/data-types/timeseries/", "timeseries"),
      t("Vector sets", "Finds items that are similar to each other, for example pictures or sentences", "vector-sets", "develop/data-types/vector-sets/", "vector"),
    ],
  },
  {
    title: "Inside the structures",
    items: [
      t("Quicklist", "How Redis keeps a long list: a chain of small blocks", "lists-quicklist", "develop/data-types/lists/", "list"),
      t("Listpack", "How Redis packs a small list, hash or set into one block of memory", "lists-listpack", `${OSS}management/optimization/memory-optimization/`, "list"),
      t("Incremental rehash", "How a table of keys grows step by step, so that nobody has to wait", "hashes-rehash", "develop/data-types/hashes/", "hash"),
      t("Compact hashes", "Many hashes with the same field names can store those names only once", "hashes-compact", "develop/whats-new/8-10/", "hash"),
      t("Field expiry", "One field of a hash can have its own time to live", "hashes-field-ttl", "develop/data-types/hashes/", "hash"),
      t("Set member expiry", "One member of a set can have its own time to live", "sets-member-ttl", "develop/data-types/sets/", "set"),
      t("Skip list", "A list with extra links that jump over many members, so that finding one is quick", "zset-skiplist", "develop/data-types/sorted-sets/", "skiplist"),
      t("B+ tree", "The structure that holds large sorted sets since version 8.12", "zset-btree", "develop/data-types/sorted-sets/", "zset-tree"),
      t("Dynamic strings (SDS)", "The form in which Redis keeps a text: its length, its room and the bytes", "strings-sds", `${OSS}reference/internals/internals-sds/`, "string"),
      t("Object encodings", "The different forms in which Redis stores a value. OBJECT ENCODING shows which one it uses.", "strings-encodings", "commands/object-encoding/", "string"),
    ],
  },
  {
    title: "Memory",
    items: [
      t("Cost of a key", "What one key really needs in memory, byte by byte", "memory-key-cost", `${OSS}management/optimization/memory-optimization/`, "memory"),
      t("Fragmentation", "Why Redis can use more memory than the data needs", "memory-fragmentation", `${OSS}management/optimization/memory-optimization/`, "memory"),
      t("INFO memory", "What the memory numbers in INFO mean, and how to read them together", "memory-info", "commands/info/", "memory"),
      t("Estimating memory", "Work out how much memory your data will need, and make it smaller", "memory-estimate", "commands/memory-usage/", "memory"),
      t("MEMORY DOCTOR", "The command with which Redis looks for problems in its own memory", "memory-info", "commands/memory-doctor/", "memory"),
      t("Active defragmentation", "Redis moves data together while it runs, and gives empty pages back", "memory-defrag", `${OSS}management/optimization/memory-optimization/`, "memory"),
      t("Eviction", "Making room when memory is full: Redis deletes some keys", "eviction-policies", "develop/reference/eviction/", "eviction"),
      t("LRU and LFU", "Two ways to choose a key: by its last use, or by how often it is used", "eviction-lfu", "develop/reference/eviction/", "eviction"),
      t("Protected keys", "BLESS protects a key from eviction", "eviction-ttl", "commands/bless/", "eviction"),
      t("EXPIRE and TTL", "Give a key an end time, read it, change it or take it away", "expiration-commands", "commands/expire/", "terminal"),
      t("Expiry", "How keys with a time to live disappear", "expiration-lazy-active", "develop/using-commands/keyspace/", "expiration"),
      t("Keyspace notifications", "Get a message when a key changes or expires", "expiration-messages", "develop/pubsub/keyspace-notifications/"),
    ],
  },
  {
    title: "Durability",
    items: [
      t("RDB", "A snapshot: one file with all the data as it was at one moment", "rdb-basics", `${OSS}management/persistence/`, "rdb"),
      t("Fork and copy-on-write", "How a second process saves the data while clients go on changing it", "rdb-snapshots", "commands/bgsave/", "rdb"),
      t("The file dump.rdb", "What is in a snapshot file, part by part", "rdb-file", `${OSS}management/persistence/`, "rdb"),
      t("AOF", "The append-only file, in which Redis writes down every change", "aof-write-path", `${OSS}management/persistence/`, "aof"),
      t("appendfsync", "How often Redis asks for the disk, and what a power cut can lose", "aof-fsync", `${OSS}management/persistence/`, "aof"),
      t("AOF rewrite", "How Redis makes the append-only file small again", "aof-rewrite", "commands/bgrewriteaof/", "aof"),
      t("Choosing persistence", "Compare what a crash can lose, and how long a restart takes", "persistence-compare", `${OSS}management/persistence/`, "durability"),
      t("Backups", "Copies of your data that you have tested by restoring them", "persistence-backups", "commands/backup/", "durability"),
      t("WAIT and WAITAOF", "Wait until your changes have reached other servers, or the disk", "replication-wait", "commands/waitaof/", "replication"),
    ],
  },
  {
    title: "Clients and speed",
    items: [
      t("Clients and buffers", "What Redis keeps for each client, and the limits for it", "run-and-reply", "develop/reference/clients/", "buffers"),
      t("Event loop", "How one thread can serve thousands of clients", "event-loop-basics", `${OSS}reference/internals/internals-rediseventlib/`, "event-loop"),
      t("I/O threads", "Extra threads that help with reading from and writing to the network", "loop-io-threads", `${OSS}management/optimization/benchmarks/`, "event-loop"),
      t("Queues", "A line of jobs in which no job gets lost when a program crashes", "lists-queue", "commands/lmove/", "terminal"),
      t("Pipelining", "Send several commands at once and wait only one time", "net-pipelining", "develop/using-commands/pipelining/", "network"),
      t("Connection pools", "Keep a few connections open and share them, instead of opening new ones", "client-connections", "develop/clients/pools-and-muxing/", "network"),
      t("Client-side caching", "Keep copies inside your program. Redis tells you when they change.", "net-client-caching", "develop/reference/client-side-caching/", "network"),
      t("Latency", "Find out why answers are slow", "perf-latency", `${OSS}management/optimization/latency/`, "workload"),
      t("Latency monitor", "Lets Redis write down unusually long delays and their cause", "perf-slowlog", `${OSS}management/optimization/latency-monitor/`, "workload"),
      t("Benchmarking", "Measure the speed in a way that you can trust", "perf-benchmark", `${OSS}management/optimization/benchmarks/`, "workload"),
      t("Big keys", "One very big value can make all clients wait", "problem-big-keys", "develop/tools/cli/", "incident"),
      t("Hot keys", "One key that gets most of the requests", "problem-hot-keys", "commands/hotkeys/", "incident"),
    ],
  },
  {
    title: "Many servers",
    items: [
      t("Replication", "A second server keeps a copy of the data", "replication-basics", `${OSS}management/replication/`, "replication"),
      t("Sentinel", "Programs that watch your servers and replace a broken primary automatically", "sentinel-basics", `${OSS}management/sentinel/`, "sentinel"),
      t("Cluster", "Shares the keys between several servers, in 16,384 numbered slots", "cluster-slots", `${OSS}management/scaling/`, "cluster"),
      t("Cluster specification", "The detailed rules: how the servers of a cluster talk to each other and choose a new primary", "cluster-bus", `${OSS}reference/cluster-spec/`, "gossip"),
      t("Hash tags", "A part of the key name in { } that keeps related keys on the same server", "cluster-slots", `${OSS}reference/cluster-spec/`, "cluster"),
      t("Slot migration", "Moves keys to another server while the cluster keeps working", "cluster-slot-migration", "commands/cluster-migration/", "slot-migration"),
      t("Split brain", "Two servers both believe that they are the primary. Some changes will be lost.", "sentinel-split-brain", `${OSS}management/sentinel/`, "sentinel"),
    ],
  },
  {
    title: "Programming",
    items: [
      t("Transactions", "Run several commands together, with no other command in between", "tx-multi", "develop/using-commands/transactions/", "transactions"),
      t("Optimistic locking", "Notice with WATCH that somebody else changed a key, and try again", "tx-watch", "develop/using-commands/transactions/", "transactions"),
      t("Lua scripts", "Small programs that run inside Redis, next to the data", "lua-eval", "develop/programmability/eval-intro/", "script"),
      t("Functions", "Scripts that the server stores under a name", "lua-functions", "develop/programmability/functions-intro/", "script"),
      t("Pub/Sub", "Send messages to everybody who is listening now. Nobody else gets them.", "pubsub", "develop/pubsub/", "messaging"),
      t("Consumer groups", "Several programs share the messages of a stream, and can take over from one that crashed", "streams-groups", "develop/data-types/streams/", "messaging"),
      t("Message deduplication", "Redis recognises a message that is sent twice and stores it once", "streams-recovery", "develop/data-types/streams/idempotency/", "messaging"),
      t("Search and query", "Find hashes and JSON documents by what is inside them", "search-index", "develop/ai/search-and-query/", "search"),
      t("Vector search", "Find similar items that also match a filter, for example a price", "search-vectors", "develop/ai/search-and-query/vectors/", "search"),
      t("Semantic cache", "Reuse an answer when somebody asks almost the same question again", "search-semantic", "develop/use-cases/semantic-cache/", "search"),
      t("Modules", "Extra code that adds new types and commands to Redis", "src-modules", "develop/reference/modules/", "source"),
    ],
  },
  {
    title: "Building and running",
    items: [
      t("Cache-aside", "The most common way to use a cache, and what can go wrong with it", "cache-strategies", "develop/use-cases/cache-aside/", "cache-strategy"),
      t("Cache stampede", "A popular copy expires, and suddenly everybody asks the database at once", "cache-stampedes", "develop/use-cases/cache-aside/", "stampede"),
      t("Rate limiting", "Stop somebody from sending too many requests", "strings-counters", "develop/use-cases/rate-limiter/"),
      t("Leaderboards", "High scores that change all the time", "zset-basics", "develop/use-cases/leaderboard/", "skiplist"),
      t("Job queues", "Jobs that wait in line and are not lost when a program crashes", "streams-recovery", "develop/use-cases/job-queue/", "messaging"),
      t("Sessions", "Remember who is logged in, and forget it after some time", "hashes-field-ttl", "develop/use-cases/session-store/", "hash"),
      t("Distributed locks", "Let only one server do a job at a time, and know when that can fail", "lock-basics", "develop/clients/patterns/distributed-locks/", "lock"),
      t("Configuration", "Change settings in the file redis.conf, or while the server runs", "server-settings", `${OSS}management/config/`, "operations"),
      t("Security", "Protect Redis with network rules, passwords and limits on dangerous commands", "ops-security", `${OSS}management/security/`, "operations"),
      t("ACL", "Users, and what each of them may do", "ops-security", `${OSS}management/security/acl/`, "operations"),
      t("TLS", "Encrypt the connection, so that nobody can read along", "ops-security", `${OSS}management/security/encryption/`, "operations"),
      t("Upgrades", "Move to a new version without losing data", "ops-upgrades", `${OSS}install/upgrade/`, "operations"),
      t("Troubleshooting", "Where to look first when something is wrong", "problem-incident", `${OSS}management/troubleshooting/`, "incident"),
    ],
  },
];
