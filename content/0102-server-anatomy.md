---
title: What is inside a running Redis server
minutes: 11
summary: One worker, the main thread, runs all commands, one after another. Slow jobs such as saving to disk are given to helpers, so that the main thread stays free. If you know who does what, you know what can slow Redis down.
objectives:
- Name the parts of a running Redis server and say what each one does
- Say which kind of work makes other clients wait
- Follow a read, a write and a save from start to finish
concepts:
- Process
- Thread
- Main thread
- Background thread
- Child process
- Snapshot
---
## problem: "Redis does only one thing at a time"

You often hear this sentence. But if you look at a running Redis on your computer, you may see several [[threads|thread]] and sometimes even two [[processes|process]]. The sentence is still true, because only one of them runs the commands.

It matters which part does which job. If you don't know that, you can't say why Redis was slow, or whether a bigger computer would help.

## concept: One main worker and some helpers

Think of a small shop with one person at the counter. Customers are served one after another. In the back room, other people do slow jobs, such as sorting the storage. The person at the counter is the **main thread**.

**The main thread runs every command.** Everything else is there to keep slow work away from it.

- **Clients** are the programs that send commands.
- **The main thread** takes the commands and runs them, one after another.
- **The keyspace** is the data: all keys and their values, in memory.
- **Background threads** do slow jobs beside the main thread, for example freeing the memory of a very big value.
- **A child process** is a copy of Redis that lives only for a short time. It saves all the data to a file while the main thread goes on. That file is called a [[snapshot]].
- **Files** on the disk are there for the next start.
- **Replicas** are other Redis servers that keep a copy of the data. Redis sends them every change, but it doesn't wait until they have it.
- **I/O threads** can help to read from and write to the network ("I/O" means input and output). They are off unless you turn them on, and they never run commands.

## visual: Follow the work

:::lab anatomy

Choose an event at the top, then press "Next step" until the end.

1. Choose "A client reads". Which parts are used?
2. Choose "A client writes". At which step does the client get its answer? What happens only after that?
3. Compare "A snapshot is saved" with "A very big key is deleted". Who does the slow part?
4. Choose "The time of a key is over". Did a client ask for this?

:::reveal What you should see
1. Only the clients, the main thread and the keyspace. No disk is needed.
2. At step 5. If Redis also keeps a file with every change, that file is really put on the disk only after that (step 6). In between, a power cut could still lose the change.
3. For the snapshot it is the child process. For the big key it is a background thread, because the client used the command `UNLINK`. In both cases the main thread can go on.
4. No. Redis looks for such keys by itself, a few at a time.
:::

## example: A quick command that has to wait

Two clients send a command to the same server:

| Time | Client A | Client B |
|---|---|---|
| 0.0 seconds | Sends `KEYS *`, which lists millions of keys | |
| 0.5 seconds | Is still waiting | Sends `GET name` |
| 2.0 seconds | Gets its list | |
| Right after that | | Gets its answer |

The `GET` itself needs only a tiny moment. But client B waited 1.5 seconds, because the main thread was still busy with the command of client A.

## performance: What makes others wait

While the main thread runs one command, all other clients wait. Most commands are so quick that nobody notices. Some are not:

| Work | What it does | Who waits |
|---|---|---|
| `GET name` | Reads one value | Nobody notices |
| `KEYS *` with ten million keys | Lists all keys | Everybody, until it is finished |
| `DEL` on a set with a million members | Deletes it and frees the memory | Everybody |
| `UNLINK` on the same set | Deletes it too, but a background thread frees the memory | Nobody |
| Starting a child process when there is a lot of data | The operating system prepares the copy | Everybody, for a short moment |
| Saving the snapshot in the child process | Writes the file | Nobody. But it needs extra memory and disk time |

So a computer with a faster processor core helps Redis. A computer with many slow cores doesn't help much, because the commands can only use one of them. If one core is not enough, you start more Redis servers and share the keys between them.

## internals: The same parts in the source code

This part is for people who like to read code.

- `main()` starts the server. It reads the settings, prepares the empty databases, opens the network port and loads the saved data from disk.
- Then `aeMain()` starts a loop that runs until the server stops. This is the [[event loop]].
- `beforeSleep()` runs once in each turn of the loop. It writes new changes to the [[append-only file]] (if you use one) and then sends the answers.
- `serverCron()` runs about 10 times a second and does small jobs, such as checking whether it is time to save.
- The three background threads are started in the file `bio.c`. One closes files, one puts the append-only file on the disk, and one frees memory.

:::note source
How can a child process save the data while the data keeps changing? On Linux, the copy made by `fork()` sees the memory exactly as it was at the moment of copying. Changes that come later are not visible to it. A [later lesson](/learn/rdb-snapshots) shows this in detail.
:::

## application: Use the map when Redis is slow

Ask which part is busy. A program such as `top` on Linux and macOS, or the Task Manager on Windows, shows how busy the computer is.

- **One processor core is at 100%:** the main thread has too much to do. Look for slow commands.
- **The disk is busy:** look at how often Redis saves its data.
- **Everything stops for a moment, again and again at the same interval:** Redis may be starting a child process to save.

## check: Check yourself

:::quiz
? People say that Redis is "single-threaded". What do they mean?
- [ ] Redis has exactly one thread
- [x] One thread runs all commands
- [ ] Only one client can connect at a time
> Thousands of clients can be connected, and helpers do other jobs. But the commands are run one after another.
? Redis saves a snapshot. Who writes the file?
- [ ] The main thread, between commands
- [ ] A client
- [x] A child process, a copy of Redis made for this job
> That way the main thread can go on answering clients.
? Redis uses 100% of one processor core. What helps?
- [ ] A computer with twice as many cores of the same speed, with the normal settings
- [x] A computer with faster cores, or a second Redis server for some of the keys
- [ ] A bigger disk
> All commands run on one core. With the normal settings, more cores have almost nothing to do.
:::

## challenge: Who has to wait?

:::challenge who-waits

## next: How is this different from other databases?

PostgreSQL and Memcached are servers too, and they also store data. The next lesson compares the three and shows what each one is good at.

## refs
- src: server.h redisServer | The global server state
- src: server.h redisDb | One logical database
- src: server.c main | Entry point
- src: server.c beforeSleep | Runs before each wait: files first, then replies
- src: server.c serverCron | The timer
- src: bio.c bioCreateLazyFreeJob | Work handed to a background thread
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/optimization/latency/ | What makes Redis slow, by cause
- doc: https://redis.io/docs/latest/operate/oss_and_stack/reference/internals/ | Internals
