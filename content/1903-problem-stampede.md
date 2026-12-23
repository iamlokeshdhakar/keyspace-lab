---
title: "Cache stampede: everybody at once"
minutes: 11
summary: When a busy key expires, everybody who needs it asks the database at the same moment. The database gets slow, and that makes it worse. Let only one reader fetch the new value, or give out the old value while you fetch the new one.
versions: Everything on this page works in every version of Redis.
objectives:
- Calculate how many queries reach the database
- Let only one reader fetch the new value
- Choose between a lock, an early renewal and the old value
concepts:
- Cache stampede
- Cache-aside
- TTL
- Lock
- Hit rate
---
## problem: 14:00:10

The database of a shop can answer 100 queries in a second. That is enough, because Redis answers 99 of 100 reads.

At 14:00:10, the key for the start page expires. In the next tenth of a second, 100 visitors want this page. All find nothing in Redis. So all 100 ask the database for the same thing. The database gets slower. More visitors arrive and ask, too.

At 14:00:12 everything is fine again. In the diagram there is a peak that nobody can explain.

## concept: A rush on one thing

A shop opens at 9, and a hundred people run through the door at the same moment. This is a [[cache stampede]].

You can calculate how many queries reach the database:

```text
reads in a second × time for one query = the same query, again and again

1,000 × 0.1 s = 100
```

It gets worse by itself. If the database can do only ten queries at the same time, the others stand in line. So the first answer comes later, and in the meantime even more readers ask.

## visual: Let it expire

One key is read 1,000 times in a second. It lives for 10 seconds. The database needs 100 ms for a query, and it can do ten at the same time.

:::lab stampede hot

1. Look at "Database queries", "Most in one second" and "Slowest read".
2. Choose "A lock".
3. Choose "Give the old value".
4. Choose "Renew it early".

:::reveal What you should see
1. 206 queries for two values. The slowest reader waited for 1.1 seconds.
2. Only 2 queries. But about 200 readers had to wait a bit, up to 150 ms.
3. Also 2 queries, and nobody waited. 210 readers got a value that was a moment too old.
4. About 10 queries, and nearly nobody waited.
:::

## example: The lock

Only the first reader asks the database. The others wait for a moment and look again:

```python
def get_page():
    page = r.get("page:home")
    if page:
        return page
    # Only one gets the lock. It ends by itself after 1 second.
    if r.set("lock:page:home", my_id, nx=True, px=1000):
        page = load_from_database()
        r.set("page:home", page, ex=60)
        return page
    time.sleep(0.05)
    return get_page()          # look again
```

`NX` means: only if the key doesn't exist yet. So exactly one reader gets the [[lock]]. `PX 1000` is important, too. If this reader crashes, the lock disappears after a second, and somebody else can try.

In a real program, also limit how often a reader looks again.

## concept: The old value is often good enough

Must the start page really be new to the second? Mostly not. Then you can avoid all waiting:

1. Save the value together with a time: "good until 14:00:10".
2. Let the key itself live longer in Redis, for example twice as long.
3. After 14:00:10, readers still get the old value. One of them starts a task that fetches the new one.

A bakery does the same. It doesn't wait until the shelf is empty before it bakes new bread.

## application: Which protection?

| Protection | Good for | The price |
|---|---|---|
| A lock | Values that must be new | Some readers wait |
| The old value | Pages, lists, prices that may be a few seconds old | Old answers for a moment |
| Renew early | Very busy keys | A few extra queries |
| Never expire | A few keys that a job renews every minute | The job must not fail |
| Nothing | Keys that are read a few times in a minute | None |

And one rule for all cases: limit how many queries your program sends to the database at the same time. Then a mistake can't take down everything.

:::note trap
Don't make the time of the lock too short. If the query takes 2 seconds and the lock ends after 1, a second reader starts the same query. Choose a time that is clearly longer than your slowest query.
:::

## internals: What Redis sees

This part is for people who like to read code. You don't need it for the questions.

For Redis, an expired key is simply not there. `keyIsExpired()` in `db.c` compares the time, and `GET` answers `(nil)`. Redis can't know that a hundred programs now go to the database.

So the protection has to be in your program. Redis only gives you the tools: `SET` with `NX` and `PX`, and the time to live.

## check: Check yourself

:::quiz
? A key is read 500 times in a second, and the database needs 200 ms. About how many readers ask the database when it expires?
- [ ] 1
- [ ] 10
- [x] 100
> 500 × 0.2 seconds = 100. If they stand in line, it's even more.
? Why does the lock need a time limit?
- [x] If the reader with the lock crashes, somebody else must be able to go on
- [ ] Redis allows only short locks
- [ ] Without it, the value is saved twice
> Without a limit, the lock would stay forever, and nobody would fetch the value again.
? The start page may be 30 seconds old. Which protection avoids all waiting?
- [ ] A lock
- [x] Give the old value and fetch the new one in the background
- [ ] A shorter time to live
> Readers always get an answer at once. With a lock, some of them wait.
:::

## challenge: Count the queries

:::challenge stampede-count

## next: Many keys, or no key at all

Here it was one key. The next lesson shows two more ways to overload a database: all keys expire together, or people ask for things that don't exist.

## refs
- src: db.c keyIsExpired | Is the time over?
- src: t_string.c setGenericCommand | SET with NX and PX
- doc: https://redis.io/docs/latest/commands/set/ | SET, and all its options
- doc: https://redis.io/docs/latest/develop/clients/patterns/distributed-locks/ | Locks with Redis
