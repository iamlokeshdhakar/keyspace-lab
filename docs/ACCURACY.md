# Sources and limits

Where the facts of each module come from, and what the labs leave out.

## Baseline

Redis Open Source **8.12.2**, from the line released in November 2026. Three kinds of sources stand behind every lesson, and each lesson links its own:

- **The official docs** at redis.io, as they stood on 21 December 2026.
- **The source code** of Redis 8.12.2. Differences to 7.0, 7.2, 7.4, 8.0, 8.2, 8.4, 8.6, 8.8 and 8.10 come from the source code of those releases.
- **Redis 7.0.15** for example commands with their answers and for measured times. Where 8.12.2 is different, the lesson follows 8.12.2 and says so.

`npm run verify:redis` and `npm run verify:ext` compare the simulator with a `redis-server` on your computer. They start a server of their own and never touch one that already runs.

In general:

- **Memory figures** come from struct sizes and jemalloc size classes for 64-bit Linux. `MEMORY USAGE` on your server can differ.
- **Times in the labs** about the event loop, the architecture and replication are values that you set, not measurements.
- **The projects:** `DELEX`, `XACKDEL`, `XTRIM ... ACKED` and `HOTKEYS` need a newer version than 7.0 and follow the source code and the docs of 8.12.2. The numbers of requests, workers and servers are calculated from what the reader sets.

## Known simplifications in the engine

- The hash function is FNV-1a with a fixed seed. Redis uses SipHash-1-2 with a random seed.
- `INCRBYFLOAT` refuses integers above 2^53 with a `LAB` error, because JavaScript has no long double.
- Templates of compact hashes and the pages of the B+ tree are sized approximately.
- One client, one database, no scripting, no blocking commands. Commands that exist in Redis but not here answer with an error that starts with `LAB`.

Each lab's own limits are in `src/data/labs/` and appear under the lab.

## Moving to a newer Redis

1. Clone the new tag and run `node scripts/index-source.mjs <checkout>`. It rebuilds `scripts/source-index.json`.
2. Run `npm run content`. Any symbol that moved or vanished is listed by lesson.
3. Read the release notes against the files the lessons cite. Update the text and the `versions` line.
4. Run `node scripts/build-reference.mjs <docs checkout>` to refresh the command reference.
5. Run `REDIS_DOCS=<docs checkout> REDIS_SRC=<redis checkout> npm run verify:architecture -- --write` and correct each statement that it names.
6. Run `npm run verify:redis -- <new binary>` and `npm test`.

## Module 1

The facts about Memcached and PostgreSQL come from their own documentation, linked in the lessons. The story of the first version rests on the script that its author published. The labs are models: the numbers in them are the reader's assumptions, counted payload bytes, or struct sizes. Three limits in the lab "Does Redis fit?" are rules of thumb, and the lab says so.

## Module 2

- **Installing:** the steps come from the official Redis pages for Docker, macOS, Ubuntu and Windows (22 December 2026). The Redis page doesn't describe WSL. Its two commands, and the 10 seconds before Docker stops a container by force, are commonly known defaults.
- **Connecting, settings, start and stop:** messages and replies from Redis 7.0.15. The order of the start, the default values and the messages follow the source of 8.12.2.
- **The labs:** the start and stop lab is a model with one key and one snapshot rule. The story beside the terminal shows the real bytes of a command.

## Module 3

- **From Redis 7.0.15:** commands in pieces, several commands at once, broken messages, the errors on a full server, on a replica and for a user who may only read, and the client commands.
- **From the docs and the source of 8.12.2:** functions, order and normal values, `tcp-keepalive`, and the lower `maxclients` when the system allows too few open files.
- **Assumptions:** the times in the examples, and the room of 100 KB between Redis and the client in the lab about buffers.

## Module 4

- **From Redis 7.0.15:** the answers of the string commands, the limits of `INCR` and `DECR`, and which values become an int.
- **From the source of 8.12.2:** up to 41 bytes, key and value share one block, and blocks below 64 bytes come in steps of 8.
- **From the official docs:** `INCREX` and the newer conditions of `SET`, such as `IFEQ`.
- **From the simulator:** the answers of `MEMORY USAGE`, and the lesson says so.
- **Advice, not facts:** to stay below 100 KB for values that are read often.

