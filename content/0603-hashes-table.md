---
title: "Big hashes: how Redis finds a field"
minutes: 12
summary: A big hash is stored as a hash table. A calculation on the name of a field says in which numbered bucket the field is. So Redis looks into one bucket and doesn't care how many fields the hash has. This works well as long as each bucket holds only a few fields.
versions: Since Redis 8.6 a field and a short value share one block of memory, if they need at most 128 bytes together. The time was measured on a Redis 7.0.15 server.
objectives:
- Calculate the bucket of a field
- Say what happens when two fields get the same bucket
- Explain why the fields of a big hash come in an order that looks random
concepts:
- Hash table
- Hash function
- Bucket
- Chain
- Load factor
---
## problem: One field out of a million

The hash `prices` has a million fields, one for each product. You ask for one of them:

```redis
HGET prices lamp
```

In a small hash, Redis compares the names one by one. With a million names, every read would be slow. Yet on our test server, one read from such a hash took only about 1 µs, a millionth of a second. Redis can't have looked at a million names in that time. How did it find the field?

## concept: A cloakroom with numbers

Think of a cloakroom in a theatre. It has numbered hooks. Your ticket says "5", so the person goes to hook 5. Nobody has to look at all the coats.

A **hash table** works in the same way. The hooks are called **buckets**. Redis calculates the ticket number from the name of the field:

1. A [[hash function]] turns the name into a big number. The same name always gives the same number.
2. Redis divides this number by the number of buckets. The rest of the division is the number of the bucket.

**An example.** The table has 8 buckets, and the hash function gives 13 for the field `city`. 13 ÷ 8 = 1, and the rest is 5. So `city` is in bucket 5.

To read `city` later, Redis does the same calculation again and goes directly to bucket 5.

## concept: Two fields in one bucket

Two fields can get the same bucket. The number 21 also has the rest 5. Then both entries are in bucket 5, one after the other. This is called a **chain**.

To find a field, Redis compares the names in the chain one by one. So chains should stay short:

- With 8 fields in 8 buckets, most chains have one or two entries.
- With 800 fields in 8 buckets, each chain would have about 100 entries. Every read would be slow.

The number of entries divided by the number of buckets is called the **load factor**. 8 entries in 8 buckets are a load factor of 1. 800 entries in 8 buckets are a load factor of 100.

## visual: Follow a name to its bucket

:::lab bucket

1. Look at the three lines for `city`. Which bucket is it, and how many names does Redis compare?
2. Press `shop`. Why does Redis compare more names now?
3. Press `sofa`. There is no such field. How does Redis know that?
4. Choose "64 fields" and keep 8 buckets. What happens to the longest chain?
5. Now choose "64 buckets". How long is the longest chain?

:::reveal What you should see
1. Bucket 1. It compares one name.
2. `shop` is in bucket 0 together with two other fields, and it is the second one there. So Redis compares two names.
3. It looks only into the bucket where `sofa` would have to be. The name isn't there, so it isn't anywhere.
4. It grows to 14 entries. The load factor is 8.
5. Five entries. The load factor is 1 again, and most buckets have one entry or none. A few chains are still longer, because the numbers are never spread perfectly.
:::

So the table must grow with the number of fields. The next lesson shows how Redis does that without making anybody wait.

## example: What one entry needs

A hash table is quick, but it needs more memory than one packed block. For the field `city` with the value `Pune` it needs:

- **The bucket:** 8 bytes for an address, even if the bucket is empty.
- **The block of the field:** the name and the value with their small headers, here 6 + 8 = 14 bytes. The [[allocator]] gives out 16.
- **The link in a chain:** 16 bytes more, if the field isn't alone in its bucket.

In a [[listpack]], the same field needs 6 bytes for the name and 6 for the value, so 12 together. For short fields, the table needs two to three times as much.

## application: The order of the fields

A small hash gives you its fields in the order in which you added them. A hash table gives them in the order of the buckets, and that looks random.

This can become a problem. A program that needs the order works well in a test with ten fields. Then it breaks with a thousand fields. If the order matters, use a [[list]] or a [[sorted set]].

## internals: dict.c

This part is for people who like to read code. You don't need it for the questions.

The hash table of Redis is called `dict`. It is in the file `dict.c`. Redis uses it for big hashes, for big sets, and for the main table with all your keys.

- The number of buckets is always 4, 8, 16, 32 and so on: each size is double the one before. Because of that, Redis doesn't need a division. It calculates `hash & (size - 1)`, which gives the same result.
- `dictFind()` finds an entry. It goes to the bucket and compares the names in the chain.
- `hEntryCreate()` creates an entry of a hash, with the field and a short value in one block.

:::note source
The hash function of Redis is called SipHash. It also uses a random number that Redis chooses when it starts. Without this secret, an attacker could prepare thousands of field names that all get the same bucket. Then one chain would become very long, and every read would make the server slower.
:::

## check: Check yourself

:::quiz
? A table has 8 buckets, and the hash function gives 30 for a field. In which bucket is the field?
- [ ] Bucket 3
- [x] Bucket 6
- [ ] Bucket 8
> 30 ÷ 8 = 3, and the rest is 6. The rest is the number of the bucket.
? You read a field that doesn't exist from a hash table with a million fields. How much work is it?
- [ ] Redis has to compare a million names before it can say no
- [x] Redis looks into one bucket and compares the few names there
- [ ] Redis asks the client where the field is
> If the field existed, it would be in this bucket. So the other buckets don't matter.
? A table has 64 entries and 16 buckets. What does the load factor tell you?
- [ ] It is 0.25, so most buckets are empty
- [x] It is 4, so a chain has about four entries on average
- [ ] It is 80, so the table is 80% full
> Divide the entries by the buckets: 64 / 16 = 4.
:::

## challenge: Find the bucket

:::challenge find-bucket

## next: When the table is full

You know how Redis finds a field with one calculation. The next lesson adds one field too many and shows how the table gets bigger in small steps.

## refs
- src: dict.h dict | The table
- src: dict.c dictFind | Finds an entry
- src: siphash.c siphash | The hash function
- src: hash_entry.c hEntryCreate | Field and value in one block
- doc: https://redis.io/docs/latest/develop/data-types/hashes/ | Hashes
- doc: https://redis.io/docs/latest/commands/hget/ | HGET
