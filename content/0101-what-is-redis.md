---
title: What is Redis?
minutes: 11
summary: Redis is a program that keeps data in memory, so that other programs can read and change it very quickly. Every piece of data has a name. Redis also knows what kind of data it is, for example a text or a list, and can change it for you in one step.
objectives:
- Say in one sentence what Redis is
- Read and save a value with GET and SET
- Explain how two programs can delete each other's changes, and how Redis prevents it
concepts:
- Redis
- Client
- Key
- Value
- Memory
- Lost update
---
## problem: A list that had to change all the time

In 2009 a programmer called Salvatore Sanfilippo ran a service that showed website owners who was visiting their site at that moment. For every website he needed the last few thousand page views, with the newest first.

His database kept its data in tables on a [[disk]]. Every page view meant several slow steps: add a row, find the oldest row and delete it, and write it all to the disk. With many websites and many visitors, the database could not keep up.

So he wrote a small [[server]] that kept the list in [[memory]]. It could do two things very quickly: add a value at the front of the list, and cut off the end. That small server became Redis.

## concept: Names and values

Redis works like a shared notebook for programs. A program writes something under a name, and any other program can read it by that name. The name is called the **key**, and the data is called the **value**.

```redis
SET user:1 John
GET user:1
```

- `SET user:1 John` saves the text `John` under the key `user:1`.
- `GET user:1` asks for it. Redis answers `"John"`.

The colon in `user:1` has no special meaning. People use it to keep names tidy: "the user with number 1".

Three things make Redis special:

- **It keeps everything in memory.** Memory is much faster than a disk. Redis also saves its data to disk, but only so that it can load it again after a restart.
- **It knows different kinds of data.** A value can be a text, but also a list, a group without repeats or a list of high scores. You will meet them all in this course.
- **It does one thing at a time.** Redis finishes one [[command]] before it starts the next. So no program ever sees a change that is only half done. This is called [[atomic]].

## example: The list of page views

With Redis, the page views of website number 42 need two commands:

```redis
LPUSH visits:42 "/pricing"
LTRIM visits:42 0 4999
```

- `LPUSH` adds `/pricing` at the front (the "L" means left) of the list `visits:42`.
- `LTRIM` keeps only the values from position 0 to position 4999. Counting starts at 0, so that is the newest 5,000. Redis throws the rest away.

The quotes around `/pricing` are not needed here. You need them only when a text has a space in it.

## visual: Two servers, one list

A busy website often runs on two servers. Here, server A and server B both save page views in the same list. Try three ways to do that.

:::lab visits

1. Keep "Read the whole list, then write it back". Press A, then B, then A, then B. Look at "Visits lost".
2. Choose "The same, but check for changes first" and press the same buttons.
3. Choose "A Redis list" and press the buttons in any order.
4. Set "Visits to keep" to 1000 and press "Record 100 visits at once" in each design. Compare "Data sent".

:::reveal What you should see
1. One visit is lost, and nobody got an error. A and B both read the old list. A saved its list, and then B saved an older list over it. This is called a **lost update**.
2. No visit is lost. The store sees that the list has changed and refuses B. But B has to start again, so it has to send more messages.
3. No visit is lost, and nobody has to repeat anything.
4. The first two designs send the whole list there and back for every visit. The Redis list only sends the new visit.
:::

## internals: Why the Redis list is safe

In the first design, the list is changed on server A or B. Between reading and writing there is a gap, and somebody else can change the list in that gap.

With `LPUSH`, the list never leaves Redis. Redis itself adds the new value, in a [[function]] called `pushGenericCommand()`. Redis runs one command at a time, so nothing else can happen in the middle.

`LTRIM` is a second command. Another program may add a visit between the two. That is no problem here: the next `LTRIM` still leaves the newest 5,000.

## application: What people use Redis for

| You want to keep | For example | Type of value in Redis |
|---|---|---|
| The answer to a slow question, for a short time | The front page of a news site | String that disappears after a minute |
| A number that many programs count up | Likes on a video | String with a number, and the command `INCR` |
| The latest things | The last ten orders | List |
| Several facts about one thing | A user's name, city and age | Hash |
| A group without repeats | Everyone who liked a photo | Set |
| Things in order of a number | High scores in a game | Sorted set |

The data in this table has four things in common. Many programs use it, it changes often, you know its name when you need it, and it is small enough for memory.

## performance: What you pay for the speed

- **All data must fit in memory.** Memory costs more than disk space, and there is less of it. The normal, free version of Redis can't move old data to the disk to make room. [A later lesson](/learn/where-redis-fits) helps you to calculate how much you need.
- **The network still takes time.** Finding a value takes Redis a tiny moment. Sending the question and the answer over the network usually takes much longer. That is why it helps to ask less often and to send less, as you saw in the lab.

## check: Check yourself

:::quiz
? Two servers read the same list, add a visit and write the whole list back. Both get "saved". What can have happened?
- [ ] Nothing bad, because both got "saved"
- [x] One visit is gone, because the second server wrote an older list over the first
- [ ] The list now has the same visit twice
> "Saved" only means that the list was written. Nobody checked whether it was still up to date.
? INCR adds 1 to a number. A thousand clients send INCR at the same time. Why is no count lost?
- [ ] Each client has its own copy of the number
- [x] Redis runs one command at a time, so each INCR finishes before the next one starts
- [ ] Redis waits until all clients agree
> No INCR can get in the middle of another one.
? When does Redis read your data from the disk?
- [ ] When nobody has used a key for a while
- [ ] When the memory is full
- [x] When it starts
> The files on disk are there to fill the memory again after a restart. While Redis runs, it answers from memory.
:::

## challenge: Keep the last five

:::challenge keep-last-five

## next: What is inside the server?

You know what Redis does: it keeps named data in memory and does one command at a time. The next lesson opens the server and shows which part does which job.

## refs
- src: t_list.c pushGenericCommand | LPUSH and RPUSH
- src: t_list.c ltrimCommand | LTRIM
- src: server.c call | Every command runs through here, on the main thread
- doc: https://redis.io/docs/latest/develop/get-started/faq/ | Why Redis keeps its whole dataset in memory
- doc: https://redis.io/docs/latest/develop/data-types/ | All data types
- doc: https://redis.io/docs/latest/develop/use-cases/ | Use cases with worked examples
- doc: https://gist.github.com/antirez/6ca04dd191bdb82aad9fb241013e88a8 | The first version of Redis, published by its author