## Module 5

- **From Redis 7.0.15:** the answers of the list commands, and a list with a million values: 1,713 nodes. The two times for `LINDEX` are averages of 2,000 calls. Other computers give other times.
- **From the source of 8.12.2:** a small list as a single listpack (since 7.2), and the way back at half of the limit.
- **From the official docs:** `LMOVEM`.
- **Calculated:** the memory of "one block for each value", with 24 bytes for three addresses and a block for the value.

## Module 6

- **From Redis 7.0.15:** the answers of the hash commands, the times, and the memory of a million counters stored in four ways. Other computers give other times.
- **Calculated for 8.12:** the second column of that table, because 8.12 stores single keys and big hashes in another way than 7.0. For small hashes, the lab differs from the measured memory by 1 to 6%.
- **From the source and the docs of 8.12.2:** compact hashes (since 8.10) and field expiration (since 7.4). Their memory in the lab is about right, not exact.
- **Not in the simulator:** `HIMPORT`, `HSCAN` and `HSETEX`.

## Module 7

- **From Redis 7.0.15:** the answers of the set commands, and the times on sets with 200 to 5 million members, as averages of 5 calls. Other computers give other times.
- **From the source of 8.12.2:** the form listpack for sets (since 7.2), the memory in the lessons, and member expiration (new in 8.12).
- **Not in the simulator:** `SSCAN`, `SINTERCARD`, `SUNIONCARD` and `SDIFFCARD`.

## Module 8: Sorted sets

- **From Redis 7.0.15:** all commands in the lessons, with their answers. That includes equal scores, `GT`, scores that are too long, paging by place and by score, and the way back to the small form with `ZRANGESTORE`.
- **Measured on Redis 7.0.15:** the times and the memory in the lessons, with a million members. That server uses the skip list.
- **From the source of 8.12.2:** everything about the B+ tree. That is 96 members and 4 KB for a leaf, 32 blocks below an inner block, when leaves split and join, and the index of names. The documentation didn't describe this structure in December 2026.
- **Calculated:** the memory of large sorted sets in 8.12. The comparison lab gives about 27 bytes for each member with short names, against about 68 in a skip list of 8.6 to 8.10. The real number depends on the names and the scores.
- **Simplified:** the picture of the tree starts with leaves for 4 members, and the small form in the lab has a limit of 4 members instead of 128. Both labs say so.
- **Not in the simulator:** `ZRANGESTORE`. The lesson says so.

## Module 9: Other data types

- **From Redis 7.0.15:** the commands for bitmaps, bitfields, HyperLogLog, places on a map and streams, with the answers in the lessons. The times in these lessons were measured there too.
- **From the official documentation:** JSON, the filters and counters (BF, CF, CMS, TOPK), arrays, vector sets, time series and the new words of BITOP (DIFF, DIFF1, ANDOR, ONE), with their commands and answers.
- **From the source of 8.12.2:** arrays (`sparsearray.c`, `t_array.c`) and vector sets (`modules/vector-sets`). The source of JSON, the filters and the time series is not in the Redis repository. For these, the lessons follow the documentation, and the labs follow the published source of the modules.
- **Calculated:** the memory of arrays and of all data in the lab "One thing, stored in different ways".
- **Simplified:** the vector lab has points with two numbers and compares distances on a map. Redis compares directions, and real vectors have hundreds of numbers. The lab for streams has small blocks. Each lab says what it leaves out.
- **May change:** the documentation calls arrays a preview.

## Module 10: Memory architecture

- **From the source of 8.12.2:** the parts of a key, what `MEMORY USAGE` counts, the lines of `INFO memory`, the eight checks of `MEMORY DOCTOR` with their limits, and when active defragmentation starts, which blocks it moves and how much time it takes.
- **Calculated:** all sizes in bytes. The lab uses the block sizes of jemalloc.
- **From Redis 7.0.15:** the answer of `MEMORY DOCTOR` on an almost empty server, and the lines of `INFO memory`.
- **Active defragmentation** needs a Redis that was built with its own jemalloc. Without it, the server refuses the setting. The lesson says that this can happen.
- **Invented:** the six servers in the lab "What is wrong with this server?". Their numbers are calculated as in Redis.
- **Simplified:** the lab for active defragmentation has 12 pages with 8 blocks of one size. A real server has many sizes and thousands of pages.

