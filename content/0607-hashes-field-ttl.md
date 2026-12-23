---
title: "Field expiration: a TTL inside a hash"
minutes: 13
summary: Since Redis 7.4 a single field of a hash can have its own time limit. When the time is over, no reader gets this field any more, and the other fields stay. Take care when you save a new value with HSET, because that removes the time limit.
versions: Field expiration came with Redis 7.4, and HSETEX, HGETEX and HGETDEL with 8.0. On 7.2 and older, only a whole key can expire. This lesson follows the source code and the docs. It was not tried on a real server.
objectives:
- Give single fields a time limit, and read the answers
- Say which command removes the time limit of a field
- Explain why HLEN can be higher than the number of fields you get
concepts:
- TTL
- Expire
- Field
- Session
- Lazy expiration
- Active expiration
---
## problem: A code that lives for five minutes

Ana logs in to a shop. The shop saves her [[session]] in one hash: her name, her cart, and a login code that it sent to her phone.

```redis
HSET session:7 user ana cart 3 code 4821
```

The session should live for a day. But the code must stop working after five minutes. `EXPIRE session:7 300` would delete the whole session, with the cart. You could put the code into a key of its own. Then you have two keys that belong together, and your program must take care of both.

## concept: A time limit for one field

`HEXPIRE` gives a time limit to one or more fields:

```redis
HEXPIRE session:7 300 FIELDS 1 code
```

- `session:7` is the key.
- `300` is the time in seconds.
- `FIELDS 1 code` says: now comes one field, and its name is `code`.

After 300 seconds, `code` is gone. `user` and `cart` stay. If the last field of a hash expires, the key is gone too.

Redis answers with one number for each field that you named:

| Answer | Meaning |
|---|---|
| 1 | The time limit is set |
| 0 | A condition said no, and nothing changed |
| 2 | The time was already over, so Redis deleted the field |
| -2 | There is no such field, or no such key |

## example: Read and remove the time

```redis
HTTL session:7 FIELDS 2 code cart
HPERSIST session:7 FIELDS 1 code
HTTL session:7 FIELDS 1 code
```

1. `HTTL` says how many seconds are left. For `code` it is a number up to 300. For `cart` it is `-1`: this field has no time limit.
2. `HPERSIST` removes the time limit. The answer is `1`.
3. Now `HTTL` answers `-1` for `code` too. For a field that doesn't exist, the answer would be `-2`.

`HEXPIRE` can also have a condition between the time and `FIELDS`. For example, `NX` means: set the time only if the field has none yet.

## experiment: Let the code run out

In this lab, time passes only when you press a button.

:::lab hash field-ttl

1. Press "Give it a time (HEXPIRE)". What is the encoding now? Where is `code` in the picture?
2. Press "20 seconds pass". Compare the two numbers of fields.
3. Press "Read the field (HGET)". Which number changes?
4. Press "Reset", then "Give it a time (HEXPIRE)", and then "Save a new value (HSET)". What happened to the time?
5. Press "Reset" and choose "On" for the background cleaning. Give `code` a time and let 20 seconds pass.

:::reveal What you should see
1. `listpackex`. This form has a third box for each field: the end time. `code` is at the front now, because it ends first.
2. There are 3 fields in memory, but a reader gets only 2. The time of `code` is over, and Redis hasn't deleted it yet.
3. The answer is `nil`, and the number of fields in memory falls to 2. Redis noticed the old field when you asked for it, and deleted it.
4. It is gone. The new value has no time limit.
5. The field is deleted without any command from you.
:::

## concept: When does Redis delete the field?

No reader ever gets a field whose time is over. But the memory can become free a little later. There are two ways, as with whole keys:

- **When somebody asks for it.** `HGET`, `HMGET`, `HEXISTS` and `HINCRBY` delete an old field when they meet it. `HGETALL`, `HKEYS` and `HVALS` only leave it out.
- **In the background.** Several times a second, Redis looks for the hash with the field that ends first, and deletes what is over.

