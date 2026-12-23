---
title: The slow log and INFO commandstats
minutes: 12
summary: The slow log keeps the last commands that ran for 10 ms or longer. INFO commandstats counts all commands and their time. Together they show whether one slow command hurts, or thousands of quick ones. Neither of them sees how long a command had to wait.
versions: Since Redis 8.12 the slow log also shows the processor time. Since 8.10 it shows the real number of parts of a command.
objectives:
- Read an entry of the slow log
- Tell a slow command from a busy computer
- Find out which kind of command uses the most time
concepts:
- Slow log
- CPU time
- Main thread
- Latency
- Blocking command
---
## problem: A GET that takes 31 ms?

In the list of slow commands you find `GET user:1`, with 31 ms. But a `GET` normally needs less than a microsecond.

Was the command slow? Or was the computer busy with something else? Redis can tell you.

## concept: A list and a counter

Redis has two tools for this question:

- **The [[slow log]]** is like a visitors' book for slow commands. A command that runs for 10 ms or longer is written down with its time. The book keeps the last 128.
- **`INFO commandstats`** is like the till of a shop. It counts for each kind of command how often it ran and how much time it took in total.

The first finds single slow commands. The second finds quick commands that run so often that they use up the time.

## example: One entry, line by line

`SLOWLOG GET 1` shows the latest entry. Here is one from Redis 8.12:

```text
1) 1) (integer) 14              number of the entry
   2) (integer) 1766383200      when, in seconds since 1970
   3) (integer) 480000          how long it ran, in µs
   4) 1) "KEYS"                 the command
      2) "invoice:*"
   5) "10.0.0.7:51324"          the address of the client
   6) "report"                  the name of the client
   7) (integer) 2               number of parts of the command
   8) (integer) 479200          processor time, in µs
```

480,000 µs are 480 ms. And who sent it? A client with the name `report`. That's why it helps if every program gives its connection a name.

Compare lines 3 and 8. If both are nearly the same, the command really had that much work. If line 8 is much smaller, the processor worked for somebody else in between.

Long commands are cut: the list keeps 32 parts, and 128 characters of each.

## visual: Fill the list

:::lab workload slowlog

1. Press `GET user:1` and then `HGETALL catalog`. Which one does Redis write down?
2. Press `BLPOP jobs 5`. It waited for 5 seconds. Is it in the list?
3. Choose "Other programs take 30 ms away" and press `GET user:1`. Compare the two times.
4. Choose "Works only for Redis" again, and set `slowlog-log-slower-than` to 0. Press `GET user:1` three times.

:::reveal What you should see
1. Only `HGETALL`, with 40,000 µs. The `GET` needed 2 µs.
2. No. Waiting for a job doesn't count, because Redis works for others in the meantime.
3. The `GET` ran for 30,002 µs, but the processor worked on it for only 2. The computer was too busy, not Redis.
4. Now Redis writes down everything. The interesting entries disappear quickly from the list.
:::

## example: Many quick ones

These are real lines from our test server:

```text
cmdstat_get:calls=1000000,usec=59055,usec_per_call=0.06
cmdstat_hgetall:calls=100000,usec=9381967,usec_per_call=93.82
```

- `calls` says how often the command ran.
- `usec` is the time of all calls together, in µs.
- `usec_per_call` is the average for one call.

`HGETALL` ran only a tenth as often as `GET`. But it used 9.4 seconds of the main thread, and `GET` used 0.06. No single `HGETALL` took 10 ms, so the slow log is empty. Only this counter shows the problem.

Start again from zero with `CONFIG RESETSTAT`, wait a few minutes, and look again.

## application: Which tool says what?

| You see | What it means | What to do |
|---|---|---|
| A slow command, processor time about the same | Too much work for one command | [Cut it into steps](/learn/loop-long-jobs) |
| A quick command that was slow, processor time tiny | The computer is too busy | Look for other programs, or limits of your cloud server |
| Empty slow log, high `usec` for one command | Many medium commands | Send fewer, or make the data smaller |
| Empty slow log, everything looks fine, users wait | The time is lost outside of Redis | Look at the network and your program |

**Good settings:** many teams use `slowlog-log-slower-than 1000`, so 1 ms, and `slowlog-max-len 1000`. The normal 10 ms are quite long for Redis. You can change both while Redis runs.

:::note trap
The slow log shows how long a command ran, not how long a client waited. A `GET` that waited 480 ms behind `KEYS` isn't in the list. Only `KEYS` is.
:::

## internals: How Redis measures the processor time

This part is for people who like to read code. You don't need it for the questions.

`call()` in `server.c` measures the time of a command. If it is long enough, `slowlogPushCurrentCommand()` writes it down, and `slowlogCreateEntry()` cuts long commands.

`slowlogMeasureCpu()` is new in 8.12. Redis asks the operating system only once in each turn how much processor time it has used. From this, it estimates the time for the slow command. For commands below 10 ms the field stays 0. You can turn it off with `off-cpu-tracking no`.

## check: Check yourself

:::quiz
? An entry shows 31,000 µs, and a processor time of 1,300 µs. What happened?
- [ ] The key is too big
- [x] The processor worked for something else most of the time
- [ ] The client read the answer slowly
> The command itself needed only 1.3 ms. Look for other programs on this computer.
? A GET had to wait 200 ms behind a slow KEYS. What is in the slow log?
- [ ] Both commands
- [ ] Only the GET
- [x] Only the KEYS
> The GET ran for less than a microsecond. Waiting doesn't count.
? The slow log is empty, but the main thread is at 100%. Where do you look?
- [x] INFO commandstats, for the command with the highest usec
- [ ] MONITOR
- [ ] SLOWLOG RESET
> Many quick commands can fill the main thread, and no single one is slow.
:::

## challenge: Which command costs the most?

:::challenge stats-share

## next: Not every pause is a command

Sometimes Redis stops although no command is slow, for example during a fork. The next lesson shows the tools for that, and one tool that you should use with care.

## refs
- src: slowlog.c slowlogCreateEntry | What Redis keeps of a command
- src: slowlog.c slowlogMeasureCpu | Estimates the processor time
- src: server.c slowlogPushCurrentCommand | Writes the command down
- src: redis.conf slowlog-log-slower-than | From which time on
- src: redis.conf off-cpu-tracking | Measure the processor time or not
- doc: https://redis.io/docs/latest/commands/slowlog-get/ | SLOWLOG GET
- doc: https://redis.io/docs/latest/commands/info/ | INFO commandstats