## Module 11: Eviction policies

- **From the source of 8.12.2:** the ten rules, the candidate pool with 16 places, the counter of LFU and how it goes up and down, the time limit of half a millisecond, `BLESS`, and the extra quarter of memory when all keys are protected.
- **From the source and the docs of 8.12.2:** `BLESS` and the two rules with `lrm`.
- **Calculated by the lab:** all hit rates. The three stories in "LRU, LFU or random?" are invented, with 9 of 10 page views for 80 popular items. The rules and the counters in the lab follow the source.
- **Simplified:** every key needs the same room, and the limit is a number of keys. The lab with the three stories lasts less than a minute, so the counters of LFU don't go down. The lesson says what that changes.
- **A rule of thumb, not a fact from the source:** 60 to 75% of the memory for `maxmemory` on a server that saves snapshots.

## Module 12: Expiration and the keyspace

- **From Redis 7.0.15:** `EXPIRE` with `NX`, `XX`, `GT` and `LT`, `TTL`, `PERSIST`, `EXPIRETIME`, which commands keep the end time, and the messages about expired keys.
- **Measured on Redis 7.0.15:** with 4,000 other keys, the message `expired` came 9 seconds late on average, and 16 in the worst of 12 cases. The lab calculates 10 and 20.
- **From the source of 8.12.2:** how the cleaning works, the letters for the messages, and what a replica does with an expired key.
- **Simplified:** the lab for the message assumes one round of cleaning ten times a second, with 20 keys each. A real server checks a few keys more or less in a round.
- **Not in the simulator:** the messages. The lesson says so.

## Module 13: RDB snapshots

- **From Redis 7.0.15:** all steps for a backup, the right ones and the wrong ones. A normal stop wrote an empty file over the backup, also with `appendonly yes`. A file with one wrong byte and a file with version 17 were refused, with the messages in the lesson.
- **The lab "Inside the file dump.rdb"** makes the same bytes as Redis 7.0.15 for six keys, checksum included. For 8.12 only the version and the facts at the beginning are different.
- **Measured on Redis 7.0.15:** 8 million short texts need 1.4 GB in memory and 300 MB in the file. The fork took 16 milliseconds, the save 11 seconds, and loading 7 seconds.
- **From the source of 8.12.2:** the save rules, the first bytes of the parts, and the setting `preload-file`.
- **Simplified:** in the first lab a page holds four keys. The lab for the file knows only texts and numbers as values.

## Module 14: The append-only file

- **From Redis 7.0.15:** what is in the log for each command in the lesson, and all cases of a damaged log. With an incomplete end the server started with 7 of 8 commands. With damage in the middle it refused to start, and after the repair it had 4.
- **Measured on Redis 7.0.15:** the numbers for `always` and `everysec`, with 1 and with 50 clients. The disk of that computer is quick, and the lesson says that yours can give other numbers.
- **From the source of 8.12.2:** when Redis calls `write()` and `fsync()`, how a rewrite changes the files, and when Redis starts one by itself.
- **A power cut:** what survives one follows from what `fsync()` promises.
- **From the docs and the source of 8.12.2:** `WAITAOF` and `aof-load-corrupt-tail-max-size`.
- **Simplified:** in the lab for the rewrite, a rewrite always takes 1.2 seconds.

## Module 15: RDB, AOF or both

- **From Redis 7.0.15:** what Redis loads when both ways are on, the empty start with `appendonly yes` and no log, and what happens when a snapshot and a rewrite meet.
- **Measured on Redis 7.0.15:** a snapshot was loaded at about 40 MB in a second and written at 30 to 50. The log was repeated at about 750,000 short commands in a second. The first values in the lab are close to this.
- **From the documentation and the source of 8.12.2:** the commands that begin with `BACKUP`, and `preload-file` (since 8.10), error messages included.
- **Calculated by the lab:** loss, start time and disk work, from the values that you set. The extra memory is an upper limit: it takes one copied page for each change.
- **Advice, not facts:** how many copies to keep, and one snapshot in an hour next to the log.

