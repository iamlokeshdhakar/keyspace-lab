---
title: "Find the cause: a call at night"
minutes: 13
summary: When something is wrong, don't guess. Find out who is affected and when it began, ask the server four short questions, and test one idea at a time. Stop the damage first, then repair the cause, and check with the same number that raised the alarm.
versions: The processor time in the slow log came with Redis 8.12. Everything else works in older versions too.
objectives:
- Work through a problem in a fixed order
- Tell a quick help from a real repair
- Prove that the repair worked
concepts:
- Slow log
- Percentile
- Latency
- Big key
- Hot key
---
## problem: 03:12

Your phone rings. "The shop has errors, but only now and then. About every 30 seconds." The average time looks normal, 0.3 ms. Nobody has changed anything since yesterday.

You have a terminal and are only half awake. Where do you begin?

## concept: Seven steps

A doctor doesn't begin with an operation. First come a few questions, then a test, and only then the treatment.

1. **Who, what, when?** All programs or one? All the time or again and again? "Every 30 seconds" sounds like a job that runs every 30 seconds.
2. **What changed?** A new version, more visitors, more data, a new job? "Nothing" often means: nothing that anybody connected with Redis.
3. **Ask the server.** Four commands, always the same ones. They come next.
4. **One idea at a time.** Ask yourself: "If I'm right, what must I see?" Then look.
5. **Stop the damage.** A quick setting that helps now.
6. **Repair the cause.** Otherwise it comes back.
7. **Check with the same number.** If p99.9 raised the alarm, look at p99.9 again.

## example: Four questions to the server

| Command | What it tells you |
|---|---|
| `INFO stats` | How many commands? Were clients refused? How much goes over the network? |
| `INFO clients` | How many connections? |
| `SLOWLOG GET 10` | Which commands were slow, and who sent them? |
| `INFO commandstats` | Which kind of command uses the most time? |

All four are quick. They don't disturb a server that is already in trouble. Now the answers from 03:12:

- **`INFO stats`:** the usual number of commands. No refused clients. So it's not the connections, and not too many visitors.
- **`SLOWLOG GET 10`:** every 30 seconds the same entry:

```text
DEL tmp:import:batch7      180000 µs      client: worker
```

There it is. A job deletes a key every 30 seconds, and this takes 180 ms.

The test of the idea: "If I'm right, this key is very big." `redis-cli --bigkeys`, on a replica, says: a set with 1.8 million members.

**Stop the damage:** `CONFIG SET lazyfree-lazy-user-del yes`. Now `DEL` works like `UNLINK`. The errors end at once.

**Repair the cause:** the job uses `UNLINK` and works in smaller parts. The setting goes into `redis.conf`, too.

**Check:** p99.9 is below 1 ms again, and no new entries appear in the slow log.

## visual: Now you

:::lab incident mixed

Each time, a random problem waits for you.

1. Read what people notice. Before you press anything, say aloud what you think it is.
2. Find the cause with three commands or fewer.
3. Do at least five incidents with "Next incident". Which command helps most often as the first one?

:::reveal What you should see
1. Errors with "max number of clients" are connections. Short failures at regular times are a single long command. Constant trouble is a hot key, a full line or a big answer that is read again and again.
2. `SLOWLOG GET 3` finds long commands. If it is empty, `HOTKEYS` and `INFO stats` help.
3. For most people it is `SLOWLOG GET 3`, because even an empty list tells you a lot.
:::

## application: Which trace leads where?

| What you see | Look at | Lesson |
|---|---|---|
| Short failures at regular times | Slow log, `LATENCY DOCTOR` | [Big keys](/learn/problem-big-keys), [long scripts](/learn/problem-overload) |
| Everything slow, slow log empty | `HOTKEYS`, `INFO commandstats` | [Hot keys](/learn/problem-hot-keys) |
| "max number of clients reached" | `CLIENT LIST` | [Connections](/learn/problem-connections) |
| Processor free, network full | `INFO stats`, `--bigkeys` | [Big answers](/learn/net-large-replies) |
| Redis is fine, the database is not | `expired_keys`, hit rate | [Stampede](/learn/problem-stampede), [avalanche](/learn/problem-avalanche) |
| Quick commands in the slow log | Processor time, other programs | [Slow log](/learn/perf-slowlog) |

## performance: Don't make it worse

You use the same main thread that is in trouble. So be careful at night:

- **Not `KEYS`.** It would be the next slow command.
- **Not `MONITOR`** on a busy server. It can cost most of the speed.
- **`--bigkeys` only on a replica,** or with `-i 0.1`.
- **No restart as the first step.** It often doesn't help, and it deletes the traces: the slow log and all counters are gone. If nothing is saved, the data is gone too.

:::note trap
Save the traces before you change anything. `redis-cli INFO everything > before.txt` and `redis-cli SLOWLOG GET 128 > slow.txt` take two seconds. In the morning you'll be glad.
:::

## concept: The morning after

The incident isn't over when the errors stop. Write down in ten lines:

- When did it begin, and who noticed it?
- What did you see, and which ideas were wrong?
- What helped at once, and what is the real repair?
- Which alarm would have told you earlier?

Write what happened, not whose fault it was. Otherwise nobody will tell you the truth next time.

## check: Check yourself

:::quiz
? Errors come every 30 seconds, for a moment. What do you think of first?
- [ ] Too many visitors
- [x] A job that runs every 30 seconds
- [ ] A network that is too slow
> Visitors don't come every 30 seconds sharp. Jobs do.
? Why is a restart a bad first step?
- [x] It deletes the traces and mostly leaves the cause
- [ ] Redis can't be restarted at night
- [ ] It makes the keys bigger
> The slow log and the counters start again from zero. The job comes back after 30 seconds.
? The alarm was about p99.9. After the repair, the average is lower. Is it solved?
- [ ] Yes, the average shows everything
- [ ] Yes, if nobody calls again
- [x] You can't tell yet, look at p99.9
> The average looked fine during the problem, too. Check with the number that raised the alarm.
:::

## challenge: Put the night in order

:::challenge incident-order

## next: If one server is not enough

You can now find and repair most problems of a single server. But what if this server fails completely? Module 20 gives it a copy.

## refs
- src: slowlog.c slowlogCreateEntry | What the slow log keeps
- src: redis.conf lazyfree-lazy-user-del | DEL that works like UNLINK
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/optimization/latency/ | Finding out why Redis is slow
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/troubleshooting/ | Help with problems
- doc: https://redis.io/docs/latest/commands/info/ | INFO
