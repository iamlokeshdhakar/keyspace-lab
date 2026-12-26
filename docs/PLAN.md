# Keyspace Lab: product and technical plan

This is the specification asked for before the build. It covers ten deliverables: architecture, curriculum, lesson breakdown, labs, projects, frontend and backend, simulation and execution, design, roadmap and MVP. The first release in this repository implements the MVP at the end.

## Decisions already made

| Decision | Choice | Why |
|---|---|---|
| Framework | Next.js 16, React 19, TypeScript | You asked for Next.js. Every page is static, so any host works. |
| Accounts | None | You asked for no login and no stored user details. Progress lives in the browser. |
| Redis baseline | Redis Open Source 8.12.2 | The current stable line in December 2026. Lessons cite its source by line. |
| Pace | One module at a time | You asked for it. Each module is finished, delivered and reviewed before the next one starts. |
| Look | Your portfolio's design system | `docs/DESIGN.md` says how it is applied. |
| Execution | A simulator in the browser | Safe to make public today. A sandbox with real Redis is designed below. |
| Name | Keyspace Lab | A working name. It avoids using the Redis trademark as a product name. |

## 1. Product architecture

```
content/*.md  ->  build-content.mjs  ->  lessons.generated.json  ->  static lesson pages
                    checks every lab, challenge and source reference

src/engine    a small Redis: commands, encodings, memory arithmetic, RESP
src/sims      pure models: persistence, replication, cluster, event loop, eviction, limiter
src/labs      React labs on top of engine and sims, each loaded on demand
src/data/architecture   components, connections, views and questions of the architecture, with sources
src/screens   pages: home, path, labs, architecture, projects, internals, playground, challenges, progress
src/lib       progress in localStorage, small hooks
```

Three rules keep the parts independent:

- **Models know nothing about React.** Each is a function or a reducer, so it can be tested without a page.
- **Labs know nothing about lessons.** A lesson names a lab and a variant. A new lab needs an entry in `labs.ts`, one in `registry.tsx`, and a component.
- **Content can't point at something missing.** The build fails if a lesson names an unknown lab, challenge or source symbol.

## 2. Curriculum, and 3. Lesson breakdown

Eleven levels, 35 modules, 181 lessons. The brief numbers 31 of them. Its last level is split into three modules, one per area of the source, and a module on search and retrieval was added. Lessons marked **ready** are written and tested. **Added** marks topics that weren't in the brief.

### Level 1: Start here: the basics (Beginner)

| Module | Lessons | Lab |
|---|---|---|
| **1. Understanding Redis**. What Redis is, how it differs from other databases, and when it is the wrong choice. | What is Redis? (**ready**)<br>What is inside a running Redis server (**ready**) (added)<br>Redis, PostgreSQL and Memcached compared (**ready**)<br>When to use Redis, and when not to (**ready**) (added)<br>Redis as a cache, or as the main database (**ready**) | One application, three designs |
| **2. Installing and running Redis**. Start a Redis server, send it commands and read its replies. | Install and start Redis (**ready**)<br>Talk to Redis: redis-cli and connections (**ready**) (added)<br>Your first ten commands (**ready**)<br>Change the settings of a server (**ready**) (added)<br>From start to stop: the life of a server (**ready**) (added)<br>How Redis and its clients talk: RESP (**ready**) | Terminal, start and stop, message inspector |
| **3. Command execution**. What Redis does from the moment a command arrives until the reply is sent. | What happens when you send a command (**ready**)<br>How Redis receives and reads a command (**ready**) (added)<br>Look up and check: may this command run? (**ready**) (added)<br>Run the command and send the answer (**ready**) (added)<br>Connections: from hello to goodbye (**ready**) (added)<br>The event loop: one worker, many clients (**ready**)<br>File events and time events (**ready**) (added) | The journey of a command, its checks and buffers, the event loop |

### Level 2: How Redis stores each type of data (Intermediate)

| Module | Lessons | Lab |
|---|---|---|
| **4. Strings**. How Redis keeps text and numbers in memory, and what that costs. | What a Redis string is, and what you can do with it (**ready**) (added)<br>How Redis stores text: SDS (**ready**)<br>Length and room: how much memory a text gets (**ready**) (added)<br>Three ways to store a string: int, embstr and raw (**ready**)<br>Whole numbers: INCR, DECR and the form int (**ready**) (added)<br>Count with a time limit (**ready**) | String memory map, blocks of memory |
| **5. Lists**. How Redis keeps values in order and adds to both ends quickly. | What a Redis list is, and what you can do with it (**ready**) (added)<br>Small lists: the listpack (**ready**)<br>Long lists: the quicklist (**ready**)<br>What a list costs: time and memory (**ready**) (added)<br>A queue that loses no job (**ready**) (added) | List viewer, the way to one value |
| **6. Hashes**. How Redis stores many small fields under one key. | What a Redis hash is, and what you can do with it (**ready**) (added)<br>Small hashes, and when they change form (**ready**)<br>Big hashes: how Redis finds a field (**ready**)<br>How the hash table grows (**ready**) (added)<br>What a hash costs: time and memory (**ready**) (added)<br>Compact hashes: field names stored once (**ready**) (added)<br>Field expiration: a TTL inside a hash (**ready**) (added) | Hash and rehash viewer, from a name to a bucket, many keys or a few hashes |
| **7. Sets**. How Redis stores groups without repeats, and how it finds what two groups share. | What a Redis set is, and what you can do with it (**ready**) (added)<br>Three ways to store a set (**ready**)<br>Sets of numbers: the intset (**ready**) (added)<br>Combining sets (**ready**)<br>What a set costs: time and memory (**ready**) (added)<br>Member expiration: a TTL inside a set (**ready**) (added) | Set viewer, search in a sorted row |
| **8. Sorted sets**. How Redis keeps members in order of their score, as in a list of high scores. | What a sorted set is, and what you can do with it (**ready**) (added)<br>Small and large sorted sets (**ready**) (added)<br>The skip list: how Redis keeps things sorted (**ready**)<br>Why a sorted set is stored twice (**ready**)<br>Finding a rank: jumps that know their length (**ready**)<br>Reading a part of the list, page by page (**ready**) (added)<br>The B+ tree of Redis 8.12 (**ready**) (added)<br>What a sorted set costs: time and memory (**ready**) (added) | Sorted set viewer, reading a part of the list, inside a B+ tree, parts of a list, inside a B+ tree |
| **9. Other data types**. Streams, bitmaps, places on a map, JSON documents, vectors and more: what each is good for. | Choose a type and name a key (**ready**) (added)<br>Bitmaps: one bit for each user (**ready**)<br>Bitfields: many small counters in one key (**ready**) (added)<br>HyperLogLog: count millions in 12 KB (**ready**)<br>Geospatial: places near you (**ready**)<br>Streams: a log that everybody can read (**ready**) (added)<br>Inside a stream: blocks, deleting and trimming (**ready**)<br>JSON: change one part of a document (**ready**)<br>Bloom and cuckoo filters: seen before? (**ready**)<br>Count-min sketch and top-k: how often? (**ready**) (added)<br>Arrays: find a value by its position (**ready**) (added)<br>Vector sets: find similar things (**ready**) (added)<br>Time series: numbers over time (**ready**) (added) | One lab for each type |

