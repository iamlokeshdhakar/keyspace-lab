---
title: "What is a snapshot?"
minutes: 11
summary: Redis keeps its data in memory, and memory is empty after a restart. A snapshot is one file with all the data as it was at one moment, like a photo. Redis can make one by itself every few minutes. It is simple, small and quick to load. But changes that come after the photo are not on it.
versions: The three default rules are those of Redis 7 and 8. Much older versions used other numbers.
objectives:
- Say what a snapshot is and what is not in it
- Start a save by hand, and read the rules for automatic saves
- Name the good and the bad sides of snapshots
concepts:
- Snapshot
- Save rule
- Child process
- Backup
- Cache
---
## problem: The power goes out

A shop keeps its carts in Redis. On Friday evening the power goes out for a minute. The computer starts again, and Redis starts too. But all carts are empty.

Redis keeps its data in memory, and memory forgets everything without power. So the data must also be on a disk, which doesn't forget.

## concept: A photo of all data

A [[snapshot]] is one file with all keys and values, as they were at one moment. The format is called **RDB**, which is short for "Redis database". The file usually has the name `dump.rdb`.

Think of a photo of a chessboard. If somebody knocks over the board, you can put every piece back. But the photo shows only one moment. All moves after the photo are lost.

When Redis starts, it looks for this file and loads it. So after a restart, the data is there again, in the state of the last photo.

## concept: How a save starts

**You start it.** There are two commands:

- `BGSAVE` is short for "background save". A second process writes the file, and Redis goes on answering its clients.
- `SAVE` writes the file itself. All clients have to wait until it is finished. Use it only on a server that nobody is using.

**Redis starts it.** With the default settings, Redis has three [[save rules|save rule]]:

| Rule in the settings | Redis saves when |
|---|---|
| `save 3600 1` | 3,600 seconds (an hour) are over, and there was at least 1 change |
| `save 300 100` | 300 seconds are over, and there were at least 100 changes |
| `save 60 10000` | 60 seconds are over, and there were at least 10,000 changes |

One rule is enough. The time is counted from the end of the last good save. The changes are counted from the moment when that save began. In the settings file, all three rules can be on one line: `save 3600 1 300 100 60 10000`.

## visual: Save, change, crash

:::lab rdb

1. Press "Crash the server", and then "Start the server again". What was in the file?
2. Press "Reset". Press "Save a snapshot (BGSAVE)" and then "Finish the save". Crash the server and start it again.
3. Press "Make 10 changes", crash the server and start it again. What is missing?

:::reveal What you should see
1. There was no file yet, so all 16 keys are lost.
2. All 16 keys are back.
3. The keys are there, but ten of them have their old value again. The snapshot doesn't know about changes that came after it.
:::

## example: Look at the last save

`INFO persistence` shows how things stand. These are the most useful lines:

```text
rdb_changes_since_last_save:1250
rdb_last_save_time:1766400000
rdb_last_bgsave_status:ok
rdb_last_bgsave_time_sec:4
```

- 1,250 changes would be lost if the server crashed now.
- The last good save ended at the moment 1766400000. (That is a [[timestamp]].)
- It worked, and it took 4 seconds.

If the status is `err`, a save has failed, often because the disk is full. Redis then refuses new data with an error that begins with `MISCONF`. This is on purpose: you notice the problem now, and not after a crash. The setting is `stop-writes-on-bgsave-error`.

## application: When are snapshots enough?

| Good | Bad |
|---|---|
| One small file, easy to copy to another computer | A crash loses everything since the last save, often some minutes |
| Redis loads it quickly | Each save writes all data, also what didn't change |
| Between two saves it costs nothing | A save needs extra memory, and the start of it stops Redis for a moment |

So snapshots alone are enough:

- For a [[cache]]. After a restart the cache already has its data and doesn't start empty.
- For data where you may lose the last few minutes.
- For [[backups|backup]].

If you may lose only a second, you need [the append-only file](/learn/aof-write-path) too. A later module compares the two.

:::note
You can also turn snapshots off, with `CONFIG SET save ""`. This makes sense for a cache that may start empty.
:::

## internals: Where this is in the source code

This part is for people who like to read code. You don't need it for the questions.

- `serverCron()` in `server.c` runs ten times a second and checks the save rules.
- `rdbSaveBackground()` in `rdb.c` is behind `BGSAVE`, and `rdbSave()` behind `SAVE`.
- `server.dirty` counts the changes since the last save. After a save, Redis takes away only the changes that were there when the save began.
- After a failed save, Redis waits 5 seconds before it tries again.

## check: Check yourself

:::quiz
? What is in the file `dump.rdb`?
- [ ] All commands that clients have sent
- [x] All keys and values, as they were at one moment
- [ ] Only the keys that changed since the last save
> It is a photo of all data. A list of all changes is the job of the append-only file.
? What is the difference between SAVE and BGSAVE?
- [x] With SAVE all clients wait. With BGSAVE Redis goes on answering
- [ ] SAVE writes to the disk, and BGSAVE writes to memory
- [ ] BGSAVE saves only a part of the data
> Both write the same file. BGSAVE does it in a second process.
? A server gets one change per minute. It uses the default save rules. How old can its last snapshot be?
- [ ] 60 seconds
- [ ] 5 minutes
- [x] About an hour
> In five minutes there are only 5 changes, and the rule needs 100. So only the rule "3,600 seconds and 1 change" is ever ready.
:::

## challenge: Is a snapshot enough?

:::challenge rdb-enough

## next: Saving while the data changes

`BGSAVE` writes a file for seconds or minutes, and clients go on changing the data all the time. How can the file still show one single moment? The next lesson explains the trick.

## refs
- src: server.c serverCron | Checks the save rules
- src: rdb.c rdbSaveBackground | The function behind BGSAVE
- src: rdb.c rdbSave | Writes the file
- src: rdb.c backgroundSaveDoneHandler | What happens after a save, good or bad
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/ | Persistence, with the good and bad sides of RDB
- doc: https://redis.io/docs/latest/commands/bgsave/ | The command BGSAVE
- doc: https://redis.io/docs/latest/commands/save/ | The command SAVE
