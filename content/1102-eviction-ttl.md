---
title: Keys that may go, and keys that must stay
minutes: 12
summary: The rules that begin with volatile- may delete only keys with a TTL. So a TTL also says that a key may go when the memory is full. This is useful, but it goes wrong if too few keys have a TTL. Since Redis 8.12 you can also protect single keys, under any rule.
versions: The command BLESS came with Redis 8.12. The volatile- rules are in every version.
objectives:
- Say what a TTL means for a key when the memory is full
- See why a volatile- rule can stop working
- Protect a single key, and know what that costs
concepts:
- Eviction policy
- TTL
- maxmemory
- BLESS
---
## problem: Two kinds of data on one server

A small company has one Redis server. It holds a cache with pages, which can be made again at any time. It also holds the opening hours, the prices and the settings. If these are lost, somebody has to type them in again.

When the memory is full, pages may go. Settings may not. How can Redis know which is which?

## concept: A TTL says "this key may go"

You already know that a [[TTL]] ends the life of a key. With the `volatile-` rules it has a second meaning. "Volatile" means "something that doesn't stay". Under these rules, Redis may delete **only** keys with a TTL to make room.

| The rule | Which key goes first |
|---|---|
| `volatile-lru` | Of the keys with a TTL, the one that nobody has used for the longest time |
| `volatile-lfu` | Of the keys with a TTL, the one that is used rarely |
| `volatile-lrm` | Of the keys with a TTL, the one that nobody has written for the longest time |
| `volatile-random` | Any key with a TTL |
| `volatile-ttl` | The key whose time is over first |

It is like a fridge in a shared flat. Food with a sticker may be thrown away when the fridge is full. Food without a sticker stays.

So the company can do this. The pages get a TTL, and the settings don't:

```redis
SET page:home "<h1>Hello</h1>" EX 600
SET config:hours "9 to 17"
CONFIG SET maxmemory-policy volatile-lru
```

`EX 600` gives the page a TTL of 600 seconds. If a key exists already, `EXPIRE page:home 600` does the same.

## visual: When no key with a TTL is left

The server in this lab has room for 12 keys, and 8 are there already. Three of them have a TTL: `a`, `d` and `g`. They have a dashed border.

:::lab eviction

1. Change the rule to `volatile-lru`. Press "Add a key" seven times. Which keys are gone?
2. Press "Add a key" twice more. What happens now?
3. Press "Reset". Choose `volatile-ttl`, and press "Add a key" five times. Which key is gone, and why this one?

:::reveal What you should see
1. `a`, `d` and `g`: the three keys with a TTL. The first four new keys filled the memory, and the next three needed room.
2. Redis refuses the new keys with an OOM error. No key with a TTL is left, and the rule may not touch the others.
3. `a`. It has the shortest time left of the three.
:::

:::note trap
A `volatile-` rule needs enough keys with a TTL. If no key has one, it works like `noeviction`: the memory fills up, and new data is refused.
:::

## example: How much room can Redis make?

A server has a limit of 4 GB. The settings and other keys without a TTL need 3 GB, and the pages need 1 GB.

- Under a `volatile-` rule, Redis can free at most the 1 GB of pages.
- Next month, the keys without a TTL need 3.9 GB. Now there is room for only 0.1 GB of pages. The cache is still there, but almost no page stays long enough to be useful.
- When the keys without a TTL reach 4 GB, every new write is refused.

So watch how much memory the keys without a TTL need. `INFO keyspace` shows how many keys have a TTL: `db0:keys=5000,expires=1200`.

## concept: Protect a single key with BLESS

A TTL is a way to say "this key may go". Sometimes you want to say the opposite: "this one key must stay". Say a cache with `allkeys-lru` also holds the key `config:flags`. If Redis deletes it, the website stops working.

Since Redis 8.12 you can protect single keys. The command is called `BLESS`:

```redis
BLESS SET config:flags NO-EVICT
BLESS GET config:flags
BLESS CLEAR config:flags NO-EVICT
```

- `BLESS SET` protects a key. The key must exist. `NO-EVICT` is the kind of protection: "never delete this key to make room".
- `BLESS GET` shows the protection of a key.
- `BLESS CLEAR` removes the protection.

The protection works under every rule, and it is still there after a restart. It only stops eviction. You can still delete the key yourself, and a TTL still ends its life.

**What if you protect too many keys?** Then Redis may find nothing that it can delete. In this case, under the rules that delete keys, it lets the memory grow over the limit, but only up to 1.25 times `maxmemory`. After that it refuses new data. With a limit of 4 GB, that is at 5 GB.

## application: Which way should you choose?

- **Two servers are the best way.** One is a cache with an `allkeys-` rule. The other is a database with `noeviction`. Each gets its own limit, and a full cache can never stop the database.
- **One server, and most of the data is a cache:** an `allkeys-` rule, and `BLESS` for the few keys that must stay.
- **One server, and you have a version before 8.12:** a `volatile-` rule, and a TTL for every key of the cache.

:::note
A key with a TTL needs a little more memory: 8 bytes for the time, and a place in a second table. So don't give every key a TTL only for eviction. For a pure cache, an `allkeys-` rule needs less.
:::

## internals: Where this is in the source code

This part is for people who like to read code. You don't need it for the questions.

- Redis has a second table with all keys that have a TTL. Under a `volatile-` rule, `performEvictions()` looks only into this table.
- The protection by `BLESS` is one bit in the byte of notes that every key has. `blessed_keys` in `INFO stats` counts the protected keys.
- The extra quarter of memory exists only if Redis looked for a key and found nothing but protected ones. Under `noeviction`, or under a `volatile-` rule without any TTL, the error comes at the normal limit.

## check: Check yourself

:::quiz
? The rule is volatile-lru, the memory is full, and no key has a TTL. A client sends SET. What happens?
- [ ] The key that was unused for the longest time is deleted
- [x] The client gets an OOM error
- [ ] Redis gives the oldest key a TTL
> This rule may delete only keys with a TTL. There are none, so there is no way to make room.
? The rule is allkeys-lru. A key has no TTL. Can Redis delete it when the memory is full?
- [x] Yes. With an allkeys- rule, all keys may go
- [ ] No. Only keys with a TTL may go
- [ ] Only if nobody has ever read it
> The TTL protects nothing here. Only the volatile- rules look at it.
? You protected the key `config:flags` with BLESS. When can it still disappear?
- [ ] When the memory is full
- [x] When somebody deletes it with DEL
- [ ] Never
> BLESS only stops Redis from deleting the key to make room.
:::

## challenge: Protect the settings

The terminal in this challenge doesn't know `BLESS`. You need only `CONFIG SET` and `EXPIRE`.

:::challenge volatile-policy

## next: How Redis finds the right key

"The key that nobody has used for the longest time" sounds simple. But Redis has no list of keys in this order. The next lesson shows how it finds a good key without one.

## refs
- src: evict.c performEvictions | Looks at all keys, or only at those with a TTL
- src: bless.c blessIsNoEvict | Is this key protected?
- src: db.c setExpire | Puts a key into the table of keys with a TTL
- doc: https://redis.io/docs/latest/develop/reference/eviction/ | Eviction, all rules, and how to protect keys
- doc: https://redis.io/docs/latest/commands/bless-set/ | BLESS SET
