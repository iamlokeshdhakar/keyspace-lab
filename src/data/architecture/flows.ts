import { f, own, type Flow } from "./types.ts";
/** Questions, each answered step by step on one of the views. */
export const FLOWS: Flow[] = [
  {
    id: "get", question: "What happens when a program sends GET?", short: "GET a key", view: "request",
    steps: [
      { title: "Bytes arrive", facts: [f("The event loop learns that a connection has data. Redis reads it into the query buffer.", "develop/reference/clients: A readable file event is created so that Redis is able to collect the client queries as soon as new data is available")], on: ["client", "querybuf"], move: ["client", "querybuf"] },
      { title: "Bytes become a command", facts: [f("The parser finds two parts: GET and the name of the key. Each one says how long it is.", "protocol-spec: RESP is binary-safe and uses prefixed length to transfer bulk data")], on: ["querybuf", "resp"], move: ["querybuf", "resp"] },
      { title: "The command is looked up", facts: [f("A table knows the function behind GET, and that it needs exactly one key.", "server.c processCommand: Now lookup the command and check ASAP about trivial error conditions such as wrong arity")], on: ["resp", "table", "checks"], move: ["resp", "table", "checks"] },
      { title: "The rights are checked", facts: [f("May this user run GET, and may the user read this key?", "server.c processCommand: Check if the user can run this command according to the current ACLs")], on: ["checks", "acl"], move: ["checks", "acl"] },
      { title: "The command runs", facts: [f("Redis finds the key in the main table. If its time is over, it counts as missing.", "db.c lookupKey: A key gets expired if it reached it's TTL"), f("Nothing has changed, so nothing goes to the log or to the replicas.", "server.c call: Call alsoPropagate() only if at least one of AOF / replication propagation is needed")], on: ["checks", "call"], move: ["checks", "call"] },
      { title: "The answer goes out", facts: [f("The value is put into the reply buffer. Just before Redis waits for new events, it sends the buffer.", "networking.c handleClientsWithPendingWrites: This function is called just before entering the event loop")], on: ["call", "reply", "before", "client"], move: ["call", "reply", "client"] },
    ],
  },
  {
    id: "set", question: "What happens to a value that you write with SET?", short: "SET a key", view: "overview",
    steps: [
      { title: "Is it allowed?", facts: [f("Redis checks the command, the rights and the memory. If too much memory is used, it makes room first.", "server.c processCommand: Handle the maxmemory directive")], on: ["client", "conn", "checks", "maxmemory"], move: ["client", "conn", "checks", "maxmemory"] },
      { title: "The change in memory", facts: [f("The new value goes into the table of the database. An old end time is removed, unless you say KEEPTTL.", "db.c setKey: The expire time of the key is reset (the key is made persistent)")], on: ["call", "db", "keytable"], move: ["call", "db", "keytable"] },
      { title: "One block for name and value", facts: [f("Name and header stand in one block of memory. A short value stands there, too.", "object.h: embedded value: for small strings, the value is stored inline after the key")], on: ["keytable", "kvobj", "encoding"], move: ["keytable", "kvobj", "encoding"] },
      { title: "The change is passed on", facts: [f("Because the data has changed, Redis passes the command on to the log and to the replicas.", "server.c call: Check if the command operated changes in the data set. If so set for replication / AOF propagation")], on: ["call", "propagate", "aofbuf", "replica"], move: ["call", "propagate", "replica"] },
      { title: "The log is written", facts: [f("Before the answer leaves, the log is written to the file. This happens only if the append-only file is on.", "server.c beforeSleep: Write the AOF buffer on disk, must be done before handleClientsWithPendingWrites")], on: ["aofbuf", "aoffiles"], move: ["aofbuf", "aoffiles"] },
      { title: "OK", facts: [f("The client gets its OK. It doesn't say that a replica already has the change.", "management/replication: the master does not wait every time for a command to be processed by the replicas")], on: ["reply", "client"], move: ["reply", "client"] },
    ],
  },
  {
    id: "pipeline", question: "Why is a pipeline so much faster?", short: "Send a pipeline", view: "request",
    steps: [
      { title: "Many commands in one packet", facts: [f("The client sends a hundred commands without waiting for answers.", "pipelining: Pipelining is not just a way to reduce the latency cost associated with the round trip time")], on: ["client", "querybuf"], move: ["client", "querybuf"] },
      { title: "One read", facts: [f("Redis reads all of them with one call to the operating system.", "pipelining: many commands are usually read with a single read() system call")], on: ["querybuf", "resp"], move: ["querybuf", "resp"] },
      { title: "A look ahead", facts: [f("The parser prepares up to 16 commands, and Redis brings their keys closer to the processor.", "redis.conf: Defines how many commands in each client pipeline to decode and prefetch")], on: ["resp", "table", "checks"], move: ["resp", "table", "checks"] },
      { title: "One after another", facts: [f("The commands run in their order. Other clients can come in between when the buffer is empty.", "develop/reference/clients: all the queries contained in the current buffers are processed sequentially")], on: ["checks", "call"], move: ["checks", "call"] },
      { title: "One write", facts: [f("All answers collect in the reply buffer and leave together. So keep a pipeline small enough: the answers need memory.", "pipelining: the server will be forced to queue the replies, using memory")], on: ["call", "reply", "client"], move: ["call", "reply", "client"] },
    ],
  },
  {
    id: "find", question: "How does Redis find one key among millions?", short: "Find a key", view: "keyspace",
    steps: [
      { title: "The right database", facts: [f("The connection knows its database. Most programs only use number 0.", "commands/select: New connections always use database zero")], on: ["call", "db"], move: ["call", "db"] },
      { title: "From the name to a bucket", facts: [f("A calculation turns the name into a number, and the number into a place in the table.", "using-commands/keyspace: Hashing involves combining the raw byte values from the key to produce an integer index number")], on: ["db", "keytable", "dict"], move: ["db", "keytable", "dict"] },
      { title: "Maybe two tables", facts: [f("While the table changes its size, there are two. Redis looks into both, and moves one bucket on the way.", "dict.c dictRehash: Performs N steps of incremental rehashing")], on: ["dict", "rehash"], move: ["dict", "rehash"] },
      { title: "The block of the key", facts: [f("Redis compares the name in the block with the name in the command. If they are the same, it has found the key.", "object.h: the key string is stored inline after the struct")], on: ["keytable", "kvobj", "clock"], move: ["keytable", "kvobj", "clock"] },
      { title: "The form of the value", facts: [f("The header says how the value lies in memory. From here on, the code for this form does the work.", "object.h: field indicates which representation is currently used")], on: ["kvobj", "encoding", "sds", "listpack", "btree"], move: ["kvobj", "encoding", "listpack"] },
    ],
  },
  {
    id: "grow", question: "What happens when a small hash gets large?", short: "A hash grows", view: "types",
    steps: [
      { title: "It starts compact", facts: [f("The first fields lie side by side in one listpack.", "redis.conf: Hashes are encoded using a memory efficient data structure when they have a small number of entries")], on: ["hash", "listpack"], move: ["hash", "listpack"] },
      { title: "A limit is reached", facts: [f("With field 513, or with a field or value over 64 bytes, the compact form is no longer allowed.", "memory-optimization: hash-max-listpack-entries 512 hash-max-listpack-value 64")], on: ["hash", "listpack"] },
      { title: "It becomes a hash table", facts: [f("Redis copies all fields into a hash table. The command that crossed the limit does this work.", "memory-optimization: Redis will automatically convert it into normal encoding")], on: ["hash", "dict"], move: ["hash", "dict"] },
      { title: "For you nothing changes", facts: [f("The commands and answers stay the same. The hash needs more memory now, but a single field is found quickly.", "memory-optimization: This is completely transparent from the point of view of the user and API")], on: ["hash", "dict"] },
    ],
  },
  {
    id: "expire", question: "What happens when the time of a key is over?", short: "A key expires", view: "memory",
    steps: [
      { title: "At first, nothing", facts: [f("Redis has no alarm clock for each key. The key stays in memory after its end.", "commands/expire: Redis keys are expired in two ways: a passive way and an active way")], on: ["expires", "keytable"] },
      { title: "Somebody asks for it", facts: [f("A command looks for the key and sees that the time is over. Redis deletes it and answers as if it had never existed.", "commands/expire: A key is passively expired when a client tries to access it and the key is timed out")], on: ["lazyexpire", "expires"], move: ["lazyexpire", "expires"] },
      { title: "Or nobody asks", facts: [f("Then the background job finds it. It looks at some keys with an end, again and again.", "commands/expire: periodically, Redis tests a few keys at random amongst the set of keys with an expiration")], on: ["cron", "activeexpire", "expires"], move: ["cron", "activeexpire", "expires"] },
      { title: "Replicas and log hear about it", facts: [f("In both cases the primary sends a DEL. Replicas don't delete by their own clock.", "commands/expire: a DEL operation is synthesized in both the AOF file and gains all the attached replicas nodes")], on: ["activeexpire", "lazyexpire", "keytable"] },
      { title: "The memory comes back", facts: [f("The blocks go back to the allocator, and new data can use them.", "memory-optimization: allocators are smart and are able to reuse free chunks of memory")], on: ["lazyfree", "bio", "allocator"], move: ["lazyfree", "bio", "allocator"] },
    ],
  },
  {
    id: "full", question: "What happens when the memory is full?", short: "Memory is full", view: "memory",
    steps: [
      { title: "A command wants more", facts: [f("Before each command, Redis compares its use with maxmemory.", "server.c processCommand: Handle the maxmemory directive")], on: ["checks", "maxmemory"], move: ["checks", "maxmemory"] },
      { title: "The policy decides", facts: [f("With noeviction, the command gets an error. With any other policy, Redis looks for keys to delete.", "eviction: Keys are not evicted but the server will return an error when you try to execute commands that cache new data")], on: ["maxmemory", "eviction"], move: ["maxmemory", "eviction"] },
      { title: "A few candidates", facts: [f("Redis takes five keys by chance and compares when they were last used. The best candidates go into a small pool.", "eviction: It samples a small number of keys at random and then evicts the ones with the longest time since last access")], on: ["eviction", "clock", "expires"], move: ["eviction", "clock"] },
      { title: "One key has to go", facts: [f("The best candidate is deleted. This goes on until there is room, or until the time for this round is over.", "evict.c performEvictions: Because of this, it's important to evict for a managed period of time")], on: ["eviction", "keytable"], move: ["eviction", "keytable"] },
      { title: "The command runs", facts: [own("Now there is room, and the command does its work. The program doesn't notice more than a short delay.")], on: ["checks", "keytable", "kvobj"] },
    ],
  },
  {
    id: "snapshot", question: "How can Redis save while the data changes?", short: "Take a snapshot", view: "disk",
    steps: [
      { title: "It is time", facts: [f("Enough changes in enough time: a rule says that a snapshot is due.", "redis.conf: Redis will save the DB if the given number of seconds elapsed and it surpassed the given number of write operations")], on: ["cron", "saverules"], move: ["cron", "saverules"] },
      { title: "Redis makes a copy of itself", facts: [f("The call fork creates a child process. Both share the same memory at first, so this is quick.", "develop/get-started/faq: the parent and child process will share the common memory pages")], on: ["saverules", "child"], move: ["saverules", "child"] },
      { title: "Life goes on", facts: [f("The parent answers clients. If it changes a page, the system copies this page first. The child still sees the old one.", "develop/get-started/faq: thanks to the copy-on-write semantic implemented by most modern operating systems")], on: ["child", "call"] },
      { title: "The file is complete", facts: [f("The child writes to a temporary file. At the end it gets its real name in one step, and the child stops.", "management/persistence: it uses a temporary name and is renamed into its final destination atomically using rename(2)")], on: ["child", "rdb"], move: ["child", "rdb"] },
    ],
  },
  {
    id: "log", question: "How does the append-only file stay safe and small?", short: "Write the log", view: "disk",
    steps: [
      { title: "A change is noted", facts: [f("After the command has run, its text goes into a buffer.", "aof.c feedAppendOnlyFile: Write the given command to the aof file")], on: ["call", "propagate", "aofbuf"], move: ["call", "propagate", "aofbuf"] },
      { title: "The buffer is written", facts: [f("Once for each turn of the event loop, before any answer goes out.", "server.c beforeSleep: Write the AOF buffer on disk")], on: ["before", "aofbuf", "aoffiles"], move: ["before", "aofbuf", "aoffiles"] },
      { title: "The disk confirms", facts: [f("Once a second, a background thread waits until the disk really has everything.", "management/persistence: fsync is performed using a background thread")], on: ["aofbuf", "fsync", "bio"], move: ["aofbuf", "fsync", "bio"] },
      { title: "The log is too long", facts: [f("When it has doubled, Redis starts a rewrite. A child writes a new, short base file.", "redis.conf: implicitly calling BGREWRITEAOF when the AOF log size grows by the specified percentage")], on: ["cron", "rewrite", "child"], move: ["cron", "rewrite", "child"] },
      { title: "The new files take over", facts: [f("The manifest changes in one step from the old files to the new ones. Then the old ones are deleted.", "management/persistence: Now Redis does an atomic exchange of the manifest files")], on: ["child", "aoffiles"], move: ["child", "aoffiles"] },
    ],
  },
  {
    id: "restart", question: "How does the data come back after a crash?", short: "Restart after a crash", view: "disk",
    steps: [
      { title: "Memory is empty", facts: [own("After the crash, everything in memory is gone. Only the files are left.")], on: ["aoffiles", "rdb"], down: ["db", "call", "aofbuf"] },
      { title: "Which files?", facts: [f("If the append-only file is on, Redis takes it, because it is newer. Otherwise it takes the snapshot.", "management/persistence: the AOF file will be used to reconstruct the original dataset since it is guaranteed to be the most complete")], on: ["aoffiles", "loading"], move: ["aoffiles", "loading"], down: ["db"] },
      { title: "An incomplete end is cut off", facts: [f("The last command may have been written only in part. Redis leaves it out and tells you in its log.", "redis.conf: a truncated AOF file is loaded and the Redis server starts emitting a log to inform the user of the event")], on: ["aoffiles", "loading"], down: ["db"] },
      { title: "Everything is loaded", facts: [f("First the base file, then each later change. Until the end, clients get the answer LOADING.", "server.c processCommand: Loading DB? Return an error if the command has not the CMD_LOADING flag")], on: ["loading", "db"], move: ["loading", "db"] },
      { title: "What is missing?", facts: [f("With the log and the normal setting, about the last second. With snapshots only, everything after the last one.", "management/persistence: so you can only lose one second worth of writes", "management/persistence: you should be prepared to lose the latest minutes of data")], on: ["db"] },
    ],
  },
  {
    id: "join", question: "How does a replica get its data?", short: "A replica joins", view: "copies",
    steps: [
      { title: "The replica asks", facts: [f("It connects and sends PSYNC with the ID and the offset that it knows. A new replica knows none.", "management/replication: they use the PSYNC command to send their old master replication ID and the offsets they processed so far")], on: ["replica2", "psync"], move: ["replica2", "psync"] },
      { title: "Is the missing part still there?", facts: [f("If the backlog reaches back far enough, the primary sends only the missing part. After a short break that is usually so.", "redis.conf: often a full resync is not needed, but a partial resync is enough")], on: ["psync", "backlog", "replid"], move: ["psync", "backlog"] },
      { title: "Otherwise: everything", facts: [f("A child process makes a snapshot and sends it. Meanwhile the primary goes on working.", "management/replication: The master starts a background saving process to produce an RDB file")], on: ["psync", "fullsync"], move: ["psync", "fullsync"] },
      { title: "The replica loads it", facts: [f("It deletes its old data, loads the snapshot, and then runs all changes since then.", "management/replication: the replica will get a full copy of the dataset, from scratch")], on: ["fullsync", "replica"], move: ["fullsync", "replica"] },
      { title: "From now on: every change", facts: [f("The primary sends each change at once. The replica reports once a second how far it is.", "management/replication: the master keeps the replica updated by sending a stream of commands to the replica")], on: ["primary", "replica", "replica2"], move: ["primary", "replica"] },
    ],
  },
  {
    id: "failover", question: "What happens when the primary fails?", short: "The primary fails", view: "copies",
    steps: [
      { title: "No answer", facts: [f("The primary doesn't answer any more. Each Sentinel notices it by itself after the time you have set.", "management/sentinel: it does not receive a valid reply to PING requests for the number of seconds specified in the configuration")], on: ["s1", "s2", "s3"], down: ["primary"] },
      { title: "Do the others see it, too?", facts: [f("The Sentinels ask each other. If enough of them agree, the primary counts as really down.", "management/sentinel: is reached when enough Sentinels (at least the number configured as the quorum parameter of the monitored master) have an SDOWN condition")], on: ["s1", "s2", "s3", "quorum"], move: ["s2", "quorum"], down: ["primary"] },
      { title: "One of them leads", facts: [f("They vote. The one with the majority may change the servers.", "management/sentinel: This only happens with the vote of the majority of the Sentinel processes")], on: ["quorum", "leader"], move: ["quorum", "leader"], down: ["primary"] },
      { title: "The best replica is chosen", facts: [f("First the priority counts, then who has the newest data.", "management/sentinel: The replicas are sorted by replica-priority as configured in the redis.conf file of the Redis instance")], on: ["leader", "failover", "replica2"], move: ["leader", "failover", "replica2"], down: ["primary"] },
      { title: "A new primary", facts: [f("The chosen replica becomes the primary, and the others follow it. Programs ask a Sentinel for the new address.", "management/sentinel: If a failover occurs, Sentinels will report the new address")], on: ["replica2", "replica"], down: ["primary"], now: { replica2: "New primary" } },
      { title: "The old one comes back", facts: [f("It becomes a replica of the new primary. What it had not passed on before the failure is lost.", "management/sentinel: Masters failed over are reconfigured as replicas when they return available", "management/sentinel: does not guarantee that acknowledged writes are retained during failures")], on: ["primary", "replica2"], now: { primary: "Now a replica", replica2: "New primary" } },
    ],
  },
  {
    id: "route", question: "How does a client find the right server in a cluster?", short: "Find the right server", view: "cluster",
    steps: [
      { title: "From the key to a slot", facts: [f("The client calculates a number from 0 to 16,383 from the name of the key.", "reference/cluster-spec: HASH_SLOT = CRC16(key) mod 16384")], on: ["cclient", "slots"], move: ["cclient", "slots"] },
      { title: "It asks a server", facts: [f("Its map says which server has this slot. Here the map is old, and the client asks server A.", "reference/cluster-spec: A client with an out-of-date routing table may write to the old master")], on: ["cclient", "a"], move: ["cclient", "a"] },
      { title: "\"That is somewhere else now\"", facts: [f("A sees that the slot belongs to C. It answers MOVED with the address of C, and doesn't pass the command on.", "reference/cluster-spec: Since cluster nodes are not able to proxy requests")], on: ["a", "redirect", "cclient"], move: ["a", "redirect", "cclient"] },
      { title: "The map is corrected", facts: [f("The client gets a new map and sends the command to C. From now on it goes there directly.", "reference/cluster-spec: It is much simpler to react to a MOVED redirection by fetching the full map of slots to nodes from scratch")], on: ["cclient", "slots", "c"] },
    ],
  },
  {
    id: "nodefail", question: "How does a cluster survive the loss of a server?", short: "A cluster server fails", view: "cluster",
    steps: [
      { title: "Server B is silent", facts: [f("The others get no PONG for 15 seconds. Each of them marks B as possibly failed.", "reference/cluster-spec: when the node is not reachable for more than NODE_TIMEOUT time")], on: ["a", "c", "bus"], down: ["b"] },
      { title: "The suspicion spreads", facts: [f("With each message the servers also tell what they think of others. When most primaries agree, B counts as failed.", "reference/cluster-spec: The majority of masters signaled the PFAIL or FAIL condition")], on: ["bus", "failflag"], move: ["bus", "failflag"], down: ["b"] },
      { title: "The replica asks for votes", facts: [f("The replica of B waits a moment and then asks A and C for their vote.", "reference/cluster-spec: Votes are requested by the replica by broadcasting a FAILOVER_AUTH_REQUEST packet to every master node of the cluster")], on: ["failflag", "election", "rb"], move: ["failflag", "election"], down: ["b"] },
      { title: "It takes over the slots", facts: [f("With the majority of the votes it becomes a primary. A new, higher epoch shows that its claim is the newer one.", "reference/cluster-spec: When a replica is authorized, a new unique configEpoch is created and the replica turns into a master")], on: ["election", "rb", "epoch"], move: ["election", "rb"], down: ["b"], now: { rb: "New primary" } },
      { title: "Clients learn the new address", facts: [f("All servers now know the new owner. Clients that ask for a key of B get MOVED with the new address.", "reference/cluster-spec: When the client receives a MOVED redirection")], on: ["cclient", "redirect", "rb"], move: ["redirect", "cclient"], down: ["b"] },
    ],
  },
  {
    id: "script", question: "Why can nobody disturb a script?", short: "Run a script", view: "programs",
    steps: [
      { title: "The script arrives", facts: [f("The client sends its text once. After that, a short checksum is enough.", "eval-intro: the SHA1 digest sum of a script uniquely identifies it in the cache")], on: ["client", "lua"], move: ["client", "lua"] },
      { title: "It runs in one piece", facts: [f("The script runs on the main thread. Until it ends, no other client gets a turn.", "eval-intro: all server activities are blocked during its entire runtime")], on: ["lua", "call"], move: ["lua", "call"] },
      { title: "Its commands are normal commands", facts: [f("Each redis.call goes through the same place as a command from a client.", "server.c processCommand: Both EXEC and scripts call call() directly")], on: ["lua", "call", "propagate"], move: ["call", "propagate"] },
      { title: "Only the changes are passed on", facts: [f("Log and replicas get the writes of the script as one group, not the script itself.", "eval-intro: only the script's data-modifying commands are replicated")], on: ["call", "propagate"], move: ["call", "propagate"] },
    ],
  },
  {
    id: "publish", question: "Who gets a message, and who misses it?", short: "Send a message", view: "programs",
    steps: [
      { title: "A message for a channel", facts: [f("Redis looks up who listens to this channel right now.", "pubsub.c pubsubPublishMessageInternal: Send to clients listening for that channel")], on: ["call", "pubsub"] },
      { title: "Into each buffer", facts: [f("It puts a copy into the reply buffer of every listener. The network does the rest.", "develop/pubsub: Messages sent by other clients to these channels will be pushed by Redis to all the subscribed clients")], on: ["pubsub", "reply", "client"], move: ["pubsub", "reply", "client"] },
      { title: "Then it is forgotten", facts: [f("Redis keeps nothing. A listener that was away never sees the message.", "develop/pubsub: Redis' Pub/Sub exhibits at-most-once message delivery semantics")], on: ["pubsub"] },
      { title: "If nothing may be lost", facts: [f("Then use a stream. The message stays there, and a group remembers who still has to do the work.", "develop/pubsub: If your application requires stronger delivery guarantees, you may want to learn about Redis Streams")], on: ["call", "stream", "groups"], move: ["call", "stream"] },
    ],
  },
];
