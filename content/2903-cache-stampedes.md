---
title: Stampedes, negative caching and warming
minutes: 11
summary: You know the protections against a stampede one by one. A good cache uses several of them together. It gives out the old value while one program loads the new one, it saves "not there", and it is filled before the visitors come.
versions: DELEX came with Redis 8.4. Before that, use a small script to give the lock back.
objectives:
- Put several protections together in one function
- Give a lock back without taking it from somebody else
- Fill an empty cache before the visitors come
concepts:
- Cache stampede
- Lock
- Cache penetration
- Jitter
- Hit rate
---
## problem: Each protection has a price

You know what happens when [a busy key expires](/learn/problem-stampede), when [many keys expire together](/learn/problem-avalanche), and when people ask for things that don't exist.

And you know what helps: a lock, the old value, different times, a saved "not there". But each one alone has a weak side. With a lock, people wait. With the old value, 200 keys can still ask at the same moment. So how do you build a cache that has none of these problems?

## concept: One rule for each case

Think of a bakery again. It bakes new bread **before** the shelf is empty. One baker does it, not all of them. It doesn't bake all kinds at the same minute. And in the morning, the shelf is full before the door opens.

| Rule | Against |
|---|---|
| Give out the old value while one loads the new one | Waiting |
| Only one loads it, with a [[lock]] | [[Stampedes|Cache stampede]] |
| Each key gets a slightly different time ([[jitter]]) | Many keys at once |
| Save "not there" for a short time | Questions for things that don't exist |
| Fill the cache first, then open the door | An empty cache |

## visual: One way that makes it worse

One of the protections is good for one key and terrible for 200. The database can do 100 queries in a second.

:::lab stampede hot

1. Set "Number of keys" to 200. How many queries does the database get without protection?
2. Choose "Renew it early". With one key, this was a good idea. And now?
3. Choose "Give the old value". Did anybody have to wait?
4. Look at the diagram for step 3. What is still not good?

:::reveal What you should see
1. 2,879 queries.
2. 5,470, so it's worse than nothing. Each query takes longer now. Then readers begin to renew even earlier, and that means even more queries.
3. Nobody. 400 queries are enough for 200 keys and two rounds. But 1,463 readers got a value that was a bit old.
4. All 200 keys are still loaded at the same moment. Different times for the keys would help here.
:::

## example: All together

```python
def get(key, load, fresh=60):
    entry = r.hgetall(key)                       # value, and until when it's fresh
    if entry and now() < float(entry["until"]):
        return entry["value"]                    # fresh, done

    token = str(uuid4())
    lock = f"lock:{key}"
    if r.set(lock, token, nx=True, px=10_000):   # only one loads it
        try:
            value = load() or "none"             # also save "not there"
            life = fresh * random.uniform(0.8, 1.2)
            save(key, value, until=now() + life, ex=int(life * 5))
            return value
        finally:
            r.execute_command("DELEX", lock, "IFEQ", token)

    if entry:
        return entry["value"]                    # old, but at once
    sleep(0.05)
    return get(key, load, fresh)                 # nothing there: wait a bit
```

`save()` writes the hash and its end [in one transaction](/learn/tx-multi). Look at the two times: after 60 seconds the value is no longer fresh, but Redis keeps it for five times as long. In between, readers get the old value at once.

For "not there", choose a short time, for example 30 seconds. So a new product appears soon.

:::note trap
Give the lock back only if it's still yours. If loading takes longer than 10 seconds, the lock ends by itself, and another program may have it now. With `DEL`, you would take away *their* lock. `DELEX ... IFEQ` deletes it only if your own token is in it. [The module about locks](/learn/lock-basics) says more about this.
:::

## concept: Fill it before you open

After a restart, a cache can be empty. Then every reader goes to the database at the same time. So **warm it up** first:

1. Take the list of your busiest keys. Often a small part of the keys gets most of the reads.
2. Load them into the cache, slowly enough for the database.
3. Let the visitors in, first 10%, then more.

How long does it take?

```text
50,000 keys, and the database can do 500 queries in a second.
Use only half of that, so that it still has time for other work:

50,000 / 250 = 200 seconds, a bit more than 3 minutes
```

You don't need this if the data comes back by itself: from [a file on the disk](/learn/rdb-snapshots), or because [a replica takes over](/learn/sentinel-failover).

## application: Not every key needs all of this

- **A key that a few people read in a minute:** no protection. Let it miss.
- **Many keys that are saved together:** different times. It costs nothing, so always do it.
- **A page that everybody reads:** the old value with a lock.
- **A value that must not be old:** a lock, and people wait for a moment.
- **Questions with random numbers:** save "not there", and [a Bloom filter](/learn/probabilistic) on top.

And always limit how many queries your program sends to the database at once. That's the last wall, if everything else fails.

## internals: Why only one can get the lock

This part is for people who like to read code. You don't need it for the questions.

`setGenericCommand()` looks whether the key exists, and writes it, in one step:

```c
if ((flags & OBJ_SET_NX && found) ||
    (flags & (OBJ_SET_XX | OBJ_SET_IFEQ | OBJ_SET_IFDEQ) && !found))
{
    ...
    return;
}
```

The main thread does one command at a time. So two programs can never both get `OK`. `delexCommand()` does the same for giving it back: compare and delete, in one step.

## check: Check yourself

:::quiz
? Readers must never wait, and a value may be a few seconds old. What do you take?
- [ ] Only a lock
- [x] The old value, while one program loads the new one
- [ ] Nothing, just let it expire
> With a lock alone, everybody else would wait.
? A lock ends after 10 seconds, but loading takes 15. Then the program sends DEL for the lock. What can happen?
- [ ] Nothing, because the lock is over
- [x] It deletes the lock of another program
- [ ] Redis gives an error
> After 10 seconds, somebody else could take it. DELEX with IFEQ looks first whose lock it is.
? You start with an empty cache. What comes first?
- [x] Load the busiest keys, then let the visitors in
- [ ] Let everybody in, because the visitors fill it
- [ ] Set all times to one hour
> Otherwise each visitor asks the database, and all at the same time.
:::

## challenge: How long until the door opens?

:::challenge cache-warm

## next: From a wish to a design

You know the data types, and you know how to cache. Next you'll put this together: how do you get from "we want to show who is online" to keys and commands?

## refs
- src: t_string.c setGenericCommand | SET with NX in one step
- src: db.c delexCommand | Delete only if the value is still yours
- doc: https://redis.io/docs/latest/develop/use-cases/cache-aside/ | Cache-aside and stampedes
- doc: https://redis.io/docs/latest/commands/delex/ | DELEX
- doc: https://redis.io/docs/latest/develop/data-types/probabilistic/bloom-filter/ | Bloom filter
