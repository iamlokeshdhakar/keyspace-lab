## Data types

SDS, Simple Dynamic String | The form in which Redis keeps a text in memory: a small header with the length, then the bytes of the text, then one zero byte. | For `Ada`, the header says that 3 bytes are used.
Free room, Spare capacity | Bytes at the end of a block that belong to a text but are not used yet. The text can grow into them without a new block. | A block with room for 28 bytes that holds 12 has 16 bytes of free room.
int | One of the three forms of a string in Redis. The value is a whole number and is stored inside the object header. | `SET n 42` gives an int.
embstr | One of the three forms of a string in Redis. The value is short and shares one block of memory with its key. The name means "embedded string". | `SET n hello` gives an embstr.
raw | One of the three forms of a string in Redis. The value has a block of memory of its own. | A text of 300 letters is raw.
Whole number, Integer | A number without a fraction. It can be negative. | 7, 0 and -20 are whole numbers. 3.5 is not.
Overflow | What happens when a calculation gives a number that is too big for the space it is stored in. | Redis can count up to 9223372036854775807. One more is an overflow, and Redis answers with an error.
Linked list | A list in which every item has its own block of memory and holds the address of the next one. | A treasure hunt: each note says where the next note is.
Listpack | One block of memory that holds many small values, one directly after the other. Redis uses it for small lists, hashes, sets and sorted sets. | A list with the two values `7` and `300` needs 12 bytes in a listpack.
Entry | One value inside a listpack or a hash table. | The listpack of a list with the values `7` and `300` has two entries.
Back length | A small number at the end of every entry in a listpack. It says how long the entry is, so that Redis can also read from right to left.
Quicklist | The form of a long list in Redis: several listpacks that are linked to each other. | A list with 10,000 names has many blocks, and each block holds some of the names.
Quicklist node, List node | One block of a quicklist, with the values that are in it. | With a limit of 4, nine values need three nodes.
Hash table | A way to store data so that one item can be found quickly, however many there are. A calculation on the name says in which numbered box (bucket) the item is. | At a cloakroom your ticket says "hook 12". You go to hook 12 and don't look at the others.
Bucket | One numbered place in a hash table. It can hold no entry, one entry or several. | A table with 8 buckets has the numbers 0 to 7.
Chain | The entries of a hash table that are in the same bucket, linked one after another. Redis has to compare them one by one. | Two coats on the same hook.
Rehash, Rehashing | Moving all entries of a hash table to a bigger or smaller table. Redis does it in small steps. | When 8 buckets hold 8 entries and one more comes, Redis makes a table with 16.
Load factor | The number of entries divided by the number of buckets. A high load factor means long chains and slow reads. | 8 entries in 16 buckets are a load factor of 0.5.
Template, Hash template | A list of field names that Redis stores once, for all hashes with exactly these fields. Each of these hashes then holds only its values. | A million users with `name` and `city` can share one template.
Cursor | A number that an answer of a SCAN command gives you. You send it back to get the next part. 0 means that you have seen everything. | `HSCAN prices 0` starts at the beginning.
Intset | The form of a small set that holds only whole numbers: a sorted row of numbers that all have the same size. | The set 5, 1, 9 is stored as 1, 5, 9.
Binary search | A quick way to find something in a sorted row: look in the middle, throw away the wrong half, and repeat. | You find a name in a phone book by opening it in the middle first.
Intersection | The members that are in all of the sets. | The intersection of `ana ben` and `ben cleo` is `ben`.
Union | All members that are in at least one of the sets, each of them once. | The union of `ana ben` and `ben cleo` is `ana ben cleo`.
Difference | The members of the first set that are not in any of the other sets. | The difference of `ana ben` and `ben cleo` is `ana`.
HyperLogLog | A value in Redis that estimates how many different things it has seen. It needs about 12 KB at most. The result is usually off by about 1% or less. | How many different people visited a page today.
Bitmap | A row of bits, one for each user or thing. 1 means yes and 0 means no. Redis stores it as a string. | `SETBIT seen:mon 7 1` marks user 7.
Bitfield | A string that Redis reads as a row of small numbers, all with the same number of bits. | With `u8`, each number has 8 bits and can be 0 to 255.
Register | One of the 16,384 small numbers in a HyperLogLog. It remembers the longest row of zeros that Redis has seen there. | A register with 4 has seen three zeros and then a 1.
Longitude and latitude, Longitude, Latitude | The two numbers of a place on the earth. The longitude says how far east or west it is. The latitude says how far north or south it is. | Paris is at the longitude 2.35 and the latitude 48.86.
Geohash | One number made from the longitude and the latitude of a place. Places in the same area have numbers that begin with the same bits. | Redis uses it as the score in a sorted set.
Entry ID, Stream ID | The name of an entry in a stream: a time in milliseconds, a dash, and a number. A new ID is always larger than the last one. | `1760000000000-0`
Trim, Trimming | To shorten something at one end. In Redis it means removing the oldest entries of a stream or a list. | `XTRIM readings MAXLEN 1000`
JSON | A way to write data as text, with names, values, lists and objects inside objects. It is also a type in Redis. | `{"name":"Ada","visits":41}`
Path, JSONPath | An address that names a part of a JSON document. | `$.cart.total` is the value `total` inside `cart`.
Bloom filter | A small row of bits that remembers what was added. Its no is always right. Its yes is sometimes wrong. | A filter for a million names with 1% wrong answers needs 1.2 MB.
Cuckoo filter | Like a Bloom filter, but you can also delete items. It stores a short fingerprint of each item. | `CF.DEL names ana`
False positive, Wrong yes | A yes that is wrong. | A filter says that it knows the name zoe, but nobody has added it.
Fingerprint | A short number that is calculated from a longer text. Two texts can have the same one. | A cuckoo filter stores one byte for each item.
Count-min sketch | A table of counters with a fixed size. It says how often each thing was seen. The answer can be too high, but never too low. | `CMS.QUERY plays sun`
Top-k | A type that keeps a list of the things that were seen most often. The k is the length of the list. | A top 10 of all songs.
Array | A type in Redis with values at numbered positions. Positions may stay empty. | `ARSET temps 1000000 22.1`
Slice | A part of an array in memory, normally for 4,096 positions. Slices without values don't exist. | Position 10,000 is in slice 2.
Vector, Embedding | A row of numbers that describes a thing, such as a picture or a sentence. Similar things have similar numbers. | `0.9 0.1`, but usually with hundreds of numbers.
Vector set | A type in Redis that stores vectors and finds the ones that are most similar. | `VSIM dresses ELE red-summer`
Nearest neighbour | The stored thing that is most similar to the one you ask about. | The orange dress is the nearest neighbour of the red one.
Recall | The part of the right answers that a search has found. | 9 of 10 found is a recall of 90%.
Time series | A type in Redis for measured values with their times. | A temperature for every second.
Chunk | A block of memory with many samples of a time series, normally 4 KB. | Redis deletes old samples one whole chunk at a time.
Retention | How long data is kept before Redis may delete it. | `RETENTION 86400000` keeps one day.

## Memory

Block of memory | A piece of memory that a program asked for and got in one go. | One text of 300 letters is in one block.
Object header | The 16 bytes with which Redis describes every value: its type, its encoding, when it was last used, and where the data is.
Zero byte | A byte with the value 0. Programs in the C language use it to mark the end of a text.
Cache line | The small piece of memory, usually 64 bytes, that a processor fetches in one go. It has nothing to do with a cache in Redis. | Reading one byte also brings its neighbours, so things that are stored side by side are quick to read.

## Building with Redis

MULTI, EXEC | Two commands that put other commands into one group. After MULTI, Redis only collects the commands. EXEC runs them all, with nothing from other clients in between. | `MULTI`, `INCR a`, `INCR b`, `EXEC`
Optimistic locking | You don't stop the others while you work. At the end you check whether somebody has changed the value, and begin again if so. | In Redis: `WATCH`, `GET`, `MULTI`, `SET`, `EXEC`.
Script, Lua script | A small program that you send to Redis. Redis runs it as if it were one command. Scripts are written in the language Lua.
Worker | A program that takes jobs from a queue and does them, one after another. | A worker that sends the emails of a shop.
