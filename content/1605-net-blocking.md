---
title: Commands that wait
minutes: 11
summary: BLPOP and similar commands wait inside Redis until there is something to do. Only the client waits, not the server. Redis serves the client that has waited longest. A waiting client keeps its connection, so give such clients connections of their own.
versions: BLMOVE came with Redis 6.2 and BLMPOP with 7.0. The older BRPOPLPUSH does the same as BLMOVE for one case.
objectives:
- Explain why a waiting client doesn't stop the others
- Say which client gets the next job
- Avoid losing a job when a worker crashes
concepts:
- Blocking command
- List
- Connection pool
- Transaction
- Consumer group
---
## problem: "Anything new? Anything new?"

Twenty workers get their jobs from a list. Each asks with `LPOP jobs`. If the list is empty, it sleeps for 100 ms and asks again.

At night there are no jobs. But Redis still answers 200 questions in a second, always with "nothing". And when a job comes, it may wait up to 100 ms until somebody asks.

Can Redis just tell a worker when there is something to do?

## concept: The client waits, the server doesn't

Yes, with a [[blocking command]]. `BLPOP jobs 30` takes the first job, like `LPOP`. If the list is empty, the client waits for up to 30 seconds. With 0 it waits without an end.

In a doctor's waiting room you don't ask every minute whether it's your turn. You sit down, and somebody calls you. The doctor works with other patients in the meantime.

Redis does the same. It notes that this client waits for `jobs`, and goes on with the next client. As soon as somebody adds a job, Redis gives it to the waiting client.

| Command | Waits for |
|---|---|
| `BLPOP`, `BRPOP` | an element in a list |
| `BLMOVE` | an element, and moves it to another list |
| `BZPOPMIN`, `BZPOPMAX` | an element in a sorted set |
| `XREAD BLOCK`, `XREADGROUP BLOCK` | a new entry in a stream |

## visual: Three workers and one list

:::lab network blocking

1. Press `BLPOP` for worker-2 and then for worker-1. Add one job. Who gets it?
2. Let all three wait. Press "Add three jobs".
3. Let one worker wait. Press "Add and remove a job in a transaction".
4. Choose "5 seconds", let a worker wait, and press "1 second later" five times.

:::reveal What you should see
1. worker-2, because it has waited longest.
2. Each worker gets one job, in the order in which they began to wait.
3. Nobody gets a job. Redis looks at the waiting clients only after the whole [[transaction]].
4. The worker gets the answer `(nil)`. This means: the time is over, and there was nothing.
:::

## example: Don't lose the job

`BLPOP` takes the job out of the list. If the worker crashes a second later, the job is gone.

`BLMOVE` is safer. It moves the job to a second list in the same step:

```redis
BLMOVE jobs working LEFT RIGHT 0
# ... the worker does the job ...
LREM working 1 "job:17"
```

If the worker crashes, the job is still in `working`. Another program looks there now and then, and puts old jobs back.

Streams go one step further. With a [[consumer group]], Redis itself remembers who has which entry until the worker confirms it. The lessons on streams show how.

## application: Connections for waiting clients

A client that waits can't use its connection for anything else. If it sends another command on it, this command waits too.

- **Use a separate connection for each worker that waits.** If ten workers share a [[connection pool]] of ten, no connection is left for normal commands.
- **Set the time limit of your library higher** than the time in `BLPOP`. If the library gives up after 5 seconds and `BLPOP` waits for 30, you get errors although nothing is wrong.
- **Choose a time instead of 0,** for example 30 seconds. Then the worker notices sooner that a connection is dead, and it can stop cleanly.
- **`blocked_clients`** in `INFO clients` shows how many clients are waiting.

:::note trap
"Blocking" can mean two different things. `BLPOP` blocks only its own client. A slow command such as `KEYS *` blocks the whole server. The next module is about those.
:::

## internals: A list of waiting clients for each key

This part is for people who like to read code. You don't need it for the questions.

- `blockForKeys()` in `blocked.c` puts the client at the end of a list. There is one such list for each key that somebody waits for.
- When a command adds to this key, `signalKeyAsReady()` only makes a note.
- After the command has finished, `handleClientsBlockedOnKeys()` goes through the notes. It serves the clients from first to last, as long as there are elements.
- Redis keeps the end times sorted. So it only has to look at the earliest one, even if thousands of clients wait.

Inside a transaction or a Lua script, `BLPOP` doesn't wait. If the list is empty, it answers `(nil)` at once.

## check: Check yourself

:::quiz
? Clients A, B and C wait for jobs, in this order. Somebody sends RPUSH jobs x y. What happens?
- [x] A gets x, B gets y, and C goes on waiting
- [ ] C gets x and B gets y
- [ ] A gets both
> Redis serves the client first that has waited longest. Each gets one element.
? A client waits in BLPOP. What do the other clients notice?
- [ ] They have to wait too
- [x] Nothing, Redis goes on with their commands
- [ ] They get an error
> Redis only makes a note and then works for the others.
? A worker crashes right after BLPOP. Where is the job?
- [ ] Back in the list
- [ ] In a list of failed jobs
- [x] Gone
> BLPOP has taken it out. BLMOVE or a stream with a consumer group keeps it safe.
:::

## challenge: Who gets which job?

:::challenge blpop-order

## next: The fastest question is no question

A waiting client wants to hear about new data. The next lesson uses the same idea for reading: the program keeps a copy, and Redis tells it when the copy is out of date.

## refs
- src: blocked.c blockForKeys | Notes who waits for what
- src: blocked.c signalKeyAsReady | A write only makes a note
- src: blocked.c handleClientsBlockedOnKeys | Serves the waiting clients in order
- src: timeout.c handleBlockedClientsTimeout | Looks at the earliest end time first
- doc: https://redis.io/docs/latest/commands/blpop/ | BLPOP
- doc: https://redis.io/docs/latest/commands/blmove/ | BLMOVE, and queues that lose nothing