### Level 3: Memory (Intermediate)

| Module | Lessons | Lab |
|---|---|---|
| **10. Memory architecture**. How many bytes a key really needs, and why the server can use more memory than your data. | How much memory one key needs (**ready**)<br>How much memory will your data need? (**ready**) (added)<br>Why Redis can use more memory than your data (**ready**)<br>Reading INFO memory and MEMORY DOCTOR (**ready**)<br>Active defragmentation: moving data together (**ready**) | Memory ledger |
| **11. Eviction policies**. What Redis does when it reaches its memory limit. | When memory is full: eviction (**ready**)<br>Keys that may go, and keys that must stay (**ready**) (added)<br>How Redis picks which keys to remove (**ready**)<br>LRU or LFU: last used, or often used? (**ready**) (added)<br>Living with a full cache (**ready**) (added) | Eviction arena |
| **12. Expiration and the keyspace**. What happens to a key when its time is over. | Giving a key an end: EXPIRE and TTL (**ready**) (added)<br>How expired keys are removed (**ready**)<br>A message when a key expires (**ready**) (added)<br>Using expiry in a real system (**ready**) | Expiry timeline |

### Level 4: Saving data to disk (Intermediate)

| Module | Lessons | Lab |
|---|---|---|
| **13. RDB snapshots**. How Redis saves all its data to one file, and what a crash can still lose. | What is a snapshot? (**ready**) (added)<br>Saving while the data changes: fork and copy-on-write (**ready**)<br>How much can a crash lose? (**ready**) (added)<br>What is in the file dump.rdb? (**ready**) (added)<br>Restarting from a snapshot (**ready**) | Snapshot and crash |
| **14. The append-only file**. How Redis writes down every change, and how safe your last write is. | The append-only file: saving every change (**ready**)<br>How often to the disk? The setting appendfsync (**ready**) (added)<br>What does Redis write into the log? (**ready**) (added)<br>Keeping the append-only file small (**ready**)<br>When the log is damaged (**ready**) (added) | AOF durability bench |
| **15. RDB, AOF or both**. How to choose between the two ways of saving data, or use both. | Comparing recovery time, loss and overhead (**ready**)<br>Running RDB and AOF together (**ready**)<br>Backups you have actually restored (**ready**) | Persistence chooser |

### Level 5: One server, many clients (Advanced)

| Module | Lessons | Lab |
|---|---|---|
| **16. Networking**. How commands and answers travel, and what slows them down. | Pools and shared connections (**ready**)<br>Pipelining and round trips (**ready**)<br>Big answers and slow lines (**ready**) (added)<br>Client buffers and backpressure (**ready**)<br>Commands that wait (**ready**)<br>RESP3 and client-side caching (**ready**) (added) | Round trip visualizer |
| **17. Event loop and concurrency**. Why one slow command makes everyone wait, and what the extra threads do. | One slow command makes everyone wait (**ready**)<br>Cut a long job into steps (**ready**) (added)<br>Jobs beside the main thread (**ready**) (added)<br>I/O threads: help with the network (**ready**) | Main thread timeline |

### Level 6: Measuring speed and fixing slow systems (Advanced)

| Module | Lessons | Lab |
|---|---|---|
| **18. Performance and benchmarking**. How to measure the speed of Redis without fooling yourself. | Latency, throughput and percentiles (**ready**)<br>redis-benchmark: measure it right (**ready**)<br>What is full: processor, memory or network? (**ready**) (added)<br>The slow log and INFO commandstats (**ready**)<br>LATENCY DOCTOR, MONITOR and watching a server (**ready**) (added)<br>Find the keys that cost the most (**ready**) (added) | Workload playground |
| **19. Performance problems**. Very big keys, very busy keys and sudden rushes: how to spot them and fix them. | Big keys (**ready**)<br>Hot keys (**ready**)<br>Cache stampede: everybody at once (**ready**)<br>Avalanche and penetration (**ready**) (added)<br>No free connections (**ready**)<br>Slow scripts, a full processor, a full network (**ready**) (added)<br>Find the cause: a call at night (**ready**) | Incident room |

### Level 7: Copies on other servers (Advanced)

| Module | Lessons | Lab |
|---|---|---|
| **20. Replication**. How a second server keeps a copy of the data, and what happens when the first one stops. | Primary and replica (**ready**) (added)<br>PSYNC: how a replica catches up (**ready**)<br>Full sync: copy everything (**ready**) (added)<br>Read from replicas, and live with the lag (**ready**) (added)<br>When the primary stops: failover (**ready**)<br>WAIT and WAITAOF: is it safe? (**ready**) (added) | Replication bench |
| **21. Sentinel**. A helper program that notices a stopped server and puts a replica in its place. | Why you need Sentinel (**ready**) (added)<br>Is it really down? (**ready**)<br>Vote, and choose a new primary (**ready**)<br>How programs find the new primary (**ready**) (added)<br>Two primaries at once (**ready**) | Sentinel simulator |

