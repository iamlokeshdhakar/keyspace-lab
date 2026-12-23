---
title: "Saving while the data changes: fork and copy-on-write"
minutes: 12
summary: While Redis writes a snapshot, clients go on changing the data. The file must still show one single moment. So a second process writes it. This is possible because Linux keeps the old version of everything that changes during the save. The price is some extra memory.
objectives:
- Explain how Redis saves all data as it was at one moment, while clients go on changing it
- Predict which pages of memory are copied during a save
- Say what can go wrong when Redis starts a child process
concepts:
- Snapshot
- Process
- Child process
- Fork
- Page
- Copy-on-write
---
## problem: Saving data that keeps changing

Say writing the snapshot takes a minute. During this minute, clients go on changing the data.

You could stop all clients for a minute. Then your website doesn't work for a minute.

You could also let them go on. But look what can happen to a bank account:

| Time | What the save does | What a client does |
|---|---|---|
| 0:10 | Writes Ana's account: 100 | |
| 0:20 | | Moves 50 from Ana to Ben |
| 0:30 | Writes Ben's account: 150 | |

In the file, Ana still has 100 and Ben already has 150. There were 200 in total, and the file says 250. The first half of the file is older than the second half. The whole file must show the same moment.

## concept: A second process that sees the old data

Redis asks Linux for a copy of itself. This is called a [[fork]]. Now there are two processes:

- **The parent** is the Redis server that was already running. It goes on answering clients.
- **The child** is the copy. It only does one job: it writes the data to a file. Then it ends.

A real copy of 50 GB would take long and need another 50 GB. So Linux does not copy the data. Memory is divided into small parts of 4 KB, called [[pages|page]]. After the fork, parent and child use the same pages.

This works well as long as both only read. But what happens when the parent changes something? Then Linux first makes a copy of that one page. The parent changes the copy. The child keeps the old page. This is called **copy-on-write**, which means "copy when somebody writes".

So the child sees all data exactly as it was at the moment of the fork, for as long as it needs.

## example: One page with four keys

Say one page holds the four keys `k1` to `k4`. Each has the value `v1`. The save has begun, and a client sends `SET k2 v2`.

```text
Before      one page, used by both:   k1=v1  k2=v1  k3=v1  k4=v1

After       page of the child:        k1=v1  k2=v1  k3=v1  k4=v1
SET k2 v2   page of the parent:       k1=v1  k2=v2  k3=v1  k4=v1
```

- Linux copied the whole page, although only `k2` changed.
- The child saves `k2=v1`. That is right, because this was the value when the save began.
- Now a client sends `SET k3 v2`. Nothing is copied. The parent already has its own page.

**How many pages are copied?** Say the data fills 500 pages. During a save, 50 changes go to keys on one page, and 30 changes go to 30 other pages. Then 31 pages are copied: 1 + 30. Only the first change on each page counts.

## visual: Save, change, crash

In this lab a page holds four keys. The save only goes on when you press a button, so you have time to look.

:::lab rdb

1. Press "Save a snapshot (BGSAVE)". Then press the key `k1`, and then `k2`. How many pages are copied?
2. Now press `k5`. What happens to page 2?
3. Look at the box "What the child sees". What does it show for `k1`? Then press "Finish the save".

:::reveal What you should see
1. One page. `k1` and `k2` are on the same page. After the first change, the server has its own copy of it. Below you see that the child still has `v1` for both keys.
2. It is copied too, because `k5` is the first key that changed on page 2. Now 2 of 4 pages are copied.
3. It still shows `v1`, and that is what goes into the file. The new value `v2` will be in the next snapshot.
:::

## performance: What a save costs

- **A short stop at the start.** Linux doesn't copy the data, but it must copy the [[page table]], the list of all pages. 50 GB are about 13 million pages. The list has 8 bytes for each, so it is about 100 MB. The main thread waits while Linux copies it. We measured 16 milliseconds for 1.4 GB. For 50 GB that would be about half a second. The command `INFO stats` shows how long that took the last time: look for `latest_fork_usec`, in microseconds.
- **Extra memory during the save.** If clients change every page during the save, all data is in memory twice. Usually they change only a part. `rdb_last_cow_size` in `INFO persistence` shows how many bytes were copied in the last save.
- **Work for the disk.** The child writes all data, even if only one key has changed.

:::note setting
Linux can also use very big pages of 2 MB ("transparent huge pages"). Then changing one byte copies 2 MB and not 4 KB. Redis turns them off for itself, with the setting `disable-thp yes`. This is the default. Leave it as it is.
:::

## internals: rdbSaveBackground() and the temporary file

This part is for people who like to read code. You don't need it for the questions.

`BGSAVE` calls the function `rdbSaveBackground()`. It makes the child process with `redisFork()`.

The child doesn't write to `dump.rdb` directly. These are its steps:

1. Write all data to a temporary file.
2. Call `fsync()`, which asks Linux to really put the file on the disk.
3. Give the temporary file the name `dump.rdb`. The old file with this name disappears.

Linux does step 3 completely or not at all. So there is a complete `dump.rdb` at every moment. If the server crashes in step 1 or 2, the old file is still there.

Redis also tries to change fewer pages while a child is running. It avoids making its hash tables bigger or smaller. Normally Redis also notes the time when a client reads a key. While a child is running, it doesn't. Both would change pages and so cause copies.

## check: Check yourself

:::quiz
? During a save, a client changes key A twice. The page of A also holds 50 other keys. How many pages does Linux copy?
- [x] One
- [ ] Two
- [ ] Fifty-one
> The first change copies the page. After that, the parent has its own copy and can change it as often as it likes.
? The data has 50 GB. A save is running, and no client changes anything. How much extra memory does Linux need for the pages?
- [ ] 50 GB
- [ ] 25 GB
- [x] Almost none
> Both processes use the same pages. Only a page that changes is copied.
? A save begins at 12:00 and is finished at 12:02. A client changes a key at 12:01. What is in the file?
- [x] The value from 12:00
- [ ] The value from 12:01
- [ ] It depends on whether the child had already saved this key
> The child sees all data as it was at the moment of the fork. Later changes are not visible to it.
:::

## challenge: How many pages are copied?

:::challenge cow-pages

## next: How much can a crash lose?

You know how Redis writes a snapshot while clients go on changing the data. The next lesson calculates what is lost if the server crashes at the worst moment.

## refs
- src: rdb.c rdbSaveBackground | The function behind BGSAVE
- src: server.c redisFork | Makes the child process and measures how long it took
- src: rdb.c rdbSave | Temporary file, fsync, new name
- src: server.c updateDictResizePolicy | Hash tables avoid a new size while a child runs
- src: db.c lookupKey | Doesn't note the time of a read while a child runs
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/ | Persistence: snapshots and the append-only file
- doc: https://redis.io/docs/latest/commands/bgsave/ | The command BGSAVE
