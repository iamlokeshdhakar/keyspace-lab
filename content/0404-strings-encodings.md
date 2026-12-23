---
title: "Three ways to store a string: int, embstr and raw"
minutes: 13
summary: Redis can store a string in three forms. A whole number goes into the object header and needs no extra memory. A short text shares one block of memory with its key. A longer text gets a block of its own. Redis chooses the form for you, but if you know the rule, you can save a lot of memory.
versions: This lesson describes Redis 8.2 and later. Up to Redis 8.0 there was another rule. Only the length of the value counted, and the limit was 44 bytes. Many articles still give that number.
objectives:
- Say which form Redis chooses for a value
- Explain why the length of the key matters too
- Find out the form of a value with OBJECT ENCODING
concepts:
- String
- Encoding
- Block of memory
- Object header
- int
- embstr
- raw
- Whole number
---
## problem: Ten million small values

A website keeps ten million small values in Redis, one for each visitor. For example, the key `session:42` has the value `active`. The key has 10 bytes and the value has 6.

Redis has to remember more than these 16 bytes. It also needs to know the type of the value and where to find it. Imagine a separate [[block of memory]] for the key, for the description and for the value. Then each visitor needs three blocks. Each block costs extra memory. For ten million visitors, that is a lot more than the data itself.

## concept: One description, three forms

For every key, Redis keeps a short description of the value. It has 16 bytes and is called the **object header**. It says which type the value has and when it was last used. Its last 8 bytes normally hold an address: the place in memory where the value is. Such an address is called a [[pointer]].

A string can have one of three forms. The form is called its **encoding**.

| Form | When Redis uses it | Where the value is |
|---|---|---|
| **int** | The value is a whole number that fits in 8 bytes | Inside the object header. The number takes the place of the address |
| **embstr** | The value is short | In the same block as the object header and the key |
| **raw** | Everything else | In a block of its own. The object header holds its address |

The name "embstr" stands for "embedded string". "Embedded" means that the value is placed inside the block of its key.

The command `OBJECT ENCODING` tells you the form of a value:

```redis
SET visitors 250
OBJECT ENCODING visitors
SET city "Buenos Aires"
OBJECT ENCODING city
```

The first answer is `"int"`. The second one is `"embstr"`.

## example: How short is "short"?

One shared block may have at most 64 bytes. The description and some notes need 23 of them. So 64 - 23 = 41 bytes are left for the key and the value together. The rule is:

**Length of the key + length of the value ≤ 41 bytes: embstr. More than that: raw.**

| Key | Value | Together | Form |
|---|---|---|---|
| `city` (4 bytes) | `Buenos Aires` (12 bytes) | 16 | embstr |
| `user:1842:address` (17 bytes) | `12 Lake Road, Pune` (18 bytes) | 35 | embstr |
| `shop:customer:1842:address` (26 bytes) | `12 Lake Road, Pune` (18 bytes) | 44 | raw |

Look at the last two rows. The value is the same, but the longer key changes the form.

The form int has its own rule. A whole number that you save with `SET` becomes an int, however long the key is.

## visual: See the three forms

:::lab string encodings

1. Press "A number", then "A short text". Look at "Encoding (how it is stored)" and at the picture.
2. The key `n` has 1 byte. Press "40 letters" and then "41 letters". What happens at the limit?
3. Press "A short text" again. Now type `application:customer:settings:language` as the key name and press "Save (SET)". Why is `hello` stored differently now?
4. Press "A number". Then type `0` into "Text to add" and press "Add it at the end (APPEND)". Then press "Add 1 (INCR)". Watch the encoding after each press.

:::reveal What you should see
1. The number is an int, and the text is an embstr. Both need only one block.
2. With 40 letters, key and value have 41 bytes together, so they fit into one block of 64 bytes. With 41 letters they don't fit, and Redis uses two blocks.
3. The key has 38 bytes now. 38 + 5 = 43, and that is more than 41. So the value is raw, although it did not change.
4. `12345` is an int. After `APPEND` the value is `123450`, but its form is raw. After `INCR` it is an int again.
:::

## concept: Changing a value can change its form

