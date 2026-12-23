---
title: "From start to stop: the life of a server"
minutes: 13
summary: When Redis starts, it reads its settings, opens its port and loads the saved data into memory. Only then does it answer normally. When you stop it in the right way, it saves the data first. When it is killed, everything since the last save is lost.
versions: The log messages and the ways to stop were tried on a Redis 7.0.15 server, and compared with the source code of 8.12.2. Newer versions show a few more lines in the log.
objectives:
- Say what a server does between the start and "Ready"
- Stop a server without losing data
- Say what is left after each way to stop
concepts:
- Process
- Log
- Snapshot
- SIGTERM
- Main thread
---
## problem: The cart was empty after the restart

A shop keeps its shopping carts in Redis. One evening somebody restarts the computer by holding the power button. After the restart Redis works, but the carts of the last half hour are gone.

On another evening somebody stops Redis with the command `SHUTDOWN` and starts it again. This time everything is still there.

Both times Redis stopped and started. The difference is what it could do before it stopped.

## concept: What happens at the start

`redis-server` is a normal program. When you start it, the operating system makes a [[process]] for it. Then Redis does these things, one after another:

1. **It reads its settings.** First the normal values, then the settings file, then the options from the start line.
2. **It opens its [[port]].** From now on, clients can connect.
3. **It loads the saved data** from the disk into memory. Usually this is the [[snapshot]] in the file `dump.rdb`.
4. **It is ready.** It writes this to its [[log]] and begins to serve clients.

Step 3 can take a while. A small file needs less than a second, but many gigabytes can take minutes. A client can already connect during this time, but most commands get an error that starts with `LOADING`. This even includes `PING`. So `PONG` really means that Redis is ready.

## example: Read the log of a start

These are the most important lines of a real log, without the date and time in front of them:

```text
Redis version=7.0.15, bits=64, commit=00000000, modified=0, pid=678, just started
Configuration loaded
Running mode=standalone, port=7391.
Server initialized
DB loaded from disk: 0.000 seconds
Ready to accept connections
```

- `pid=678` is the number that the operating system gave to this process.
- `mode=standalone` means that this is a single server and not a part of a [[cluster]].
- `DB loaded from disk` shows how long step 3 took. Here the file was very small.
- `Ready to accept connections` is the line to look for. If it is missing, the lines before it usually say why.

Where is the log? With Docker, type `docker logs redis`. If you start `redis-server` yourself in a terminal, the log appears in that window. The setting `logfile` sends it to a file.

## concept: Four ways to stop

| What you do | What Redis does |
|---|---|
| `SHUTDOWN` in `redis-cli` | It saves the data to `dump.rdb` and then ends |
| `docker stop`, `systemctl stop`, or Ctrl and C in its window | The same. The operating system sends the message [[SIGTERM]] (or SIGINT for Ctrl and C), and Redis then shuts down in order |
| `SHUTDOWN NOSAVE` | It ends without saving |
| `kill -9`, a crash, or no power | Nothing. The process is gone at once |

Redis saves at the stop only if it has at least one rule for snapshots. That is the setting `save`, and it has three rules by default. If you turned snapshots off with `save ""`, a normal `SHUTDOWN` doesn't save either.

What if the disk is full and the file can't be written? Then Redis doesn't stop. It writes `Error trying to save the DB, can't exit` to its log and goes on working, so that you don't lose the data.

## experiment: Start, stop and count what is left

In this lab you own a small server that counts visits. Start it, add visits, stop it in different ways and start it again.

:::lab lifecycle

1. Press "Next step of the start" once. Then press "Ask PING". Go on until the server is ready, and ask again.
2. Press "Add a visit (INCR visits)" five times. Then press "SHUTDOWN" and start the server again. How many visits are left?
3. Add three more visits. Press "Cut the power" and start again. How many are left now?
4. Choose "No snapshots" as the setting. Add two visits, press "SHUTDOWN" and start again.

:::reveal What you should see
1. First the client can't connect at all. Once the port is open, it connects, but no answer comes yet. While Redis loads its data, the answer is a `LOADING` error. At the end the answer is `PONG`.
2. All 5. `SHUTDOWN` wrote them to `dump.rdb` before the process ended.
3. Only 5. The three new visits were only in memory.
4. The two new visits are lost, although you used `SHUTDOWN`. Without a rule for snapshots, Redis doesn't save at the stop. The old file with 5 visits is still there, so Redis loads it.
:::

