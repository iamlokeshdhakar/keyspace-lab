---
title: Small hashes, and when they change form
minutes: 11
summary: A hash keeps several named fields under one key. As long as a hash is small, Redis packs it into one block of memory. This saves a lot of memory. If the hash gets too many fields, or if one value gets too long, Redis changes it to a bigger form. While Redis runs, the hash never changes back by itself.
objectives:
- Say which two limits decide the form of a hash
- Bring a big hash back to the small form
- Explain why one hash needs less memory than many keys
concepts:
- Hash
- Field
- Encoding
- Listpack
- Hash table
- Block of memory
---
## problem: Ten facts in half the memory

A website has a million users. For each user it stores ten short facts: name, email, city and so on. You know two ways to do that:

```redis
SET user:42:name "Ana"
SET user:42:city "Pune"
```

```redis
HSET user:42 name "Ana" city "Pune"
```

The first way needs ten million keys, and the second way needs one million. Ten short facts as ten keys need about 420 bytes. As one hash they need about 190 bytes. (The exact numbers depend on the names and values.) The text is the same. Why is the hash so much smaller?

## concept: A small hash is one packed block

The word "hash" in Redis means a type of value: one key with several fields. It does **not** say how Redis stores it. There are two main forms:

- **Listpack.** Redis packs everything into one block of memory: field, value, field, value. This is the form of a small hash.
- **Hash table.** Every field gets a numbered place, so that Redis can find it quickly. This needs much more memory. It is the form of a big hash, and the next lesson explains it.

```text
| header | name | Ana | city | Pune | end |
```

To find `city` in a [[listpack]], Redis starts at the left. It compares the field names one by one until one is the same. With ten fields this is very quick.

Redis changes a hash to a hash table when it goes over **one** of two limits:

| Setting | Normal value | What it limits |
|---|---|---|
| `hash-max-listpack-entries` | 512 | The number of fields. For this setting, a field and its value count as one |
| `hash-max-listpack-value` | 64 | The length of each field name and each value, in bytes |

So a hash with 512 short fields is still one block. With 513 fields it is a hash table. A hash with only two fields is a hash table too, if one value has 65 bytes.

## experiment: Go over the limit

In this lab the limit is 8 fields and not 512, so that you can reach it quickly. The hash `user:1` starts with three fields.

:::lab hash threshold

1. Look at the picture. Find the field names and their values.
2. Press "Save the field (HSET)" five times. Each press adds another field. How many fields are there, and what is the encoding?
3. Press it one more time. What changes in the picture, and what happens to the memory?
4. Press "Delete the last field (HDEL)" until only one field is left. What is the encoding now?
5. Press "Reset", and then "Add a value of 65 letters". How many fields does the hash have when it changes?

:::reveal What you should see
1. Each box with a frame is a field name. The box after it holds the value.
2. There are 8 fields, and the encoding is listpack. The limit is reached, but not passed.
3. With 9 fields the encoding is hashtable. The hash now needs almost three times as much memory, for only one more field.
4. It is still hashtable, even with one field.
5. Only 4. One long value is enough to change the whole hash.
:::

## example: How to make a hash small again

A hash table never becomes a listpack again by itself, even if you delete the long value. Redis keeps the big form because a hash that was big once often gets big again. Changing the form back and forth would cost time.

You can bring it back yourself: read the hash, delete it, and save it again. Say that `product:7` has a long `description`, and you want to keep this text in a key of its own.

```redis
HGETALL product:7
SET product:7:description "A very long text about the lamp ..."
DEL product:7
HSET product:7 name "Lamp" price 20
OBJECT ENCODING product:7
```

1. `HGETALL` shows all fields and values. Write them down.
2. `SET` saves the long text in its own key.
3. `DEL` deletes the old hash.
4. `HSET` saves the short fields again. This is a new hash, so it starts as a listpack.
5. `OBJECT ENCODING` answers `"listpack"`.

Between `DEL` and `HSET` the hash is missing for a moment. In a real system, put these commands between [[MULTI]] and `EXEC`, so that no other client can see the gap.

## performance: Should you raise the limits?

You can change the limits, for example with `CONFIG SET hash-max-listpack-entries 1000`. A higher limit saves memory, but reading gets slower. To read the last field of a big listpack, Redis has to compare all the names before it. While Redis does that, all other clients wait.

On our test server, one read of the last field took this long (1 µs is a millionth of a second):

| Fields in the listpack | Time for `HGET` |
|---|---|
| 10 | 0.2 µs |
| 500 | 4.5 µs |
| 5,000 | 43 µs |

The normal values are good for most people. Measure with your own data before you change them.

The limit for the length surprises people more often. One long field changes the whole hash. So if only one of your fields is long, keep it in a key of its own, as in the example of this lesson.

## internals: Where Redis checks the limits

This part is for people who like to read code. You don't need it for the questions.

- `hashTypeTryConversion()` runs before a write. It looks at the new fields. If one value is too long, or if one command brings more fields than the limit, it changes the form first.
- `hashTypeSet()` counts the fields again after each new one.
- `hashTypeConvertListpack()` does the change. It has to go through all fields.

When Redis starts and reads its data from an [[RDB]] file, it chooses the form of each hash again. Then a hash that has only a few short fields left becomes a listpack again.

:::note version
Before Redis 7.0 the two settings were called `hash-max-ziplist-entries` and `hash-max-ziplist-value`. The old names still work. You may also see other forms. `listpackex` is a listpack in which fields can have their own TTL. `template-listpack` and `template-array` belong to compact hashes, a feature that came with Redis 8.10 for many hashes with the same fields. It is off by default. Later lessons of this module explain both.
:::

## check: Check yourself

:::quiz
? A hash has 20 short fields. You add one more field, and its value has 65 bytes. The settings are normal. What happens?
- [ ] Nothing, because 21 fields are far below the limit
- [x] The whole hash becomes a hash table
- [ ] Only the long value moves to another place
> There are two limits, and one is enough. 65 bytes is more than 64.
? One long value has turned a hash into a hash table. You delete this value and also most of the other fields. Three short fields are left. Which form does the hash have?
- [ ] listpack
- [x] hashtable
- [ ] That depends on the client
> A hash table doesn't change back while Redis runs. Delete the hash and save it again to get a listpack.
? Why do ten facts in one small hash need less memory than ten keys?
- [ ] Because Redis compresses the text in a hash
- [x] Because they share one block and one key. Each key needs its own description and its own place in the main table
- [ ] Because a hash saves only the first letter of each field name
> Nothing is compressed. The hash is smaller because Redis has less to manage.
:::

## challenge: Make it small again

:::challenge hash-listpack

## next: What is a hash table?

You know when a small hash changes to a hash table. The next lesson shows how a hash table finds a field quickly, and how it gets bigger without making anybody wait.

## refs
- src: t_hash.c hashTypeTryConversion | Checks the new fields before the write
- src: t_hash.c hashTypeSet | Counts the fields after each new one
- src: t_hash.c hashTypeConvertListpack | Changes the form
- src: redis.conf hash-max-listpack-entries | The limit of 512 fields
- src: redis.conf hash-max-listpack-value | The limit of 64 bytes
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/optimization/memory-optimization/ | How to save memory
- doc: https://redis.io/docs/latest/commands/hset/ | HSET
