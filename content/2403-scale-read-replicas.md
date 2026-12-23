---
title: Read from replicas
minutes: 10
summary: If most of your commands are reads, replicas can take them over. They don't help with changes, because each replica has to make every change, too. They don't give you more memory either. And an answer from a replica may be a moment old, so decide which reads can live with that.
versions: The same in every version.
objectives:
- Calculate how much replicas really help
- Decide which reads may go to a replica
- Plan for the day when one server is missing
concepts:
- Replica
- Primary
- Replication lag
- Main thread
---
## problem: Three replicas that watch

The primary is at its limit. Next to it stand two replicas with all the data, and they are bored.

So let them answer reads! It works. But the first replica helps a lot, the second one less, and the third hardly at all. Why?

## concept: Everybody must learn everything

Imagine a teacher who can't answer all questions any more. So two assistants help. But everything new that the teacher learns, both assistants have to learn as well. If there is something new every second, the assistants only learn and never answer.

A replica makes **every change** of its primary. Only the time that is left can be used for reads.

What you get, and what you don't:

- **More reads:** yes.
- **More changes:** no.
- **More memory:** no. Every replica has the complete data.
- **The newest answer:** not always. [The lag](/learn/replication-lag) is normally less than a millisecond, but it can be seconds.

## example: The third replica

A shop has 180,000 commands in a second, and 90% are reads. So there are 18,000 changes and 162,000 reads. Each server can do 100,000.

| Replicas | Reads for each server | Work for each server |
|---|---|---|
| 0 | 162,000 | 180,000, too much |
| 1 | 81,000 | 18,000 + 81,000 = 99,000 |
| 2 | 54,000 | 18,000 + 54,000 = 72,000 |
| 3 | 40,500 | 18,000 + 40,500 = 58,500 |

The first replica saves 81,000, the second 27,000, and the third 13,500. The 18,000 changes never get less.

## visual: When does it stop helping?

:::lab growth replicas

1. The primary has too much to do. Choose "Replicas, too". Does it fit now?
2. Set the replicas to 2 and then to 3. Watch "The busiest primary runs".
3. Leave 3 replicas and set "How many of them read" to 50%, and then to 0%.
4. Set the reads back to 90%, and "Data" to 40 GB. Do the replicas help?

:::reveal What you should see
1. Yes, but only just: 99%.
2. 72,000 and then 59,000. Each step is smaller than the one before.
3. With 50%, three replicas are no longer enough: 113%. With 0%, they only copy, and the primary has all the work.
4. No. The memory needs 188%, on every server. For this you need more primaries.
:::

## application: Which reads may be old?

| Read | From where? |
|---|---|
| Product texts, lists, other people's comments | A replica |
| The user's own cart or their new comment | The primary |
| A balance, a permission, a lock | The primary, always |

A simple trick is enough for most programs: **after a user has changed something, read from the primary for this user for some seconds.** [This lesson](/learn/replication-lag) explains it.

**How do you turn it on?**

- **With Sentinel:** the library asks for the replicas, for example with `slave_for("shop")` in redis-py.
- **In a cluster:** a replica normally answers `MOVED`, even for reads. After the command `READONLY`, it answers itself. Most cluster clients have a setting for it.

## performance: The hidden costs

- **One is missing.** Say all servers run at 90%, and one breaks. Then the others get its reads, and they are full too. So calculate with one server less.
- **The primary sends every change to each replica.** With big values, this can fill its network. Then a replica can copy from another replica, but it's a bit further behind.
- **Paying twice.** Ten replicas with 40 GB are 400 GB of memory. If most reads go to a few keys, [copies in your program](/learn/net-client-caching) are much cheaper.

:::note trap
If the connection to the primary breaks, a replica goes on answering with old data. That is the normal setting: `replica-serve-stale-data yes`. With `no` it gives an error. So watch the lag, and send no reads to a replica that is far behind.
:::

## internals: Keys that have expired

This part is for people who like to read code. You don't need it for the questions.

A replica doesn't delete expired keys by itself. It waits for the command from the primary. But `expireIfNeeded()` looks at the clock, and says "this key doesn't exist". So you never read an expired key.

You can still notice it: `DBSIZE` counts these keys, although `GET` no longer finds them.

## check: Check yourself

:::quiz
? 80% of your commands are changes, and the primary is full. You add two replicas for reads. What happens?
- [ ] Everything is three times as fast
- [x] It helps little, because only 20% can go to them
- [ ] The changes are shared between three servers
> Every change still runs on the primary, and also on each replica.
? A user changes their name, and the next page shows the old one. What is a good solution?
- [ ] More replicas
- [ ] A shorter TTL
- [x] Read from the primary for this user for a few seconds
> The page came from a replica that didn't have the change yet.
? You have 60 GB of data and servers with 32 GB. Do replicas help?
- [x] No, every replica needs all the data
- [ ] Yes, each one takes a part
- [ ] Yes, but only two of them
> To share the data, you need several primaries.
:::

## challenge: The work of each server

:::challenge replica-load

## next: Several primaries, but no cluster

There is an older and simpler way to share keys between servers: your program does it alone. The next lesson shows how, and where it hurts.

## refs
- src: replication.c replicationFeedSlaves | Every change goes to every replica
- src: db.c expireIfNeeded | Hides expired keys on a replica
- src: redis.conf replica-serve-stale-data | Go on answering with old data?
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/replication/ | Replication
- doc: https://redis.io/docs/latest/commands/readonly/ | READONLY