### Level 8: Sharing data between servers (Advanced)

| Module | Lessons | Lab |
|---|---|---|
| **22. Cluster architecture**. How several servers share the keys, and how a client finds the right one. | How a cluster decides where a key lives (**ready**)<br>Start a small cluster (**ready**) (added)<br>MOVED: the key lives on another server (**ready**)<br>ASK: while a slot is moving (**ready**) (added)<br>How the servers talk to each other (**ready**)<br>Move whole slots in one go (**ready**) (added) | Cluster board |
| **23. Cluster replication and failover**. How a cluster decides that a server is gone, and who takes over. | Which server is down? (**ready**)<br>A replica takes over (**ready**)<br>When does a cluster stop answering? (**ready**)<br>What a cluster doesn't promise (**ready**) (added) | Partition simulator |
| **24. Scaling Redis**. When to use a bigger server, more servers, or neither. | A bigger server, or more servers? (**ready**) (added)<br>What is full first? (**ready**)<br>Read from replicas (**ready**)<br>Share the keys without a cluster (**ready**) (added)<br>When more servers don't help (**ready**) | Growing application |

### Level 9: Transactions, scripts, messages and search (Advanced)

| Module | Lessons | Lab |
|---|---|---|
| **25. Transactions and atomicity**. How to make several changes as one step. | MULTI and EXEC: several commands as one (**ready**)<br>WATCH: has somebody changed it? (**ready**)<br>One script instead of many commands (**ready**) (added)<br>What a transaction promises (**ready**) | Two clients, one balance |
| **26. Lua and Functions**. How to run small programs inside Redis, next to the data. | Your first script: EVAL (**ready**)<br>Send a script only once: EVALSHA (**ready**) (added)<br>Functions: scripts with a name (**ready**)<br>When a script never ends (**ready**) (added)<br>Scripts in a cluster (**ready**) | Script bench |
| **27. Pub/Sub and Streams**. Two ways to send messages: only to those who listen now, or kept for later. | Pub/Sub and its limits (**ready**)<br>Streams and consumer groups (**ready**)<br>How long do entries stay? (**ready**) (added)<br>Pending entries and recovery (**ready**)<br>Sharded Pub/Sub (**ready**) (added) | One message, two transports |
| **28. Search and retrieval**. How to find data by its content, not only by its key. | An index over your hashes and JSON (**ready**) (added)<br>Querying, scoring and aggregating (**ready**) (added)<br>Vector and hybrid search (**ready**) (added)<br>Semantic caching and retrieval (**ready**) (added) | Search bench |

### Level 10: Building and running real systems (Advanced)

| Module | Lessons | Lab |
|---|---|---|
| **29. Caching architectures**. The main ways to use Redis in front of a slower database, and how to keep the copy correct. | Read and write strategies (**ready**)<br>Invalidation and consistency (**ready**)<br>Stampedes, negative caching and warming (**ready**) | Cache strategy lab |
| **30. Building systems with Redis**. How to get from a requirement to a working design. | From a requirement to a data model (**ready**) (added) | Who is watching? |
| **31. Distributed locks**. How to let only one program at a time do a job, and where that can go wrong. | SET NX and safe release (**ready**)<br>Leases, pauses and fencing tokens (**ready**)<br>Redlock and the arguments about it (**ready**) | Lock contention lab |
| **32. Production operations**. Settings, security, monitoring and upgrades. | Configuration and dangerous commands (**ready**)<br>ACLs, TLS and network isolation (**ready**)<br>Monitoring and alerts (**ready**)<br>Upgrades and incident response (**ready**) | Operations room |

### Level 11: Reading the Redis source code (Expert)

| Module | Lessons | Lab |
|---|---|---|
| **33. Startup and the main loop**. Where the program starts, and the loop that runs everything. | Reading the source tree (**ready**)<br>Server initialization (**ready**)<br>ae.c line by line (**ready**)<br>Command tables and call() (**ready**)<br>How modules plug in (**ready**) (added) | Annotated walkthrough |
| **34. Structures in C**. How strings, tables, sorted sets and lists are written in C. | kvobj and sds (**ready**)<br>dict and kvstore (**ready**)<br>The skip list and the B+ tree (**ready**)<br>quicklist and listpack (**ready**) | Annotated walkthrough |
| **35. Subsystems in C**. How expiry, saving, replication and clusters are written in C. | Expiry and eviction (**ready**)<br>RDB and AOF (**ready**)<br>Replication (**ready**)<br>Cluster (**ready**) | Annotated walkthrough |

## 4. Interactive labs

Built:

| Lab | Module | Mode | What you do | What it leaves out |
|---|---|---|---|---|
| One list, two servers | 1 | Visual simulation | Two web servers write to the same list. Find out why some data gets lost, and how Redis prevents it. | It counts only the visits that are sent, not the small extra parts of each message. The times are not measured. The check for changes works like the commands GETS and CAS in Memcached. |
| Parts of a Redis server | 1 | Visual simulation | See which part of the server does the work for seven everyday events. | It shows the most important steps of each event, with one function of the source code for each step. It doesn't show how long a step takes. |
| Does Redis fit? | 1 | Visual simulation | Describe your data and see which design suits it. | The memory for each value follows the real sizes in Redis 8.12. The other rules are only rough guides. If the database answers in 5 ms or less, the lab calls it quick enough. At 2 ms or less it also says that a cache is not worth the work. A quarter of the memory should stay free. |
| Three designs compared | 1 | Visual simulation | Send the same requests to PostgreSQL alone, PostgreSQL with Redis, and Redis alone. | The times are the numbers that you set, not measurements. Requests run one after another. A real database under heavy load would be slower. |
| Terminal | 2 | Command simulator | Type Redis commands and see what each one changes in memory. | This is a copy of Redis that runs in your browser. Its answers were compared with a real Redis 7.0 server. Newer features follow the source code of Redis 8.12. It has only one client and one database. It doesn't save to disk, and it can't run scripts. |
| From start to stop | 2 | Visual simulation | Start a server step by step, stop it in four ways and see what is left. | The only data is one counter. Redis saves a snapshot only when it stops here. A real server also saves while it runs, when one of its rules is met. The append-only file is off, as in the normal settings. The steps of the start take as long as you want. In a real server they often take less than a second. |
| Message inspector | 2 | Exact calculation | See the exact bytes that a command and its reply send over the network. | The bytes are the same as in a real conversation, but nothing is really sent over a network. It knows only the commands of the lab terminal. |
| The journey of a command | 3 | Visual simulation | Follow one command through the server, step by step. | It shows the ten main steps for one client. A real server has more of them, for example in a cluster or with I/O threads. |
| Bytes in, bytes out | 3 | Visual simulation | Let a command arrive in pieces, and send a big answer to a slow client. | On the way in, one press is one piece of the message. In a real network you can't choose where a message is cut. On the way out, there is room for 100 KB between Redis and the client. A real computer chooses that number itself. The limit of 500 KB is only an example. |
| The checks before a command | 3 | Exact calculation | Choose a command and a situation, and see which check refuses it. | It has the seven checks that you meet most. A real server has more, for example in a cluster, after a failed save and inside a transaction. The order and the error messages follow the source code of Redis 8.12. The user who may only read has the rights +@read. |
| One turn of the event loop | 3 | Visual simulation | Send commands, let time pass, and move the loop on by hand. | A real turn often takes less than a millisecond. Each client sends one short command here. The only regular job is serverCron, and it runs every 100 ms. |
| Inside a string | 4 | Exact calculation | See where every byte of a stored text goes. | The sizes are calculated with the rules of Redis 8.12 on a 64-bit Linux computer. On other computers they can differ a little. The memory that the main table needs for each key is not counted. |
| From a text to a block of memory | 4 | Exact calculation | Choose the length of a text and see which block of memory it gets. | The sizes are calculated with the rules of Redis 8.12 on a 64-bit Linux computer. Only the block of the text is shown, not the key. Texts of up to 41 bytes are left out, because they can share a block with their key. |
| Inside a list | 5 | Exact calculation | Add and remove values at both ends, and see how Redis packs them into blocks. | Redis can also compress the blocks in the middle of a long list. The lab does not do that. In the version Many blocks, one block holds only 4 values at the start, so that you can fill it quickly. The normal limit is 8 KB. A block of a long list is also called a node. |
| The way to one value | 5 | Exact calculation | Choose a position in a list of a million values and count the steps that Redis needs. | All values are like name:0000001, and all nodes are full except the last one. A real list has nodes that are only partly full. The steps and the bytes are calculated with the rules of Redis 8.12. They are not measured times. The name of the key is not counted. |
| Inside a hash | 6 | Exact calculation | Add, change and delete fields, see when a small hash changes its form, and how a big one grows. | A real server puts the fields into other buckets, because it adds a secret random number to its calculation. The lab always moves the next bucket in order. A real server often moves the bucket that it is reading anyway. The limits are lower than normal, so that you reach them quickly. For compact hashes and for fields with a TTL, the memory is about right, but not exact. The clock of the lab starts at 0, so its end times are short numbers. On a real server each of them needs 10 bytes. |
| From a name to a bucket | 6 | Exact calculation | Type the name of a field and follow the calculation that finds its bucket. | The lab uses a simple hash function. Redis uses one with a secret random number, so its numbers are different. You choose the size of the table here. A real table grows by itself when it is full. |
| Many keys or a few hashes | 6 | Exact calculation | Store a million small counters in four ways and compare the memory. | All counters have the value 1, and the numbers of the products have no gaps. The sizes are calculated with the rules of Redis 8.12 on a 64-bit Linux computer. A server needs more memory for connections and for the program itself. |
| Inside a set | 7 | Exact calculation | Build sets, see how they are stored, combine them and count the work. | The lab counts the checks and the members that are added or removed. It does not measure time. For members with a TTL, a set may have only 4 members before it becomes a hash table, and the memory is about right, but not exact. The clock of the lab starts at 0, so its end times are short numbers. On a real server each of them needs 10 bytes. |
| Search a sorted row | 7 | Exact calculation | Look for a number in an intset and count how many numbers Redis has to look at. | The row holds 10, 20, 30 and so on. The steps follow the source code of Redis 8.12. Before the first look, Redis also compares the number with both ends of the row. The lab doesn't count these two. |
| Inside a sorted set | 8 | Exact calculation | Add, find and move members, and see how the skip list keeps them in order. | Redis servers up to 8.10 keep large sorted sets in a skip list. Redis 8.12 uses a B+ tree. The commands and their answers are the same. The levels are random, but the lab always draws the same random numbers, so you can repeat a test. In the version Small and large, a small sorted set may have only 4 members. The normal limit is 128. |
| Read a part of the list | 8 | Exact calculation | Put one ZRANGE command together and see which players it reads. | The lab has only eight players and one command. LIMIT always skips 0 players here. |
| Inside a B+ tree | 8 | Exact calculation | Add members until a block is full, find a position, and compare the tree with a skip list. | The picture of the tree starts with leaves for only 4 members, so that you see splits soon. In Redis, and in the comparison, it is up to 96 members and at most 4 KB. The bytes for each member are about right, not exact. The number of blocks says how often Redis has to go to another place in memory. It is not a measured time. |
| One thing, stored in different ways | 9 | Exact calculation | Store the same thing in three or four ways, and compare the memory and the commands. | The answers and their sizes come from the simulated server. The memory is calculated, not measured, so compare the bars and don't rely on single bytes. The lab doesn't measure time. |
| One bit for each user | 9 | Command simulator | Mark who was here on three days, combine the days, and store small counters. | A bitmap is a string here, as it is in Redis with the normal settings. The compressed form of Redis 8.12 (Roaring) isn't in the lab. A value stops at 1 MB. |
| Counting without a list | 9 | Exact calculation | Count thousands of users in 12 KB and see how far off the number is. | The lab calculates in the same way as Redis, and it gave the same numbers as a real 7.0 server. The memory of the set is an estimate. |
| Places near you | 9 | Exact calculation | Move a circle over a map and see which places Redis reads. | The 40 cafés are invented. The boxes, the scores and the distances are calculated as in Redis. The map is flat, so a circle isn't perfectly round. |
| Inside a stream | 9 | Exact calculation | Add and delete entries, and see what stays in memory. | The blocks are small here, so that you see them get full. In Redis a block normally has room for 100 entries or 4,096 bytes. The lab has no consumer groups. |
| Change a part of a document | 9 | Command simulator | Change one value in a JSON document, and compare the work with a string and a hash. | The lab knows five JSON commands and simple paths. The bytes that travel are exact. The lab doesn't show how much memory the document needs in Redis. |
| Small memory, small mistakes | 9 | Exact calculation | Fill filters and counters, and measure how often they are wrong. | The filters and counters are calculated as in the program code that Redis uses. The 2,000 questions are about items that were never added. The events are invented, and the random numbers are the same each time. |
| Inside an array | 9 | Exact calculation | Store values near and far from each other, and see how Redis keeps them. | The rules for the slices are those of Redis 8.12. The memory is calculated, not measured. Numbers with a decimal point are stored as texts here. |
| Finding similar things | 9 | Visual simulation | Follow a search for the nearest points, layer by layer. | Each point has only two numbers, so that you can see it. Real vectors have hundreds, and Redis compares their directions, not their distance on a map. The links and layers are built as in Redis. The random numbers are the same each time. |
| Numbers over time | 9 | Exact calculation | Add measured values, count their bits, and let old ones go. | The bits are calculated as in the program code that Redis uses. New samples must be later than the old ones here. The lab has no labels. |
| Memory calculator | 10 | Exact calculation | See how many bytes each key needs, and why deleted keys can leave gaps. | The sizes are calculated from the source code of Redis 8.12 for 64-bit Linux. They are not measured. A real server also needs memory for connections and for the program itself. The six servers are invented, but the checks and limits are the ones that Redis uses. In the views with pages, all blocks have the same size, and a page has only a few of them. |
| When memory is full | 11 | Visual simulation | Fill a very small server and see which keys Redis removes under each rule. | Every key needs the same amount of memory here, and the limit is a number of keys. In a real server it is a number of bytes. The lab notes to the millisecond when a key was used, and Redis only to the second. The way Redis chooses a key, the counters, and the extra memory that Redis allows when all keys are protected, follow the source code of Redis 8.12. |
| How keys expire | 12 | Visual simulation | Watch keys reach the end of their time and see when Redis really deletes them. | The lab shows the main cleaning, which runs ten times a second. In a real server the cleaning also stops when it takes too long, and short extra cleanings can run in between. The view with the message assumes that few of the keys with a TTL have expired. |
| Save a snapshot, then crash | 13 | Visual simulation | Save the data to a file, crash the server and count what is missing. | In the view of the file, all values are texts, and the bytes follow the source code of Redis 8.12. The other views are simpler than a real server: a page holds four keys. A real page holds 4 KB of memory, and Redis decides what goes into it. A new key gets a place at the end here. In a real server it can land on an old page, and then that page is copied too. |
| Save every change, then crash | 14 | Visual simulation | Follow a change on its way to the disk, then cut the power and see what is left. | The lab shows when Redis calls write() and fsync(). It doesn't show how your disk behaves: some disks and cloud disks say "done" too early. With the setting no, Linux writes after 30 seconds here. In the version about the small log, a rewrite always takes 1.2 seconds. The log counts only the INCR commands. In the version with six commands, each one always gives the same answer. |
| How should you save your data? | 15 | Exact calculation | Say what you store and what you may lose, and see which way of saving fits. | The loss follows from when Redis writes to the disk. The other numbers are calculated from the speeds that you set, and your own server can be faster or slower. With the setting no, Linux writes after 30 seconds here. For the extra memory, each change copies one page of 4 KB. In the version with the backup, a base file is ready when you say so. |
| On the way to Redis and back | 16 | Visual simulation | Send commands together, share connections, slow a client down, and keep copies in your program. | All times are calculated and not measured. Redis needs 1 microsecond for each command in the view with the trips. The limits for slow clients, the order of waiting clients and the rules for the copies follow the source code of Redis 8.12. A real connection has more buffers in the operating system, so Redis closes it a little later than here. |
| One worker, many clients | 17 | Visual simulation | Many clients share one main thread. See how long each of them waits. | You set how long each step takes, and the lab calculates the waiting from that. These are not measurements of Redis. With several threads, the lab lets them read all requests before the first command runs. In a real server, reading and running overlap. In the view with the long job, the times of the long jobs were measured on Redis 7.0.15 with a million keys or members, and one GET arrives every 2 ms. |
| Measure Redis | 18 | Visual simulation | Load one main thread, run a calculated benchmark, fill the slow log and find the busiest keys. | Nothing here is a measurement of your server. The benchmark calculates with costs that we measured once on Redis 7.0.15, and the other views use times that you set. Each run rolls dice that are always the same after Reset. The rules of the slow log and of HOTKEYS follow the source code of Redis 8.12. |
| The incident room | 19 | Visual simulation | Something is wrong with a server. Run the usual commands, find the cause and try a fix. | The server is made up, and its numbers are calculated. Names and fields are the ones from Redis 8.12, but the answers are shortened. Each Next incident picks another cause and other names. The network has 1 Gbit/s, and a program gives up after 50 ms. |
| When keys expire | 19 | Visual simulation | A busy key expires. Watch how many queries reach the database, and try five kinds of protection. | Reads come at random moments, but the same dice are rolled after every Reset. The database always needs the time that you set. A real one gets slower when it has a lot to do. |
| Copies on other servers | 20 | Visual simulation | Two servers copy a third one. Break a connection or crash the main server, and see what is lost. | Every change is 30 bytes and every step is 0.1 seconds. A replication ID has 8 characters here and 40 in Redis. In the lab, a replica takes over at once, and always the one with the highest offset. The old primary comes back with all its data. In a real system, a program such as Sentinel first has to notice the crash. The view about copying everything calculates with the speeds that you set. WAIT and WAITAOF follow the source code of Redis 8.12, in steps of 100 ms. |
| Sentinels at work | 21 | Visual simulation | Stop a primary, cut a computer off, and follow the Sentinels until there is a new primary. | The times follow the source code of Redis 8.12, in steps of 0.1 seconds. After a failed vote, the lab tries again sooner than a real Sentinel. The Sentinels watch only the primary here, and all replicas are moved at the same time. |
| Keys in a cluster | 22 | Visual simulation | Find out which server holds a key, move keys, and stop a server. | The slot numbers are the real ones. Servers have a letter here. In a real answer you see an address, such as 10.0.0.2:6379. The servers notice a stopped server and choose its replica at once. In a real cluster this takes 15 seconds or more with the default settings. |
| Servers that talk to each other | 22 | Visual simulation | Introduce two servers to each other, or stop one, and watch the news spread through the cluster. | Each press is one second with all its messages. In reality they are spread over the second. All servers here are primaries with slots. Extra parts of a message, for example for names, aren't counted. |
| Move a slot while people use it | 22 | Visual simulation | Move the same slot key by key and in one go, with the same commands, and compare what the clients notice. | A step is a small amount of time and not a measurement. The slot has only 12 keys. The rules of the newer way follow the source code of Redis 8.12. |
| A cluster in trouble | 23 | Visual simulation | Put the servers of a cluster into three rooms, stop or cut off some of them, and see who still answers. | Servers that can reach each other always agree at once here. In reality, the news needs a moment. Only one replica at a time asks for votes. With two replicas, the first one is up to four seconds behind on purpose. |
| A growing application | 24 | Exact calculation | Let a shop grow month by month, and decide when it needs more memory, replicas or a cluster. | Everything is calculated from the numbers that you set. Nothing is measured. All commands cost the same here. The time for an answer comes from a simple formula for a waiting line, with 0.5 ms for the network and 10 microseconds for each command. |
| Several commands as one | 25 | Command simulator | Let two programs take money from one account, command by command. Then break a transaction in three ways. | You decide who sends the next command. On a real server, that depends on who arrives first. The rules and the bytes in the log are the real ones, and we compared them with Redis 7.0.15. In the lab, a crash always hits the end of the log. |
| Small programs inside Redis | 26 | Command simulator | Write a script in Lua, run it next to the data, and see what it does to everybody else. | The page has its own small Lua, which was compared with a real Redis 7.0.15. A few rare parts of Lua are missing. The clock stands still. A script with very many steps counts as one that never ends. |
| Messages | 27 | Visual simulation | Lose a message, share work between workers, crash one of them, and count what one message costs a cluster. | Who gets a message, the limits for slow listeners, pending entries and the lag follow the source of Redis 8.12.2. Entry IDs are 1-0 and 2-0, not times. Time moves only when you press a button. Copies between servers are counted, not measured. |
| Search bench | 28 | Visual simulation | Build an index, ask it by words, prices and meaning, and find out when a cache gives a wrong answer. | The products, the vectors with two numbers and the similarities are invented. The search language has only its most important parts, without stems. Scores count words only, with the BM25 formula and the usual numbers 1.2 and 0.75. The vector search compares all products, so it never misses one. It follows the documentation of Redis Search and was not compared with a real server. |
| Cache and database | 29 | Visual simulation | One price in a cache and in a database. Change it, break things, and look for old prices. | There is only one price, and each step takes no time. The second view tries every possible order of the steps that you see. A real system has more steps, more programs and copies of the database. |
| Who is watching? | 30 | Visual simulation | Count people with a counter and with a sorted set. Then let a laptop run out of battery. | At most eight people, and time moves only when you press the button. All players send their messages at the same second, and no message gets lost, except when a battery is empty. |
| Only one at a time | 31 | Visual simulation | Take a lock, let its owner fall asleep, break servers and clocks, and see who writes. | A server answers after 5 ms. If one can't be reached, the workers wait 50 ms. The clocks of the workers are always right, and the clock of a server jumps only when you say so. For different clocks, the lab takes off 1% of the time and 2 ms. |
| Operations room | 32 | Visual simulation | Repair a settings file, write rules for one user, choose alarms, and move three servers to a new version. | The answers about rules were compared with ACL DRYRUN of Redis 7.0.15, for 76 common commands. The settings file follows the rules in the source code, for one invented machine. The day with its numbers and the times of the upgrade are invented. |
| Read the code with me | 33 | Visual simulation | Short pieces of the real C code of Redis, one step at a time, with an example and simple words. | The lines are exactly those of Redis 8.12.2. We worked out the values by hand for one example. They don't come from a running server. |