## application: Restart a server without surprises

- **Stop it in order.** Use `SHUTDOWN`, `docker stop` or `systemctl stop`. Use `kill -9` only when nothing else works.
- **Give it time.** Saving a lot of data takes time. Docker waits 10 seconds by default, and then it kills the process. With much data, give it more: `docker stop -t 120 redis`.
- **Wait for "Ready".** Send `PING` until the answer is `PONG`. Only then let your users in again.
- **Check the result.** `DBSIZE` says how many keys there are. `INFO server` shows `uptime_in_seconds`, the time since the start. If this number is small and you didn't restart Redis, something else did.

Even a good stop can't help you when the power goes out. If you must not lose changes, turn on the [[append-only file]]. [A later lesson](/learn/aof-write-path) explains it.

## performance: Two warnings on Linux

When Redis starts, it checks the system. On a Linux server that you use for real work, act on these two warnings in its log:

- **"Memory overcommit must be enabled!"** Without this Linux setting, saving in the background can fail when memory is low. Type `sudo sysctl vm.overcommit_memory=1`. To keep it after a restart of the computer, add the line `vm.overcommit_memory = 1` to `/etc/sysctl.conf`.
- **"You have Transparent Huge Pages (THP) support enabled"** This Linux setting can make Redis slow, and Redis can need more memory while it saves. The warning itself contains the command that turns it off. [The lesson about snapshots](/learn/rdb-snapshots) explains the reason.

On your own computer, while you learn, you can ignore both.

## internals: The same steps in the source code

The start is in the function `main()` in the file `server.c`:

1. `initServerConfig()` and `loadServerConfig()` prepare the settings.
2. `initServer()` prepares the empty database, and `initListeners()` opens the port.
3. `loadDataFromDisk()` loads the [[append-only file]] if that is on, and otherwise the snapshot.
4. `aeMain()` starts the endless loop that serves clients.

The stop is in `prepareForShutdown()` and `finishShutdown()`. When SIGTERM arrives, `sigShutdownHandler()` only sets a mark. The [[main thread]] sees the mark a moment later, when no command is running. So a stop never cuts a command in half.

If the server has [[replicas|Replica]], Redis first gives them time to receive the last changes, at most 10 seconds by default (`shutdown-timeout`). Then it saves the snapshot. The main thread writes this one itself, so nobody gets an answer during that time.

If you press Ctrl and C a second time while Redis is stopping, it ends at once and doesn't save.

## check: Check yourself

:::quiz
? When does Redis load the snapshot dump.rdb?
- [ ] Each time somebody reads a key
- [x] Once, when it starts and before it serves clients normally
- [ ] In the background, after it is ready
> Redis first loads all the data into memory. After that it answers from memory.
? You stop Redis with `docker stop`. The save rules are normal, and saving takes 2 seconds. What happens to the data?
- [x] Redis saves it to dump.rdb before it ends
- [ ] Everything since the last snapshot is lost
- [ ] Docker saves it
> Docker sends SIGTERM and waits, 10 seconds by default. Redis then does the same as for SHUTDOWN.
? You restart Redis and ask PING at once. The answer is an error that starts with LOADING. What do you do?
- [ ] Restart it again
- [ ] Delete dump.rdb
- [x] Wait and ask again
> Redis is still reading the saved data into memory. When it is finished, the answer is PONG.
:::

## challenge: Put the start in order

:::challenge start-in-order

## next: What Redis and its clients really send

You know how a server starts, runs and stops. The next lesson shows the messages that travel between a client and Redis when you type a command.

## refs
- src: server.c main | The start, step by step
- src: server.c loadDataFromDisk | Loads the append-only file or the snapshot
- src: server.c sigShutdownHandler | SIGTERM and Ctrl+C
- src: server.c prepareForShutdown | The first half of the stop
- src: server.c finishShutdown | Saves the data and ends
- src: syscheck.c checkOvercommit | The first warning
- src: syscheck.c checkTHPEnabled | The second warning
- doc: https://redis.io/docs/latest/commands/shutdown/ | SHUTDOWN
- doc: https://redis.io/docs/latest/operate/oss_and_stack/reference/signals/ | SIGTERM and other signals
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/admin/ | Advice for running a server
- doc: https://redis.io/docs/latest/commands/info/ | INFO