## Module 16: Networking

- **From Redis 7.0.15:** the order in which waiting clients get a job, a transaction that adds and removes a job, one message for two changes with `CLIENT TRACKING`, the trap with `NOLOOP`, and a listener that never reads. Redis closed its connection after 37 messages of 1 MB.
- **Measured on Redis 7.0.15,** with `redis-benchmark`, one client, and client and server on one computer with 4 cores: commands in a second for 1 to 500 commands in one trip, and answers in a second for values of 100 bytes to 1 MB.
- **From the source of 8.12.2:** the limits for buffers, `lookahead`, and the higher soft limit for replicas.
- **Calculated by the lab:** all its times. The view with the pools uses a formula for waiting lines (Erlang C) and expects commands at random moments.
- **From the documentation:** which library uses a pool and which shares one connection. This can change with a new version.
- **Advice, not facts:** the size of a pool, 100 to 1,000 commands in one trip, and 5% for `maxmemory-clients`.

## Module 17: Event loop and concurrency

- **Measured on Redis 7.0.15,** 4 cores, client and server on the same computer: `KEYS`, `SCAN`, `DEL`, `UNLINK` and scripts over a million keys or members. A second client sent `GET` all the time, and its slowest answer is in the tables. Both clients ran in one Python program, so a few milliseconds in the values for many small steps come from Python.
- **Also from Redis 7.0.15:** the names of the threads, and the memory right after `UNLINK` and a moment later. In 8.12 one thread has another name, `bio_aof`, as its source says.
- **Used by the lab:** these measured times for the long jobs. One `GET` every 2 ms, 0.01 ms for each and 0.2 ms for the way are assumptions.
- **Not measured:** I/O threads of Redis 8. The numbers in that lesson are calculated from times that you set.
- **Advice, not facts:** 100 to 1,000 keys in one step, and less than 1 ms for one command.

## Module 18: Performance and benchmarking

- **Measured on Redis 7.0.15,** 4 cores, client and server on the same computer: all results of `redis-benchmark`, the time inside Redis for `GET`, `ZADD`, `ZRANGE` and `HGETALL`, the load of both programs during a test, and the speed with and without `MONITOR`. The answer of `LATENCY DOCTOR` and the lines of `INFO` are real, too.
- **Measured once, used by the calculated benchmark:** 6.5 µs for receiving and sending one batch, the time of each command, and 0.15 µs for one KB. With them the lab is within 10% of two measured results. Two commands are estimates: `SET` with 0.5 µs, and the sizes of the answers.
- **Calculated:** the table with the main thread at 40% to 100%. It uses requests at random moments and a command of 20 µs.
- **From the documentation and the source of 8.12.2:** `HOTKEYS`, `INFO keysizes`, the processor time in the slow log and `off-cpu-tracking`.
- **From the documentation:** one `MONITOR` can cost half of the speed. A measurement with a pipeline lost three quarters, and one without it lost nothing, because `redis-benchmark` was the limit there.
- **Advice, not facts:** 60 to 70% as the highest load of the main thread, 1 ms and 1,000 entries for the slow log.

## Module 19: Performance problems

- **Measured on Redis 7.0.15,** 4 cores: the times for reading and deleting big keys, one long script against 1,000 short ones, and 110,000 to 150,000 single `GET` commands in a second. These are the measurements of Modules 17 and 18.
- **Made up, and said so in the lab:** all servers in the incident room. The names of the fields are the ones of Redis 8.12. The numbers follow simple formulas: a line with 1 Gbit/s, a program that gives up after 50 ms, and 6 µs of extra work for each command.
- **Calculated by the lab:** all numbers in the two lessons about expired keys. Reads come at random moments, the database needs 100 ms and does ten queries at the same time.
- **From the source of 8.12.2:** the error `BUSY`, the rules of `SCRIPT KILL`, the clients that `timeout` leaves alone, and the 32 extra file descriptors. `CLUSTER SLOT-STATS` and `HOTKEYS` too.
- **Advice, not facts:** 10,000 elements and 100 KB as the limit for a key that is read as a whole, an alarm at 80% of `maxclients`, and the order of the steps at night.