## 5. System design projects

All 13 projects are ready. Each one starts with a simple version, shows what goes wrong with it, and ends with a check of all choices. The experiments differ, because the problems do. The shared parts are in `src/screens/projects/kit.tsx`, and the list with its lessons, labs and docs is in `src/data/projects.ts`.

1. **Rate limiter**: Stop a user from sending too many requests, for example more than 10 a minute. You choose how to count, and what happens when Redis is down. Experiments: four ways to count, a race between servers, memory.
2. **Short links**: Turn long web addresses into short ones, and answer popular links from memory. Experiments: codes from a counter or by chance, a cache with a robot, wrong codes, 301 or 302.
3. **Leaderboard**: Show the best players of a game, and each player's own place. Experiments: best round or sum, the same points, weeks, parts of a board.
4. **Login sessions**: Remember who is logged in, and log people out after a while. Experiments: two servers, idle and fixed time, log out everywhere, a full memory.
5. **Job queue**: Put slow jobs in a line, and don't lose one when a worker crashes. Experiments: three ways to take a job, a slow worker, a job that always fails, number of workers.
6. **Locks between servers**: Make sure that only one server does a job at a time. Experiments: a crash, a lock that is too short, somebody else's lock, a sleeping server, a failover.
7. **Live visitor counter**: Count visits and visitors while they happen. Experiments: set, bitmap or HyperLogLog, a week, the last five minutes, a famous page.
8. **Who is online**: Show which users are here now or were here a minute ago. Experiments: lost signals, two devices, telling friends.
9. **Notifications**: Send messages to people who are online, and keep them for people who aren't. Experiments: coming back without a gap, the number on the bell, a million followers.
10. **Keeping a cache correct**: Make sure that people don't see old data after a change. Experiments: the order of steps, a slow copy of the database, one price on many pages.
11. **A cache for very high traffic**: Share the work between many Redis servers, even when everybody wants the same key. Experiments: a key that everybody wants, a broken server, keys that end together.
12. **Messages between services**: Let several programs share a stream of messages, and handle each one. Experiments: list, Pub/Sub or stream, an outbox, the order of messages, a program that is away.
13. **Rate limiter for several countries**: Keep one limit for a user when your servers are far apart. Experiments: five designs with the same requests, how often the places talk, a broken line.

