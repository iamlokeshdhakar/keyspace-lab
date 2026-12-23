---
title: A queue that loses no job
minutes: 13
summary: A list can be a line of jobs. One program adds jobs at the back, and others take them from the front. If a program takes a job with LPOP and then crashes, the job is lost. LMOVE takes the job and writes it into a second list in the same step, so it can be found again.
versions: The replies were tried on a Redis 7.0.15 server. LMOVE exists since Redis 6.2. Older programs use RPOPLPUSH, which does nearly the same. Redis 8.10 added LMOVEM, which can move several values at once.
objectives:
- Build a queue with RPUSH and LPOP, and say where it can lose a job
- Use LMOVE and LREM so that no job gets lost
- Prepare a program for a job that comes twice
concepts:
- Queue
- Worker
- List
- Atomic
- Process
---
## problem: The email that nobody sent

A shop sends an email for each order. That takes a second, and the customer shouldn't wait for it. So the website writes the job into a list and answers at once. Another program, called a [[worker]], takes the jobs from the list and sends the emails.

One evening the computer with the worker restarts in the middle of its work. The next day a customer calls: the email never came. The list is empty, and no program shows an error.

Where did the job go?

## concept: The dangerous moment after LPOP

A simple [[queue]] needs only two commands:

```redis
RPUSH mails:todo m1
LPOP mails:todo
```

The website adds a job at the back. The worker takes the oldest one from the front.

`LPOP` does two things in one step: it gives the job to the worker, and it removes the job from Redis. From this moment on, only the worker knows the job. If it crashes now, nobody knows that there ever was one.

You need a second place where the job is written down while somebody works on it.

## concept: Move the job, don't just take it

`LMOVE` takes a value out of one list and puts it into another one. Both happen in one [[atomic]] step, so the job is never in between:

```redis
LMOVE mails:todo mails:doing LEFT RIGHT
```

The four parts after the name are:

- `mails:todo` is the list that gives a job.
- `mails:doing` is the list that gets the job.
- `LEFT` says where Redis takes the job: from the front of the first list.
- `RIGHT` says where Redis puts it: at the back of the second list.

The answer is the job, for example `"m1"`. Now the worker sends the email. The job is still in Redis, in `mails:doing`.

When the work is done, the worker removes the job:

```redis
LREM mails:doing 1 m1
```

`1` means: remove the value one time, starting at the front. `m1` is the value. The answer is `(integer) 1`, because one value was removed.

Think of a workshop with two boards, "To do" and "In work". A worker moves a card from one board to the other, and takes it down only when the work is finished. If somebody goes home ill, everybody can see the card on the second board.

## visual: Play the worker

Here you are the worker. Type the commands and look at the keys below the terminal.

:::lab terminal queue

1. Type `RPUSH mails:todo m1 m2 m3`. These are three emails.
2. Take the first one in the simple way: `LPOP mails:todo`. Imagine that you crash now. Look at the keys. Where is `m1`?
3. Take the next one safely: `LMOVE mails:todo mails:doing LEFT RIGHT`. Imagine that you crash again. Where is `m2`?
4. Put it back at the front of the line: `LMOVE mails:doing mails:todo RIGHT LEFT`.
5. Take it again with the command from task 3, and finish it with `LREM mails:doing 1 m2`.

:::reveal What you should see
1. The answer is 3, and there is one key.
2. Nowhere. Only `m2` and `m3` are left. The email `m1` is lost.
3. In `mails:doing`. The crash didn't lose it.
4. `mails:todo` holds `m2` and `m3` again, in the right order. The key `mails:doing` is gone, because it is empty.
5. `LREM` answers 1. Only `m3` still waits.
:::

## application: Who puts the lost job back?

Redis doesn't know that a worker has crashed. It only sees a value in a list. So a second program has to look into `mails:doing` now and then, for example every minute.

But how does it know whether a job is old, or whether somebody is working on it right now? The list doesn't store the time. There are two simple ways:

- **Remember what you saw.** The second program keeps the jobs of its last look. If a job is still there after several minutes, it puts it back into `mails:todo`.
- **A list for each worker.** Worker 7 uses `mails:doing:7`. When worker 7 starts again, it first looks into its own list and finishes what is there.

The second way is easy, but it needs one more idea: what if worker 7 never comes back? Then another program must know which workers exist, and clean up after them.

## application: A job can come twice

Look at this moment: the worker has sent the email, but it crashes **before** `LREM`. The job is still in `mails:doing`. Somebody puts it back, and the customer gets the same email twice.

You can't avoid this completely. With this queue, a job is never lost, but it may run more than once. So write the work in a way that a second time does no harm:

- **Give each job a number,** and write down which numbers are finished. `SET mail:sent:m1 1 NX EX 86400` answers `OK` only the first time.
- **Set a result, don't add to it.** "The order is paid" can be written twice. "Add 10 euros" can't.

Also make each job unique. `LREM` removes a job by its content. If two jobs have exactly the same text, it can't tell them apart. A number in the job solves that too.

## example: Waiting without asking all the time

What should a worker do when the list is empty? It could ask again and again, a hundred times a second. That is work for nothing.

The command `BLMOVE` waits:

```redis
BLMOVE mails:todo mails:doing LEFT RIGHT 5
```

The B stands for "blocking", and `5` means: wait for up to 5 seconds. If a job comes in this time, the worker gets it at once. If not, the answer is `(nil)`, and the worker asks again. Other clients can go on working in the meantime. For the simple queue, `BLPOP` does the same.

This course has a lesson of its own about waiting commands. It comes later. The simulated server on this site doesn't know them yet.

## performance: How much can a queue take?

`RPUSH` and `LMOVE` work at the ends, so they are quick, however long the line is. `LREM` is different: it searches. But `mails:doing` has only the jobs that are in work, usually one for each worker. So the search is short.

Watch the length of the line with `LLEN mails:todo`. If it grows and grows, the workers are too slow, and you need more of them. A list that grows without an end fills the memory of the server.

And remember: the jobs are in memory. If Redis itself crashes, the newest jobs can be lost, unless the [[append-only file]] is on. [The lesson about this file](/learn/aof-write-path) shows how.

## application: List or stream?

A list is a good queue when each job is for one worker, and when a simple solution is enough.

A [[stream]] can do more by itself. It remembers which worker has which job and since when, and several groups can read the same entries. If you find yourself building all this around a list, use a stream.

## check: Check yourself

:::quiz
? A worker takes a job with LPOP and crashes. Where is the job?
- [x] It is lost
- [ ] It is back at the front of the list
- [ ] Redis keeps it for a while
> LPOP removes the job in the same step. After that, only the worker had it.
? A worker takes a job with LMOVE and crashes before it is finished. Where is the job?
- [ ] It is lost
- [ ] It is back in the first list
- [x] It is in the second list, and another program can put it back
> LMOVE writes the job into the second list in the same step. It stays there until somebody removes it.
? Why should a job do no harm when it runs twice?
- [ ] Because Redis sends each job to two workers
- [x] Because a worker can crash after the work, but before it removes the job
- [ ] Because LMOVE copies the job
> Then the job looks unfinished, and another program puts it back into the line.
:::

## challenge: Build a queue that loses no job

:::challenge reliable-queue

## next: Fields with names

You can build a safe line of jobs, and you know why lists are quick at the ends. The next lesson is about hashes, which store fields with names. A small hash also uses a listpack, and that saves a lot of memory.

## refs
- src: t_list.c lmoveCommand | LMOVE
- src: t_list.c lremCommand | LREM and its count
- src: t_list.c blmoveCommand | BLMOVE, the command that waits
- doc: https://redis.io/docs/latest/commands/lmove/ | LMOVE, and how to build a safe queue with it
- doc: https://redis.io/docs/latest/commands/lrem/ | LREM and its count
- doc: https://redis.io/docs/latest/commands/blmove/ | BLMOVE
- doc: https://redis.io/docs/latest/develop/data-types/lists/ | Lists, with a part about blocking commands