## Module 20: Replication

- **From three Redis 7.0.15 servers on one computer:** a new replica that loses its own keys, the error `READONLY`, the lines of `INFO replication`, a partial and a full sync with their log files, the answers of `WAIT`, a failover by hand with the second replication ID, and the error `NOREPLICAS`.
- **Measured there:** a full sync of a million keys (302 MB) in 2.6 seconds, without a real network between the servers.
- **From the documentation and the source of 8.12.2:** `WAITAOF` (7.2), the full sync over two connections (8), the higher soft limit and the compression of the stream (8.12).
- **Calculated by the lab:** the time of a full sync and the changes that wait, from speeds that you set and that never change.
- **Simplified:** in the lab for `WAIT`, everything happens in steps of 100 ms, and a replica takes over only when you press the button. How servers agree on a new primary belongs to Module 21.
- **Advice, not facts:** at least one replica, better two, and reading from the primary for a few seconds after a change.

## Module 21: Sentinel

- **From three Redis 7.0.15 servers and three Sentinels on one computer:** the settings file, `SENTINEL CKQUORUM`, `SENTINEL GET-MASTER-ADDR-BY-NAME`, a failover after `kill -9` with the log of all three, a Python program that followed the failover, a primary that was frozen for 9 seconds, and the case that only one Sentinel is left.
- **Measured there:** 5.1 seconds until the first opinion, 6.3 seconds with errors for the program, and 178 changes that the frozen primary accepted and that were lost later. The waiting time was 5 seconds. There was no real network between the servers.
- **From the source of 8.12.2:** which answers count, the rules for a vote and for choosing a replica, all waiting times, and TILT.
- **Calculated by the lab:** the times of a failover, in steps of 0.1 seconds.
- **Simplified:** the lab tries again sooner after a failed vote, and it moves all replicas at the same time. The view for programs has no clock. You press each step yourself.
- **Advice, not facts:** 5 to 10 seconds as a waiting time for a shop, 0.3 seconds for asking a Sentinel, and two replicas before you turn on `min-replicas-to-write`.

## Module 22: Cluster architecture

- **From six Redis 7.0.15 servers on one computer:** creating the cluster, `CLUSTER NODES`, the errors `CLUSTERDOWN`, `MOVED`, `CROSSSLOT` and `TRYAGAIN`, a slot moved by hand with `ASK` and `ASKING`, `redis-cli --cluster check`, `reshard` and `rebalance` with 100,000 small keys, and the number of messages between the servers.
- **Measured there:** 3 seconds for creating the cluster, and 4 seconds for giving a new server a quarter of the slots, with about 25,000 keys. There was no real network between the servers.
- **From the source and the docs of 8.12.2:** moving slots in one go with `CLUSTER MIGRATION` (since 8.4), and the refusal to start with an open bus (since 8.12).
- **From the source of 8.12.2:** the size of a message (2,256 bytes and 104 for each server), whom it mentions, and who is believed.
- **Calculated by the labs:** the messages in the lab about gossip, one round for each second, and the steps of both kinds of moves. A step is not a measured time.
- **Estimated:** half a millisecond for a trip inside a data center.

## Module 23: Cluster replication and failover

- **From six Redis 7.0.15 servers on one computer and a waiting time of 5 seconds:** a primary that was stopped with `kill -9`, with the logs and a Python program that wrote to three slots, `CLUSTER FAILOVER` under load, a primary that disappeared together with its replica, the setting `cluster-require-full-coverage no`, two of three primaries stopped at once, and `READONLY` on a replica.
- **Measured there:** 6.9 seconds until the primary was officially down, 7.7 seconds until all keys worked again, and no error at all with `CLUSTER FAILOVER`.
- **A cut network and rooms in different places:** the rules come from the source of 8.12.2, and the lab calculates with them.
- **From the source of 8.12.2:** how voices are counted, the waiting time before a vote, when a primary refuses its vote, and the limit for old data.
- **Calculated by the lab:** all times and lost changes. Servers on the same side always agree at once there.
- **Advice, not facts:** 5 seconds as a waiting time, three rooms, and Sentinel instead of a cluster when the data fits into one server.

