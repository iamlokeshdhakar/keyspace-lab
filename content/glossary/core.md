## Start here

Redis | A program that keeps data in the memory of a computer, so that other programs can read and change it very quickly. | A shop can use it to remember what is in each visitor's cart.
Server | A program that waits for requests and answers them. The word is also used for the computer it runs on. | Redis is a server. A website runs on a server.
Client | Any program that sends requests to a server. | Your website's code is a client of Redis. So is `redis-cli`.
Command | One request to Redis: a word that says what to do, then the details. | `SET user:1 John` saves the text John under the name `user:1`.
Key | The name you give to a piece of data, so that you can find it again. | In `SET user:1 John`, the key is `user:1`.
Value | The data itself, stored under a key. | In `SET user:1 John`, the value is `John`.
Keyspace | All the keys in one Redis database, together with their values. | After two `SET` commands with different names, the keyspace holds two keys.
Memory, RAM | The fast working storage of a computer. It is much faster than a disk, but it is smaller, and it is empty again after a restart. | A laptop may have 16 GB of memory and 1,000 GB of disk.
Disk | Storage that keeps its data when the power is off. It is slower than memory. | Your photos are on a disk.
Database | A program that stores data and lets you search and change it. The word is also used for the data inside. | PostgreSQL and Redis are both databases.
PostgreSQL | A widely used database that stores data in tables on disk and answers questions written in SQL. | `SELECT name FROM users WHERE city = 'Pune'`
Memcached | A simple server that keeps values in memory for a short time. It does not know what is inside a value. | Many websites use it only as a cache.
redis-cli | A small program that comes with Redis. You type commands into it and see the replies. | `redis-cli PING` prints `PONG`.
Client library | Ready-made code for a programming language that sends commands to Redis for you. | In Node.js you call `client.get("user:1")`, and the library sends `GET user:1`.
Production | The real system that customers use, as opposed to a test on your own computer.

## Data types

String | The simplest Redis value: a piece of text, a number or any other bytes, up to 512 MB. | `SET name Ana`
List | Values in order. You can add and remove at both ends quickly. | The latest ten visitors, newest first.
Hash | One key that holds small named fields, like a form. | `HSET user:1 name Ana city Pune`
Set | A group of values with no order and no repeats. | Everyone who liked a photo.
Sorted set | A set in which every member has a number, called its score. Redis keeps the members in order of score. | A game's high scores.
Stream | A list of events that only grows at the end. Each event has an ID, and several programs can read it. | Orders, in the order they came in.
Field | One named value inside a hash. | In `HSET user:1 city Pune`, `city` is a field.
Member | One value inside a set or a sorted set. | In `SADD tags red blue`, `red` is a member.
Score | The number that decides a member's place in a sorted set. | `ZADD game 120 ana` gives ana the score 120.
Rank | A member's position in a sorted set. The first position is 0. | The player with the lowest score has rank 0.
Data structure | A way to arrange data in memory so that certain actions are quick. | A phone book sorted by name makes it quick to find a name.
Encoding | The form in which Redis stores a value in memory. One type can have several, and Redis chooses the one that fits. | A small list is packed into one block. A big list is split into many.

## Memory

Byte | The basic unit of computer memory. One English letter takes one byte. | The word `John` takes 4 bytes.
Bit | The smallest piece of data: a 0 or a 1. Eight bits make one byte.
Allocation | One block of memory that a program asks for and gets. Every separate block costs a little extra space and time. | Two small values in one allocation are cheaper than two allocations.
Allocator | The part of a program that hands out blocks of memory. Redis on Linux normally uses one called jemalloc, which offers blocks in fixed sizes. | Ask for 33 bytes and you get a block of 40.
Pointer | A memory address: 8 bytes that say where some other data is. | A table of contents doesn't hold the chapters. It says on which page they are.
Overhead | The extra memory or work that isn't your data but is needed to manage it. | A 4-byte value can need 40 bytes in total.
Header | A few bytes in front of some data that describe it, such as its type and length.
Struct | In the C language, a group of values stored next to each other. Redis describes each key, list or client with one. | A struct for a person could hold a name, an age and a height.
Page | A fixed-size piece of memory, usually 4 KB. The operating system hands out and copies memory in pages. | A program with 40 MB of data uses about 10,000 pages.
used_memory | The memory Redis has asked for: your data and what is needed to manage it. | It is a line in the answer to `INFO memory`.
RSS | The memory the operating system has really given to the Redis process. The name is short for "resident set size". | It can stay high after you delete keys.
Fragmentation | Memory that is free but split into small pieces between used ones, so that it can't be given back or used well. | Empty single seats all over a cinema don't help a group of five.
maxmemory | The setting that says how much memory Redis may use for data. | `maxmemory 2gb`
Eviction | When Redis is at its memory limit, it can delete some keys to make room for new ones, if you allow it. | A cache can throw away the pages that nobody has asked for lately.

