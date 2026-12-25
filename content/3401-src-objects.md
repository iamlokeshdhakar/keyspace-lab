---
title: kvobj and sds
minutes: 11
summary: In the code of Redis, a key and its value are often one single piece of memory. You see how this piece is built, byte by byte, and how a string gets free room so that the next APPEND is quick.
versions: The key and the value share one object since Redis 8.2.
objectives:
- Draw the bytes of one small key
- Say when a value gets its own piece of memory
- Explain why a string takes more memory than it needs now
concepts:
- Object header
- SDS
- Pointer
- embstr
- Allocator
---
## problem: Where is the key?

In older books about Redis, you find a drawing with three boxes: an entry, a key, and a value. The entry points to the other two.

You look into Redis 8 with a debugger. There is an entry, and it points to a value. But where is the key?

It is inside the value.

## concept: One suitcase

You can travel with three bags, or with one suitcase. With one suitcase you can't forget a part, and you find everything in one place.

Redis packs a small key and its value into one piece of memory. In the code this is a `kvobj`, a "key-value object":

| Part | Bytes for `SET user:1 John` | What is in it |
|---|---|---|
| [[Object header]] | 16 | Type, encoding, a time for eviction, and a pointer |
| Extra bits | 1 | Some small facts, for example how the length of the key is stored |
| Key | 1 + 6 + 1 | Its length, `user:1`, and a zero byte |
| Value | 3 + 4 + 1 | A small header, `John`, and a zero byte |

Together these are 33 bytes. If the key has an end, 8 more bytes stand in front of all this, with the time.

## example: What a real server says

```text
> SET user:1 John
OK
> OBJECT ENCODING user:1
"embstr"
> SET visits 123
OK
> OBJECT ENCODING visits
"int"
```

`embstr` means "embedded string": the text is in the same piece of memory as the header. For a number, Redis needs no text at all. It writes the number into the place where the [[pointer]] would be.

## visual: SET user:1 John, in the code

:::lab source kvobj-set

1. Go through the steps. How do the 33 bytes come together?
2. What happens if the sum is more than 64?
3. Which way does a list or a hash take?

:::reveal What you should see
1. 16 + 1, then 8 for the key, then 8 for the value.
2. The value gets a second piece of memory, and the object points to it.
3. The second half of the function. Redis takes over the pointer and copies nothing.
:::

## concept: Strings with free room

Redis has its own kind of string, the [[SDS]]. Before the text, there is a small header with the length and the free room. So `STRLEN` never has to count.

When a string grows, Redis asks for more memory than it needs now. It is like buying a jacket for a child. You take it a bit too big, so that you don't need a new one next month.

:::lab source sds-make-room

1. Go through the steps. When does the function have nothing to do?
2. The string needs 58 bytes. For how many does Redis ask?
3. Now think of a string of 3 MB. It grows by one byte. How much does Redis ask for?

:::reveal What you should see
1. When there is enough free room. This is the usual case.
2. For double the length, 116, plus header and zero byte: 120. The [[allocator]] gives 128, and Redis uses all of it.
3. For about 1 MB more. From 1 MB on, Redis doesn't double any more.
:::

## application: What this means for you

- **Short values are cheap.** If the header, the key and the value fit into 64 bytes, there is only one piece of memory, and one trip to it.
- **Set the end together with the value**, with `SET key value EX 60`. A later `EXPIRE` needs 8 bytes in front of the object. If there is no place for them, Redis builds a new object.
- **Many small `APPEND`s are quick, but they waste memory.** Up to half of the string can be free room.

## performance: Why one piece is quicker

The processor reads memory in blocks of 64 bytes, on most computers. A block that is not in its cache costs about 100 ns.

With three separate pieces, a `GET` can need three such trips. With one piece it is often only one.

## internals: Rules in the code

This part is for people who like to read code. You don't need it for the questions.

- **Always use the new address.** A string can move when it grows. So the code says `s = sdscat(s, t)`, and never only `sdscat(s, t)`. The same is true for `kvobjSetExpire()`.
- **The byte before the text says which header it is.** There are five, for short and for long strings. The code reads it with `s[-1]`.
- **Every SDS ends with a zero byte.** So normal C functions can print it. But the length is the truth: a zero byte inside the text is allowed.
- **Type and encoding are two things.** The type is a promise to you, for example "hash". The encoding is the way Redis stores it, and it can change.

## check: Check yourself

:::quiz
? Where does Redis 8 store the text of a short key?
- [ ] In a separate piece of memory
- [x] In the same piece of memory as the object of the value
- [ ] Only on the disk
> The key stands directly behind the header of the object.
? A string has 100 bytes and no free room. APPEND adds 10 bytes. For how much text does Redis make room?
- [ ] 110 bytes
- [x] About 220 bytes
- [ ] 1 MB
> Below 1 MB, Redis doubles the new length.
? Why does the code say s = sdscat(s, t)?
- [x] The string may have moved, and only the answer holds the new address
- [ ] sdscat makes a copy and leaves the old string as it was
- [ ] It is only a habit
> The old address may point to memory that belongs to somebody else now.
:::

## challenge: How many bytes?

:::challenge one-piece

## next: How are they found?

Now you know what one key looks like. The next lesson shows the table that finds it among millions of others.

## refs
- src: object.h redisObject | The header, with a drawing above it
- src: object.c kvobjSet | One piece of memory or two
- src: object.c kvobjSetExpire | Can give back a new address
- src: sds.c _sdsMakeRoomFor | How a string grows
- src: sds.h sdshdr8 | One of the five headers
- doc: https://redis.io/docs/latest/operate/oss_and_stack/reference/internals/internals-sds/ | The idea behind SDS
- doc: https://redis.io/docs/latest/commands/object-encoding/ | OBJECT ENCODING
