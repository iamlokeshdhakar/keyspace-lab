---
title: What is in the file dump.rdb?
minutes: 10
summary: The file is a long row of small parts. Each part begins with one byte that says what comes next. At the end there is a checksum, with which Redis can tell whether the file is damaged. The file is small, because numbers are short in it and packed values stay packed.
versions: The format has a version number. Redis 8.12 writes version 17, Redis 8.8 writes version 14 and Redis 7.0 writes version 10. A server can read older versions, but it refuses newer ones.
objectives:
- Read the parts of a small snapshot file
- Explain what the checksum is for
- Say which versions of Redis can read a file
concepts:
- Snapshot
- Byte
- Checksum
- Listpack
---
## problem: Can you trust this file?

You find a file with the name `dump.rdb` on an old disk. Is it complete? Is it damaged? Which version of Redis wrote it? And can your new server read it?

All answers are in the file itself, if you know how it is built.

## concept: A row of small parts

Imagine a train. The first carriage has a sign with the name of the line. Then come carriages of different kinds, and each has a letter on its door. The last one has a red light.

The file is built like this. Most parts begin with one byte that says what follows. Here these bytes are written as two characters, for example `FE`:

| First byte | What follows |
|---|---|
| the letters `REDIS` | The version of the format, in four digits |
| `FA` | A fact about the server that wrote the file |
| `FE` | The number of a database. Its keys begin here |
| `FB` | How many keys there are, and how many have an end time |
| `FC` | The end time of the next key |
| `00` and other small numbers | One key: the kind of value, the name and the value |
| `FF` | The end, and then the [[checksum]] |

There is no list of all keys at the beginning, and no index. Redis reads the file once, from the first byte to the last.

## visual: Read the file

:::lab rdb file

1. Find the line of the key `city`. It begins with `00 04 63 69 74 79`. What does the `04` mean?
2. Look at the key `visits` with the value `1200`. How many bytes does the value need?
3. Add a key that ends on 1 January 2030. What is new in the file?
4. Press "Damage one byte".

:::reveal What you should see
1. The name has 4 letters. Then come the letters themselves: `63 69 74 79` is c, i, t, y.
2. Three: `C1 B0 04`. `C1` means "a whole number in 2 bytes". The four digits as text would need 5 bytes.
3. A part with `FC` and 8 bytes before the key. And in the part with `FB`, both numbers went up by one.
4. The checksum doesn't fit any more. Redis reports an error and does not start with this file.
:::

## example: The checksum

The last 8 bytes are a number that is calculated from all bytes before. It works like the last digit of a bank card number: if you mistype one digit, the last one doesn't fit any more.

You can check a file without starting a server. The program `redis-check-rdb` comes with Redis:

```text
redis-check-rdb dump.rdb
```

For a good file it says `RDB looks OK!`. For a damaged one it says `RDB CRC error`, or it names the place at which it could not go on.

## application: Old files and new servers

- **An old file on a new server works.** That is how you upgrade: stop the old version, start the new one with the same folder.
- **A new file on an old server doesn't work.** The server says `Can't handle RDB format version 17` and stops. So keep a snapshot of the old version before you upgrade. It is your only way back.

This is why the four digits stand at the very beginning. The server reads them first and knows at once whether it can go on.

## performance: Why loading is quick

- **Packed values stay packed.** A small list, hash or set is one block in memory, a [[listpack]]. The file holds the same block. So Redis can load it in one piece and doesn't have to run a command for every value.
- **Numbers are short.** You saw this in the lab.
- **Long texts are compressed.** This is for texts of more than 20 bytes. The setting is `rdbcompression`, and it is normally on.

So the file is usually much smaller than the memory. We saved 8 million short texts on a test server. They needed 1.4 GB in memory and 300 MB in the file. Your data can give another result, above all if its texts are hard to compress.

## internals: Where this is in the source code

This part is for people who like to read code. You don't need it for the questions.

- `rdbSaveRio()` in `rdb.c` writes the parts in this order.
- `rdbSaveRawString()` decides whether a text becomes a number, is compressed or stays as it is.
- The special first bytes have names such as `RDB_OPCODE_EXPIRETIME_MS`. They are in `rdb.h`.
- With the rules `lru` and `lfu`, each key also has a part with its last use or its counter. So Redis still knows after a restart which keys were popular.

## check: Check yourself

:::quiz
? How does Redis notice that one byte of the file has changed?
- [ ] It compares the file with the memory
- [x] It calculates the checksum again and compares it with the one at the end
- [ ] It doesn't notice this
> A damaged file gives another number than the one that was stored.
? You have a file from Redis 8.12, format version 17. Can Redis 7.0 load it?
- [ ] Yes, all versions can read all files
- [x] No. Redis 7.0 knows only formats up to version 10
- [ ] Only if the file is small
> A server reads older formats and refuses newer ones.
? Why does Redis load a small hash from the file so quickly?
- [x] The file holds the same packed block as the memory
- [ ] The file has an index of all fields
- [ ] Redis loads hashes later, when somebody asks for them
> Redis copies one block, and doesn't have to add each field.
:::

## challenge: Read the parts

:::challenge rdb-parts

## next: Bring back a backup

You can now tell whether a file is good. The next lesson shows how to give it back to Redis, and how one wrong step can destroy it.

## refs
- src: rdb.c rdbSaveRio | Writes the file, part by part
- src: rdb.c rdbSaveRawString | Texts, numbers and compressed texts
- src: rdb.h RDB_VERSION | Version 17 of the format in 8.12
- src: rdb.c rdbLoadRioWithLoadingCtx | Reads the file
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/ | Persistence
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/admin/ | Running a server, with a part about upgrades
