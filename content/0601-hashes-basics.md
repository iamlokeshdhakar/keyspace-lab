---
title: What a Redis hash is, and what you can do with it
minutes: 12
summary: A hash keeps several small values under one key. Each value has a name, which is called a field. You can read, change or delete one field without touching the others. This fits things that have several facts, for example a user, a product or a shopping cart.
objectives:
- Save, read, change and delete single fields
- Count with a number inside a hash
- Choose between one hash, several keys and one long text
concepts:
- Hash
- Field
- Key
- Value
- Atomic
- Lost update
---
## problem: A shopping cart that forgets a book

A shop saves each cart as one long text:

```redis
SET cart:42 "lamp:1,book:2"
```

Ana has the shop open on her phone and on her laptop. On the phone she adds a pen. At the same moment she changes the number of books on the laptop. Each device reads the whole text, changes its copy and saves the whole text again. The second device overwrites what the first one saved. The pen is gone.

This is called a [[lost update]]. It would not happen if each device could change only its own small part.

## concept: A form with named lines

Think of a paper form. It has one title, and below it several lines. Each line has a name and a value.

A Redis **hash** works like this. The key is the title. Each line is a [[field]] with its value.

| cart:42 | |
|---|---|
| lamp | 1 |
| book | 2 |

Four rules are worth knowing:

- Each field name appears only once in a hash. If you save it again, the new value replaces the old one.
- The values are text or numbers. A field can't hold a list or another hash.
- You don't declare the fields first. Two hashes can have different fields.
- When the last field is deleted, Redis deletes the key too.

## example: The first commands

```redis
HSET cart:42 lamp 1 book 2
HSET cart:42 book 3
HGET cart:42 book
HMGET cart:42 lamp sofa
HGETALL cart:42
HDEL cart:42 lamp
HLEN cart:42
```

1. `HSET` saves two fields: `lamp` with 1 and `book` with 2. The answer is `2`, because two fields are new.
2. `HSET` changes `book`. The answer is `0`. That is not an error. It means that no field is new.
3. `HGET` reads one field: `"3"`.
4. `HMGET` reads several fields. For `sofa` the answer is `nil`, because the cart has no such field.
5. `HGETALL` reads everything: `lamp`, `1`, `book`, `3`.
6. `HDEL` deletes a field. The answer `1` says how many fields were deleted.
7. `HLEN` counts the fields. Only one is left.

Now the two devices can't disturb each other. The phone sends `HSET cart:42 pen 1`, and the laptop sends `HSET cart:42 book 3`. Each command changes only one field.

## concept: Count inside a hash

`HINCRBY` adds to the number in a field:

```redis
HINCRBY cart:42 book 1
HINCRBY cart:42 book -2
HINCRBY cart:42 cup 1
```

- The number after the field is what Redis adds. A negative number makes the value smaller.
- The answer is the new value.
- If the field isn't there, Redis starts at 0. So the last command creates `cup` with the value 1.

The command is [[atomic]]: Redis reads, adds and saves in one step. If two devices send it at the same moment, both are counted.

Redis doesn't stop at 0. If a cart must not hold -1 books, your program has to check the answer. And if the field holds a word, the answer is an error: `ERR hash value is not an integer`. For numbers such as 19.90 there is `HINCRBYFLOAT`.

## experiment: Fill a cart

:::lab terminal hash

1. Type `HSET cart:42 lamp 1 book 2`. What is the answer?
2. Type `HSET cart:42 book 5`. Why is the answer different?
3. Type `HINCRBY cart:42 lamp 2`, and then `HGETALL cart:42`.
4. Type `HGET cart:42 sofa`.
5. Type `GET cart:42`. What does Redis say?
6. Type `HDEL cart:42 lamp book`, and then `EXISTS cart:42`.

:::reveal What you should see
1. `2`. Two fields are new.
2. `0`. The field `book` was already there. Its value is 5 now.
3. The lamp has the value 3, and the book has 5.
4. `nil`. There is no field with this name.
5. An error that starts with `WRONGTYPE`. `GET` is for strings, and `cart:42` is a hash.
6. `2`, and then `0`. No field is left, so the key is gone too.
:::

## application: One hash, several keys or one text?

You can store a user in three ways:

| Way | Good when | Problem |
|---|---|---|
| One hash: `HSET user:42 name Ana city Pune` | You often read or change single facts | No lists or hashes inside a field |
| One key for each fact: `SET user:42:name Ana` | Each fact needs its own rules | Needs much more memory for short facts |
| One long text, for example JSON | Your program always reads and saves everything together | To change one fact, you have to save the whole text again |

For most things with a few short facts, the hash is a good first choice.

Two more commands help. `HEXISTS cart:42 lamp` says whether a field is there: `1` or `0`. `HSETNX user:42 created 2026-12-22` saves a field only if it isn't there yet.

:::note trap
`HGETALL` on a hash with a million fields sends all of them in one answer. While Redis collects them, all other clients wait. For big hashes, read only the fields that you need.
:::

## internals: What HSET does

This part is for people who like to read code. You don't need it for the questions.

- `hsetCommand()` first finds the key, or creates an empty hash.
- Then it usually goes through the pairs of field and value and calls `hashTypeSet()` for each of them. This function says whether the field was new. The command adds up these answers for the reply. (A new hash with five or more fields is built in one go, because that is quicker.)
- `hincrbyCommand()` reads the old value, checks that the result fits into 64 bits, and saves it as text with `hashTypeSet()`.
- `hdelCommand()` removes the key when the last field is gone.

How the fields look in memory is the topic of the next lesson.

## check: Check yourself

:::quiz
? The hash `cart:42` has the field `book`. You run `HSET cart:42 book 7`, and the answer is 0. What happened?
- [ ] Nothing was saved, because the field was already there
- [x] The value of `book` is 7 now. The 0 says that no new field was added
- [ ] Redis deleted the field
> HSET answers with the number of new fields. A changed field is not new.
? Two devices run `HINCRBY cart:42 book 1` at the same moment. The value was 2. What is it afterwards?
- [ ] 3, because one of them overwrites the other
- [x] 4
- [ ] Redis answers one of them with an error
> HINCRBY reads, adds and saves in one step, and Redis runs one command after the other.
? A program always needs the whole user, with a list of addresses inside. Which way fits best?
- [ ] One hash with a field that holds a Redis list
- [x] One text, for example JSON
- [ ] One key for each letter of the address
> A field can't hold a list. When everything is read and saved together, one text is simple and good.
:::

## challenge: Change a cart

:::challenge hash-cart

## next: What does a hash look like inside?

You can save, read, change and count fields. The next lesson opens a small hash and shows how Redis packs all its fields into one block of memory.

## refs
- src: t_hash.c hsetCommand | HSET
- src: t_hash.c hincrbyCommand | HINCRBY
- src: t_hash.c hdelCommand | HDEL, and the key without fields
- doc: https://redis.io/docs/latest/develop/data-types/hashes/ | Hashes
- doc: https://redis.io/docs/latest/commands/hset/ | HSET
- doc: https://redis.io/docs/latest/commands/hgetall/ | HGETALL
- doc: https://redis.io/docs/latest/commands/hdel/ | HDEL
- doc: https://redis.io/docs/latest/commands/hincrby/ | HINCRBY