## Module 24: Scaling Redis

- **Calculated:** every number in this module. The tables about the shop, the replicas and the busy key come from the same arithmetic as the lab.
- **Not measured:** the 100,000 commands in a second for a main thread are an assumption. The lessons say that everybody has to measure their own number.
- **The time for an answer** in the growing shop comes from a simple formula for a waiting line: the work divided by the free part of the thread, plus 0.5 ms for the network.
- **How many keys move:** calculated for the 1,000 names `user:1` to `user:1000`. The ring has 160 places for each server. Other names and other hash functions give slightly different numbers.
- **From the docs and the source of 8.12.2:** `CLUSTER SLOT-STATS` (8.2) and `HOTKEYS` (8.6).
- **From the source of 8.12.2:** how INFO calculates its averages, and what a replica answers for an expired key.
- **Advice, not facts:** to act at 70%, 25 to 50 GB for each server, and half as much free memory as data.

## Module 25: Transactions and atomicity

- **From Redis 7.0.15:** all conversations with `MULTI`, `EXEC` and `EVAL`, both kinds of mistakes, `WATCH` when the same value is written again, a script that fails halfway, and a damaged log: cut by 0, 14 and 20 bytes, two restarts, `BGREWRITEAOF`, and `aof-load-truncated no`.
- **Measured there:** how many of 4,000 changes are left with 2, 8 and 32 Python threads on the same computer, and how many tries `WATCH` needed. The numbers change from run to run. The first test is as bad as it can be, because all programs want one key.
- **From the source of 8.12.2:** `SET` with `IFEQ` (since 8.4). The way a damaged log is cut looks the same as in 7.0.15.
- **Calculated by the lab:** the order of the commands is yours. The bytes in the log are the real ones.
- **Advice, not facts:** ten tries as a limit, and a database for the money of a bank.

## Module 26: Lua and Functions

- **From Redis 7.0.15:** `EVAL`, `EVALSHA`, `NOSCRIPT`, `SCRIPT FLUSH`, how values change on the way, a library with two functions, `REPLACE`, `FCALL_RO`, `BUSY`, `SCRIPT KILL`, `UNKILLABLE` and `SHUTDOWN NOSAVE`. With `busy-reply-threshold` at one second.
- **Measured there:** 2,900 scripts in a second with 1,000 `INCR` in each, with redis-benchmark on the same computer. The other times in that table are calculated from it.
- **The Lua of the lab** was written for this site. It gives the answers of Redis 7.0.15 for more than 250 scripts. It has no metatables, no coroutines, no struct and no cmsgpack.
- **From the source of 8.12.2:** the limit of 500 scripts from `EVAL` (since 7.4), and the check of the clock after 100,000 steps.
- **In the lab for a cluster,** one server is shown at a time. A script counts as endless after 60,000 steps.
- **Advice, not facts:** 100 entries for each call, and ten or twenty scripts as a normal number.

## Module 27: Pub/Sub and Streams

- **From Redis 7.0.15:** the answer of `PUBLISH` with a listener on the channel and one on a pattern, and with none; a listener that stops reading (limits set to 1 MB and 512 KB); two workers in a group, `XACK`, `XPENDING`, `XAUTOCLAIM`, and what a worker gets when `XTRIM` has removed its pending entry.
- **From the source of 8.12.2:** `XACKDEL`, the word `ACKED`, `XREADGROUP` with `CLAIM`, `XNACK` and `IDMP`.
- **One difference:** after a trim, 7.0.15 still counted removed entries in the lag. The source of 8.12.2 counts only what is left, and the lab does the same.
- **Calculated, not measured:** the copies in a cluster, and how long a limit lasts.
- **Advice, not facts:** five tries before you put an entry aside, and an alarm at half of the limit.

