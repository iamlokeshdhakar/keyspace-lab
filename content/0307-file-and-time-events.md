---
title: File events and time events
minutes: 13
summary: The event loop reacts to two kinds of events. A file event says that a client has sent something, or that there is room to send an answer. A time event says that it is time for a regular job. Both are handled by the same thread, so a slow command also delays the regular jobs.
versions: The rules are the same from 7.0 to 8.12. Newer versions accept at most 10 new connections in a row, so that many new clients at once don't hold up the others.
objectives:
- Tell a file event from a time event
- Put the parts of one turn in order
- Explain what the setting hz does, and why you rarely change it
concepts:
- Event loop
- File event
- Time event
- Timer
- Socket
- Operating system
- Append-only file
---
## problem: Who does the cleaning?

A key gets a time limit of 60 seconds. After that nobody asks for it again. Yet its memory becomes free some time later. Who deletes it?

And Redis saves a snapshot, closes dead connections and makes tables bigger, although no client has asked for that. But only one thread works with the data, and you know that it is busy with the clients. So when does it do all this?

## concept: Two reasons to wake up

The [[event loop]] sleeps until something happens. That "something" is called an event, and there are two kinds:

| | [[File event]] | [[Time event]] |
|---|---|---|
| It says | "This connection is ready" | "It is time" |
| Who notices it | The [[operating system]] | Redis itself, by looking at the clock |
| Example | A client has sent a command | 100 ms have passed since the last cleaning |
| How often | Whenever clients are active | Again and again, after a fixed time |

The name "file event" sounds strange. In Linux, a network connection is handled like an open file. So "something happened on a connection" is an event on a file. It has nothing to do with the files on your disk.

Think of a cook in a small kitchen. The cook works on the orders that come in. There is also a kitchen clock: when it rings, the cook looks into the oven. It is the same person for both.

## concept: Three kinds of file events

A file event always belongs to one connection, called a [[socket]]:

- **Somebody wants to connect.** Redis has a special socket on its [[port]] that only waits for new clients. An event on it means that a new client is there.
- **A client has sent something.** Redis reads the bytes and runs the command, if it is complete.
- **There is room to send.** Redis needs this event only when an answer was too big to send at once. When the client has read a part, Redis sends the next one.

## concept: The regular jobs

The most important time event starts the function `serverCron()`. It normally runs 10 times a second. Its jobs are, for example:

- delete keys whose time is over
- make tables bigger or smaller, a little at a time
- look whether it is time to save a snapshot
- look for clients that are quiet for too long, or that have too big buffers
- check the connection to the replicas

Each job does only a little each time. Many of them also have a time limit. So the clients hardly notice them.

## visual: Turn the loop by hand

In this lab the loop moves only when you press the filled button. Its text says what comes next.

:::lab turn

1. Press "Client A sends a command" and "Client B sends a command". Then press the filled button four times. When do the clients get their answers?
2. Press "Client A sends a command" and "Look for work". Now press "Client C sends a command". Go on for four more presses. What about client C?
3. Go on until the loop waits again. Press "100 ms pass" and "Client B sends a command", and then go through one turn. What comes first, the client or the regular job?
4. Go on until the loop waits, and press "Look for work" when nothing has happened.

:::reveal What you should see
1. Both get their answer in the last part of the same turn. The commands ran one after the other, but the answers go out together.
2. Client C came too late for this turn. Redis asked for new messages only at the beginning. C is served in the next turn.
3. The client. Redis serves the clients first and then looks at the regular jobs.
4. Redis sleeps on. No turn begins, and almost no processor time is used.
:::

## example: A slow command and a late job

`serverCron()` ran at 0 ms. It should run again after 100 ms. At 95 ms a client sends a command that runs for 400 ms.

| Time | What happens |
|---|---|
| 0 ms | `serverCron()` runs |
| 95 ms | The slow command starts |
| 100 ms | `serverCron()` is due, but the thread is busy |
| 495 ms | The command is finished. Now `serverCron()` runs |
| about 595 ms | `serverCron()` runs again |

Two things are worth remembering:

- A time event never interrupts a command. "In 100 ms" means "in 100 ms or later".
- The missed runs are not repeated. Redis counts the next 100 ms from the end of the last run. So the jobs don't pile up.

## application: The setting hz

`hz` says how often per second Redis does its regular jobs. The normal value is 10. You can ask for it with `CONFIG GET hz`.

With a higher value, Redis finds expired keys and quiet clients sooner. But it also uses more processor time, even when no client sends anything. The advice in the settings file of Redis is to stay at 100 or below, and most servers never need another value than 10.

You also don't have to change it for many clients. With more than about 2,000 connections, Redis raises the number by itself for as long as it is necessary (`dynamic-hz`).

If something in your program must happen at an exact moment, don't rely on these jobs. An expired key, for example, is hidden from clients at the right time. But Redis may delete it from memory later. [The lesson about expired keys](/learn/expiration-lazy-active) shows how that works.

## internals: One turn in the source code

`aeProcessEvents()` in `ae.c` does one turn. It is short, and you can read it in this order:

1. It calls `beforeSleep()`. This writes the append-only file and sends the answers of the last turn. In the code a turn begins here. The lab shows it at the end, and in a circle that is the same.
2. `usUntilEarliestTimer()` calculates how long Redis may sleep: until the next time event.
3. `aeApiPoll()` asks the operating system and sleeps. It ends when a client sends something or when the time is over. On Linux it uses `epoll_wait`, and on macOS `kqueue`.
4. For each file event it calls the function that belongs to it, for example `readQueryFromClient()`.
5. `processTimeEvents()` runs the time events that are due. The function returns the number of milliseconds until it wants to run again. `serverCron()` returns `1000/server.hz`.

Redis has very few time events. So they are in a simple list, and Redis looks through all of them each time.

## check: Check yourself

:::quiz
? A client sends a command. What kind of event is that?
- [x] A file event
- [ ] A time event
- [ ] Both
> The operating system reports that a connection has data. Redis handles a connection like a file.
? A command runs for 300 ms. What happens to a regular job that is due in the middle of it?
- [ ] It interrupts the command
- [x] It runs after the command
- [ ] A second thread runs it at the right time
> There is one thread for both, and it finishes the command first.
? serverCron runs 10 times a second and takes 5 ms this time. When does it run again?
- [ ] 95 ms after its end
- [x] About 100 ms after its end
- [ ] At once
> Redis counts from the end of the last run.
:::

## challenge: Put one turn in order

:::challenge turn-order

## next: What happens to the data

You know the whole way of a command, and the loop that moves everything. Module 4 looks at the data itself and starts with the simplest kind of value, the string.

## refs
- src: ae.c aeProcessEvents | One turn
- src: ae.c processTimeEvents | The time events that are due
- src: ae.c usUntilEarliestTimer | How long Redis may sleep
- src: ae_epoll.c aeApiPoll | How Redis asks Linux
- src: server.c serverCron | The regular jobs
- src: server.c beforeSleep | The work before each wait
- doc: https://redis.io/docs/latest/operate/oss_and_stack/reference/internals/internals-rediseventlib/ | The event library of Redis
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/config/ | The settings file, with hz
