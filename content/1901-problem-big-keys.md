---
title: Big keys
minutes: 11
summary: A big key holds far more data than the others. That is fine as long as nobody reads all of it or deletes it in one go. Read only the parts that you need, delete with UNLINK, and cut the data into many smaller keys.
versions: INFO keysizes came with Redis 8.0. UNLINK and the settings with lazyfree came with 4.0.
objectives:
- Say when a big key hurts, and when it doesn't
- Find big keys without stopping the server
- Read, split and delete them safely
concepts:
- Big key
- O(n)
- Hash
- Background thread
- Hash slot
---
## problem: One hash, and everybody waits

A shop keeps all its products in one hash, `catalog:all`. In the beginning it had 500 fields. Now it has 1.2 million.

For years nobody noticed. Then a new page calls `HGETALL catalog:all` twice in a second. Each time, all other clients wait for about 80 ms.

Redis hasn't changed. The key has grown.

## concept: Big is not the problem. Moving it is

A heavy cupboard stands in your room for years and bothers nobody. The trouble starts when you want to carry it.

It's the same with a [[big key]]. There are two kinds:

- **Many elements:** a hash, set or list with a million entries.
- **Many bytes:** a text of 20 MB.

| What you do with a hash of a million fields | Does it hurt? |
|---|---|
| `HGET` one field | No, always quick |
| `HSET` one field | No |
| `HGETALL` | Yes, Redis has to touch every field |
| `DEL`, or the key expires | Yes, Redis has to give back every piece of memory |
| Copy it to another server of a cluster | Yes, it goes as one piece |

A key also always lives on one server. In a [[cluster]] with ten servers, one of them carries the whole key.

## example: How big is too big?

There is no fixed limit. These numbers were measured on Redis 7.0.15, on a computer with 4 cores:

| Command | Hash with 1,000 fields | A set or hash with 1,000,000 |
|---|---|---|
| Read everything | 0.09 ms | about 250 ms (`SMEMBERS`, without sending) |
| `DEL` | far below 1 ms | 160 to 200 ms |

A simple rule: if you ever read or delete a key as a whole, keep it below 10,000 elements and below 100 KB.

## visual: Find the big key

:::lab incident bigkey

1. Read what people notice. Press `SLOWLOG GET 3` and then `redis-cli --bigkeys`. Which key is it, and which command?
2. Choose the cause, and choose "Add two replicas and read from all three servers". Does it help?
3. Press "Next incident". Look at the slow log again. Is it the same command? Choose the fix that fits.

:::reveal What you should see
1. A `DEL` of a set whose name begins with `tmp:import:`. It has about two million members, and the `DEL` runs for about 200 ms.
2. No. The `DEL` still runs on the main thread of this server.
3. Now it is `HGETALL` on a big hash. "Read only the fields that you need" fixes it. In the first incident, `UNLINK` would have been right.
:::

## application: Four ways out

**1. Read only what you need.** `HMGET catalog:all p:17 p:18` instead of `HGETALL`. If you really need everything, use `HSCAN` and take a few hundred fields at a time.

**2. Cut it into pieces.** Put the products into 1,000 hashes, and calculate the number from the name of the product:

```text
bucket = CRC32("p:17") mod 1000
HGET catalog:{bucket} p:17
```

Each hash then has about 1,200 fields. In a cluster the pieces are spread over all servers.

**3. Delete with `UNLINK`.** Then a [[background thread]] gives back the memory. [Module 17](/learn/loop-background) shows the difference: 163 ms with `DEL`, 0.5 ms with `UNLINK`. For keys that expire, Redis normally does the slow work in the main thread. With `lazyfree-lazy-expire yes` it uses the background thread there, too.

**4. Don't let it grow.** Cut lists with `LTRIM` and streams with `XTRIM`. Make a new key for each day, and let old days expire.

## concept: Find them before they hurt

- **`INFO keysizes`** (from Redis 8.0) shows at once whether there are big keys. It costs nothing.
- **`redis-cli --bigkeys`** shows the biggest key of each type, with its name. It looks at all keys in small steps.
- **`redis-cli --memkeys`** does the same, but measures bytes.
- **`MEMORY USAGE catalog:all`** tells you the size of one key.

On a busy server, add `-i 0.1` to `--bigkeys`. Or run it on a replica.

:::note trap
`--bigkeys` counts elements for lists and hashes. A hash with three fields of 50 MB each looks small there. Use `--memkeys` to find it.
:::

## internals: Where this is in the source code

This part is for people who like to read code. You don't need it for the questions.

- `freeObjAsync()` in `lazyfree.c` hands a value to the background thread if it has more than 64 pieces.
- When a key expires, Redis uses `dbGenericDelete()` in `db.c`. Only with `lazyfree-lazy-expire yes` does the background thread do the work. In `redis.conf` it is `no`.
- `INFO keysizes` is kept up to date by `kvsUpdateHistogram()`, at every change.

## check: Check yourself

:::quiz
? A hash has two million fields, and all programs use only HGET. Is it urgent?
- [ ] Yes, every HGET takes long
- [x] No, but be careful with deleting and with HGETALL
- [ ] Yes, Redis allows only a million fields
> HGET needs one lookup, however big the hash is.
? A big set has a time to live. What happens when the time is over, with the normal settings?
- [x] The main thread gives back the memory, and others wait
- [ ] A background thread does it
- [ ] Nothing, big keys don't expire
> Turn on lazyfree-lazy-expire, then a background thread does it.
? Why does cutting a hash into 1,000 pieces help in a cluster?
- [ ] The pieces are compressed
- [ ] HGET gets faster
- [x] The pieces can be on different servers
> One key is always on one server. 1,000 keys spread out.
:::

## challenge: Repair the catalogue

:::challenge fix-bigkey

## next: Small, but very popular

A big key hurts because each command is heavy. The next lesson is about a tiny key that a whole company wants at the same time.

## refs
- src: lazyfree.c freeObjAsync | The background thread, or not
- src: db.c kvsUpdateHistogram | Counts sizes at every change
- src: redis.conf lazyfree-lazy-expire | Who cleans up after expired keys
- doc: https://redis.io/docs/latest/commands/hscan/ | HSCAN
- doc: https://redis.io/docs/latest/commands/unlink/ | UNLINK
- doc: https://redis.io/docs/latest/develop/tools/cli/ | redis-cli --bigkeys and --memkeys