## 6. Frontend and backend

**Frontend.** Static pages with client components where something moves. Lesson text is rendered to HTML at build time. Each group of labs is a separate chunk. No state library: labs use reducers, progress uses `useSyncExternalStore`.

**Backend.** The first release has none. Two later features would need one:

| Feature | Service | Stores |
|---|---|---|
| Real Redis sandbox | Session broker and isolated workers | Nothing after the session ends |
| Progress across devices | Accounts, and a small database | Only if you decide to add accounts |

## 7. Simulation and execution

**Mode 1, visual simulation (built).** For algorithms over time: eviction, expiry, fork and copy-on-write, fsync, replication, cluster, event loop. Inputs such as latency are chosen by the learner. No output is presented as a measurement.

**Mode 2, command simulator (built).** About 100 commands with the real thresholds, encodings, error messages and allocation sizes. `npm run verify:redis` runs random commands against a real server and reports any difference.

**Mode 3, real Redis (designed, not built).** This needs hosting, a budget and a decision from you.

```
browser  --HTTPS/WebSocket-->  broker  -->  worker: one microVM per session
                               |             redis-server + a thin command proxy
                               +-- session token, rate limits, queue
```

- **Isolation:** one Firecracker microVM, or a gVisor container, per session. No shared Redis and no logical databases as a boundary.
- **Limits:** 0.25 vCPU, 64 MB of memory with `maxmemory 32mb` and `noeviction`, 10 minutes per session, 2 seconds per command at the proxy, 64 KB per reply.
- **Network:** no outbound traffic. The proxy is the only way in, and the browser never gets a Redis address.
- **Commands:** an ACL with an allow-list. `CONFIG` is limited to the settings lessons use. `DEBUG`, `MODULE`, `REPLICAOF`, `MIGRATE`, `SHUTDOWN`, `SAVE`, `ACL` and `CLUSTER` are off, except in labs that provide their own topology.
- **Reset:** the VM is thrown away. A pool of warm snapshots keeps starts short.
- **Abuse:** per-address and global session caps, a proof-of-work or similar check when load is high, and no custom modules.
- **Hybrid labs:** the same command goes to the real server and the simulator. The page shows the real reply and the simulator's picture, and says so if the two disagree.

