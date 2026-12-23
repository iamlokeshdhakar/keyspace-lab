---
title: What a Redis set is, and what you can do with it
minutes: 11
summary: A set is a group of values in which each value appears only once. Redis checks this for you when you add something. You can ask quickly whether a value is in the group, and how many there are. This fits likes, tags, visitors and everything else where you only need to know who or what is in it.
objectives:
- Add, find, count and remove members
- Explain why a set never counts anybody twice
- Choose between a set, a list and a hash
concepts:
- Set
- Member
- Key
- Atomic
- O(1)
---
## problem: Ana likes a photo five times

A website shows how many people like a photo. The first version uses a list and adds a name with every press on the heart:

```redis
RPUSH likes:photo7 ana
RPUSH likes:photo7 ana
LLEN likes:photo7
```

Ana pressed the heart twice, because her phone was slow. Now the photo has two likes from one person. The program could read the whole list first and look for `ana`. But with 100,000 likes that is a lot of work. And if Ana has two devices, both can look at the same moment, not find her, and add her twice.

## concept: A guest list without repeats

Think of the guest list of a party. Each name is on it once. If somebody calls again to say that they are coming, nothing changes.

A Redis **set** works like this. Each value in it is called a [[member]]. There are two rules:

- **No repeats.** If a member is already there, adding it again changes nothing.
- **No order.** There is no first and no last member. Redis can show them in any order.

As with lists and hashes, you don't create a set first. Redis creates the key with the first member, and deletes it with the last one.

## example: The first commands

```redis
SADD likes:photo7 ana ben
SADD likes:photo7 ana
SISMEMBER likes:photo7 ana
SISMEMBER likes:photo7 cleo
SCARD likes:photo7
SMEMBERS likes:photo7
SREM likes:photo7 ben
```

1. `SADD` adds two members. The answer is `2`, because both are new.
2. `SADD` with `ana` again answers `0`. She is already in the set, and nothing changes.
3. `SISMEMBER` asks whether a value is in the set. The answer is `1` for yes.
4. For `cleo` the answer is `0`, which means no.
5. `SCARD` counts the members: `2`. The name comes from "cardinality", a word for the size of a set.
6. `SMEMBERS` shows all members.
7. `SREM` removes a member. The answer `1` says how many were removed.

So the program only has to send `SADD likes:photo7 ana`. Redis looks and adds in one step. The command is [[atomic]], so two devices can't add the same name twice.

## experiment: Collect some likes

:::lab terminal set

1. Type `SADD likes:7 ana ben`, and then `SADD likes:7 ana cleo`. What are the two answers?
2. Type `SISMEMBER likes:7 dev`.
3. Type `SREM likes:7 dev`. Is that an error?
4. Type `SCARD likes:7`.
5. Type `SMOVE likes:7 likes:8 ben`, and look at both keys.

:::reveal What you should see
1. `2`, and then `1`. In the second command only `cleo` is new.
2. `0`. Dev is not in the set.
3. No. The answer is `0`, because nobody was removed.
4. `3`: ana, ben and cleo.
5. `1`. `SMOVE` takes ben out of `likes:7` and puts him into `likes:8` in one step. So he is never in both sets, and never in none.
:::

## concept: Members by chance

A shop gives a prize to three of its customers. Everybody who takes part is in the set `raffle`.

```redis
SADD raffle ana ben cleo dev eli
SRANDMEMBER raffle 2
SPOP raffle 3
```

- `SRANDMEMBER` shows members by chance. They stay in the set.
- `SPOP` takes members out by chance. So nobody can win twice.

With a minus sign, `SRANDMEMBER raffle -10` gives exactly ten answers, and the same name can come more than once.

## application: Set, list or hash?

| You need | Use |
|---|---|
| Who or what is in a group, each only once | A set |
| An order, or the same value several times | A [[list]] |
| A value for each name, for example a number of pieces | A [[hash]] |
| A place for each member, for example high scores | A [[sorted set]] |

Typical uses of a set are likes, tags, the people in a chat, and the visitors of one day. For the visitors, use one key for each day, such as `visitors:2026-12-22`, and give it a [[TTL]].

If you only need the **number** of visitors and there are millions of them, a [[HyperLogLog]] needs much less memory. But it can't tell you who they were.

## internals: What SADD does

This part is for people who like to read code. You don't need it for the questions.

- `saddCommand()` finds the key or creates a new set. `setTypeCreate()` chooses its first form.
- It calls `setTypeAdd()` for each member. This function answers 1 if the member is new, and 0 if it was already there. The command adds up these answers.
- `scardCommand()` doesn't count anything. Redis always knows the size of a set.

## check: Check yourself

:::quiz
? The set `tags` holds red and blue. You run `SADD tags blue green`. What is the answer?
- [ ] 2, because you sent two members
- [x] 1, because only green is new
- [ ] 4, because the set has four members now
> SADD answers with the number of new members. The set holds three members now.
? Somebody presses "like" on two devices at the same moment. Both send `SADD likes ana`. What does the set hold?
- [ ] ana twice
- [x] ana once
- [ ] Nothing, because the two commands disturb each other
> Redis runs one command after the other. The second one finds ana and changes nothing.
? You want to show the last ten comments, the newest first. Which type fits?
- [ ] A set
- [x] A list
- [ ] Both are equally good
> A set has no order. A list keeps the order in which you added the values.
:::

## challenge: Likes for a photo

:::challenge photo-likes

## next: How does Redis store a set?

You can add, find, count and remove members. The next lesson looks inside. Redis has three forms for a set, and the smallest one works only for numbers.

## refs
- src: t_set.c saddCommand | SADD
- src: t_set.c setTypeCreate | Chooses the first form
- src: t_set.c scardCommand | SCARD
- src: t_set.c smoveCommand | SMOVE
- doc: https://redis.io/docs/latest/develop/data-types/sets/ | Sets
- doc: https://redis.io/docs/latest/commands/sadd/ | SADD
- doc: https://redis.io/docs/latest/commands/sismember/ | SISMEMBER
- doc: https://redis.io/docs/latest/commands/spop/ | SPOP
