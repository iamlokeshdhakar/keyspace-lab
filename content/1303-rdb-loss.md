---
title: How much can a crash lose?
minutes: 11
summary: After a crash, Redis loads the last finished snapshot. Everything that changed since this save began is lost. With the default rules this can be a minute, five minutes or an hour. It depends on how many changes your server gets.
versions: The rules and the way Redis counts are the same in Redis 7 and 8.
objectives:
- Work out when the next save starts
- Calculate the worst loss after a crash
- Choose save rules that fit your data
concepts:
- Snapshot
- Save rule
- Child process
---
## problem: "We save every minute"

A team looks into the settings and finds the line `save 60 10000`. "Good," they say, "Redis saves every 60 seconds. So a crash can lose one minute."

Then the server crashes, and an hour of data is gone. They read only one half of the rule.

## concept: Both parts of a rule must be true

A [[save rule]] has two numbers: seconds and changes. `save 60 10000` means: 60 seconds are over, **and** there were at least 10,000 changes. A server with only 50 changes a minute never gets there.

It is like a bus that leaves when an hour is over and at least 10 people are on board. With 3 people it waits.

There are three rules by default, and one of them is enough:

- `save 3600 1`
- `save 300 100`
- `save 60 10000`

For each rule, find the later of two moments: when the seconds are over, and when there are enough changes. The rule that is ready first starts the save.

## example: 20 changes in a second

| Rule | The seconds are over after | Enough changes after | Ready after |
|---|---|---|---|
| 60 s and 10,000 changes | 60 s | 10,000 / 20 = 500 s | 500 s |
| 300 s and 100 changes | 300 s | 100 / 20 = 5 s | **300 s** |
| 3,600 s and 1 change | 3,600 s | less than 1 s | 3,600 s |

The rule with 300 seconds is ready first, so this server saves about every five minutes. With 100 changes a second, the rule with 60 seconds would be ready after 100 seconds, because then there are 10,000 changes. A server with almost no changes saves only once an hour.

## visual: What is lost in a crash?

The save only goes on when you press a button. In this lab you can make changes before, during and after a save.

:::lab rdb gap

1. Press "Save a snapshot (BGSAVE)" and then "Finish the save". Press "Make 10 changes". Look at "Changes since the last save". Press "Crash the server" and "Start the server again". How many keys are missing or old?
2. Press "Reset". Now press "Save a snapshot (BGSAVE)", then "Make 10 changes", and only then "Finish the save". The save is complete. Would a crash lose anything now? Try it.

:::reveal What you should see
1. Ten keys are back to their old value.
2. Ten keys again. The changes were made while the save was running. But the file shows the moment when the save **began**. That is why "Changes since the last save" is 10 and not 0 after the save.
:::

## concept: The worst moment

A save counts only when it is finished. The child writes to a temporary file, and this file gets the name `dump.rdb` at the very end. So there is always one complete file, and never a half one.

The seconds are counted from the end of the last save. Say each save takes 5 seconds:

```text
12:00:00   save 1 begins. Its file shows this moment.
12:00:05   save 1 is finished. Redis starts to count.
12:05:05   300 seconds are over. Save 2 begins.
12:05:09   crash. Save 2 was almost finished, but it doesn't count.
```

After the restart, Redis loads the file of save 1. All changes since 12:00:00 are lost. That is a little more than five minutes: 5 seconds for save 1, 300 seconds of waiting, and 4 seconds of save 2.

So there is a simple formula:

```text
worst loss = time for one save + waiting time + time for the next save
```

## application: Choose your own rules

| What you want | What to do |
|---|---|
| Lose less, and the data is small | Save more often: `CONFIG SET save "60 100"` |
| Lose less, and the data is large | Snapshots are the wrong tool. Each one writes all data. Use the append-only file |
| Only a backup every night | `CONFIG SET save ""`, and start `BGSAVE` with a program at night |

**An example for large data.** 50 GB in memory make a file of perhaps 25 GB. If you save it every minute, the disk has to write 25 GB each minute, although only a few keys have changed. No disk likes that.

:::note trap
`CONFIG SET save` changes the running server only. After a restart, the old rules from the settings file are back. The command `CONFIG REWRITE` writes the new rules into the file.
:::

## performance: A save needs time and disk

`rdb_last_bgsave_time_sec` in `INFO persistence` shows how long the last save took. If this comes close to the waiting time of your rule, one save follows the other without a break. Then the disk is always busy, and Redis often needs the extra memory for the copied pages.

## internals: Where this is in the source code

This part is for people who like to read code. You don't need it for the questions.

- `serverCron()` compares two numbers for each rule: `server.dirty` with the changes, and the time since `server.lastsave` with the seconds.
- `server.lastsave` is set at the end of a good save. `dirty_before_bgsave` holds the number of changes when the save began.
- Only one child process runs at a time. If the append-only file is being written new, a save has to wait.

## check: Check yourself

:::quiz
? A server gets 100 changes in a second. When is the rule `save 60 10000` ready?
- [ ] After 60 seconds
- [x] After 100 seconds
- [ ] After 10,000 seconds
> 10,000 ÷ 100 = 100 seconds. The 60 seconds are over by then, so the rule is ready.
? A save begins at 12:00 and is finished at 12:02. The server crashes at 12:03. What is lost?
- [x] All changes since 12:00
- [ ] All changes since 12:02
- [ ] Nothing
> The file shows the moment when the save began. Changes during the save are not in it.
? The server crashes when a BGSAVE is 80% finished. What does Redis load after the restart?
- [ ] The first 80% of the new snapshot
- [x] The older, complete dump.rdb
- [ ] Nothing, because the file is damaged
> The new file only gets the name dump.rdb when it is complete.
:::

## challenge: When does the next save start?

:::challenge rdb-loss

## next: What is in the file?

You know when the file is written, and what is not in it. The next lesson opens it and reads it byte by byte. It is simpler than most people think.

## refs
- src: server.c serverCron | Checks the save rules
- src: rdb.c backgroundSaveDoneHandlerDisk | Counts again after a good save
- src: redis.conf save | The rules and their default values
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/ | Persistence: snapshots and their rules
- doc: https://redis.io/docs/latest/commands/config-rewrite/ | CONFIG REWRITE
