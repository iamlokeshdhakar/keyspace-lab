---
title: "Member expiration: a TTL inside a set"
minutes: 12
summary: Since Redis 8.12 a single member of a set can have its own time limit. The command SADDEX adds a member and sets its time in one step. If you add it again before the time is over, the time starts again. So a set can always hold only the people who are online now.
versions: New in Redis 8.12. On older versions, use a sorted set, as this lesson shows. This lesson follows the source code and the docs. It was not tried on a real server.
objectives:
- Keep a set whose members disappear by themselves
- Choose between SADD, SEXPIRE and SADDEX
- Do the same with a sorted set on an older version
concepts:
- TTL
- Set
- Member
- Lazy expiration
- Active expiration
- Sorted set
---
## problem: Who is online right now?

A chat shows who is online. Each app sends a sign of life every 30 seconds, and the server saves it:

```redis
SADD online ana
```

But when Ana closes the app, nobody tells the server. So she stays in the set forever. `EXPIRE online 60` doesn't help, because it would delete everybody at once. Each member needs its own time.

## concept: Add a member with a time

You know this from fields in a hash. Since Redis 8.12 it also works for the members of a set:

```redis
SADDEX online EX 60 MEMBERS 1 ana
```

- `online` is the key.
- `EX 60` is the time: 60 seconds.
- `MEMBERS 1 ana` says: now comes one member, and its name is `ana`.

If Ana isn't in the set, Redis adds her with 60 seconds. If she is already there, her time starts again. So this one command is a complete sign of life. When no sign comes for 60 seconds, Ana is gone.

The answer is `1` if something has changed.

Three more commands work like the ones for fields:

| For members | For fields | What it does |
|---|---|---|
| `SEXPIRE online 60 MEMBERS 1 ana` | `HEXPIRE` | Gives a time to a member that is already there |
| `STTL online MEMBERS 1 ana` | `HTTL` | Says how many seconds are left. -1 means no limit, -2 means not there |
| `SPERSIST online MEMBERS 1 ana` | `HPERSIST` | Removes the time limit |

## experiment: Signs of life

In this lab, time passes only when you press a button. The members are user numbers.

:::lab set member-ttl

1. Look at the encoding. Then press "Give it a time (SEXPIRE)". What is the encoding now?
2. Press "5 seconds pass", and then "Add it again (SADD)". Does the time of `101` start again?
3. Now press "Add it with a time (SADDEX)". And now?
4. Press "20 seconds pass" and compare the two numbers of members.
5. Press "Is it there? (SISMEMBER)". Which number changes?

:::reveal What you should see
1. First it is an intset, a row of numbers. It has no place for an end time. So the set becomes a `listpackex`: member, end time, member, end time.
2. No. 5 seconds are left, as before. `SADD` doesn't change the time of a member that is already there.
3. Yes. Now 10 seconds are left again.
4. There are 3 members in memory, but a reader gets only 2. The time of `101` is over, and Redis hasn't deleted it yet.
5. The answer is 0, and the number of members in memory falls to 2.
:::

## concept: SADD is not a sign of life

This is easy to get wrong, because sets and hashes do the opposite:

- `HSET` on a field **removes** its time limit.
- `SADD` on a member that is already there **keeps** its time limit, and doesn't start it again.

So if your program sends `SADD online ana` every 30 seconds, Ana still disappears when her first 60 seconds are over. Use `SADDEX` each time.

Redis deletes old members in the same two ways as old fields: when somebody asks for them, and in the background. `SCARD` only reads a stored number. So it can count members whose time is over.

## application: The same with a sorted set

Redis before 8.12 doesn't have these commands. A [[sorted set]] can do the job too. Each member has a number there, and you use the time as this number. Say it is second 5000 now:

```redis
ZADD online 5000 ana
ZREMRANGEBYSCORE online -inf 4940
ZCARD online
```

1. `ZADD` saves `ana` with the time of her last sign of life. If she is already there, the number changes.
2. `ZREMRANGEBYSCORE` removes everybody whose last sign is from second 4940 or before. `-inf` means "from the smallest number".
3. `ZCARD` counts who is left.

Your program has to do the cleaning itself. If it forgets, the set only grows. But this way can do more: it knows **when** each person was last there. The next module is about sorted sets.

## example: When you combine such sets

What happens to the times when you save an answer as a new set?

| Command | The member in the new set gets |
|---|---|
| `SINTERSTORE` | The nearest end time from all sets |
| `SUNIONSTORE` | The latest end time from all sets |
| `SDIFFSTORE` | The end time from the first set |

A set in which the member has no time limit doesn't count here. So if `ana` lives forever in one set and has 60 seconds in the other, she has 60 seconds in the new set, also with `SUNIONSTORE`.

`SMOVE` takes the time of a member along.

## performance: What it needs

A set of 100 user numbers with four digits needs about 250 bytes. With a time for every member it needs about 1,600 bytes, because each end time alone takes 10 bytes.

One time limit is enough to change the form of the whole set. A set with 400 numbers is an intset. When one member gets a time, it becomes a hash table, because a small block may have only 128 members. And the set keeps this form, also when you remove the time again.

If all members should disappear at the same moment, use one `EXPIRE` for the key. It is simpler and needs less memory.

## internals: Where the end times are

This part is for people who like to read code. You don't need it for the questions.

- `setTypeConvertToExpireEncoding()` prepares a set for end times. If the members fit into one block, it becomes a `listpackex`. The member that ends first is at the front.
- Otherwise it becomes a hash table, in which an entry can carry a time.
- `saddexCommand()` adds the members and sets their time. With `MNX` it works only if none of the named members is there yet, and with `MXX` only if all of them are.
- `activeSubexpiresCycle()` cleans in the background. It is the same function as for fields in a hash.

## check: Check yourself

:::quiz
? `ana` is in the set with 10 seconds left. Which command gives her a full minute?
- [ ] SADD online ana
- [x] SADDEX online EX 60 MEMBERS 1 ana
- [ ] SPERSIST online MEMBERS 1 ana
> SADD keeps the old time, and SPERSIST removes the time limit completely.
? SCARD says 12, and SMEMBERS shows 10 names. What is the reason?
- [ ] SMEMBERS shows only some of the members
- [x] The time of two members is over, and Redis hasn't deleted them yet
- [ ] Two members are in the set twice
> SCARD reads a stored number. SMEMBERS looks at the end time of each member.
? You need to show how long ago each person was last online. What fits best?
- [ ] A set with SADDEX
- [x] A sorted set with the time as the number
- [ ] A set and EXPIRE for the key
> A set only knows who is there. The sorted set also stores the time of the last sign of life.
:::

## challenge: Two signs of life

:::challenge set-online-now

## next: Sets with an order

You have now seen everything about simple sets. If each member gets a number and Redis keeps them in order, you have a sorted set. The next lesson shows the clever chain that keeps it sorted.

## refs
- src: t_set.c saddexCommand | Adds members and sets their time
- src: t_set.c sexpireGenericCommand | SEXPIRE and its relatives
- src: t_set.c setTypeConvertToExpireEncoding | Makes room for the end times
- src: expire.c activeSubexpiresCycle | The background cleaning
- doc: https://redis.io/docs/latest/commands/saddex/ | SADDEX
- doc: https://redis.io/docs/latest/commands/sexpire/ | SEXPIRE
- doc: https://redis.io/docs/latest/develop/data-types/sets/ | Sets, with a part about member expiration
- doc: https://redis.io/docs/latest/commands/zremrangebyscore/ | ZREMRANGEBYSCORE
