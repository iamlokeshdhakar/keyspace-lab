---
title: Choose a type and name a key
minutes: 12
summary: Before you pick a data type, write down the questions that your program will ask. The right type answers a question with one command. A good key name says what is stored and for whom.
versions: Since Redis 7.4, single fields of a hash can have a time limit. Since 8.12, single members of a set can have one too.
objectives:
- Pick a type from the questions that your program asks
- Give your keys names that are easy to read and to find
- Decide between one big key and many small ones
concepts:
- Key
- Data structure
- Lost update
- TTL
- Hash slot
---
## problem: It worked until the second question

You store a user as one text of JSON in a string. To show the user, you need one `GET`. That works well.

Then somebody wants to count the logins inside this text. Now two servers read it, change it and write it back at the same moment. One change is lost.

The string was right for the first question: "Show me this user." It was wrong for the second one: "Count one login more."

## concept: Questions first, then the type

So begin with a list of questions. Then look for the type that answers each of them with one command.

| You need | Good type |
|---|---|
| A value that you always read and write as a whole | [String](/learn/strings-basics) |
| Fields that change one by one | [Hash](/learn/hashes-basics) |
| The newest items, or a line of jobs | [List](/learn/lists-basics) |
| Each thing only once, and what two groups share | [Set](/learn/sets-basics) |
| An order by points or by time | [Sorted set](/learn/zset-basics) |

This module adds types for special questions:

| You need | Good type |
|---|---|
| A yes or no for each user | Bitmap |
| About how many different users | HyperLogLog |
| What is near this place? | Geospatial |
| Events that several programs read | Stream |
| A document with parts inside parts | JSON |
| "Have I seen this before?" with very little memory | Bloom filter |
| A value at position 1,000,000 | Array |
| Things that are similar | Vector set |
| Measured values over time | Time series |

Three questions help you decide. Does one part change without the others? Does the order matter? May the same thing be in it twice?

## concept: A good name for a key

Redis has no tables. The name of the key has to say what is inside. A common form is type, number and part:

```text
user:1000:sessions
```

The colons mean nothing to Redis. They help people, and they help you find keys with a pattern such as `user:1000:*`.

- **Keep names short, but easy to read.** Redis stores the full name with every key.
- **Use a number that never changes.** An e-mail address is a bad choice, because people change it.
- **Don't put private data into the name.** Key names appear in logs and tools.

In a [cluster](/learn/cluster-slots), keys are on different servers. Curly brackets keep some of them together. `cart:{42}` and `orders:{42}` are always on the same server, because Redis looks only at the part in brackets.

## visual: The same thing, stored in different ways

:::lab model pick

1. Stay with the user profile and choose 100 fields. Which way needs the least memory? Press the one you believe in.
2. Look at "One hash", and then at "One string of JSON". Compare the bytes sent for an update.
3. Choose "Unique visitors" and 10,000. Two of the ways are bitmaps. Why does one of them need a whole megabyte?
4. Choose "Login sessions". Read the weak point of "One big hash for all".

:::reveal What you should see
1. One hash with about 1.8 KB. The string of JSON needs a little more. One key for each field needs about three times as much.
2. The hash sends only the changed field. For the string, your program reads the whole text and sends all of it back.
3. The bitmap must reach up to the largest user number. If the numbers are large, most of it is empty.
4. One key can't be spread over several servers. And a time limit for each session needs a newer command.
:::

## performance: One big key or many small ones?

Each key has its own name, its own time limit and its own place in a cluster. That costs memory, but it also gives you freedom.

| | One big key | Many small keys |
|---|---|---|
| Memory | Less | More: each key needs a name and a header |
| Time limit | One for all, or one for each field with newer commands | Each key has its own |
| Cluster | All work is on one server | The work is spread |
| Reading everything | One command, but it can take long | Many short commands |

A hash with a million fields is fine for `HGET`. But `HGETALL` on it makes all other clients wait.

## application: Store a copy, or only a number?

A feed shows posts. You can store the whole post in each feed, or only its number.

- **A copy of the post:** you need one read. But if somebody corrects the post, you have to change every feed.
- **Only the number:** you need two reads, first the numbers and then the posts. But each post exists only once.

So store a copy of things that never change, such as the price in an order from last week. Store only the number of things that change.

## internals: What every key needs

This part is for people who like to read code. You don't need it for the questions.

- `kvobjSet()` creates the entry for a key: a header of 16 bytes, the name, and the value or its address. A time limit adds 8 bytes, and an entry in a second table.
- `keyHashSlot()` calculates the place in a cluster. If the name has curly brackets with something inside, it uses only that part.

## check: Check yourself

:::quiz
? A cart is stored as JSON in a string. Two browser tabs add a product at the same moment. What can happen?
- [ ] Redis combines both changes
- [x] One of the two products is missing in the end
- [ ] The second SET answers with an error
> Both tabs read the old cart, and both write a whole new one. The second one replaces the first. In a hash, each tab would change only its own field.
? Which key name is a good choice for the sessions of a user?
- [ ] `ana.smith@example.com sessions`
- [x] `user:1000:sessions`
- [ ] `s`
> It is short, easy to read, and uses a number that doesn't change. An e-mail address can change, and it is private.
? You store ten thousand sessions in one hash. What do you lose?
- [x] They can't be spread over several servers
- [ ] You can't read a single session any more
- [ ] Redis doesn't allow so many fields
> HGET still reads one session quickly. But one key is always on one server.
:::

## challenge: Which type fits?

:::challenge pick-a-type

## next: The smallest answer there is

You know how to choose a type. The next lesson begins with the smallest thing that you can store about a user: a yes or a no.

## refs
- src: object.c kvobjSet | Header, key and value of one entry
- src: cluster.h keyHashSlot | Only the part in curly brackets counts
- doc: https://redis.io/docs/latest/develop/data-types/compare-data-types/ | Compare data types
- doc: https://redis.io/docs/latest/develop/using-commands/keyspace/ | Keys and their names