## Module 28: Search and retrieval

- **From the documentation** (21 December 2026): everything about search. Its code has a repository of its own.
- **From the source of 8.12.2:** only the functions that a module uses, such as messages about changes, the scan, and waiting clients.
- **The documentation differs in one place:** the page on settings gives 0 as the default of `search-workers`, and the page on Redis 8.10 says that the default is above 0. The lesson says so and names the command that asks your own server.
- **From the model of the lab:** what the index does with new, changed and deleted keys, the queries of the lab and of the challenge, and that both ways of filtering inside a search find the same products (1,452 cases).
- **Invented:** the ten products, their two numbers, the similarities, and the costs in the examples.
- **Simplified in the lab:** scores use the published BM25 formula for words only. Redis can give other numbers. The plan imitates `FT.EXPLAIN` and can look a little different.
- **Advice, not facts:** how to choose the limit of a semantic cache, and 100 questions for measuring the recall.

## Module 29: Caching architectures

- **From the source of 8.12.2:** `SET` with `NX` and `IFEQ` checks and writes in one step, `DELEX` compares and deletes in one step, and how Redis tells clients that a key has changed.
- **From the documentation:** `DELEX` and `SET` with `IFEQ`. They need Redis 8.4 or newer.
- **From the model of the lab:** all 10 orders of a reader and a writer, and all 6 orders of two writers. Of the six ways of using a cache, only write-behind loses saved changes, and after 30 quiet seconds nobody gets an old price.
- **Calculated, not measured:** the queries of the stampede lab, and the time for filling a cache.
- **Advice, not facts:** which way fits which data, five times as long for the end in Redis as for the fresh time, and half of the database for filling.
- The names of the six ways are not from the Redis documentation, except for cache-aside, write-through and filling in advance. They are common in books and articles.

## Module 30: Building systems with Redis

- **From Redis 7.0.15:** the memory of the two keys in the example. The hash needs 96 bytes there, and the sorted set with 50,000 people 4.8 MB.
- **From the simulator:** 88 bytes and 1.09 MB. They follow the rules of 8.12.2, which stores sorted sets in a smaller form.
- **From the model of the lab:** after a quiet minute, the sorted set gives the right number. The counter doesn't.
- **Advice, not facts:** the six steps, and the four questions for the attack.

## Module 31: Distributed locks

- **From Redis 7.0.15:** a second `SET NX PX` gives nothing until the time is over, the script that gives back only its own lock, and the script that takes a lock and a number in one step.
- **From the source of 8.12.2:** `DELEX` and `SET` with `IFEQ`. They need Redis 8.4.
- **From the model of the lab:** as long as nobody sleeps, no clock jumps and no server forgets, the lock is never given out twice, with one server and with five.
- **The argument about Redlock** is told from the documentation page about locks and the two texts that it links to. Both are from 2016. They are summed up in our own words, and the lesson takes no side beyond what both agree on.
- **Advice, not facts:** a few times the normal time of the job as the end of a lock, and the table of what a mistake costs.

## Module 32: Production operations

- **From Redis 7.0.15, with the address of another computer:** `ACL SETUSER default off` without `resetpass` keeps protected mode active, so other computers get `DENIED` even with a correct user. With `resetpass`, or with `user default off` in an `aclfile`, it works. The rules `+@all -@dangerous` refuse `KEYS` and `INFO`, and allow `SCAN`.
- **From Redis 7.0.15:** what `CONFIG REWRITE` does with an `include` line, that `CONFIG SET` with one wrong value changes nothing, the errors for protected settings and for settings that can't be changed, and `CONFIG REWRITE` without a file.
- **From Redis 7.0.15:** a server with `appendonly yes` and only a `dump.rdb` starts empty. `CONFIG SET appendonly yes` on the running server keeps the data. A file with RDB version 17 is refused with the message that the lesson quotes. `FAILOVER` with three servers leaves the third one behind the old primary.
- **From Redis 7.0.15 with TLS:** with `port 0` and `tls-port`, a client without a certificate is refused.
- **From the source and the `redis.conf` of 8.12.2:** `cluster-bus-port-protected-mode`, and RDB version 17. The RDB versions of 7.0.15 and 8.8.6 are from their own source code.
- **The table of commands in the ACL view:** groups, numbers of arguments and keys of 76 commands come from `src/commands/*.json` of 8.12.2, and the answers from `ACL DRYRUN`.
- **Advice, not facts:** 60 to 75% of the machine for `maxmemory`, the limits of the alarms, and the plan for the first ten minutes.
- **Invented:** the shop with its settings file, the day with its numbers, and the times of the upgrade.

