## Inside a server

Parent process | The process that made a copy of itself. The copy is its child process. | When Redis saves a snapshot, the running server is the parent.
Page table | The list in which the operating system notes where each page of a process is in memory. | A process with 50 GB of memory has about 13 million pages, and its list needs about 100 MB.
SIGTERM | A message from the operating system that asks a program to stop in an orderly way. | `kill 1234` sends it to process number 1234.
Checksum | A number calculated from some data. If the data is damaged, a new calculation gives a different number. | The last digit of a bank card number works like this.

## Keeping data safe

Save rule, Save point | A setting that tells Redis when to save a snapshot by itself: after so many seconds, if there were at least so many changes. | `save 300 100` means: after 300 seconds, if there were 100 changes or more.
Backup | A copy of your data in another place, for the day when the original is lost or damaged. | A copy of `dump.rdb` on a different computer.
write() | A request to the operating system to take some bytes for a file. After it, the bytes are usually only in the page cache, not on the disk yet. | Handing a letter to the receptionist. It isn't at the post office yet.
appendfsync | The Redis setting that says how often the append-only file is really put on the disk: `always`, `everysec` or `no`. | `appendfsync everysec`
Confirmed change, Acknowledged write | A change for which the client has already got its answer. The client now thinks that the change is safe. | You send `INCR orders` and get `1001`.
AOF rewrite | Making a new, short append-only file from the data that is in memory now. The old, long file isn't needed after that. | A million `INCR` commands become one key with one number.
Base file | The first part of an append-only file: all the data as it was when the last rewrite began. | `appendonly.aof.3.base.rdb`
Incremental file, Incr file | The second part of an append-only file: every change since the base file was made. | `appendonly.aof.7.incr.aof`
Manifest | A small text file that lists other files that belong together, and their order. | `appendonly.aof.manifest`

## Several servers

Replication ID | The name of one history of changes. Two servers with the same replication ID have received the same changes, up to their offsets. | `8371b4fb...`, 40 characters
Offset, Replication offset | The number of the last byte that a server has sent or received in the stream of changes. | Primary at 9,000 and replica at 8,700: the replica is 300 bytes behind.
Backlog, Replication backlog | A piece of memory in which the primary keeps the newest part of the stream of changes, so that it can send it again. | A replica was away for a moment and asks for the bytes that it missed.
Partial sync | A replica that was away gets only the changes that it missed.
Full sync | A replica throws its data away and gets a complete new copy from the primary. | A new replica normally starts with one.
Promote | To turn a replica into a primary. | `REPLICAOF NO ONE` does this by hand.
Majority | More than half. | 2 of 3, or 3 of 5.
Subjectively down, SDOWN | The private opinion of one Sentinel: this server hasn't answered me for too long. | In the log: `+sdown`.
Objectively down, ODOWN | Enough Sentinels have the opinion that the primary is down. Now they may start a failover. | In the log: `+odown`.
Quorum | The number of Sentinels that must agree before a primary counts as down. You choose it. | The last number in `sentinel monitor shop 10.0.0.1 6379 2`.
Epoch | The number of a round of votes. It only goes up. The decision with the higher number wins. | A failover in round 7 beats one from round 6.
Split brain | Two servers both work as the primary for the same data, because they can't reach each other. Later, the changes of one of them are thrown away. | Two people edit two copies of the same text, and only one copy is kept.
CRC16 | A calculation that turns any text into a number between 0 and 65,535. | The CRC16 of `user:1` is 27,162.
Shard | One primary with its replicas, and the part of the keys that it holds. | A cluster with three primaries has three shards.
Hash tag | Braces in the name of a key. A cluster then uses only the text between them to find the slot. | `{user:42}:cart` and `{user:42}:profile` are in the same slot.
Slot table | The list that says which server has which slots. Every server in a cluster has one, and good clients keep a copy. | Slots 0 to 5460: server A
Cluster bus | The second port of a server in a cluster. The servers use it to talk to each other. | Port 16379 belongs to port 6379.
Gossip | A way to spread news without a central list: everybody tells a few others what they have heard. | Server A mentions the new server F, and so B hears of it.
PFAIL | "Possible failure": one server of a cluster hasn't had an answer from another one for too long. It's only a suspicion. | `fail?` in the answer of `CLUSTER NODES`.
FAIL | More than half of the primaries say that a server doesn't answer. Now it's officially down. | `fail` in the answer of `CLUSTER NODES`.
Redirect | An answer that says "not here, ask that server". | `MOVED 7000 10.0.0.2:6379`

## Networking and speed

Multiplexing | Many users of a program share one connection. The library sends all their commands over it and sorts the answers. | One phone line, and a person who passes on everybody's questions.
Backpressure | A slow receiver makes the sender stop or slow down, so that not too much piles up in between. | A full shelf in a restaurant tells the kitchen to wait.
Bandwidth | How many bytes a line can carry in a second. | 1 Gbit/s carries at most 125 MB in a second.
Client-side caching, Client-side cache | A program keeps copies of values in its own memory, and Redis tells it when one of them is out of date. | A price is read a thousand times but fetched only once.
Big key | A key whose value is much bigger than the others, for example a list with a million elements. | Deleting it, copying it or reading all of it takes long.
Consumer group | Several programs that share the entries of a stream. Each entry goes to one of them, and Redis remembers it until the program confirms it. | Five workers share the orders of a shop.
Radix tree | A tree that stores texts by their beginnings, so that equal beginnings are kept only once. | `user:1` and `user:2` share the part `user:`.
Hot key | A key that is used far more often than the others. | The one product that is on the front page of a shop today.
Processor cache, CPU cache | A small, very quick memory inside the processor. What was used a moment ago is still there. | Reading from it takes a few nanoseconds, and reading from normal memory about 100.
Benchmark | A test that measures how fast something is, under conditions that you know. | `redis-benchmark` sends many commands and counts how many are answered in a second.
Cache stampede | A busy key in a cache expires, and everybody asks the database for the same thing at the same moment. | The start page expires, and 200 visitors make the same query.
Cache avalanche | Many keys of a cache expire together, or the whole cache is gone, so the database suddenly gets all the work. | 5,000 keys were saved together with exactly one hour to live.
Cache penetration | Programs ask for things that don't exist. The cache can never help, so each question reaches the database. | Somebody tries all numbers from 1 to 1,000,000.
File descriptor | A number that the operating system gives to a program for each open file or connection. A program can only have a limited number of them. | Redis with 500 clients needs more than 500 of them.
Pending entry, Pending, Pending entries | An entry of a stream that a worker has got, but not yet reported as finished. | Ana has read order 1 and crashed. The entry stays pending until somebody says XACK.
Acknowledge, XACK | To tell a consumer group that an entry is finished. It takes the entry off the pending list, but doesn't delete it. | XACK orders billing 1-0
Lag | The number of entries in a stream that a group hasn't given to any worker yet. | A lag that grows all day means that the workers are too slow.
Idempotent | Doing it twice has the same effect as doing it once. | Setting a status to "paid" is idempotent. Adding 10 to a number isn't.
