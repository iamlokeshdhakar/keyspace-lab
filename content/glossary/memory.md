## Data types

Skip list | A sorted list with extra levels on top. The higher levels jump over many items, so a search needs only a few steps. | An express train stops only at big stations. You take it first and then change to the slow train.
B+ tree | A way to store sorted data in small blocks. An upper block says which lower block to open next. | A library sign says "A to F: room 1". In room 1, another sign says which shelf.
Span | A number in a skip list that says how many places one arrow jumps. | An arrow from place 4 to place 7 has the span 3.
Range | All items between a first and a last one, in order. | The players on places 11 to 20.
Tie | Two or more members with the same score. | ana and bo both have 300 points.
Floating-point number | The usual way for a computer to store a number with a fraction, in 8 bytes. It keeps about 15 to 17 digits, so very long numbers are rounded. | 9007199254740993 becomes 9007199254740992.

## Memory

Size class | One of the fixed sizes in which the allocator hands out blocks of memory. | Ask for 65 bytes and you get a block of 80.
Swap | A place on the disk where the operating system puts parts of the memory when the computer has too little of it. Reading them back is very slow. | A Redis answer that normally takes a tiny moment can then take many milliseconds.
Memory leak | A mistake in a program: it takes memory and never gives it back, so it needs more and more.
Active defragmentation, Active defrag | A job that Redis can do while it runs: it moves data from pages with many gaps to fuller pages, so that whole pages become free. | `CONFIG SET activedefrag yes` turns it on.
Eviction policy, maxmemory-policy | The rule that says which keys Redis may delete when it reaches its memory limit. | `allkeys-lru`
LRU, Least recently used | A rule: delete the key that nobody has used for the longest time. | You throw away the clothes that you haven't worn for the longest time.
LFU, Least frequently used | A rule: delete the key that is used rarely. | You keep the pan that you use every day and give away the one that you use once a year.
LRM, Least recently modified | A rule: delete the key that nobody has written for the longest time. Reading doesn't count. | You throw away the oldest newspaper, even if somebody is still reading it.
BLESS, Blessed key | A command that protects one key. Redis never deletes a protected key to make room. It is new in Redis 8.12. | `BLESS SET config:flags NO-EVICT`
Sample, Sampling | Looking at a few items that were picked at random, instead of at all of them. | You taste one spoon of soup and not the whole pot.
Candidate pool, Eviction pool | A short list of at most 16 keys that Redis may delete next, the best choice first.
OOM, Out of memory | There is no more room in memory. Redis writes these letters at the beginning of the error for refused commands.
Heap | The part of its memory from which a program takes blocks while it runs, and to which it gives them back. | When you save a key, Redis takes a block from the heap. When you delete the key, it gives the block back.
jemalloc | The allocator that comes with Redis on Linux. It hands out blocks of fixed sizes. | Redis asks for 34 bytes, and jemalloc gives it a block of 40.
Peak memory, Peak | The highest value that `used_memory` ever had since the server started. | Today 3 GB, but last week 9 GB: the peak is 9 GB.

## Time

Lazy expiration | Redis deletes an expired key when a command uses it. | You take the milk out of the fridge, see that it is too old, and throw it away.
Active expiration, Active expire cycle | Redis looks for expired keys by itself, many times a second, and deletes them. | Somebody checks a part of the fridge every evening.
Jitter | A small random time that you add to a TTL, so that many keys don't expire at the same moment. | One key lives 3,612 seconds and the next one 3,847.
Timestamp | A moment written as one number, usually the seconds since 1 January 1970. | 1700000000 is 14 November 2023.
Keyspace notification | A message that Redis sends when something happens to a key, for example when it is deleted. You have to turn it on. | `expired`, sent when Redis deletes an expired key.

## Networking and speed

Pub/Sub, Publish and subscribe | A way to send messages: one program sends a message to a channel, and everybody who listens to it at this moment gets it. Redis doesn't store the message. | It is like an announcement at a station.
Channel | A name to which messages are sent. Programs listen to the channels that they need. | `SUBSCRIBE news` listens to the channel `news`.
