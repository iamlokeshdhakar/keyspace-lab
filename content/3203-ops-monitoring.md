---
title: Monitoring and alerts
minutes: 12
summary: Redis gives you hundreds of numbers. Only a few of them should wake somebody at night. You learn which ones, how to choose a good limit, and how a waiting time stops false alarms.
versions: All fields in this lesson exist in Redis 7.0 and later.
objectives:
- Choose the few numbers that show if Redis is well
- Set a limit and a waiting time for an alarm
- Decide what wakes somebody and what can wait
concepts:
- Percentile
- used_memory
- Eviction
- Replication lag
- Hit rate
---
## problem: Forty alarms, and one is real

A team has forty alarms. Every night, one says "memory over 80%", because of a normal job. Another one calls whenever a replica restarts. After some weeks, everybody deletes the messages without reading them.

On Tuesday one message is real. Somebody deletes it, too.

## concept: The smoke alarm in the kitchen

If the smoke alarm goes off whenever you make toast, you take out the battery. Then it can't help you on the day of the fire. A good alarm is silent almost always.

So ask two questions about each number:

1. **Must somebody do something now?** If not, show it on a page, but wake nobody.
2. **How much time is left?** An alarm one minute before the end helps nobody.

## example: The few numbers that matter

| Question | Where to look | Wake somebody when |
|---|---|---|
| Does it live? | `PING`, from another computer | There is no answer for one minute |
| Is there room? | `used_memory` and `maxmemory` | It will be full before the morning |
| Can clients get in? | `rejected_connections` | The number grows |
| Is the data safe? | `rdb_last_bgsave_status`, `aof_last_write_status` | One of them is not `ok` |
| Do the replicas follow? | `master_link_status` and the offsets | A replica is behind for some minutes |
| Is it quick? | The waiting time, measured in your application | It is much slower than usual, for some minutes |

**Many numbers only count up.** `evicted_keys:184201` tells you nothing. Is it from today or from last year? Read it twice, and take the difference. "3,000 more in one minute" is something that you can use.

**A full cache is not a problem.** With `allkeys-lru`, 100% memory is normal. Look at the [[hit rate]] instead. The alarm about memory is for servers with `noeviction`.

## visual: One day, three numbers

:::lab operations alerts

1. The memory: there is an alarm at 2:00. Is it a real problem?
2. Move "Alarm from" up, until there are no false alarms. How much time is left before users notice?
3. Choose "Replica lag". Now leave "Alarm from" at 2 s, and move "For at least" to 10 min. What happens to the false alarms?
4. Choose "Slow answers (p99)". Find a limit and a waiting time that give no false alarm.

:::reveal What you should see
1. No. It is the normal job of every night.
2. From about 87% on, the night is quiet. The alarm for the real problem still comes more than an hour before the memory is full.
3. They disappear. The network was slow only for some minutes each time. The real problem lasts, so its alarm still comes in time.
4. For example, 10 ms for at least 5 min. One single high value is not a problem, but ten minutes are.
:::

## application: Choose a limit

Begin with these, and change them when you know your server better:

- **Memory:** 85% of `maxmemory`, if the policy is `noeviction`.
- **A replica:** more than 10 seconds behind, for 5 minutes.
- **Waiting time:** the [[p99|Percentile]] is twice as high as usual, for 5 minutes.
- **These should never grow:** `rejected_connections`, `sync_full` and `aof_delayed_fsync`.

These are our suggestions, not rules from Redis.

After every alarm, ask: did somebody do something? If the answer is "no" two times, change the alarm or delete it.

**Watch from outside.** A dead server sends no numbers. So "I heard nothing for 3 minutes" must be an alarm, too.

**Give the monitoring program its own user**, with few rights: `+info +ping +slowlog|get`. Don't let it call `MONITOR` or `KEYS`. They make the server slow, and then you see a problem that you made yourself.

## performance: Numbers that people read wrongly

- **`mem_fragmentation_ratio`** looks terrible on a small, almost empty server. This means nothing. A value below 1 on a big server is serious. Then a part of the memory is probably on the disk.
- **`lag`** in the list of replicas is not how far a replica is behind. It is the number of seconds since its last message. Compare the offsets instead.
- **`instantaneous_ops_per_sec`** is an average of the last 1.6 seconds. If you look once a minute, you miss most of what happens. Use the difference of `total_commands_processed`.
- **`keyspace_misses`** counts the misses of all programs together. One program that asks for keys that don't exist can make the hit rate look bad.

Reading `INFO` every 10 seconds costs almost nothing.

## internals: Where this is in the source code

This part is for people who like to read code. You don't need it for the questions.

- `genRedisInfoString()` in `server.c` writes the answer of `INFO`. Most numbers are already there, so it is quick.
- `trackInstantaneousMetric()` keeps 16 values, one from every 100 ms. The average of them is `instantaneous_ops_per_sec`.
- `writeCommandsDeniedByDiskError()` refuses writes after a failed save. This is why `rdb_last_bgsave_status` is so important.

## check: Check yourself

:::quiz
? A cache shows evicted_keys:2400000. What do you do?
- [ ] Wake somebody, because data is lost
- [x] Read it again later, take the difference, and look at the hit rate
- [ ] Turn eviction off
> The number counts since the start of the server. A full cache deletes old keys all the time. That is its job.
? Once a week a replica restarts and is 40 seconds behind for two minutes. What is the best alarm?
- [ ] Alarm from 60 seconds
- [x] Alarm from 10 seconds, if it lasts for 5 minutes
- [ ] No alarm for replicas
> A higher limit hides real problems, too. A waiting time hides only the short ones.
? rdb_last_bgsave_status is err. What happens next, with the default settings?
- [x] Redis refuses writes with MISCONF
- [ ] Redis stops
- [ ] Nothing, until the next restart
> The setting stop-writes-on-bgsave-error is on by default. So a full disk quickly becomes a problem for your users.
:::

## challenge: At three in the morning

:::challenge wake-or-look

## next: A new version

An alarm tells you that something is wrong. The next lesson is about a day on which you change something yourself: the version of Redis.

## refs
- src: server.c genRedisInfoString | Every field of INFO
- src: server.c trackInstantaneousMetric | 16 values and an average
- src: server.c writeCommandsDeniedByDiskError | Why a failed save stops writes
- doc: https://redis.io/docs/latest/commands/info/ | All fields of INFO
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/optimization/latency-monitor/ | Watching the waiting time
