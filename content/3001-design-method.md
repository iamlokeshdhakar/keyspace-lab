---
title: From a requirement to a data model
minutes: 14
summary: Don't begin with commands. Begin with questions and numbers. Then decide what may get lost, choose keys and types, and write down the commands. Before you build it, try to break your design on paper. This lesson does all of this for one real example.
objectives:
- Turn a vague wish into questions with numbers
- Go from questions to keys and commands in six steps
- Find mistakes on paper, before you write code
concepts:
- Data structure
- Source of truth
- Sorted set
- Hash
- TTL
---
## problem: "Show who is watching"

You have a site with video lessons. Your boss wants two new things:

- Each lesson shows how many people are watching it right now.
- If you come back, the video goes on at the second where you stopped.

It's tempting to open a terminal and begin with `SET`. Half an hour later you have five kinds of keys, and nobody knows which ones can be deleted.

## concept: Six steps

An architect doesn't begin with the bricks. They ask first: how many people live here, and what do they do all day? Do it the same way:

1. **Questions.** What do people want to know, how often, and how new must the answer be?
2. **Truth.** Which data may get lost? Where is the copy that lasts?
3. **Keys and types.** One kind of key for each question.
4. **Commands.** Write down the exact commands for each read and each write.
5. **Attack.** What if it happens twice, at the same time, or stops in the middle?
6. **Numbers.** How much memory, how many commands, and what stops the growth?

Often a later step sends you back to an earlier one. On paper this costs minutes. With a finished system it costs weeks.

## example: Steps 1 and 2: questions and truth

Each player sends a message every 30 seconds: "I'm still here, at second 311." With 50,000 people watching, that's about 1,700 messages in a second.

| Question | How often? | How new? |
|---|---|---|
| Save the place in the video | 1,700 in a second | Half a minute old is fine |
| Where did I stop? | Once for each page | My own last message |
| How many watch lesson 7? | On every page | About a minute old is fine |

**What may get lost?** The number of people is worth nothing a minute later. So it needs to be only in Redis.

The place in the video is more important. A job copies it from Redis to the database every few minutes. The database is the [[source of truth]]. If Redis loses everything, people jump back a few minutes. Write this sentence down, and let somebody agree to it.

## visual: Steps 3 to 5 for the number of people

How do you count people who are watching? The first idea is a counter: `INCR` when somebody comes, and `DECR` when somebody goes. The second idea is a [[sorted set]] with the time of the last message for each person.

:::lab watching

1. Press "Somebody opens the lesson" three times. Are both numbers right?
2. Press "A laptop runs out of battery". Then press "Wait 30 seconds" twice. Which number is right now?
3. Press "The first message comes twice". What happens to the counter, and what to the sorted set?
4. Press "Stop the clean-up job", then "A laptop runs out of battery", and then "Wait 30 seconds" twice. Is the number of the sorted set still right?

:::reveal What you should see
1. Yes, both say 3.
2. The sorted set says 2, and that's right. The counter still says 3. The laptop could not say goodbye, so nobody sends `DECR`. The counter never gets right again.
3. The counter goes up by one, although nobody new has come. `ZADD` only writes the same person again.
4. Yes. `ZCOUNT` asks for the last 60 seconds, so old members don't count. They only need memory until somebody cleans up.
:::

So the sorted set wins. It repairs itself, because every message says the whole truth: "I'm here, now." The counter only says "one more".

## example: Step 4: all keys and commands

| Question | Key | Type |
|---|---|---|
| Where did I stop? | `pos:42`, one for each person | [[Hash]]: lesson number and second |
| How many watch lesson 7? | `watching:7`, one for each lesson | Sorted set: person, and the time of the last message |

A message from person 42 becomes four commands [in one trip](/learn/net-pipelining):

```text
HSET pos:42 7 311
EXPIRE pos:42 7776000                      # 90 days
ZADD watching:7 1760000000 42
EXPIRE watching:7 120
```

The page needs two:

```text
HGET pos:42 7
ZCOUNT watching:7 1759999940 +inf          # since 60 seconds ago
```

And once in a minute, a job cleans up:

```text
ZREMRANGEBYSCORE watching:7 -inf 1759999940
```

## application: Step 5: try to break it

Take your list of commands and ask four mean questions:

- **What if it comes twice?** All four commands write the same again. Nothing changes.
- **What if two things happen at once?** One person watches on two devices. The last message wins. That's what people expect.
- **What if it stops in the middle?** Then the place is saved, but the person isn't counted for 30 seconds. That's harmless, so you need [no transaction](/learn/tx-multi).
- **What if a job doesn't run?** The number stays right, and `EXPIRE` removes the lessons that nobody watches.

If one of the answers hurts, go back to step 3.

## performance: Step 6: three numbers

You don't need exact numbers here. You must know whether it's 90 MB or 90 GB.

```text
50,000 people in one sorted set:   about 1 MB   (5 MB in Redis 7.0)
one person with 8 places:          88 bytes
a million people:                  about 90 MB

1,700 messages * 4 commands  =  about 7,000 commands in a second
```

One small server is enough. The memory comes from the simulator on this site, and it agrees with the rules of Redis 8.12. A real 7.0 server gave 96 bytes for the hash.

One danger is left: a lesson that everybody opens at the same time. All its messages go to one key, so [more servers don't help](/learn/problem-hot-keys). With these numbers, it's no problem. But write it down.

**Then measure.** Put a thousand real things into a test server and ask `MEMORY USAGE`. If the result is twice as high as your number, find out why before you go on.

## check: Check yourself

:::quiz
? Why is INCR and DECR a bad way to count people who are watching?
- [ ] INCR loses changes when two people come at once
- [x] Many people leave without a message, and nothing repairs the number
- [ ] A counter can't be deleted
> Batteries run out and connections break. Then DECR never comes.
? The job that removes old members stops. What does the page show?
- [x] The right number, because ZCOUNT looks only at the last minute
- [ ] A number that gets higher and higher
- [ ] Nothing
> The job is only there for the memory, not for the right answer.
? Which question comes before the choice of the types?
- [ ] Which library do we use?
- [ ] How do we name the servers?
- [x] What may get lost, and where is the copy that lasts?
> The answer decides whether Redis may have the only copy.
:::

## challenge: Build the number of viewers

:::challenge design-watching

## next: A whole system

You can use the same six steps for everything that you build. On the page [Projects](/system-design), you find a complete system with all its mistakes and repairs. And the next module is about a question that comes up in many designs: how do you make sure that only one program does a job?

## refs
- src: t_zset.c zcountCommand | Counts a range without reading all members
- src: t_hash.c hsetCommand | Changes one field, and the others stay
- src: expire.c expireGenericCommand | Each message gives the key a new end
- doc: https://redis.io/docs/latest/develop/data-types/compare-data-types/ | Which type for what?
- doc: https://redis.io/docs/latest/commands/zcount/ | ZCOUNT
- doc: https://redis.io/docs/latest/commands/zremrangebyscore/ | ZREMRANGEBYSCORE
- doc: https://redis.io/docs/latest/commands/memory-usage/ | MEMORY USAGE
