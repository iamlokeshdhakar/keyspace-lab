---
title: Scripts in a cluster
minutes: 10
summary: A script runs on one server of the cluster and can only reach the keys there. Redis finds the right server by the key names that you give as KEYS. So name every key, and give keys that belong together the same hash tag. A key name that is put together inside the script works only by luck.
versions: The first line with flags came with Redis 7.0. A script without it follows older rules, which are less strict.
objectives:
- Write a script that works in a cluster
- Explain why a key that you don't name is dangerous
- Read the errors MOVED and CROSSSLOT for scripts
concepts:
- Script
- Cluster
- Hash slot
- Hash tag
- Replica
---
## problem: It works on my computer

Your script puts something into the cart and adds it to the total. On your computer it's perfect. Then you move to a cluster, and some customers get errors. Not all of them, and that's worse.

The cart may be on server A and the total on server C. The script runs on only one of them.

## concept: Say which doors you will open

Think of a janitor who gives you the keys to an office building with three houses. You have to say **before** which rooms you need. Then the janitor sends you to the right house. If the rooms are in two houses, you hear at once: "That doesn't work."

If you say nothing and just walk in, you will notice only at the locked door.

In Redis, `KEYS` is this list of rooms:

- Your client uses it to choose the server.
- The server uses it to check: are all of them in one [slot](/learn/cluster-slots), and is this slot mine? If not, the script doesn't even start.

So keys that belong together need the same [[hash tag]]:

```redis
EVAL "..." 2 {u7}:cart {u7}:total 5
```

`{u7}` is in both names, so both keys are in the same slot.

## example: A key that nobody knows about

```lua
redis.call('INCRBY', KEYS[1], 1)
redis.call('INCRBY', 'total:' .. ARGV[1], 5)     -- this name is not in KEYS
```

The second name is put together inside the script. Redis can't see it before.

- If this key happens to be in the same slot or on the same server, the script works.
- If not, it fails in the middle. And the first change has already been made.

With three servers, it goes well for about one third of the users. That's why you may not notice it in a test.

## visual: Send it to three servers

:::lab script cluster

1. Press "EVAL". If the answer is `MOVED`, choose the server that it names, and press "EVAL" again.
2. Choose "Two keys without a tag" and press "EVAL". Did the script begin at all? Look at what it did.
3. Choose "A key that you didn't name", and send it to the server of the key. It works. Now change ARGV from 2 to 7, and press "EVAL" again. What was written before it failed?
4. Set ARGV back to 2, and choose `#!lua` as the first line. What does Redis say now?

:::reveal What you should see
1. `{u7}:cart` is in slot 12568, and that's on server C.
2. No. `CROSSSLOT`: Redis has seen before the start that the two keys don't fit together.
3. The cart has already been changed, and then came the error: `non local key`. So half of the work is done.
4. With this first line, Redis is stricter. It refuses the key even if it's on the same server, because the key is in another slot than the one that you named.
:::

## application: Rules that save you trouble

1. **Name every key in `KEYS`.** Always, even without a cluster. Then your script is ready for one.
2. **Begin new scripts with `#!lua`.** You see the mistake on the first day, and not after a slot has moved.
3. **One hash tag for each customer or order,** not one for everything. With `{shop}` in all names, [everything is on one server](/learn/scale-resharding).
4. **Test with a small cluster.** One server hides all these mistakes. [Six servers on your own computer](/learn/cluster-start) are enough.

**Reading from replicas:** a script that only reads may run on a replica. Say so with `#!lua flags=no-writes`, or use `EVAL_RO`. Then the replica takes it, if your client has sent `READONLY`.

:::note trap
A script without a first line may use a key that you didn't name, as long as it's on the same server. So it can work for months. Then somebody adds a server, some slots move, and it breaks.
:::

## performance: Loading scripts in a cluster

Every server has its own memory for scripts. So after a move to another server, `EVALSHA` can answer `NOSCRIPT`. A good library then sends the whole text. Functions must be loaded on every primary. This line asks all of them which functions they have:

```bash
redis-cli --cluster-only-masters --cluster call 10.0.0.1:6379 FUNCTION LIST
```

`--cluster call` sends one command to all of them.

## internals: Two checks

This part is for people who like to read code. You don't need it for the questions.

- **Before the start:** `getNodeByQuery()` looks at the names in `KEYS`, as with every command. `scriptPrepareForRun()` checks the flags.
- **At every `redis.call`:** `scriptVerifyClusterState()` checks the slot of the key again. Another server: always an error. This server but another slot: an error only if the script begins with `#!lua` and doesn't have the flag `allow-cross-slot-keys`.

## check: Check yourself

:::quiz
? A script without a first line uses a key that isn't in KEYS. Today, this key is on the same server. What happens?
- [x] It works, until the slot moves to another server
- [ ] It always fails with CROSSSLOT
- [ ] Redis sends the command to the right server
> The older rules only ask whether the key is here. With #!lua, you would have seen the mistake at once.
? EVAL gets the keys cart:7 and total:7. The answer is CROSSSLOT. What helps?
- [ ] Send it to another server
- [ ] Send it as EVALSHA
- [x] Name them {u7}:cart and {u7}:total
> With the same text in braces, both keys are in the same slot.
? A script fails in the middle because of a key on another server. What about its first change?
- [ ] It is taken back
- [x] It stays
- [ ] It is sent to the other server
> A script takes nothing back. That's why you should name all keys: then the mistake is found before the start.
:::

## challenge: Runs, or refused?

:::challenge script-verdicts

## next: Tell the others

Until now, clients have shared data. In the next module they send each other messages. And you find out who hears them, and who doesn't.

## refs
- src: script.c scriptVerifyClusterState | Checks every key
- src: script.c scriptPrepareForRun | Checks the flags before the start
- src: cluster.c getNodeByQuery | Finds the server by the names in KEYS
- doc: https://redis.io/docs/latest/develop/programmability/lua-api/ | Flags for scripts
- doc: https://redis.io/docs/latest/develop/programmability/eval-intro/ | Scripts and key names