## 8. Design system and UX

The site follows your portfolio's design system. `docs/DESIGN.md` lists the colours, the type, the parts and the rules for labs.

**Idea.** The keyspace is the material. Bytes, buckets and slots are drawn as they are, and colour is reserved for roles.

| Role | Used for |
|---|---|
| Server, primary | Main thread, primary nodes, object headers |
| Client | Requests and keys |
| Replica | Replica nodes and streams |
| Memory | Values, copied pages |
| Network | Headers on the wire, transit time |
| Persistence | Disk, saved pages, success |
| Failure | Errors, lost writes, slow commands |

- **Type:** Manrope for headings, DM Sans for reading, JetBrains Mono for anything Redis would print. All are bundled, so no font is fetched from another site.
- **Lessons:** one step at a time, without a sidebar. A bar on top holds the way back to the module, the place in the lesson, "One page" and the sources. A dock at the bottom holds the way back and on. Each step has its own address.
- **Other pages:** no sidebar. A floating bar on top holds the main places, and its menu holds every page. The path lists all modules, each module has a page of its own, and the labs stand in groups. The look follows Nearest Lab.
- **Motion:** only state changes move, and `prefers-reduced-motion` is respected.
- **Themes:** light and dark. The first visit follows the system setting.
- **Honesty in the interface:** every lab carries its mode and one sentence on what it leaves out. Planned lessons are labelled and never open an empty page.

## 9. Roadmap

You asked for one module at a time, so the roadmap is a queue. A module is finished when its lessons, labs, challenges, sources and checks meet the definition of done in the brief. Then it is delivered, and the next one waits for your word.

