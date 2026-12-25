import { f, own, type Part } from "../types.ts";
/** Transactions, scripts, modules and messages. */
export const PROGRAMS: Part[] = [
  {
    id: "multi", name: "Transaction (MULTI and EXEC)", layer: "programs", line: "Several commands, and nobody in between.",
    what: [f("MULTI starts a group. EXEC runs it as one unit.", "using-commands/transactions: Redis Transactions allow the execution of a group of commands in a single step")],
    why: [f("Between two single commands, another client can change something. Inside a transaction it can't.", "using-commands/transactions: A request sent by another client will never be served in the middle of the execution of a Redis Transaction")],
    how: [
      f("After MULTI, each command only joins a queue and answers QUEUED.", "using-commands/transactions: all commands will reply with the string QUEUED"),
      f("EXEC runs the whole queue and sends all answers together.", "using-commands/transactions: EXEC returns an array of replies"),
    ],
    inside: [f("The queue belongs to the client. DISCARD throws it away.", "using-commands/transactions: Calling DISCARD instead will flush the transaction queue and will exit the transaction")],
    mind: [
      f("Redis never takes a command back. If one fails, the others still run.", "using-commands/transactions: Redis does not support rollbacks of transactions"),
      f("In the log and at the replicas, the group arrives as a whole, too.", "using-commands/transactions: Redis makes sure to use a single write(2) syscall to write the transaction on disk"),
    ],
    lessons: ["tx-multi", "tx-guarantees"], labs: ["transactions"],
  },
  {
    id: "watch", name: "WATCH", layer: "programs", line: "Stop if somebody has changed my key.",
    what: [f("You name keys that mustn't change until EXEC. If one of them does, EXEC does nothing.", "using-commands/transactions: If at least one watched key is modified before the EXEC command, the whole transaction aborts")],
    why: [own("Often you have to read a value first and calculate in your program. In the meantime, somebody else can change it.")],
    how: [
      f("The database has a list of all watched keys and of who watches them.", "server.h redisDb: WATCHED keys for MULTI/EXEC CAS"),
      f("Every change to such a key puts a mark on the clients that watch it. EXEC looks at the mark.", "multi.c touchWatchedKey: Mark all the clients watching this key as CLIENT_DIRTY_CAS"),
    ],
    inside: [f("Nothing is locked. Others can write at any time, and you simply try again.", "using-commands/transactions: This form of locking is called optimistic locking")],
    mind: [f("Good if two clients seldom want the same key. Otherwise a script is better, because it needs no second try.", "using-commands/transactions: everything you can do with a Redis Transaction, you can also do with a script")],
    lessons: ["tx-watch"], labs: ["transactions"],
  },
  {
    id: "lua", name: "Lua scripts", layer: "programs", line: "A small program that runs inside Redis.",
    what: [f("You send a short program in the language Lua. Redis runs it beside the data.", "eval-intro: Redis lets users upload and execute Lua scripts on the server")],
    why: [f("Read, decide and write in one step, without a trip over the network in between.", "eval-intro: Such scripts can perform conditional updates across multiple keys")],
    how: [
      f("While a script runs, no other command runs.", "eval-intro: all server activities are blocked during its entire runtime"),
      f("It calls normal commands with redis.call. These go through the same checks as commands from clients.", "script.c scriptCall: Call a Redis command"),
      f("The names of its keys have to stand outside the script, so that a cluster can check them.", "eval-intro: all names of keys that a script accesses must be explicitly provided as input key arguments"),
    ],
    inside: [
      f("Redis keeps each script under the checksum of its text. EVALSHA runs it by this name.", "eval-intro: the SHA1 digest sum of a script uniquely identifies it in the cache"),
      f("Scripts sent with EVAL are kept only up to a number of 500. Then the oldest one goes.", "eval.c: #define LRU_LIST_LENGTH 500"),
    ],
    mind: [
      f("After five seconds Redis answers the others with BUSY. SCRIPT KILL stops a script, but only if it has written nothing yet.", "eval-intro: The SCRIPT KILL command can be used only with scripts that did not modify the dataset during their execution"),
      f("The stored scripts are gone after a restart. Your program must be able to send them again.", "eval-intro: The Redis script cache is always volatile"),
    ],
    settings: [["busy-reply-threshold", "Milliseconds until other clients get the answer BUSY."]],
    lessons: ["lua-eval", "lua-cache", "lua-slow"], labs: ["script"],
  },
  {
    id: "functions", name: "Functions", layer: "programs", line: "Scripts with a name, stored with the data.",
    what: [f("A library of functions that you load once. Then every client can call them by name.", "functions-intro: Redis manages functions as an integral part of the database")],
    why: [f("Scripts belong to your program and can get lost. Functions belong to the database.", "functions-intro: ensures their availability via data persistence and replication")],
    how: [
      f("FUNCTION LOAD brings a library, FCALL runs one of its functions.", "functions-intro: Loading a library to the database is done with the FUNCTION LOAD command"),
      f("A library is always replaced as a whole.", "functions-intro: libraries are updated as a whole with all of their functions together in one operation"),
    ],
    inside: [f("The same Lua engine as for scripts, but with a state of its own.", "functions-intro: Redis ships with a single embedded Lua 5.1 engine")],
    mind: [f("They travel to the replicas and stand in the snapshot and in the log.", "functions-intro: Functions are also persisted to the AOF file and replicated from master to replicas"), f("In a cluster you have to load them on every primary yourself.", "functions-intro: it is also necessary to load functions to all cluster nodes")],
    lessons: ["lua-functions", "lua-cluster"], labs: ["script"],
  },
  {
    id: "modules", name: "Modules", layer: "programs", line: "New commands and new types, written in C.",
    what: [f("Libraries that Redis loads into its own process. They can add commands and data types.", "reference/modules: Redis modules make it possible to extend Redis functionality using external modules")],
    why: [own("Some things are too large for a script, for example JSON or a search index.")],
    how: [
      f("A module calls Redis over a fixed set of functions. So it runs with several versions of Redis.", "reference/modules: Redis exports a C API, in the form of a single C header file called redismodule.h"),
      f("For a type of its own, it tells Redis how to save, load and free a value.", "modules-native-types: RDB saving, RDB loading, AOF rewriting, releasing of a value associated with a key"),
    ],
    inside: [f("Since Redis 8, JSON, time series, search and the probabilistic types come with Redis.", "develop/whats-new/8-0: Existing ACL categories such as @read and @write now include commands for JSON, time series")],
    mind: [f("Long work can run in a thread of the module, while the client waits.", "module.c RM_BlockClient: Block a client in the context of a blocking command"), own("A mistake in a module can stop the whole server, because it runs in the same process.")],
    settings: [["loadmodule", "Load a module at the start.", "none"]],
    lessons: ["json", "probabilistic", "time-series", "search-index", "src-modules"], labs: ["json", "timeseries", "search"],
  },
  {
    id: "pubsub", name: "Pub/Sub channels", layer: "programs", line: "Like a radio: who listens now, hears it.",
    what: [f("A message goes to a channel. Everybody who listens at that moment gets it.", "develop/pubsub: Messages sent by other clients to these channels will be pushed by Redis to all the subscribed clients")],
    why: [f("The sender doesn't have to know who listens, and the listeners don't have to know who sends.", "develop/pubsub: This decoupling of publishers and subscribers allows for greater scalability")],
    how: [
      f("Redis keeps a table: for each channel, the clients that listen. PUBLISH puts the message into their reply buffers.", "pubsub.c pubsubPublishMessageInternal: Send to clients listening for that channel"),
      f("PSUBSCRIBE listens to a pattern. Then each pattern has to be compared with each message.", "develop/pubsub: Clients may subscribe to glob-style patterns"),
    ],
    inside: [f("In a cluster, a message goes to all nodes. With sharded channels it stays with the servers of one slot.", "develop/pubsub: It restricts the propagation of messages to be within the shard of a cluster")],
    mind: [f("Nothing is stored. Whoever is away misses the message for ever.", "develop/pubsub: Redis' Pub/Sub exhibits at-most-once message delivery semantics"), f("If a listener is too slow, its buffer fills up and Redis closes the connection.", "develop/reference/clients: Pub/Sub clients have a default hard limit of 32 megabytes and a soft limit of 8 megabytes per 60 second")],
    lessons: ["pubsub", "pubsub-sharded"], labs: ["messaging"],
  },
  {
    id: "events", name: "Messages about keys", layer: "programs", line: "Redis tells you when a key changes or expires.",
    what: [f("Redis can send a Pub/Sub message for each change to a key.", "keyspace-notifications: allow clients to subscribe to Pub/Sub channels in order to receive events affecting the Redis data set in some way")],
    why: [own("Your program can react to an expired session, for example, without asking again and again.")],
    how: [
      f("For each event there are two messages: one channel for the key, one for the kind of event.", "keyspace-notifications: Keyspace notifications are implemented by sending two distinct types of events for every operation"),
      f("Letters in a setting say which events you want.", "keyspace-notifications: At least K or E should be present in the string"),
    ],
    inside: [f("Modules can listen, too, and don't need the setting for that.", "notify.c: If any modules are interested in events, notify the module system now")],
    mind: [
      f("It is off at the start, because it costs some work for each change.", "keyspace-notifications: By default keyspace event notifications are disabled"),
      f("The message about an expired key comes when Redis deletes it. That can be later than the end time.", "keyspace-notifications: Expired (expired) events are generated when the Redis server deletes the key"),
    ],
    settings: [["notify-keyspace-events", "The letters for the events that you want. Empty means none.", "empty"]],
    lessons: ["expiration-messages"], labs: ["expiration"],
  },
  {
    id: "groups", name: "Consumer groups", layer: "programs", line: "Several workers share one stream.",
    what: [f("A group gives each message of a stream to only one of its members, and remembers who has it.", "data-types/streams: Each message is served to a different consumer")],
    why: [own("The work is divided, and nothing is lost if a worker stops in the middle.")],
    how: [
      f("XREADGROUP hands out new messages. XACK says that one is done.", "data-types/streams: Consuming a message, however, requires an explicit acknowledgment using a specific command"),
      f("What was handed out but isn't done stands in a list. XAUTOCLAIM gives old ones to another worker.", "data-types/streams: A consumer group tracks all the messages that are currently pending"),
    ],
    inside: [f("A group knows the last ID it has handed out, its members, and all open messages.", "stream.h streamCG: Last delivered (not acknowledged) ID for this group")],
    mind: [own("A message can come twice, for example after a crash. So the work should do no harm if it is done again.", "develop/pubsub: support both at-most-once as well as at-least-once delivery semantics")],
    lessons: ["streams-groups", "streams-recovery"], labs: ["messaging", "stream"],
  },
  {
    id: "tracking", name: "Client-side caching", layer: "programs", line: "Redis tells a client when its own copy is old.",
    what: [f("A client keeps values in its own memory. Redis sends a message as soon as one of them has changed.", "reference/client-side-caching: exploits the memory available on application servers")],
    why: [own("The fastest question is the one that never goes over the network.")],
    how: [
      f("Redis notes which client has read which key.", "reference/client-side-caching: The server remembers the list of clients that may have cached a given key in a single global table"),
      f("If the key changes, these clients get a message, and Redis forgets the note.", "tracking.c trackingInvalidateKey: our task here is to send a notification to every client that may have keys about such caching slot"),
      f("In the other mode, clients name the beginnings of keys and get a message for every change there. Then the server has to remember almost nothing.", "reference/client-side-caching: Clients enable client-side caching using the BCAST option, specifying one or more prefixes"),
    ],
    inside: [f("The table holds at most one million keys at the start. If it is full, Redis gives up an old note and tells the clients.", "reference/client-side-caching: The invalidation table can contain a maximum number of entries")],
    mind: [f("For a moment, the copy can be older than the value in Redis. If the connection breaks, the client has to empty its cache.", "reference/client-side-caching: Make sure that if the connection is lost, the local cache is flushed")],
    settings: [["tracking-table-max-keys", "How many keys the table may hold."]],
    lessons: ["net-client-caching"], labs: ["turn"],
  },
];
