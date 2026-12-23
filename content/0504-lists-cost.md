---
title: "What a list costs: time and memory"
minutes: 14
summary: Work at the ends of a list takes the same time, however long the list is. To reach the middle, Redis goes past whole nodes, so it needs far fewer steps than there are values. Packing many values into one node also saves memory. In our example a million names need 14 million bytes and not 40 million.
versions: The number of nodes and the memory were measured on a Redis 7.0.15 server. The rules for the way through the list are the same in 8.12.2.
objectives:
- Say which list commands get slower when the list gets longer
- Explain how Redis finds a position in the middle
- Choose the size of a node, and know when to leave it alone
concepts:
- Quicklist node
- Listpack
- O(1)
- Pointer
- Block of memory
- Microsecond
---
## problem: The same command, six times slower

A list holds a million names. You ask for one of them with `LINDEX`:

- `LINDEX names 0` took about 0.5 µs on our test server.
- `LINDEX names 500000` took about 3 µs.

µs means [[microseconds|microsecond]], a millionth of a second. Both are very quick. But the second one needs six times as long, although it also reads only one name. Why? And why isn't it 500,000 times slower?

## concept: The nearer end, whole nodes, then single values

You know the [[quicklist|quicklist]]: a chain of nodes, and each node holds many values. Redis uses this to find a position:

1. **It starts at the nearer end.** For position 900,000 of a million, it starts at the back.
2. **It goes past whole nodes.** Each node knows how many values it has. So Redis only adds up these numbers. It doesn't look at the values.
3. **In the right node, it steps from value to value.** Here too, it starts at the nearer end of the node.

Think of looking for page 700 in a series of thick books. You read on the back of each book which pages it has. You open only the right one, and then you turn pages.

## example: Position 500,000 in numbers

Our names look like `name:0000001`. Each needs 14 bytes in a node. So a node of 8 KB has room for 584 names, and a million names need 1,713 nodes.

| | One value in each block | Redis |
|---|---|---|
| Nodes to go past | about 500,000 | 856 |
| Values to step over | none | about 100 |
| Together | about 500,000 | fewer than 1,000 |

So Redis needs about 500 times fewer steps than a simple chain. But for `LINDEX names 0` it needs none at all.

## visual: Go to any position

:::lab list-walk

1. Press "The first value" and then "The last value". How many steps does Redis need?
2. Press "The middle". How many nodes does it go past?
3. Type `999000` as the position. From which end does Redis start?
4. Press "The middle" again and choose "Nodes of 64 KB". Fewer nodes, but what gets bigger?
5. Compare the two numbers for the memory.

:::reveal What you should see
1. None. Both values are at an end.
2. 856 nodes. Then it steps over 95 values.
3. From the back. It goes past only 2 nodes.
4. Redis goes past 106 nodes. But inside the node it has to step over 760 values.
5. 13.44 MB for this list, and 38.15 MB if each value had a block of its own. (Here 1 MB is 1,048,576 bytes.)
:::

## performance: All commands in one table

[[O(1)]] means that the work stays the same, however long the list is. O(N) means that the work grows with the list.

| Command | What it does | Work |
|---|---|---|
| `LPUSH`, `RPUSH` | Adds a value at an end | O(1) |
| `LPOP`, `RPOP` | Takes a value from an end | O(1) |
| `LLEN` | Gives the number of values | O(1), because Redis stores this number |
| `LRANGE` | Reads several values | The way to the first one, plus the values that you read |
| `LTRIM` | Keeps only a part | O(N), N is the number of values that it removes |
| `LINDEX`, `LSET` | Reads or changes one position | O(N), but quick near the ends |
| `LINSERT`, `LREM`, `LPOS` | Looks for a value | O(N), and Redis has to look at every value on its way |

The last line is the slow one. For `LREM`, Redis can't go past whole nodes. It must compare each value.

`LTRIM news 0 9` after every `LPUSH` is quick, because it removes only one value each time.

## concept: Where the memory goes

In a chain with one block for each value, each name needs 40 bytes: 24 for three addresses and 16 for the block with the name. The name itself has 12.

In a quicklist, one node has its own small description of 40 bytes. But 584 names share it. That is less than one tenth of a byte for each name. In the block itself, each name needs 2 more bytes: one for its type and length, and one for its back length.

| A million names | Bytes |
|---|---|
| The letters | 12,000,000 |
| This list in Redis | about 14,100,000 |
| One block for each name | about 40,000,000 |

Short values save the most. For values of 1,000 bytes, the addresses hardly matter any more.

## application: Which size for a node?

You know the setting `list-max-listpack-size`. With the normal value -2, a node has up to 8 KB. What happens if you change it?

- **Smaller nodes:** a change moves fewer bytes. But there are more nodes, and each needs its description and its addresses.
- **Bigger nodes:** a little less memory. But a change can move more bytes, and Redis has to step over more values inside a node.

In our example, nodes of 64 KB save less than 1% of the memory compared with 8 KB. The settings file of Redis calls 8 KB and 4 KB "good", and advises against 64 KB for normal work. So leave this setting alone, unless you have measured that another value is better for you.

## application: Compress the middle

Many lists are used only at the ends. The middle just waits. For such lists Redis can compress the nodes in the middle:

```redis
CONFIG SET list-compress-depth 1
```

`1` means that one node at each end stays as it is, and all others are compressed. So `LPUSH` and `RPOP` stay quick. If a command needs a node in the middle, Redis has to unpack it first.

This is worth it for long lists with text that repeats, for example log lines. The normal value is 0: nothing is compressed.

## internals: Where this is in the source code

This part is for people who like to read code. You don't need it for the questions.

- `quicklistInitIteratorAtIdx()` finds the node. If the position is in the second half, it turns around and starts at the other end.
- `lpSeek()` finds the entry inside the node, also from the nearer end.
- `quicklistNode` in `quicklist.h` is the description of a node. The number of its values, `count`, has 16 bits.
- `__quicklistCompressNode()` compresses a node with a method called LZF. It leaves nodes below 48 bytes alone, because there is nothing to win.

## check: Check yourself

:::quiz
? A list has a million values. Which command is the slowest?
- [ ] LPOP names
- [ ] LLEN names
- [x] LREM names 1 somebody, when somebody is at the very end
> LREM starts at the front and compares every value on its way. LPOP works at an end, and LLEN only reads a number.
? Why does Redis reach the middle of a long list with fewer than 1,000 steps?
- [ ] It remembers the address of every position
- [x] It goes past whole nodes, because each node knows how many values it has
- [ ] It guesses the position and corrects it
> Redis adds up the numbers of the nodes and looks at single values only in the last one.
? Why does a quicklist need less memory than a chain with one value in each block?
- [ ] Because it compresses all values
- [x] Because hundreds of values share the addresses of one node
- [ ] Because it stores each different value only once
> The addresses are the expensive part for short values. Compression is turned off at the start.
:::

## challenge: Count the nodes

:::challenge count-nodes

## next: Lists at work

You know what is quick in a list: the ends. The next lesson uses exactly that and builds a line of jobs that loses nothing, even when a program crashes.

## refs
- src: quicklist.c quicklistInitIteratorAtIdx | Finds the node for a position
- src: listpack.c lpSeek | Finds the entry inside the node
- src: quicklist.h quicklistNode | The description of a node
- src: quicklist.c __quicklistCompressNode | Compresses a node
- doc: https://redis.io/docs/latest/commands/lindex/ | LINDEX
- doc: https://redis.io/docs/latest/commands/lrem/ | LREM
- doc: https://redis.io/docs/latest/develop/data-types/lists/ | Lists, with a part about speed
