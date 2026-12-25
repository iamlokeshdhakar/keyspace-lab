import { f, own, type Part } from "../types.ts";
/** What survives a restart. */
export const DISK: Part[] = [
  {
    id: "aofbuf",
    name: "AOF buffer",
    layer: "disk",
    line: "New changes, on their way to the log.",
    what: [
      f(
        "The append-only file (AOF) is a log of all changes. New changes first collect in memory.",
        "management/persistence: AOF persistence logs every write operation received by the server",
      ),
    ],
    why: [
      f(
        "One write for all commands of a turn is much cheaper than one for each command.",
        "aof.c flushAppendOnlyFile: we accumulate all the AOF writes in a memory buffer and write it on disk using this function just before entering the event loop again",
      ),
    ],
    how: [
      f("After a command that changed data, its text goes into the buffer.", "aof.c feedAppendOnlyFile: Write the given command to the aof file"),
      f("Before the event loop waits again, Redis writes the buffer to the file. Only then the answers go out.", "server.c beforeSleep: Write the AOF buffer on disk"),
    ],
    inside: [f("The text has the same form as on the network. You can read it.", "management/persistence: Commands are logged using the same format as the Redis protocol itself")],
    mind: [
      f(
        "If the disk is still busy, Redis waits up to two seconds with the next write.",
        "aof.c flushAppendOnlyFile: If the fsync is still in progress we can try to delay the write for a couple of seconds",
      ),
    ],
    settings: [["appendonly", "Turn the append-only file on."]],
    lessons: ["aof-write-path", "aof-log"],
    labs: ["aof"],
  },
  {
    id: "fsync",
    name: "Waiting for the disk (fsync)",
    layer: "disk",
    line: "When is a change really safe?",
    what: [
      f(
        "After a write, the data may still lie in the memory of the operating system. The call fsync makes sure that it is on the disk.",
        "redis.conf: tells the Operating System to actually write data on disk instead of waiting for more data in the output buffer",
      ),
    ],
    why: [own("If the power fails, everything that wasn't on the disk is gone.")],
    how: [
      f("With everysec, a background thread does it once a second. That is the normal setting.", "management/persistence: fsync is performed using a background thread"),
      f("With always, Redis waits for the disk before it answers. With no, the operating system decides when.", "redis.conf: everysec: fsync only one time every second"),
    ],
    inside: [
      f(
        "Redis uses fdatasync on Linux, which leaves out details that nobody needs.",
        "aof.c flushAppendOnlyFile: redis_fsync is defined as fdatasync() for Linux in order to avoid flushing metadata",
      ),
    ],
    mind: [
      f(
        "Everysec can lose about one second. Always loses almost nothing, but each turn has to wait for the disk.",
        "management/persistence: so you can only lose one second worth of writes",
      ),
      f(
        "WAITAOF lets a single client wait until its changes are on the disk.",
        "commands/waitaof: blocks the current client until all previous write commands by that client are acknowledged as having been fsynced to the AOF",
      ),
    ],
    settings: [
      ["appendfsync", "When Redis waits for the disk."],
      ["no-appendfsync-on-rewrite", "Don't wait for the disk while a child process writes."],
    ],
    lessons: ["aof-fsync", "src-persistence"],
    labs: ["durability", "aof"],
  },
  {
    id: "aoffiles",
    name: "AOF files and manifest",
    layer: "disk",
    line: "One base file, some later changes, and a list of both.",
    what: [
      f(
        "The log is a folder with several files. A base file holds the state at one moment. Incremental files hold what came after it.",
        "redis.conf: Base files, which are a snapshot representing the complete state of the dataset at the time the file was created",
      ),
    ],
    why: [f("So the log can be made shorter while Redis goes on writing.", "management/persistence: The parent opens a new increments AOF file to continue writing updates")],
    how: [
      f(
        "New commands always go to the end of the last incremental file.",
        "redis.conf: Incremental files, which contain additional commands that were applied to the dataset following the previous file",
      ),
      f(
        "A small text file, the manifest, says which files belong together and in which order.",
        "redis.conf: manifest files are used to track the files and the order in which they were created and should be applied",
      ),
    ],
    inside: [f("The base file is usually a snapshot in the RDB format, because it loads faster.", "redis.conf: Using the RDB format is always faster and more efficient")],
    mind: [
      f(
        "After a crash, the last command may be incomplete. Redis cuts it off and starts.",
        "redis.conf: a truncated AOF file is loaded and the Redis server starts emitting a log to inform the user of the event",
      ),
    ],
    settings: [
      ["appenddirname", "The name of the folder."],
      ["aof-use-rdb-preamble", "Write the base file as a snapshot."],
      ["aof-load-truncated", "Start even if the last command is incomplete."],
    ],
    lessons: ["aof-log", "aof-repair"],
    labs: ["aof"],
  },
  {
    id: "rewrite",
    name: "Rewriting the log",
    layer: "disk",
    line: "A long log becomes a short one.",
    what: [
      f(
        "Redis writes a new base file with only what is needed to make today's data.",
        "management/persistence: a completely new one is produced with the minimal set of operations needed to create the current data set",
      ),
    ],
    why: [f("If you count to 100 in one key, the log has 100 commands. One would be enough.", "management/persistence: if you are incrementing a counter 100 times")],
    how: [
      f(
        "A child process writes the new base file. Meanwhile the parent writes new commands to a new incremental file.",
        "management/persistence: The child starts writing the new base AOF in a temporary file",
      ),
      f("When the child is done, Redis changes the manifest in one step and deletes the old files.", "management/persistence: Now Redis does an atomic exchange of the manifest files"),
    ],
    inside: [
      f(
        "It starts by itself when the log is twice as large as after the last rewrite, and has at least 64 MB.",
        "redis.conf: implicitly calling BGREWRITEAOF when the AOF log size grows by the specified percentage",
      ),
    ],
    mind: [
      f("If it fails, nothing is lost. The old files and the new changes together are still complete.", "management/persistence: represent the complete updated dataset, so we are safe"),
      own(
        "It costs the same as a snapshot: a fork, memory for copies, and work for the disk.",
        "management/persistence: Log rewriting uses the same copy-on-write trick already in use for snapshotting",
      ),
    ],
    settings: [
      ["auto-aof-rewrite-percentage", "Start when the log has grown by this percentage."],
      ["auto-aof-rewrite-min-size", "Never start below this size."],
    ],
    lessons: ["aof-rewrite", "src-persistence"],
    labs: ["aof"],
  },
  {
    id: "child",
    name: "Child process (fork)",
    layer: "disk",
    line: "A copy of Redis that writes while you go on.",
    what: [
      f(
        "For a snapshot or a rewrite, Redis makes a copy of itself. This child sees the data as it was at that moment.",
        "commands/bgsave: Redis forks, the parent continues to serve the clients, the child saves the DB on disk then exits",
      ),
    ],
    why: [own("Writing gigabytes takes a while. Meanwhile the data must not change for the one who writes, but it has to change for the clients.")],
    how: [
      f("At first both processes share all memory. Nothing is copied.", "develop/get-started/faq: the parent and child process will share the common memory pages"),
      f(
        "If the parent changes something, the operating system copies that page first. This is called copy on write.",
        "develop/get-started/faq: thanks to the copy-on-write semantic implemented by most modern operating systems",
      ),
      f("Only one such child runs at a time.", "management/persistence: avoid triggering an AOF rewrite when an RDB snapshotting operation is already in progress"),
    ],
    inside: [f("The child tells the parent how much memory it had to copy. INFO shows the number.", "childinfo.c sendChildInfoGeneric: Send save data to parent")],
    mind: [
      f(
        "The fork itself runs on the main thread. With much memory it can take many milliseconds.",
        "optimization/latency: The fork operation (running in the main thread) can induce latency by itself",
      ),
      own(
        "In the worst case every page changes while the child writes. Then Redis needs twice the memory.",
        "develop/get-started/faq: Since in theory all the pages may change while the child process is saving",
      ),
    ],
    lessons: ["rdb-snapshots", "memory-estimate", "src-persistence"],
    labs: ["rdb"],
  },
  {
    id: "rdb",
    name: "Snapshot file (RDB)",
    layer: "disk",
    line: "The whole data at one moment, in one file.",
    what: [f("One compact file with all keys, usually called dump.rdb.", "management/persistence: RDB is a very compact single-file point-in-time representation of your Redis data")],
    why: [
      f(
        "It is easy to copy and quick to load. Replicas get their first copy of the data in this form, too.",
        "management/persistence: RDB allows faster restarts with big datasets compared to AOF",
      ),
    ],
    how: [
      f(
        "The child writes to a temporary file. When it is complete, it gets the right name in one step.",
        "management/persistence: it uses a temporary name and is renamed into its final destination atomically using rename(2)",
      ),
      f("So there is never a half finished file under the right name.", "management/persistence: the RDB is never modified once produced"),
    ],
    inside: [
      f(
        "After a version number come the keys. Each one is saved with its end time, its type, its name and its value.",
        "rdb.c rdbSaveKeyValuePair: Save a key-value pair, with expire time, type, key, value",
      ),
      f(
        "Long texts are compressed. A checksum stands at the end.",
        "redis.conf: Compress string objects using LZF when dump .rdb databases",
        "redis.conf: a CRC64 checksum is placed at the end of the file",
      ),
    ],
    mind: [f("What came after the last snapshot is lost in a crash. That can be minutes.", "management/persistence: you should be prepared to lose the latest minutes of data")],
    settings: [
      ["dbfilename", "The name of the file."],
      ["rdbcompression", "Compress long texts."],
      ["rdbchecksum", "Add a checksum at the end."],
    ],
    lessons: ["rdb-basics", "rdb-file", "rdb-loss"],
    labs: ["rdb"],
  },
  {
    id: "saverules",
    name: "Rules for snapshots",
    layer: "disk",
    line: "After how much time and how many changes?",
    what: [
      f(
        "Pairs of seconds and changes. If both are reached, Redis starts a snapshot.",
        "redis.conf: Redis will save the DB if the given number of seconds elapsed and it surpassed the given number of write operations against the DB",
      ),
    ],
    why: [own("A busy server should save often. A quiet one shouldn't write the same file again and again.")],
    how: [
      f(
        "The timer looks at the counter of changes and at the time of the last snapshot.",
        "server.c serverCron: Save if we reached the given amount of changes, the given amount of seconds",
      ),
      f("BGSAVE starts a snapshot at once. After a failure, Redis tries again by itself.", "commands/bgsave: Save the DB in background"),
    ],
    inside: [
      f(
        "Three rules are set at the start: one change in an hour, 100 changes in five minutes, 10,000 changes in a minute.",
        "redis.conf: After 60 seconds if at least 10000 changes were performed",
      ),
    ],
    mind: [
      f(
        "If a snapshot fails, Redis refuses writes at the start. So the problem can't be overlooked.",
        "redis.conf: This will make the user aware (in a hard way) that data is not persisting on disk properly",
      ),
    ],
    settings: [
      ["save", "The rules. An empty text turns snapshots off.", "3600 1 300 100 60 10000"],
      ["stop-writes-on-bgsave-error", "Refuse writes after a failed snapshot."],
    ],
    lessons: ["rdb-basics", "rdb-loss"],
    labs: ["rdb", "durability"],
  },
  {
    id: "loading",
    name: "Loading at the start",
    layer: "disk",
    line: "From files back into memory.",
    what: [f("When Redis starts, it reads the saved data before it answers normal commands.", "server.c loadDataFromDisk: Function called at startup to load RDB or AOF file in memory")],
    why: [own("All data lives in memory, and memory is empty after a restart.")],
    how: [
      f(
        "If the append-only file is on, Redis reads it. Otherwise it reads the snapshot. It never mixes the two.",
        "management/persistence: the AOF file will be used to reconstruct the original dataset since it is guaranteed to be the most complete",
      ),
      f("First the base file, then the changes in their order.", "aof.c loadAppendOnlyFiles: Load the AOF files according the aofManifest pointed by am"),
      f("Keys whose time is over are left out when a primary loads a snapshot.", "rdb.c rdbLoadRioWithLoadingCtx: Check if the key already expired"),
    ],
    inside: [
      f("Until it is done, clients get the error LOADING. INFO shows how far it is.", "server.c processCommand: Loading DB? Return an error if the command has not the CMD_LOADING flag"),
    ],
    mind: [own("The time depends on the size of the data and on the disk. For large data it can take minutes, and a replica can take over meanwhile.")],
    lessons: ["rdb-recovery", "aof-repair", "persistence-both"],
    labs: ["durability", "lifecycle"],
  },
];