## Module 33: Startup and the main loop

- **Every line of C in the lab `source`** is an exact line of 8.12.2, with its line number. The values in the steps belong to one example.
- **Counted in 8.12.2:** 219 files with 229,758 lines in `src` (only `.c` and `.h`), 480 JSON files of commands, and the lengths of `server.c`, `ae.c` and `module.c`.
- **From the source of 8.12.2:** the order of the steps in `main()`, the order of the checks in `processCommand()`, the 512 KB between two looks at the clients while loading, and the timer that counts from the end of its job.
- **The module `hits.count`** uses the header file of 8.12.2. Its answers come from Redis 7.0.15.
- **From Redis 7.0.15:** `SADD` of a member that is already there and `DEL` of a missing key don't raise the number of changes. `GET a b c` complains about the number of arguments.
- **From the release notes:** the error that 8.12.1 repaired.
- **From the documentation page about debugging:** the commands for the debugger.

## Module 34: Structures in C

- **Every line of C in the lab** is an exact line of 8.12.2. The names and the values of the examples are invented.
- **Real bytes:** the 19 bytes of the listpack with `5`, `1000` and `redis`, and the 21 bytes with the `9` in between, come from `DUMP` on Redis 7.0.15.
- **From the source of 8.12.2:** the 16 bytes of the object header and the extra byte behind it, the rule about 64 bytes, the three modes for growing a table, the limits of a leaf (96 members, 4,095 bytes), the 40 bytes of a list node, and what Redis checks by default when a listpack comes from outside.
- **The B+ tree** comes from the source of 8.12.2. Redis 7.0.15 has only skip lists.
- **64 bytes** is the size of a cache line on most computers. On some processors of Apple, Redis uses 128.
- **About 100 ns** for a trip to the main memory is a usual value, not a measurement.

## Module 35: Subsystems in C

- **Every line of C in the lab** is an exact line of 8.12.2. The examples and their values are invented.
- **From Redis 7.0.15:** a snapshot whose child process was ended with `kill -9`. The temporary file was gone, `dump.rdb` was still the old one, and it loaded after a restart.
- **From two servers of Redis 7.0.15:** a replica whose connection was cut got a partial sync. With a backlog of 16 KB and 60 KB of changes, it got a full sync. The lines of the log in the lesson are from there. We only broke them into shorter lines.
- **From the source of 8.12.2:** the four numbers of `active-expire-effort`, the 500 µs of eviction, the two seconds for a slow disk, the order of the steps when the log is written again, the waiting times and the votes in a cluster.
- **The recommendation of about 1,000 servers** is from the specification of the cluster.

## The architecture section

Every statement there carries its source. `src/data/architecture/` holds the page or file and the words that support it.

- **Officially documented** (423 statements): the documentation at redis.io says it, or the commented `redis.conf`, which the documentation names as its reference.
- **From the source code** (212): the documentation doesn't say it. The link leads to the line in the source of 8.12.2.
- **Simplified** (89): our own short picture.

`npm run verify:architecture` searches all 686 quoted places in a checkout of the documentation (21 December 2026) and of the source. It also compares the default of each of the 90 settings with `config.c`, and searches for the 12 topics that the page lists as left open.

- **Where the documentation and the code differ:** the page on latency says that the background expiry repeats a round above 25 percent expired keys. The code of 8.12.2 uses 10 percent. The page on sorted sets describes a skip list, but 8.12 uses a B+ tree for large sets. The section says so in both places.
- **Links to redis.io** lead to the live pages, which can change.