`HLEN` only reads a stored number. So it can count fields that are over but not deleted yet. Don't use it when you need the exact number of living fields.

## example: Save a new value and keep the time

This is the most common mistake with field expiration. Ana asks for a new code:

```redis
HSET session:7 code 9999
```

`HSET` saves the new value and **removes the time limit**. Now the code works forever. `SET` does the same with a key.

You have three ways to do it right:

- Send `HEXPIRE session:7 300 FIELDS 1 code` again after `HSET`. If your program can crash between the two, put both between [[MULTI]] and `EXEC`.
- Since Redis 8.0 one command does both: `HSETEX session:7 EX 300 FIELDS 1 code 9999`. (The terminal of this site doesn't know this one.)
- For counters, `HINCRBY` keeps the time limit. You don't have to do anything.

## performance: What it needs

- In a small hash, each field gets a third entry for its end time. This needs 10 bytes for a field with a time limit, and 2 bytes for a field without one.
- In a big hash, a field with a time limit needs at least 16 bytes more.
- The hash keeps the bigger form, also when you remove all time limits.

If all fields should end at the same moment, don't use this. One `EXPIRE` for the whole key is simpler and needs less memory.

## application: Where it fits

- **Login codes** and links for a new password, inside the session or the user.
- **Devices that are online.** Each device is a field and sends a sign of life every minute. If it stops, its field disappears.
- **Limits for one user,** for example one counter for each hour of the day.

## internals: Where the end times are

This part is for people who like to read code. You don't need it for the questions.

- `hashTypeSetExInit()` prepares the hash. A `listpack` becomes a `listpackex`: field, value, end time, and so on. The field that ends first is at the front, and the fields without a time limit come last with a 0.
- So Redis has to look only at the front to know whether something is over. `listpackExUpdateExpiry()` keeps this order.
- In a hash table, the end time is stored in the block of the field. Redis also keeps a list of these fields, in groups by time.
- `activeSubexpiresCycle()` is the background cleaning for fields. For whole keys, Redis tests a few by chance. For fields it knows which one ends first, so it doesn't have to guess.

## check: Check yourself

:::quiz
? The field `code` has 200 seconds left. You run `HSET session:7 code 9999`. What does `HTTL` say for `code` now?
- [ ] 200
- [x] -1
- [ ] -2
> HSET saves the value without a time limit. -1 means that the field is there and never ends.
? The time of a field ended a second ago, and nobody has asked for it. What do HLEN and HGETALL do?
- [ ] Both leave it out
- [x] HLEN may still count it, but HGETALL leaves it out
- [ ] Both show it until Redis deletes it
> HLEN reads a stored number. Commands that return fields look at the end time first.
? All fields of a hash should disappear at midnight. What is the best way?
- [ ] HEXPIRE for every single field
- [x] One EXPIRE or EXPIREAT for the whole key
- [ ] A new hash for every field
> A time limit for the key is one command and needs less memory.
:::

## challenge: A new code with a time limit

:::challenge hash-field-otp

## next: Names without values

You know hashes from outside and inside. Take the values away, and only the names are left. That is a set. The next lesson shows the three forms in which Redis stores one.

## refs
- src: t_hash.c hexpireGenericCommand | HEXPIRE and its relatives
- src: t_hash.c hashTypeSetExInit | Makes room for the end times
- src: t_hash.c listpackExUpdateExpiry | Keeps the field that ends first at the front
- src: expire.c activeSubexpiresCycle | The background cleaning
- doc: https://redis.io/docs/latest/commands/hexpire/ | HEXPIRE
- doc: https://redis.io/docs/latest/commands/httl/ | HTTL
- doc: https://redis.io/docs/latest/commands/hsetex/ | HSETEX
- doc: https://redis.io/docs/latest/develop/data-types/hashes/ | Hashes
