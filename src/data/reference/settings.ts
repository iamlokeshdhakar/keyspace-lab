/** The settings worth knowing, with the default in the Redis source at the baseline. */
export interface Setting {
  n: string;
  def: string;
  what: string;
  lesson: string;
  /** Needs a restart. */
  fixed?: boolean;
}
export interface SettingGroup {
  title: string;
  doc: string;
  items: Setting[];
}
const s = (n: string, def: string, what: string, lesson: string, fixed = false): Setting => ({ n, def, what, lesson, ...(fixed ? { fixed } : {}) });
export const SETTINGS: SettingGroup[] = [
  {
    title: "Memory and eviction",
    doc: "develop/reference/eviction/",
    items: [
      s("maxmemory", "0", "How much memory Redis may use for data. 0 means no limit on 64-bit systems", "eviction-running"),
      s("maxmemory-policy", "noeviction", "What Redis does at the memory limit: refuse new data (noeviction) or delete some keys to make room", "eviction-policies"),
      s("maxmemory-samples", "5", "How many random keys Redis compares before it deletes one. More makes a better choice but takes more work", "eviction-sampling"),
      s("maxmemory-eviction-tenacity", "10", "How long Redis may work on making room before a command runs, from 0 (as short as possible) to 100 (no limit). 10 means about half a millisecond", "eviction-running"),
      s("maxmemory-clients", "0", "How much memory the connections of all normal clients may use together. 0 means no limit", "net-buffers"),
      s("lfu-log-factor", "10", "For the LFU policies: how slowly the counter of a key grows. A higher number needs more uses to reach the maximum", "eviction-lfu"),
      s("lfu-decay-time", "1", "For the LFU policies: after how many minutes without use the counter goes down by one. 0 means never", "eviction-lfu"),
      s("lazyfree-lazy-eviction", "no", "Free the memory of evicted keys in a background thread", "eviction-running"),
      s("lazyfree-lazy-user-del", "no", "Let DEL work like UNLINK, so that big values are freed in the background", "problem-big-keys"),
      s("active-expire-effort", "1", "How hard Redis looks for expired keys, from 1 to 10. More frees memory earlier but takes more work", "expiration-lazy-active"),
      s("activedefrag", "no", "Move values together in memory, so that unused memory can be given back", "memory-defrag"),
      s("active-defrag-threshold-lower", "10", "Start moving values only when at least this much memory is wasted, in percent", "memory-defrag"),
      s("active-defrag-ignore-bytes", "100mb", "Don't start while less than this much memory is wasted", "memory-defrag"),
      s("active-defrag-cycle-max", "25", "The largest share of processor time that this work may take, in percent", "memory-defrag"),
    ],
  },
  {
    title: "Encodings",
    doc: "operate/oss_and_stack/management/optimization/memory-optimization/",
    items: [
      s("hash-max-listpack-entries", "512", "Up to this many fields, a hash stays in its small, compact form (listpack)", "hashes-small"),
      s("hash-max-listpack-value", "64", "The longest field or value, in bytes, that may stay in the compact form", "hashes-small"),
      s("hash-min-template-entries", "0", "From this many fields, hashes with the same field names store the names only once. 0 turns this off", "hashes-compact"),
      s("list-max-listpack-size", "-2", "How big one block of a list may be. -2 means 8 KB", "lists-quicklist"),
      s("list-compress-depth", "0", "How many blocks at each end of a list are not compressed. 0 means that nothing is compressed", "lists-cost"),
      s("set-max-intset-entries", "512", "Up to this many members, a set with only whole numbers stays in its most compact form (intset)", "sets-intset"),
      s("set-max-listpack-entries", "128", "Up to this many members, other sets stay in the compact form (listpack)", "sets-encodings"),
      s("zset-max-listpack-entries", "128", "Up to this many members, a sorted set stays in the compact form (listpack)", "zset-forms"),
      s("zset-max-listpack-value", "64", "The longest member, in bytes, that may stay in the compact form", "zset-forms"),
      s("stream-node-max-bytes", "4kb", "How many bytes one block of a stream may hold", "streams-structure"),
      s("stream-node-max-entries", "100", "How many entries one block of a stream may hold", "streams-structure"),
      s("hll-sparse-max-bytes", "3000", "Up to this size, in bytes, a HyperLogLog stays in its small form. After that it takes the full 12 KB", "hyperloglog"),
      s("array-slice-size", "4096", "How many positions one block of an array covers", "arrays"),
      s("bitmap-default-roaring", "no", "Create new bitmaps in the compressed form (roaring)", "bitmaps"),
      s("activerehashing", "yes", "Use a little spare time to move keys into a bigger table when the old one is too small", "hashes-rehash"),
    ],
  },
  {
    title: "Persistence",
    doc: "operate/oss_and_stack/management/persistence/",
    items: [
      s("save", "3600 1 300 100 60 10000", "When to save a snapshot. 3600 1 means: after 3600 seconds, if there was at least 1 change. The other pairs work the same way", "rdb-loss"),
      s("stop-writes-on-bgsave-error", "yes", "Refuse all changes after a snapshot failed, so that you notice the problem", "rdb-basics"),
      s("rdbcompression", "yes", "Compress texts in the snapshot. The file is smaller but takes more work to write", "rdb-file"),
      s("appendonly", "no", "Write every change to the append-only file", "aof-write-path"),
      s("appendfsync", "everysec", "When the append-only file is really put on the disk: always, everysec (once a second) or no (the operating system decides)", "aof-fsync"),
      s("no-appendfsync-on-rewrite", "no", "Don't put the append-only file on the disk while a child process is saving. This is quicker, but a power cut can lose more", "aof-rewrite"),
      s("auto-aof-rewrite-percentage", "100", "Rewrite the append-only file when it has grown by this much, in percent", "aof-rewrite"),
      s("auto-aof-rewrite-min-size", "64mb", "Don't rewrite the append-only file while it is smaller than this", "aof-rewrite"),
      s("aof-use-rdb-preamble", "yes", "Write the first part of the append-only file as a snapshot, because that loads faster", "persistence-both"),
      s("aof-load-truncated", "yes", "Start the server even if the last change in the append-only file is cut off, for example after a power cut", "aof-repair"),
      s("backupdirname", "backupdir", "The directory for the files of the BACKUP commands", "persistence-backups", true),
    ],
  },
  {
    title: "Clients and network",
    doc: "develop/reference/clients/",
    items: [
      s("maxclients", "10000", "How many clients may be connected at the same time", "client-connections"),
      s("timeout", "0", "Close a client that has sent nothing for this many seconds. 0 means never", "client-connections"),
      s("tcp-keepalive", "300", "How often Redis checks whether a silent client is still there, in seconds", "client-connections"),
      s("tcp-backlog", "511", "How many new connections may wait until Redis accepts them", "net-connections", true),
      s("client-output-buffer-limit", "normal 0 0 0 slave 268435456 67108864 60 pubsub 33554432 8388608 60", "How many bytes of unread replies a client may have before Redis closes it. For each kind of client: the limit, a lower limit, and the seconds it may stay above the lower one. 0 means no limit", "run-and-reply"),
      s("client-query-buffer-limit", "1gb", "The largest request that one client may send", "receive-and-read"),
      s("proto-max-bulk-len", "512mb", "The largest single value that a client may send", "strings-basics"),
      s("io-threads", "1", "How many threads read from and write to the network, the main thread included. 1 means only the main thread", "loop-io-threads", true),
      s("tracking-table-max-keys", "1000000", "For client-side caching: how many keys Redis remembers, so that it can report changes", "net-client-caching"),
      s("busy-reply-threshold", "5000", "After this many milliseconds of one script, other clients get the error BUSY instead of waiting", "lua-slow"),
      s("hz", "10", "How many times a second Redis does its small regular jobs", "file-and-time-events"),
    ],
  },
  {
    title: "Replication and cluster",
    doc: "operate/oss_and_stack/management/replication/",
    items: [
      s("repl-backlog-size", "1mb", "How much of the recent changes a primary keeps for replicas that were away for a moment", "replication-psync"),
      s("repl-backlog-ttl", "3600", "After this many seconds without a replica, the primary throws those changes away. 0 means never", "replication-psync"),
      s("repl-diskless-sync", "yes", "Send a new replica the data directly over the network, without a file on the disk first", "replication-fullsync"),
      s("repl-timeout", "60", "After this many seconds of silence, a primary and a replica treat their connection as broken", "replication-psync"),
      s("replica-read-only", "yes", "Let a replica refuse changes from normal clients", "replication-basics"),
      s("replica-serve-stale-data", "yes", "Let a replica answer while it has no connection to its primary. The data can be old", "replication-lag"),
      s("replica-priority", "100", "Which replica Sentinel prefers as the new primary: the one with the lowest number. 0 means never this one", "sentinel-failover"),
      s("min-replicas-to-write", "0", "Refuse changes when fewer replicas than this are close behind. 0 turns this off", "sentinel-split-brain"),
      s("min-replicas-max-lag", "10", "How many seconds behind still counts as close behind", "sentinel-split-brain"),
      s("cluster-enabled", "no", "Run this server as part of a cluster", "cluster-slots", true),
      s("cluster-node-timeout", "15000", "After this many milliseconds without an answer, a server is suspected to be down", "cluster-failure-detection"),
      s("cluster-replica-validity-factor", "10", "How long a replica may have been without its primary and still take its place. A higher number allows more. 0 means always", "cluster-election"),
      s("cluster-require-full-coverage", "yes", "Stop answering when even one slot has no working server", "cluster-coverage"),
      s("cluster-allow-reads-when-down", "no", "Keep answering reads while the cluster is down", "cluster-coverage"),
      s("cluster-bus-port-protected-mode", "yes", "Refuse to start if other computers could join the cluster's internal network without proving who they are", "cluster-bus"),
    ],
  },
  {
    title: "Watching and protecting",
    doc: "operate/oss_and_stack/management/config/",
    items: [
      s("slowlog-log-slower-than", "10000", "Write a command into the slow log if it took at least this long, in microseconds. 10000 microseconds are 10 ms", "perf-slowlog"),
      s("slowlog-max-len", "128", "How many entries the slow log keeps", "perf-slowlog"),
      s("latency-monitor-threshold", "0", "Record a delay if it is at least this long, in milliseconds. 0 turns this off", "perf-slowlog"),
      s("latency-tracking", "yes", "Remember for every command how long its calls took", "perf-latency"),
      s("notify-keyspace-events", '""', "Send a message when keys change. Letters choose which changes. Empty means none", "expiration-messages"),
      s("protected-mode", "yes", "Refuse connections from other computers while there is no password", "ops-security"),
      s("requirepass", '""', "The password of the default user. Empty means no password", "ops-security"),
      s("aclfile", '""', "The file with the users and what they may do", "ops-security", true),
      s("tls-port", "0", "The port for encrypted connections. 0 means off", "ops-security"),
      s("enable-debug-command", "no", "Allow the command DEBUG. It can crash or damage a server, so leave it off", "ops-config", true),
      s("shutdown-timeout", "10", "When the server stops: how many seconds it waits for replicas that are behind", "ops-upgrades"),
    ],
  },
];