| Step | Scope | State |
|---|---|---|
| Foundation | Shell, path, lesson page, progress, themes, design, command reference | Done |
| Module 1 | Understanding Redis: 5 lessons, 4 labs, 5 challenges | Done |
| Audit | Everything built so far: plain English, examples, a word list, easier setup, fixed bugs. `docs/AUDIT.md` has the list | Done |
| Step by step | All lessons cut into steps, in the format shared with the other labs. `docs/AUTHORING.md` says how | Done |
| Module 2 | Installing and running Redis: 6 lessons (3 new), 3 labs, 6 challenges | Done |
| Module 3 | Command execution: 7 lessons (5 new), 5 labs (3 new), 7 challenges | Done |
| Light and dark switch | At the top of every page | Done |
| Module 4 | Strings: 6 lessons (3 new), 3 labs (1 new), 6 challenges | Done |
| Module 5 | Lists: 5 lessons (3 new), 3 labs (1 new), 5 challenges | Done |
| Module 6 | Hashes: 7 lessons (5 new), 4 labs (2 new), 7 challenges | Done |
| Module 7 | Sets: 6 lessons (4 new), 3 labs (1 new), 6 challenges | Done |
| Module 8 | Sorted sets: 8 lessons (5 new), 4 labs (2 new), 8 challenges | Done |
| Module 9 | Other data types: 13 lessons, 11 labs (10 new), 13 challenges | Done |
| Module 10 | Memory architecture: 5 lessons, 4 views of the memory lab (2 new), 5 challenges | Done |
| Module 11 | Eviction policies: 5 lessons, 3 views of the eviction lab (1 new), 5 challenges | Done |
| Module 12 | Expiration and the keyspace: 4 lessons, 3 views of the expiry lab (1 new), 4 challenges | Done |
| Module 13 | RDB snapshots: 5 lessons, 4 views of the snapshot lab (2 new), 5 challenges | Done |
| Module 14 | The append-only file: 5 lessons, 4 views of the log lab (2 new), 5 challenges | Done |
| Module 15 | RDB, AOF or both: 3 lessons, 1 new lab with 2 views, 3 challenges | Done |
| Module 16 | Networking: 6 lessons, 1 new lab with 6 views, 6 challenges | Done |
| Module 17 | Event loop and concurrency: 4 lessons (2 new), 4 views of the event loop lab (1 new), 4 challenges | Done |
| Module 18 | Performance and benchmarking: 6 lessons, 1 new lab with 4 views, 6 challenges | Done |
| Module 19 | Performance problems: 7 lessons, 2 new labs with 8 views, 7 challenges | Done |
| Module 20 | Replication: 6 lessons (4 new), 5 views of the replication lab (3 new), 6 challenges | Done |
| Module 21 | Sentinel: 5 lessons, 1 new lab with 3 views, 5 challenges | Done |
| Module 22 | Cluster architecture: 6 lessons (4 new), 3 labs with 6 views (2 labs new), 6 challenges | Done |
| Module 23 | Cluster replication and failover: 4 lessons, 1 new lab with 3 views and a new view of the gossip lab, 4 challenges | Done |
| Module 24 | Scaling Redis: 5 lessons (2 added), 1 new lab with 5 views, 5 challenges | Done |
| Module 25 | Transactions and atomicity: 4 lessons (1 added), 1 new lab with 2 views, 4 challenges | Done |
| Module 26 | Lua and Functions: 5 lessons (2 added), 1 new lab with 5 views, 5 challenges | Done |
| Module 27 | Pub/Sub and Streams: 5 lessons (2 added), 1 new lab with 5 views, 5 challenges | Done |
| Module 28 | Search and retrieval: 4 lessons (all added), 1 new lab with 5 views, 4 challenges | Done |
| Module 29 | Caching architectures: 3 lessons, 1 new lab with 2 views, 3 challenges | Done |
| Module 30 | Building systems with Redis: 1 lesson, 1 new lab, 1 challenge | Done |
| Module 31 | Distributed locks: 3 lessons, 1 new lab with 3 views, 3 challenges | Done |
| Module 32 | Production operations: 4 lessons, 1 new lab with 4 views, 4 challenges | Done |
| Module 33 | Startup and the main loop: 5 lessons, 1 new lab that explains real C code, 3 challenges | Done |
| Module 34 | Structures in C: 4 lessons, 8 more views in the lab with C code, 4 challenges | Done |
| Module 35 | Subsystems in C: 4 lessons, 7 more views in the lab with C code, 4 challenges | Done |
| Design like Nearest Lab | No sidebar: a floating bar, a path, a page for each module, the labs in groups, lab pages in the colour of their module | Done |
| Architecture | How Redis is built inside: an interactive diagram with nine views, a panel for each of 92 components, 16 questions step by step, all of it as text, a list of what the documentation leaves open, all sources | Done |
| Visitor numbers | Vercel Web Analytics: page views and visitors, no cookies, no custom events. Loaded only in a build on Vercel. The steps are in `docs/HOSTING.md` | Done. Analytics has to be enabled in Vercel |
| Ready for the public | `robots.txt`, a sitemap, `llms.txt`, a title and description for each page, pictures for shared links, icons, facts for search engines, a helpful 404 page, safety headers, and a check of all finished pages | Done. Opens on 1 January 2027 |
| Countdown | Every address shows it until the opening on 1 January 2027, India time. The server opens the site by itself | Done. Not tried on Vercel yet |
| Check of the live site in a browser | 32 faults found and changed, see `docs/ACCURACY.md` | Done. The new version needs one more look |
| 12 more projects | One after another, each with its own experiments: see section 5 | Done |
| Real Redis sandbox | Section 7 | Designed. Needs hosting |
| Automated browser tests, Safari and Firefox | | Planned |

## 10. In this release

- An architecture section: nine diagrams, 92 components, 146 connections and 16 questions step by step, each statement with its source
- Home page whose first control is a working command line
- 181 lessons across 35 modules, step by step or on one page, each with sources and official docs
- 60 labs, 179 checked challenges, a playground
- A command lookup with 555 commands, 86 topics, 77 settings and 30 errors
- A word list with 307 words, linked from the lessons
- A start file for Windows, and one for macOS and Linux
- 13 system design projects, each with experiments and a check of the choices
- A map of the Redis source with links to exact lines
- A title, a description and a picture of its own for each page, for search engines and shared links
- Progress, milestones, weak areas and resume, in the browser

Out of scope on purpose: accounts, comments, certificates, payments, a public Redis server, and any lesson that would have shipped without its lab.

## Questions for you

1. **Is the text easy enough now?** The lessons of Modules 1 to 35 are the pattern for the rest.
2. **Do you want the real Redis sandbox?** It is the first part that costs money to run.
3. **Is Keyspace Lab the name to keep?** The name is in `src/site.ts`, `Shell.tsx` and a few sentences.
