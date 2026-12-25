---
title: ae.c line by line
minutes: 12
summary: The file ae.c is only 549 lines long, but all clients depend on it. It holds the event loop. You read one turn of this loop in the real code, and learn why one slow function stops everybody.
versions: 8.12.1 repaired an error in the event loop. With more than 1,024 connections, new clients with TLS could hang.
objectives:
- Explain one turn of the loop with the real code
- Say what happens before and after the sleep
- Name the rules for every function that the loop calls
concepts:
- Event loop
- File event
- Time event
- Main thread
- Socket
---
## problem: Who decides when to sleep?

You know the [event loop](/learn/event-loop-basics) from the outside. One thread looks after all clients. When nobody wants anything, it sleeps.

But how long may it sleep? If it sleeps too long, a job comes too late. If it never sleeps, it uses 100% of a processor for nothing. Somewhere in the code, this is decided.

## concept: The night porter

A night porter in a hotel sleeps in a chair. Two things wake them up: the bell, when a guest comes, and the alarm clock, for the round at three o'clock.

The [[event loop]] knows the same two things:

| | [[File event]] | [[Time event]] |
|---|---|---|
| Like | The bell | The alarm clock |
| Happens when | A client sends something | A time has come |
| Kept in | `events[]`, a numbered row | A simple list |
| Example | `readQueryFromClient()` reads a command | `serverCron()` does the regular jobs |

Each [[socket]] has a number. So the entry for number 57 is `events[57]`, and Redis doesn't have to search.

## visual: One turn

:::lab source ae-process-events

1. Go through the steps. What decides how long the server may sleep?
2. How long did it really sleep, and why?
3. What happens before the sleep, and what directly after it?

:::reveal What you should see
1. The next timer. It is in 40 ms, so the server may sleep for 40 ms at most.
2. Only 3 ms. Two clients sent something, and Linux woke the server up.
3. Before: `beforeSleep()` writes the append-only file and sends the answers. After: `afterSleep()` looks at the clock.
:::

## example: A timer sets itself again

At the end of the turn, Redis looks at the timers. This is the heart of it:

```c
retval = te->timeProc(eventLoop, id, te->clientData);
te->refcount--;
processed++;
now = getMonotonicUs();
if (retval != AE_NOMORE) {
    te->when = now + (monotime)retval * 1000;
} else {
    te->id = AE_DELETED_EVENT_ID;
}
```

In simple words: call the function of the timer. It answers with a number. The number says in how many milliseconds it wants to run again. `AE_NOMORE` means: "never again, delete me."

`serverCron()` answers `1000/server.hz`. With `hz 10`, this is 100 ms.

Look at `now`. Redis reads the clock after the function has ended. So if a job takes 30 ms, the next one begins 100 ms after its end. A slow job makes itself later, but the jobs never pile up.

## concept: Before the sleep

`beforeSleep()` is in `server.c`. In every turn, it does some work for all clients together. Two steps are important for you:

1. It writes the new changes into the append-only file.
2. Then it sends the answers to the clients.

This order is a promise. With `appendfsync always`, a client gets its `OK` only when the change is on the disk.

It also makes Redis quick. If a client has sent 100 commands at once, all 100 answers can go out together.

## application: Three rules for every function

1. **Never wait.** There is one [[main thread]]. While your function waits, no client gets an answer. This is also true for a Lua script or a module.
2. **You may add and remove events, also your own.** So Redis never deletes a timer while it runs. It only marks it, and deletes it in a later turn.
3. **Don't keep an address of `events[]`.** When many clients connect, the row gets bigger and moves to another place. The old address is then wrong. In `ae.c`, you find the comment `Refresh in case of resize` at this place. The error that 8.12.1 repaired was of this family: the loop read outside of this row.

## performance: How long is a turn?

`INFO stats` has two numbers: `eventloop_duration_sum` and `eventloop_cycles`. Divide the first by the second, and you get the time of an average turn.

- **Many clients and a long turn:** this is normal. There is much to do in each turn.
- **Few clients and a long turn:** one command or one job is slow. Look into the slow log.

Even a server without clients wakes up `hz` times in a second, for `serverCron()`. So it always uses a little of the processor.

## internals: Four ways to wait

This part is for people who like to read code. You don't need it for the questions.

The function `aeApiPoll()` does the waiting. There are four versions of it, because every operating system has its own way: `ae_epoll.c` for Linux, `ae_kqueue.c` for macOS and BSD, `ae_evport.c` for Solaris, and `ae_select.c` for all others. When Redis is built, one of them is chosen.

If a socket is readable and also writable, Redis reads first. Then the answer can go out in the same turn. The flag `AE_BARRIER` turns this around, for connections where something must be on the disk in between.

## check: Check yourself

:::quiz
? The next timer is in 40 ms, and a client sends a command after 3 ms. When does Redis wake up?
- [x] After 3 ms
- [ ] After 40 ms
- [ ] After 43 ms
> The timer sets only the longest time. A client can always wake the server up earlier.
? serverCron should run every 100 ms. Once it takes 30 ms. When does the next run begin?
- [ ] 70 ms after its end
- [x] 100 ms after its end
- [ ] At once, because it is late
> Redis reads the clock after the function has ended, and adds 100 ms.
? Why does Redis write the append-only file before it sends the answers?
- [ ] The disk is faster than the network
- [ ] It doesn't matter
- [x] A client should hear OK only after its change was given to the log
> The order in beforeSleep() keeps this promise.
:::

## next: From a name to a function

A client has woken the server up, and Redis has read a command. The next lesson shows how the name `GET` becomes a function, and what is around it.

## refs
- src: ae.c aeProcessEvents | One turn
- src: ae.c processTimeEvents | The timers
- src: ae.c aeCreateFileEvent | Where events[] gets bigger
- src: server.c beforeSleep | The work before the sleep
- src: ae_epoll.c aeApiPoll | Waiting on Linux
- doc: https://redis.io/docs/latest/operate/oss_and_stack/reference/internals/internals-rediseventlib/ | Notes about the event loop