## Time

TTL, Time to live | How long a key may still live. When the time is over, the key is gone. | `EXPIRE session:9 60` gives the key a TTL of 60 seconds.
Expire | To reach the end of its TTL. An expired key can no longer be read. | A login code that works for five minutes.
Latency | How long you wait for one answer. | A `GET` over a local network often takes less than a millisecond.
Throughput | How many requests are answered in one second.
Millisecond | One thousandth of a second, written ms. | A blink of an eye takes more than 100 ms.
Microsecond | One millionth of a second, written µs. 1,000 µs are 1 ms.
Percentile | A way to describe waiting times. "p99 is 5 ms" means that 99 of 100 requests took 5 ms or less, and one took longer. | p50 is the time in the middle: half of the requests are faster.
O(1), O(N), O(log N), Big O | A short way to say how the work grows with the amount of data. O(1) means the work stays the same. O(N) means twice the data is twice the work. O(log N) means the work grows very slowly. | Finding one key is O(1). Reading a whole list is O(N).

## Inside a server

Process | A running program with its own memory. | Each app you open is at least one process.
Thread | A worker inside a process. Several threads share the same memory and can work at the same time. | Redis uses one main thread to run commands.
Main thread | The one thread in Redis that runs all commands, one after another. | While it runs a slow command, all other clients wait.
Background thread | An extra thread that does slow jobs, so that the main thread doesn't have to wait. | It can free the memory of a very big key.
Child process | A copy of a process, made to do one job on the side. | Redis starts one to save its data to a file.
Fork | How a process makes a copy of itself on Linux and macOS. The copy is called the child process. | Redis forks so that the child can save the data while the original keeps answering.
Operating system, Kernel | The software that runs the computer and gives programs memory, files and network. Its core is called the kernel. | Linux, macOS and Windows.
System call | A request from a program to the operating system. Each one takes a little time. | Reading from the network or writing to a file.
Socket | One end of a network connection, as a program sees it. | A server with 100 connected clients has 100 open sockets.
Port | A number that says which program on a computer a connection is for. | Redis uses port 6379 unless you change it.
Event loop | The endless loop at the heart of Redis: wait until something happens, deal with it, and wait again. | A waiter who looks at which table needs something, serves it and looks again.
Atomic | Done completely or not at all, with nothing else in between. | Two clients send `INCR` at the same time. Both are counted.
Race condition, Race | A mistake that happens only when two things run at the same time in an unlucky order. | Two people read "1 seat left" and both book it.
Lost update | A change that disappears because somebody else saved an older copy over it. | Two people edit the same file, and the second save removes the first person's work.
Lease | A lock that ends by itself after a time. | "It is yours until 11 o'clock"
Fencing token | A number that grows with each lock. The storage refuses everything that comes with an older number. | 34 is refused after 35 was there
Redlock | A way to take a lock on several separate Redis servers. It counts if more than half say yes.
Lock | A mark that says "I am working on this, please wait". | The sign on the door of a changing room.
Buffer | A piece of memory where data waits until it is used or sent. | A reply waits in a buffer until the network can take it.
Function | A named piece of code that does one job. | In the Redis source code, `getCommand()` does the work of `GET`.
Source code | The text that programmers write and that becomes a program. Everybody can read the source code of Redis.
Slow log | A list that Redis keeps of commands that took too long. | `SLOWLOG GET 10` shows the last ten.

## Network

Network | The cables, Wi-Fi and machines that connect computers.
Round trip | One request to a server and its answer back. | Ten commands sent one by one need ten round trips.
Protocol | The rules two programs follow to understand each other.
RESP | The protocol of Redis. It says exactly which bytes a command and its reply are made of. | The reply `PONG` travels as `+PONG` and a line end.
Pipelining | Sending several commands at once, without waiting for each answer. | Buying ten things in one trip to the shop instead of ten trips.
TCP | The common way to send data over a network. It delivers all bytes, in order.

## Caching

