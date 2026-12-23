---
title: "MOVED: the key lives on another server"
minutes: 11
summary: A server in a cluster never passes your command on. If it doesn't have the slot, it answers MOVED with the right address. Good clients keep a copy of the slot table, so they ask the right server at once and see a redirect only when something has changed.
versions: The same in every version.
objectives:
- Say what a client has to do after MOVED
- Explain why clients keep a copy of the slot table
- Know what your library does for you, and what it doesn't
concepts:
- Cluster
- Slot table
- Redirect
- Client library
- Hash slot
---
## problem: Six doors, one key

Your program wants to read `user:1`. The cluster has three primaries. Which one has the key?

It can calculate the slot: 10778. But which server has this slot today? Yesterday it was server B. Maybe somebody has added a server since then.

## concept: "Not here, go there"

A client may ask any server. If the server doesn't have the slot, it answers with a [[redirect]]:

```text
(error) MOVED 10778 10.0.0.2:6379
```

In words: "Slot 10778 lives at 10.0.0.2. Please go there."

The server doesn't fetch the value for you. Think of a big office. You knock on the wrong door, and somebody says: "That's room 12." They don't walk there for you, because then they couldn't do their own work.

A good client does two things after `MOVED`:

1. It sends the command again, to the right server.
2. It **corrects its [[slot table]]**, so that it knows it next time.

So most commands go to the right server at once.

## example: See it with redis-cli

These are real answers from our test cluster. Without `-c`, `redis-cli` shows you the redirect:

```text
$ redis-cli -p 7401 SET user:1 Ana
(error) MOVED 10778 127.0.0.1:7402
```

With `-c` it goes there by itself:

```text
$ redis-cli -c -p 7401
127.0.0.1:7401> GET user:1
-> Redirected to slot [10778] located at 127.0.0.1:7402
"Ana"
127.0.0.1:7402>
```

Look at the last line: now you are connected to another server.

## visual: An old table

:::lab cluster slots

1. Press "Save 10 keys". Press the key `user:1` and read the conversation. Does the client know the right server?
2. Press "Add a server" and "Share the slots equally". Look at "The client's slot table".
3. Press `user:2`, which is on server D now. Read what B answers.
4. Press `user:2` again.

:::reveal What you should see
1. Yes. It goes to B at once.
2. It's out of date. Nobody tells the client that something has moved.
3. The client asks B first, and B answers `MOVED` with server D. Then the client asks D. That's two round trips and not one.
4. It asks D at once. The client has learned it.
:::

## application: What your library does for you

A cluster client does this work for you:

- **At the start** it asks one server for the whole table, with `CLUSTER SLOTS` or the newer `CLUSTER SHARDS`. So give it several addresses: one of them may be down.
- **It has connections to every primary.** With 6 primaries and 10 connections for each, that's 60 for every copy of your program. Remember this when you set [maxclients](/learn/problem-connections).
- **It takes [pipelines](/learn/net-pipelining) apart.** Each server gets its own part.
- **After `MOVED`,** most clients don't correct only one slot. They fetch the whole table again, because where one slot has moved, there are usually more.

But this is still your job:

- **Keys that belong together** need a [hash tag](/learn/cluster-slots).
- **Errors during a failover.** For some seconds, a part of the keys can't be reached.

:::note trap
Use a normal client for a cluster, and it works in your first test, for a third of the keys. For the others you get `MOVED` as an error. If you see this word in your log files, your program uses the wrong kind of client.
:::

## performance: What a redirect costs

One redirect is one more trip through the network. In one data center that's about half a millisecond, so once in a while it doesn't matter.

But a client without a table would ask the wrong server very often. With three primaries, two of three guesses are wrong. With ten primaries, nine of ten.

Watch the number of `MOVED` answers with `INFO errorstats`. After you have moved slots, it goes up for a short time. If it always stays high, a client doesn't keep its table.

## internals: Where the answer comes from

This part is for people who like to read code. You don't need it for the questions.

Before every command with a key, `processCommand()` calls `getNodeByQuery()`. It calculates the slot of each key and looks into the table of this server. If the slot belongs to somebody else, `clusterRedirectClient()` writes the answer `MOVED`.

The same function also finds keys from different slots. Then the answer is `CROSSSLOT`.

A replica has all the keys of its primary. But it answers `MOVED` too, even for reads. Only after the command `READONLY` does it answer reads itself. Then the values [may be a bit old](/learn/replication-lag).

## check: Check yourself

:::quiz
? A client gets MOVED 7000 B from server A. Next, it needs a different key from slot 7000. Which server should it ask first?
- [ ] A, as before
- [x] B
- [ ] Any server
> MOVED means that the whole slot belongs to B now. The client has corrected its table.
? Why doesn't server A simply fetch the value from B for you?
- [ ] It isn't allowed to talk to B
- [x] It would do the work of others, and each request would take longer
- [ ] It does, but only for reads
> In Redis, the client goes to the right server itself. This keeps the servers simple and quick.
? Your log file is full of MOVED errors. What is the most likely reason?
- [ ] The cluster is broken
- [ ] The memory is full
- [x] The program uses a client that doesn't know clusters
> A cluster client handles MOVED by itself. You would never see it.
:::

## challenge: Count the requests

:::challenge count-moved

## next: What if the slot is on its way?

`MOVED` is for a slot that has already moved. But moving takes time, and people use the keys in the meantime. For this there is a second answer.

## refs
- src: cluster.c getNodeByQuery | Finds the server for a command
- src: cluster.c clusterRedirectClient | Writes MOVED and CROSSSLOT
- src: server.c processCommand | The check before every command
- doc: https://redis.io/docs/latest/operate/oss_and_stack/reference/cluster-spec/ | Redirects in detail
- doc: https://redis.io/docs/latest/commands/cluster-shards/ | CLUSTER SHARDS