`APPEND` and `SETRANGE` change a part of a text. For that, the value needs a block of its own. So Redis first changes the form to raw. It stays raw, even if the text is short or looks like a number:

```redis
SET code 10
APPEND code 5
GET code
OBJECT ENCODING code
```

`GET` answers `"105"`, but the form is `"raw"`. Redis doesn't look at the text again to see that it is a number.

`SET` and `INCR` save a complete new value. So Redis chooses the best form again.

Not everything that looks like a number is stored as an int. `007`, `3.0` and `+5` stay texts. `GET` must give you back exactly the bytes that you saved. If Redis stored `007` as the number 7, it could not do that.

## application: Shorter keys can save memory

You don't choose the form yourself. But the length of your keys can change it.

Say your keys start with `application:session:`. Change that to `s:`, and every key gets 18 bytes shorter. For ten million keys that is about 180 MB less. Many values may also change from raw to embstr, and each of them then needs one block less.

Don't make keys so short that nobody understands them. A clear name is worth a few bytes. This matters only when you have millions of keys.

## performance: Why one block is quicker

A processor doesn't fetch single bytes from memory. It fetches pieces of 64 bytes, called [[cache lines|cache line]]. If the description, the key and a short value are in one block of 64 bytes, one or two fetches bring everything. If the value has a block of its own, Redis has to go to another place in memory. That takes more time.

An int has another advantage. `INCR` changes the number where it is and needs no new memory.

## internals: The calculation in the source code

This part is for people who like to read code. You don't need it for the questions.

The object with the header and the key is called `kvobj` in the source code. The function `kvobjSet()` decides whether the value fits in too:

```c
size_t size = sizeof(kvobj) + sizeof(kvBits);  /* 16 + 1 */
size += (key != NULL) * (sdslen(key) + 2);     /* key, small header, zero byte */
size += 4 + len;                               /* value, header (3), zero byte (1) */
if (size <= CACHE_LINE_SIZE)                   /* 64 on most computers */
    /* one block: embstr */
else
    /* two blocks: raw */
```

So the 23 bytes in our rule are 17 + 2 + 4.

:::note version
Up to Redis 8.0 the key was in a block of its own, and only the value counted. An embstr could have 44 bytes: 64, minus 16 for the object header, minus 3 for the header of the text, minus 1 for the zero byte. On Apple computers with Apple's own processors, Redis 8.2 and later calculate with 128 bytes and not 64. So the limit is higher there: 105 bytes for key and value.
:::

## check: Check yourself

:::quiz
? You use Redis 8.12. The key has 30 bytes and the value is a text of 20 bytes. Which form does Redis choose?
- [ ] embstr, because the value alone is short
- [x] raw, because key and value have more than 41 bytes together
- [ ] int, because the value is short
> 30 + 20 = 50. The key and the value share the space in the block, so both lengths count.
? You run SET n 10 and then APPEND n 5. GET n answers "105". Which form does the value have?
- [ ] int, because 105 is a whole number
- [ ] embstr, because the value is short
- [x] raw, because APPEND to an old value puts it in a block of its own
> Redis doesn't look at the text again after APPEND. INCR n would make it an int.
? Why does Redis store 007 as a text and not as the number 7?
- [ ] Because 007 is too big for an int
- [x] Because GET must answer with exactly the bytes that you saved
- [ ] Because a number may not start with 0 in any database
> From the number 7, Redis could not know that you typed two zeros in front of it.
:::

## challenge: Make one of each

:::challenge three-encodings

## next: Counting with Redis

You know the three forms of a string, and that a whole number needs no extra memory. That makes Redis very good at counting. The next lesson shows how to count up and down, and which numbers Redis can store in this way.

## refs
- src: object.h redisObject | The object header with its 16 bytes
- src: object.c kvobjSet | Decides between one block and two
- src: object.c kvobjCreateEmbedString | Puts key and value into one block
- src: object.c tryObjectEncodingEx | Tries to store the value as a number first
- src: db.c dbUnshareStringValueByLink | Why a value is raw after APPEND
- src: config.h CACHE_LINE_SIZE | 64 or 128 bytes
- doc: https://redis.io/docs/latest/commands/object-encoding/ | OBJECT ENCODING