Cache | A copy of data in a fast place, so that you don't have to fetch or calculate it again. | A product page kept in Redis for one minute.
Cache-aside | A common way to use a cache: look in the cache first, ask the database only if it isn't there, then store the answer in the cache.
Hit | The cache had the answer. | The opposite is a miss.
Miss | The cache did not have the answer, so the database had to be asked.
Hit rate | The share of reads that the cache could answer. | 90 hits in 100 reads are a hit rate of 90%.
Stale read | An answer that is out of date, because the copy in the cache was not refreshed. | The price is 25, but the page still shows 20.
Invalidation | Making a copy in the cache invalid after a change, mostly by deleting it. | `DEL price:42` after the price has changed
Cold cache | A cache that is empty or nearly empty, for example after a restart. Most reads are misses.
Source of truth | The one place whose data is right when two copies disagree. | The database holds the real price. The cache only has a copy.

## Keeping data safe

Persistence | Saving data from memory to disk, so that it is still there after a restart.
Snapshot, RDB | One file with all the data as it was at one moment. Redis calls the format RDB. | `dump.rdb`
Append-only file, AOF | A file in which Redis writes every change, one after another. After a restart it repeats the changes. | A diary of everything that was changed.
fsync | A request to the operating system to really put a file's new data on the disk, not only in its memory. | Without it, a power cut can lose data that a program has already "written".
Page cache | Memory in which the operating system keeps file data for a while before it writes it to the disk.
Copy-on-write | After a fork, both processes share the same memory. A page is copied only when one of them changes it. | Two people read one printed page. It is copied only when one of them wants to write on it.
Durability | How sure you can be that saved data survives a crash. | "At most one second of changes can be lost" is a statement about durability.
Write-ahead log | A file in which a database notes a change before it says "done". After a crash it uses the file to finish the work.
Transaction | Several changes that are treated as one.
Rollback | Undoing the changes of a transaction that failed. Redis doesn't do this.

## Several servers

Primary | The Redis server that accepts the changes. Older texts call it the master.
Replica | A Redis server that keeps a copy of a primary's data. Older texts call it a slave. | If the primary stops, a replica can take over.
Replication | Copying every change from a primary to its replicas, all the time.
Replication lag | How far a replica is behind its primary.
Failover | Making a replica the new primary, because the old one stopped working.
Asynchronous | Without waiting. A primary answers its client before the replicas have the change.
Cluster | Several Redis servers that share the data between them. Each holds a part of the keys.
Node | One server in a cluster.
Hash slot, Slot | One of 16,384 numbered boxes in a cluster. The name of a key decides its slot, and every slot belongs to one server. | `user:1` is always in slot 10778.
Hash function | A calculation that turns any text into a number. The same text always gives the same number.
Sentinel | A separate program that watches Redis servers and makes a replica the primary when the primary stops.

## Building with Redis

Rate limiter | A rule that stops somebody from sending too many requests. | At most ten login attempts per minute.
Session | What a website remembers about you between two clicks. | That you are logged in.
Queue | Jobs waiting in a line. The first that came in is the first that is done.
Leaderboard | A list of players ordered by score.
Secondary index | A second list that helps you find data by something other than its key. | A set with the IDs of all users in Pune.
Simulation | A model that behaves like the real thing, so that you can try things out. Nothing real can break.

## Finding data by its content

Search index | A second structure next to your data, made by `FT.CREATE`. It lets you find hashes or JSON documents by what is in them. | "All products under 60"
Schema | The list of fields that an index knows, with the type of each field. | `price NUMERIC`
Inverted index | For every word, a list of the documents that contain it. The last pages of a book work like this. | `wireless`: 1, 3, 4
Stop word | A very common word that a search leaves out. | the, for, with
Stemming | Cutting a word down to its stem, so that different forms count as one. | "speakers" also finds "speaker"
Search score | A number that says how well a document fits the question. The best one comes first.
BM25 | The formula that Redis uses for the score. Rare words and short texts count more.
Aggregation | Turning many rows into a few numbers, for example a sum or an average. | The average price in each category
Language model | A program that writes answers to questions in normal language. Each call costs time and money.
Distance | How different two vectors are. A small distance means that two things are similar.
HNSW | A way to find near vectors without comparing all. It follows links from one point to the next, and may miss one.
Quantization | Storing each number of a vector with fewer bits. It saves memory and loses a little accuracy. | 8 bits in place of 32
Hybrid search | A search by words and a search by meaning, put together into one list.
Rank fusion, RRF | A way to join two lists. Only the place in each list counts, not the score. | Place 1 gives 1/61
Semantic cache | A cache that also gives the old answer when a new question means nearly the same. | "Forgot my password" finds "How do I reset my password?"
Threshold | A limit that you choose. A value on one side of it counts as yes, on the other side as no. | A similarity of at least 0.9
Retrieval, RAG | First finding the texts that fit a question, then giving them to a language model together with the question.
