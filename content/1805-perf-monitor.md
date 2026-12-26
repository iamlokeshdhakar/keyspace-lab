---
title: LATENCY DOCTOR, MONITOR and watching a server
minutes: 12
summary: The latency monitor notes every pause of Redis, also those that no command caused, and LATENCY DOCTOR explains them in plain words. MONITOR shows every single command, but it can cost most of your speed. For every day, a few numbers from INFO are enough.
versions: The latency monitor came with Redis 2.8.13. The names of a few events are newer.
objectives:
- Turn on the latency monitor and read its report
- Say why MONITOR is dangerous on a busy server
- Choose the numbers that you watch every day
concepts:
- Latency
- Fork
- fsync
- Slow log
---
## problem: Slow, but no command is to blame

Every hour, Redis stops for a fifth of a second. The slow log is empty. No command took that long.

Other things can stop the main thread too: a [[fork]] for a snapshot, a slow disk, or the deleting of many expired keys. The slow log doesn't know them.

## concept: The latency monitor

The latency monitor notes every pause, together with its reason. It works like the black box of an airplane: it records quietly, and you read it after something has happened.

It is off at first. Tell it from how many milliseconds on it should take notes:

```redis
CONFIG SET latency-monitor-threshold 100
```

| Name of the event | What stopped Redis |
|---|---|
| `command`, `fast-command` | A command |
| `fork` | Making a copy for a snapshot or a new log |
| `aof-write`, `aof-fsync-always` | Writing the append-only file |
| `expire-cycle` | Deleting expired keys |
| `eviction-cycle` | Deleting keys because the memory is full |

`LATENCY LATEST` shows the last and the worst pause of each event. `LATENCY HISTORY fork` shows the last 160 pauses for one event.

## example: Ask the doctor

`LATENCY DOCTOR` reads these notes and gives advice. We ran three slow scripts on a test server, with the threshold at 20 ms. This is a part of the real answer:

```text
> LATENCY DOCTOR
1. command: 3 latency spikes (average 31ms, mean deviation 9ms,
   period 1.00 sec). Worst all time event 46ms.

I have a few advices for you:
- Check your Slow Log to understand what are the commands you are
  running which are too slow to execute. ...
```

- **3 latency spikes:** there were three pauses.
- **average 31ms:** they took 31 ms on average, and the worst took 46.
- **period 1.00 sec:** they came once in a second.

The last number helps most. A pause every 60 minutes? Think of what runs every 60 minutes, for example a snapshot.

## concept: MONITOR shows everything

`MONITOR` sends you a copy of every command that Redis runs, live:

```text
1797954198.214466 [0 10.0.0.7:51324] "GET" "user:1"
1797954198.214502 [0 10.0.0.9:40112] "INCR" "hits"
```

That is great for learning, and for a small test server. You see at once what a program really sends.

But Redis has to write each command a second time, for you. We measured it with 16 commands in one trip and 50 connections:

| | Commands in a second |
|---|---|
| Without `MONITOR` | 1,764,000 |
| One client with `MONITOR` | 476,000 |

Three quarters of the speed are gone. In a test without a pipeline we saw no loss, because there our test program was the slowest part. The Redis documentation shows its own test: there, one `MONITOR` cost about half of the speed.

:::note trap
`MONITOR` also shows the data: names, addresses, everything that is in the commands. It hides only passwords in commands such as `AUTH`. Never leave it running on a real server, and don't put its output into a log.
:::

## application: What to watch every day

You don't need a hundred diagrams. Ask `INFO` once in a minute and keep these numbers:

| Number | Why |
|---|---|
| `used_memory`, `maxmemory` | Is there room left? |
| `instantaneous_ops_per_sec` | How much is going on? |
| `connected_clients`, `rejected_connections` | Are there too many connections? |
| `keyspace_hits`, `keyspace_misses` | Does the cache find what it needs? |
| `evicted_keys` | Does Redis have to delete keys? |
| `latest_fork_usec` | How long did the last fork stop Redis? |
| `rdb_last_bgsave_status`, `aof_last_write_status` | Is saving fine? |
| `master_link_status` on a replica | Is the copy connected? |

`rejected_connections`, `keyspace_hits`, `keyspace_misses` and `evicted_keys` only count up. For these four, look at how much they grow in a minute, not at the number itself.

And measure p99 in your own program. No number inside Redis can replace it.

## performance: What does the watching cost?

- **The latency monitor and the slow log** cost almost nothing. You can leave them on.
- **`INFO`** is quick, but don't send it a thousand times in a second.
- **`redis-cli --latency`** sends one `PING` after another. One client is fine.
- **`redis-cli --bigkeys`** goes through all keys with `SCAN`. On a busy server, add `-i 0.1`. Then it takes short breaks.
- **`MONITOR`** can cost most of your speed, as you saw.

Is it Redis at all? `redis-cli --intrinsic-latency 60` runs on the server and doesn't ask Redis anything. It measures how long the computer itself makes a program wait. On our test computer the worst pause was 2.1 ms. Redis can't be better than that.

## internals: Where this is in the source code

This part is for people who like to read code. You don't need it for the questions.

- `latencyAddSample()` in `latency.c` notes a pause. For each event there are 160 places, and the oldest note is overwritten.
- `createLatencyReport()` writes the text of the doctor.
- `replicationFeedMonitors()` in `replication.c` writes every command for the `MONITOR` clients. Redis treats them a bit like replicas: it sends them everything.

## check: Check yourself

:::quiz
? Redis stops for 200 ms every hour, and the slow log is empty. What do you use?
- [x] The latency monitor
- [ ] MONITOR
- [ ] INFO commandstats
> It also notes pauses that no command caused, for example a fork.
? Why does MONITOR make a busy server slower?
- [ ] It locks all keys
- [x] Redis has to write every command once more, for the watching client
- [ ] It turns off pipelining
> The main thread does this extra work for each command.
? expired_keys shows 5,000,000. Is that bad?
- [ ] Yes, it's too many
- [ ] Yes, keys were lost
- [x] You can't tell from this number alone
> It counts since the start. Look at how much it grows in a minute.
:::

## challenge: Which tool?

:::challenge pick-tool

## next: Which key is it?

You can now find slow commands and pauses. The last lesson of this module finds the keys that cost the most.

## refs
- src: latency.c latencyAddSample | Notes one pause
- src: latency.c createLatencyReport | The words of the doctor
- src: replication.c replicationFeedMonitors | Copies every command for MONITOR
- src: redis.conf latency-monitor-threshold | From how many milliseconds on
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/optimization/latency-monitor/ | The latency monitor
- doc: https://redis.io/docs/latest/commands/latency-doctor/ | LATENCY DOCTOR
- doc: https://redis.io/docs/latest/commands/monitor/ | MONITOR, and what it costs
