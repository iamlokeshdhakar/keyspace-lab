---
title: "The event loop: one worker, many clients"
minutes: 12
summary: One thread in Redis serves thousands of clients. It can do that because most clients are quiet at any moment. The thread asks the operating system who has sent something, serves exactly those clients, sends the answers and asks again. This circle is called the event loop.
objectives:
- Describe one turn of the event loop
- Explain why one thread can serve thousands of clients
- Say what happens when the thread has too much to do
concepts:
- Thread
- Main thread
- Event loop
- Operating system
- Median
- Percentile
---
## problem: Ten thousand clients and one thread

Say ten thousand clients are connected to one Redis server. How can a single [[thread]] take care of all of them?

Many servers give every client its own thread. That is easy to understand, but it has a price. Each thread needs some memory. The processor also loses time whenever it switches from one thread to another. And if several threads change the same data, they have to wait for each other.

Redis does it differently, because of a simple fact. Most of the ten thousand clients are doing nothing at this moment. Only a few have just sent a command.

## concept: One waiter, many tables

Think of a waiter in a restaurant with 50 tables. The waiter doesn't stand at one table until the guests have chosen. That would take all evening. The waiter looks around, sees who has raised a hand, goes to those tables, and looks around again.

The [[main thread]] of Redis works in the same way. One turn of the [[event loop]] has four parts:

1. **Wait.** Redis asks the [[operating system]]: "Which clients have sent something?" If nobody has, Redis sleeps until something arrives. This uses almost no processor time.
2. **Serve.** For each of these clients, Redis reads the command, runs it and prepares the answer.
3. **Do small jobs.** Redis looks whether it is time for a regular job, for example deleting keys whose time is over.
4. **Send.** Redis writes the changes to the [[append-only file]], if it is on. Then it sends all answers and begins again with part 1.

Like the waiter, Redis never does two things at the same time. It finishes one command before it starts the next.

## example: Three clients in one turn

Clients A, B and C send a command at the same moment. Say reading and running take 10 µs for each of them. µs means [[microseconds|microsecond]], and 1,000 of them are 1 ms.

| Client | Waits for others | Own work | Its command is finished after |
|---|---|---|---|
| A | 0 µs | 10 µs | 10 µs |
| B | 10 µs | 10 µs | 20 µs |
| C | 20 µs | 10 µs | 30 µs |

C has to wait for A and B. Redis sends the three answers together right after that. 30 µs is far less than the time a message normally needs through the network. So nobody notices.

## visual: Watch the loop work

In the lab, each row belongs to one client, and time goes from left to right. The top row shows when the main thread runs a command.

Two numbers describe the waiting. **p50** is the time in the middle: half of the requests were quicker. **p99** says that 99 of 100 requests took at most this long. So p99 shows you the bad cases.

:::lab event-loop simple

1. Start with 4 clients. How much of its time is the main thread busy?
2. Set "Clients" to 12. What happens to p50, and to the time the main thread is busy? Remember the number at "Requests per second in this model".
3. Set "Clients" to 40. Compare "Requests per second in this model" with step 2.
4. Set "Clients" back to 4 and "Time to run one command" to 60 µs.

:::reveal What you should see
1. 40%. Most of the time in each row is the way through the network. There is almost no waiting.
2. The main thread is busy 92% of the time. p50 grows a little, from 118 to 156 µs. Redis can still handle it.
3. The requests per second stay almost the same, about 52,000. The main thread can't do more. So with more clients everybody waits longer, and p50 is now 660 µs.
4. The main thread is busy 92% of the time again, with only 4 clients. Slower commands have the same effect as more clients.
:::

## performance: What this design gives you, and what it costs

**What you get.** Two commands never run at the same time. So no command ever sees data that another command has changed only halfway. Programs with many threads need [[locks|lock]] for that, and Redis doesn't.

**What it costs.** If one command is slow, everybody waits. A command that runs for 100 ms can make every other request up to 100 ms slower. The small regular jobs start late too.

That is the most important rule for working with Redis: **keep every single command short.** [The lesson about slow commands](/learn/loop-head-of-line) shows how. [The lesson after that](/learn/loop-io-threads) shows which work Redis can give to other threads.

## internals: The loop in the source code

The loop is in the file `ae.c`. The function `aeMain()` repeats `aeProcessEvents()` until the server stops. Each call is one turn.

To find out who has sent something, Redis asks the operating system with a single question for all clients. The Linux function for this is `epoll_wait`, and the one on macOS is `kqueue`. The answer contains only the connections that are ready. So 10,000 quiet clients cost almost no time.

For each client that has sent something, the loop calls a function that ends up in `readQueryFromClient()`. From there the command goes the way that you already know.

## check: Check yourself

:::quiz
? What does the main thread do while no client sends anything?
- [ ] It asks each client in turn whether there is something new
- [x] It sleeps until the operating system reports a message, or until a regular job is due
- [ ] It writes the append-only file again
> A Redis server without work needs almost no processor time.
? Why can one thread serve ten thousand clients?
- [ ] Because it works on all of them at the same time
- [x] Because only a few of them have sent something at any moment, and each command is short
- [ ] Because each client waits for its own turn, and turns have a fixed length
> The operating system tells Redis who has sent something. Redis serves only those clients, one after another.
? The main thread is busy 100% of the time, and you connect twice as many clients. What happens?
- [ ] Redis answers twice as many requests per second
- [x] Redis answers about as many requests as before, and each client waits longer
- [ ] Redis starts a second main thread
> The thread has no free time left. More clients only make the line longer.
:::

## challenge: Wait in line

:::challenge last-in-line

## next: What wakes the loop up

You have seen how one thread serves everybody. The next lesson looks at one turn in slow motion: what wakes the loop up, and when Redis does its regular jobs.

## refs
- src: ae.c aeMain | The loop
- src: ae.c aeProcessEvents | One turn
- src: networking.c readQueryFromClient | Where a command comes in
- src: server.c beforeSleep | The work before each wait
- src: ae_epoll.c aeApiPoll | How Redis asks Linux
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/optimization/latency/ | One thread for all clients, and what makes it slow
