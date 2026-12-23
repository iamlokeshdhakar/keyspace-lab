---
title: Combining sets
minutes: 11
summary: Redis can compare whole sets for you. It finds the members that are in all sets, in any set, or only in the first one. You can read the answer or save it as a new set. So your program doesn't have to load the sets and compare them itself.
objectives:
- Use SINTER, SUNION and SDIFF
- Say when the order of the sets matters
- Save an answer as a new set, and use it for the next step
concepts:
- Set
- Member
- Intersection
- Union
- Difference
---
## problem: Who can come to the party?

You plan a party. Some guests like tea, some like cake, and one of them is ill. Three questions come up. Who likes both? Who must be invited at all? Who likes tea, but not cake?

Your program could read all names with `SMEMBERS` and compare them. For a few guests that is fine. For a website with 100,000 names in each set, all of them would travel over the network, only to find ten that match. Redis has the sets already, so let Redis compare them.

## concept: Three questions about two sets

Here are two small sets. `tea` holds the guests who like tea, and `cake` holds the guests who like cake:

```redis
SADD tea ana ben cleo
SADD cake ben cleo dev
```

| Question | Command | Answer | Name |
|---|---|---|---|
| Who likes both? | `SINTER tea cake` | `ben`, `cleo` | Intersection |
| Who likes at least one of them? | `SUNION tea cake` | `ana`, `ben`, `cleo`, `dev` | Union |
| Who likes tea, but not cake? | `SDIFF tea cake` | `ana` | Difference |

For the first two questions, the order of the sets doesn't matter. For `SDIFF` it does: `SDIFF cake tea` answers `dev`. The first set is the one that you start from. The other sets are taken away from it.

## visual: Look at each member

:::lab set combine

1. Look at the table with "In all sets (SINTER)". Why is `ana` not in the answer?
2. Choose "In any set (SUNION)". How often does `ben` come in the answer?
3. Choose "Only in the first (SDIFF)", and then "cake first". What changes?
4. Press "Ben is ill" and choose "In all sets (SINTER)". Who is in the answer now? Is that the question you wanted to ask?
5. Press "Use numbers and not names". What happens to the encodings?

:::reveal What you should see
1. `ana` is in `tea`, but not in `cake`. She would have to be in every set.
2. Once, although he is in both sets. An answer is a set too, so it has no repeats.
3. With `tea` first the answer is `ana`. With `cake` first it is `dev`.
4. Only `ben`, because he is in all three sets: `tea`, `cake` and `ill`. The question was probably "who likes both and is **not** ill?". That needs two steps, and the next section shows them.
5. All sets hold only whole numbers now, so all of them are an intset, and the answer too.
:::

## example: Save the answer and go on

Each command has a form that saves the answer as a new set and tells you how many members it has. Its name ends with `STORE`, and the name of the new set comes first.

**An example with two steps.** You want to invite the guests who like both, but nobody from the set `ill`:

```redis
SADD ill ben
SINTERSTORE invited tea cake
SDIFFSTORE invited invited ill
SMEMBERS invited
```

1. `SINTERSTORE invited tea cake` saves `ben` and `cleo` in the new set `invited`. The answer is 2.
2. `SDIFFSTORE invited invited ill` starts from `invited`, takes away everybody in `ill`, and saves the result in `invited` again. The answer is 1. You may use the same name for the new set and for a set that you read.
3. `SMEMBERS` shows who is left. It is only `cleo`.

Two things to know:

- If the answer has no members, there is no new key. A key with the old name is deleted.
- The new set replaces whatever was stored under this name before. Redis doesn't ask.

## application: Which of these documents may I open?

A page shows 50 documents. The set `allowed:ana` holds the documents that Ana may open. You could save the 50 documents in a set and use `SINTER`. But there is a simpler way:

```redis
SADD allowed:ana doc1 doc3 doc9
SMISMEMBER allowed:ana doc1 doc2 doc3
```

`SMISMEMBER` asks about several members with one command. It answers with one number for each of them: 1, 0, 1. So Ana may open `doc1` and `doc3`, but not `doc2`. For 50 documents that is 50 checks, one message to the server and no extra set.

## application: Tags and filters

A shop saves the products for each tag: `tag:red`, `tag:shoes`, `tag:sale`. A customer chooses "red" and "shoes":

```redis
SADD tag:red 11 12 13
SADD tag:shoes 12 13 14
SINTER tag:red tag:shoes
```

The answer is 12 and 13. With each filter that the customer adds, you add one set to the command. For a search in texts or for ranges of prices, Redis has other tools. But for simple tags, sets are often enough.

In a [[cluster]], the data is shared between several servers. A command with several sets works only if all of them are on the same server. You can arrange that with the names of the keys, and the lessons of module 22 show how.

## internals: One function for two commands

This part is for people who like to read code. You don't need it for the questions.

- `sunionDiffGenericCommand()` does the work of `SUNION`, `SDIFF` and their `STORE` forms. For a union it adds every member to a temporary set. This set throws away the repeats.
- `sinterGenericCommand()` does `SINTER`. It needs no temporary set when it only sends the answer. It sends each shared member at once and fills in the number of members at the end.
- The `STORE` forms put the temporary set under the new name.

## check: Check yourself

:::quiz
? What does SDIFF tea cake answer?
- [x] The members of tea that are not in cake
- [ ] The members of cake that are not in tea
- [ ] The members that are in only one of the two sets
> The first set is the one you start from. Everything that is in the other sets is taken away from it.
? `red` holds 1 2 3, and `blue` holds 3 4. How many members does SUNION red blue have?
- [ ] 5
- [x] 4
- [ ] 1
> The answer is 1, 2, 3 and 4. The 3 is in both sets, but an answer has no repeats.
? You run SINTERSTORE both a b, and the two sets share nothing. What happens to the key `both`?
- [ ] It holds an empty set
- [x] It doesn't exist afterwards, even if it existed before
- [ ] It keeps its old members
> Redis has no empty sets. The command answers 0 and deletes an old key with this name.
:::

## challenge: Friends in common

:::challenge mutual-friends

## next: Is that a lot of work?

You can now combine sets. With small sets, all of this is quick. But what if one set has five million members? The next lesson shows which commands are cheap, which are expensive, and why.

## refs
- src: t_set.c sinterGenericCommand | SINTER and SINTERSTORE
- src: t_set.c sunionDiffGenericCommand | SUNION, SDIFF and their STORE forms
- doc: https://redis.io/docs/latest/commands/sinter/ | SINTER
- doc: https://redis.io/docs/latest/commands/sunion/ | SUNION
- doc: https://redis.io/docs/latest/commands/sdiff/ | SDIFF
- doc: https://redis.io/docs/latest/commands/sdiffstore/ | SDIFFSTORE
- doc: https://redis.io/docs/latest/commands/smismember/ | SMISMEMBER
