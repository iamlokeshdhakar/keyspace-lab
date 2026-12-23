---
title: When the log is damaged
minutes: 10
summary: After a power cut, the last command in the log can be incomplete. Redis cuts it off and starts. If something in the middle is damaged, Redis refuses to start, because it can't know what else is wrong. Then you repair a copy with redis-check-aof. The repair also deletes good commands after the damage.
versions: Everything in this lesson was tried on Redis 7.0. The setting aof-load-corrupt-tail-max-size is newer. It exists in Redis 8.8 and 8.12.
objectives:
- Tell an incomplete end from real damage
- Repair a log without losing more than necessary
- Know when a snapshot is the better way back
concepts:
- Append-only file
- Manifest
- Snapshot
- Backup
---
## problem: Redis doesn't start any more

After a storm, the power was off for a moment. The computer is running again, but Redis is not. Its own log ends with this line:

```text
Bad file format reading the append only file appendonly.aof.1.incr.aof
```

What does this mean? Is all the data gone? And what must you not do now?

## concept: Two kinds of damage

**The end is missing.** The power went off while Redis was writing a command. The file ends in the middle of it:

```text
INCR views
INCR views
INC
```

This is harmless. With the default setting `aof-load-truncated yes`, Redis notes a warning in its own log, cuts off the incomplete command and starts. You lose one change, and the client had no answer for it.

**Something is wrong in the file.** Here the bytes are all there, but they make no sense, for example because the disk is broken:

```text
INCR views
%8#x!q
INCR views
```

Now Redis does not start. It can't know what else is damaged. Think of a recipe with a coffee stain. If the last word is missing, you can guess and go on. If the stain is in the middle, you don't know what you would leave out.

## visual: Damage it and repair it

:::lab aof repair

1. Press "Power cut while writing", then "Start Redis". What is the value of views?
2. Press "Set aof-load-truncated to no", then "Power cut while writing", then "Start Redis". What is different?
3. Press "Reset". Press "Broken disk", then "Start Redis".
4. Press "Repair (redis-check-aof --fix)", and "Start Redis" again. How many commands did the damage really destroy, and how many are gone now?

:::reveal What you should see
1. It is 7. Redis cut off the incomplete command and started.
2. Redis doesn't start. With this setting it asks you to decide, also when only the end is missing.
3. Redis doesn't start, although only one of eight commands is damaged.
4. views is 4. One command was damaged, but the repair cut off this command and everything after it: four commands in total.
:::

## example: The repair, step by step

1. Make a copy of the whole folder `appendonlydir`. Never repair the only one.
2. Run `redis-check-aof appendonly.aof.manifest` in the copy. This program changes nothing yet. It shows where the damage begins:

```text
AOF analyzed: filename=appendonly.aof.1.incr.aof, size=223,
ok_up_to=123, ok_up_to_line=26, diff=100
```

3. Read the numbers. The file has 223 bytes, and the first 123 are good. A repair would delete the last 100.
4. Are you ready to lose them? Then run it again with `--fix`.
5. Keep the damaged folder under another name, put the repaired one in its place, and start Redis.

If `diff` is large, look at the damaged place first. Sometimes only a few bytes are wrong, and somebody with experience can take out just this one command by hand.

## application: Repair, or go back to a backup?

| What you have | The better way |
|---|---|
| Only the end is missing | Nothing to do, Redis starts by itself |
| `diff` is small | Repair, and lose the last changes |
| `diff` is large, and there is a [[snapshot]] from the last hour | Compare: how much does the repair lose, and how much the snapshot? |
| The base file is damaged | The repair can't help. Use a [[backup]] |

A broken place in a file often means that the disk itself is dying. So copy everything to another disk before you go on.

**Better than repairing: use both ways of saving if the data is important.** The append-only file loses very little in a crash. A snapshot is one file that is easy to copy to another place. The next module shows how they work together.

:::note
There is one more setting, `aof-load-corrupt-tail-max-size`. It allows Redis to cut off a damaged end by itself, up to a number of bytes that you choose. The default is 0, which means "never".
:::

## internals: Where this is in the source code

This part is for people who like to read code. You don't need it for the questions.

- `loadSingleAppendOnlyFile()` in `aof.c` reads one file and runs its commands. It remembers the last place at which everything was fine, `valid_up_to`.
- If the file ends too early, it cuts the file at this place with `ftruncate()`.
- Only the last file in the [[manifest]] may be cut. If an older file ends too early, Redis doesn't start.
- The base file is a snapshot and has its own [[checksum]].

## check: Check yourself

:::quiz
? The last command in the log is incomplete. What does Redis do, with the default settings?
- [x] It cuts off this command and starts
- [ ] It refuses to start
- [ ] It loads dump.rdb
> aof-load-truncated is yes by default. Redis writes a warning into its own log.
? A command in the middle of the log is damaged. What does `redis-check-aof --fix` delete?
- [ ] Only the damaged command
- [x] The damaged command and everything after it
- [ ] The whole log
> The program can't know whether the rest still fits. So it keeps only the part before the damage.
? What should you do first when the log is damaged?
- [ ] Run redis-check-aof --fix
- [ ] Delete the manifest
- [x] Make a copy of the folder
> The repair changes the file for good. With a copy you can try another way.
:::

## challenge: The right order for a repair

:::challenge aof-repair-order

## next: Snapshot, log or both?

You now know both ways to save data, with their good and bad sides. The next lesson compares them with numbers, for the server that you have in mind.

## refs
- src: aof.c loadSingleAppendOnlyFile | Reads a file and cuts an incomplete end
- src: redis-check-aof.c checkMultiPartAof | The repair program
- src: redis.conf aof-load-truncated | The setting for an incomplete end
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/ | What to do with a damaged file
