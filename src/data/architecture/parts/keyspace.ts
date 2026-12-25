import { f, own, type Part } from "../types.ts";
/** How a key is found. */
export const KEYSPACE: Part[] = [
  {
    id: "db", name: "Database", layer: "keyspace", line: "A numbered space for keys, with its helper tables.",
    what: [f("A server has 16 databases at the start, with the numbers 0 to 15. Each has its own keys.", "redis.conf: Set the number of databases"), f("The same name can exist in two databases and mean two different values.", "commands/select: different databases can have keys with the same name")],
    why: [own("Every command needs a place where it looks for its key. SELECT changes that place for one connection.")],
    how: [
      f("A new connection starts in database 0.", "commands/select: New connections always use database zero"),
      f("The database holds the main table with all keys, and beside it several smaller tables.", "server.h redisDb: The keyspace for this DB"),
    ],
    inside: [
      f("The smaller tables know which keys have an end, who waits for which key, and who watches which key.", "server.h redisDb: Timeout of keys with a timeout set", "server.h redisDb: WATCHED keys for MULTI/EXEC CAS"),
    ],
    mind: [
      f("All databases share one thread, one memory limit and one snapshot. They are a way to sort keys, not a way to get more speed.", "commands/select: all databases are still persisted in the same RDB or AOF file"),
      f("A cluster has only database 0.", "commands/select: When using Redis Cluster, the SELECT command cannot be used, since Redis Cluster only supports database zero"),
    ],
    settings: [["databases", "How many numbered databases there are."]],
    lessons: ["server-anatomy", "hashes-table"], labs: ["hash"],
  },
  {
    id: "keytable", name: "Main table (kvstore)", layer: "keyspace", line: "All keys of a database, and the way to their values.",
    what: [f("The table in which Redis finds a key by its name.", "using-commands/keyspace: Redis uses hashing to retrieve the value associated with a key in a highly efficient way")],
    why: [own("Finding a key must take the same time with ten keys and with ten million keys. A hash table can do that.")],
    how: [
      f("Without a cluster it is one large hash table. In a cluster, there is one table for each slot.", "kvstore.c kvstoreCreate: Create an array of dictionaries"),
      f("So a cluster can list, count and move the keys of one slot without looking at the others.", "kvstore.c: Binary indexed tree (BIT) that describes cumulative key frequencies up until given dict-index"),
      f("With many commands in a pipeline, Redis asks the processor for their keys ahead of time.", "memory_prefetch.c prefetchCommands: Prefetch the keys and values for all commands in the current batch from the main dictionaries"),
    ],
    inside: [f("It also counts how large the values are. INFO keysizes shows these numbers.", "db.c kvsUpdateHistogram: It is used to track the distribution of key sizes in the dataset"), f("A cursor can walk through the whole table in small steps. SCAN does that.", "commands/scan: SCAN is a cursor based iterator")],
    mind: [
      f("KEYS looks at every key while all clients wait. On a server in real use, take SCAN.", "commands/keys: Use extreme care when using this command in production environments"),
      f("One database can hold billions of keys. Usually the memory ends first.", "develop/get-started/faq: Redis can handle up to 2^32 keys"),
    ],
    lessons: ["hashes-table", "memory-key-cost", "loop-long-jobs", "src-dict"], labs: ["hash", "row-search"],
  },
  {
    id: "dict", name: "Hash table (dict)", layer: "keyspace", line: "Buckets, a hash function, and short chains.",
    what: [f("A table with many places, called buckets. A calculation with the name says which bucket to look into.", "dict.h: Hash Tables Implementation")],
    why: [own("Redis uses it nearly everywhere: for the keys, for large hashes and sets, for channels and for commands.")],
    how: [
      f("The hash function turns a name into a number. Redis uses SipHash with a secret start value, so that nobody can plan collisions.", "dict.c dictGenHashFunction: The default hashing function uses SipHash implementation in siphash.c"),
      f("Two names can share a bucket. Then their entries form a chain.", "dict.c dictRehash: that may have more than one key as we use chaining"),
      f("The number of buckets is always a power of two.", "dict.h: tables of power of two in size are used, collisions are handled by chaining"),
    ],
    inside: [f("Two tables stand side by side. The second one is used only while the table changes its size.", "dict.h dict: dictEntry **ht_table[2];")],
    mind: [
      f("A lookup is about the same work, however many entries there are.", "data-types/hashes: Most Redis hash commands are O(1)"),
      own("Each entry is a block of memory of its own. That costs more memory than a compact list, but nothing has to be searched from the front."),
    ],
    lessons: ["hashes-table", "hashes-cost", "src-dict"], labs: ["hash"],
  },
  {
    id: "rehash", name: "Growing in steps (rehashing)", layer: "keyspace", line: "A table changes its size without a long pause.",
    what: [f("When a table is full, Redis makes a second one and moves the entries over, bucket by bucket.", "dict.c dictRehash: Performs N steps of incremental rehashing")],
    why: [own("Moving millions of entries at once would stop all clients. In small steps, nobody notices it.")],
    how: [
      f("A table grows when it has as many entries as buckets.", "dict.c dictExpandIfNeeded: If we reached the 1:1 ratio, and we are allowed to resize the hash table"),
      f("While it moves, each use of the table moves one more bucket.", "redis.conf: the more operation you run into a hash table that is rehashing, the more rehashing \"steps\" are performed"),
      f("The timer helps the main table with one millisecond of work, ten times a second.", "redis.conf: Active rehashing uses 1 millisecond every 100 milliseconds of CPU time"),
    ],
    inside: [f("Until the move is done, Redis looks into both tables.", "dict.c: for (table = 0; table <= 1; table++)")],
    mind: [
      f("While a child process saves the data, tables grow only when they have four times as many entries as buckets. Otherwise too much memory would be copied.", "server.c updateDictResizePolicy: as we want to avoid resizing the hash tables when there is a child in order to play well with copy-on-write"),
      own("For a short time there are two tables, so memory goes up. For a very large table this step can be seen.", "server.c dictResizeAllowed: Dict may allocate huge memory to contain hash buckets when dict expands"),
    ],
    settings: [["activerehashing", "Let the timer help to move the main table."]],
    lessons: ["hashes-rehash", "src-dict"], labs: ["growth"],
  },
  {
    id: "kvobj", name: "Key and value in one block", layer: "keyspace", line: "A header, the name, and the value or the way to it.",
    what: [f("Since Redis 8.2, the name of a key lies in the same block of memory as the header of its value. In the code it is a kvobj.", "object.h: kvobj is a specific use of robj that additionally embeds the key (and optional metadata) alongside the value")],
    why: [own("Fewer blocks mean less memory for each key, and fewer jumps through the memory for each command.")],
    how: [
      f("The header has 16 bytes. It says which type the value has, in which form it lies, and when it was last used.", "object.h: refcount : OBJ_REFCOUNT_BITS", "object.h: LRU time (relative to global lru_clock) or"),
      f("A short text stands in the same block, right behind the name.", "object.h: for small strings, the value is stored inline after the key"),
      f("For other values the header holds an address of another block.", "object.h: field indicates which representation is currently used"),
    ],
    inside: [f("If the key has an end, eight more bytes stand in front of the header.", "object.h: Class 0 is reserved for expiration time")],
    mind: [f("MEMORY USAGE shows how many bytes a key needs, with everything around it.", "commands/memory-usage: The reported usage is the total of memory allocations for data and administrative overheads that a key and its value require")],
    lessons: ["memory-key-cost", "strings-memory", "src-objects"], labs: ["memory", "string"],
  },
  {
    id: "encoding", name: "Encoding", layer: "keyspace", line: "One type, several forms in memory.",
    what: [f("The type says what a value can do. The encoding says how it lies in memory.", "commands/object-encoding: Redis objects can be encoded in different ways")],
    why: [f("Small values can lie much closer together. That can save up to ten times the memory.", "memory-optimization: encoded in a very memory-efficient way that uses up to 10 times less memory")],
    how: [
      f("A new value starts in a compact form. If it gets too large, Redis changes the form by itself.", "memory-optimization: If a specially encoded value overflows the configured max size, Redis will automatically convert it into normal encoding"),
      f("Commands and answers stay the same. Only the memory and the speed change.", "memory-optimization: This is completely transparent from the point of view of the user and API"),
    ],
    inside: [f("OBJECT ENCODING shows the form: for example int, embstr, listpack, quicklist, hashtable or btree.", "commands/object-encoding: Returns the internal encoding for the Redis object stored at", "object.h OBJ_ENCODING_BTREE: Sorted set as a packed B+ tree")],
    mind: [
      f("A compact form trades processor time for memory. With a few hundred entries that is a good trade.", "memory-optimization: Since this is a CPU / memory tradeoff"),
      own("Most forms only change in one direction. A hash that has grown doesn't go back when you delete fields.", "commands/object-encoding: All the specially encoded types are automatically converted to the general type"),
    ],
    settings: [["hash-max-listpack-entries", "A hash with more fields leaves the compact form."], ["set-max-listpack-entries", "A set with more members leaves the compact form."], ["zset-max-listpack-entries", "A sorted set with more members leaves the compact form."]],
    lessons: ["strings-encodings", "hashes-small", "sets-encodings", "zset-forms"], labs: ["string", "set"],
  },
  {
    id: "expires", name: "Table of end times", layer: "keyspace", line: "All keys that have a time limit.",
    what: [f("A second table, only with the keys that have an end.", "server.h redisDb: Timeout of keys with a timeout set")],
    why: [own("Redis has to find expired keys that nobody asks for. In this table it doesn't have to look at keys without an end.")],
    how: [
      f("EXPIRE and SET with EX put the key into this table. PERSIST and a plain SET take it out again.", "commands/expire: The timeout will only be cleared by commands that delete or overwrite the contents of the key"),
      f("Redis stores a point in time and not a duration. So the time also runs while the server is off.", "commands/expire: Keys expiring information is stored as absolute Unix timestamps"),
    ],
    inside: [f("The end itself stands in the block of the key, in milliseconds. The table has the same shape as the main table.", "object.h: Metadata blocks are placed before the kvobj itself")],
    mind: [f("An end costs some extra memory for each key.", "commands/expire: at the cost of some additional memory used by the key"), f("The clocks of your servers should be right. Redis trusts them.", "commands/expire: For expires to work well, the computer time must be taken stable")],
    lessons: ["expiration-commands", "expiration-lazy-active"], labs: ["expiration"],
  },
  {
    id: "fieldttl", name: "End times inside a value", layer: "keyspace", line: "Single fields of a hash or members of a set can expire.",
    what: [f("Since Redis 7.4 each field of a hash can have an end of its own.", "data-types/hashes: Redis 7.4 introduced the ability to specify an expiration time or a time-to-live (TTL) value for individual hash fields"), f("Since Redis 8.12 the members of a set can, too.", "commands/sexpire: Redis removes each member from the set automatically when its TTL expires")],
    why: [own("Without it, a session with ten parts needs ten keys if the parts end at different times.")],
    how: [
      f("Redis keeps a list of all values that have such parts, sorted by the part that ends first.", "estore.h: Each hash with HFE is registered in estore with the earliest expiration time among its fields"),
      f("So the cleaning goes straight to the next field that is due, without a search.", "estore.h: Enables efficient active expiration of hash fields"),
    ],
    inside: [f("Times that lie close together share a bucket. The buckets hang in a radix tree.", "ebuckets.h: The expiration time of the items are used as the key to traverse rax-tree")],
    mind: [f("The end of a field is stored as a point in time. If you write the field again, the end is gone.", "commands/hexpire: Field expirations will only be cleared by commands that delete or overwrite the contents of the hash fields"), own("A hash with such fields can't use the shared field names that save memory for equal hashes.", "redis.conf: are never converted, since templates target stable field sets")],
    lessons: ["hashes-field-ttl", "sets-member-ttl"], labs: ["expiration"],
  },
];
