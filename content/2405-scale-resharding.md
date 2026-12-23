---
title: When more servers don't help
minutes: 10
summary: A cluster can move slots, but it can't divide a key. If one server is busy because of many keys, moving some slots helps. If it's busy because of one key, no number of servers helps. So first find out who makes the work, the slot or the key.
versions: CLUSTER SLOT-STATS came with Redis 8.2, and HOTKEYS with 8.6. In older versions there is redis-cli --hotkeys.
objectives:
- Decide whether moving slots will help before you start
- Find the busiest slot and the busiest key
- Choose the right solution for each case
concepts:
- Hash slot
- Hot key
- Hash tag
- Shard
- Cluster
---
## problem: One of five is red

Four servers. Three are at 30%, and one is at 100%. You add a fifth and share the slots again. An hour later, the new one is at 25%. And the red one is still red.

The slots were shared equally, before and after. But the work wasn't in the slots. It was in **one key**: the match of the evening, which everybody wants to see.

## concept: What can move?

Imagine a moving company. It can carry boxes to another flat. But it can't saw a piano in half. In a cluster, the boxes are the slots, and one key is a piano.

| What is busy? | Does it help to move slots? |
|---|---|
| All servers are equally busy | Yes, add servers |
| Some slots with many busy keys | Yes, share these slots better |
| One slot, because many keys have the same [[hash tag]] | No, they always travel together. Choose a finer tag |
| One key | No. It is just as busy on the next server |

It's the same with memory. A list with 30 GB doesn't get smaller because you have more servers.

## example: Who makes the work?

Go from the outside to the inside: which server, which slot, which key?

**Which slot?** Since Redis 8.2, every server can count for each slot. First turn it on with `cluster-slot-stats-enabled yes`:

```redis
CLUSTER SLOT-STATS ORDERBY CPU-USEC LIMIT 5
```

- If the first five are about equal, there are many busy slots. Move some of them.
- If the first one is ten times as busy as the second, look inside this slot.

**Which key?** `HOTKEYS` counts it on a running server. [This lesson](/learn/perf-hotkeys) shows how.

We didn't run these two commands on a server, because our test server is older. They follow the official docs and the source code.

## visual: Try to solve it with money

There are 4 primaries, and 40% of all commands go to one key.

:::lab growth hotkey

1. How busy is the busiest main thread? Press "Twice as many primaries" twice. You pay for four times as many servers now.
2. Press "Reset". Set "Busy key: answered from the program's own memory" to 90%.
3. Press "Reset". Set "Busy key: stored under so many names" to 4, and then to 8.
4. Leave it at 8, and set "How many of them read" to 20%.

:::reveal What you should see
1. 165% at the start, and still 131% with 32 servers. The busy key alone needs 120%.
2. 68%, without a single new server.
3. 84% with 4 names. With 8 names it's 96%, so it's worse: there are only 4 primaries, and each change has to be made 8 times.
4. 243%. If a key is changed a lot, copies make it much worse.
:::

## application: The right solution

**One key that everybody reads:**

- keep it in the memory of your program for a second, or
- store it under several names, like `page:{1}` and `page:{2}`.

**One counter that everybody changes:** split it into ten, and add them up when you read.

[The lesson about hot keys](/learn/problem-hot-keys) shows all of them step by step.

**A hash tag that is too popular:** `{shop}` puts everything into one slot. `{shop:order:9001}` doesn't.

**Many busy slots:** move them. But `redis-cli --cluster rebalance` only makes the *number* of slots equal. It doesn't know which ones are busy. So choose the slots yourself. Or give a server fewer slots with `--cluster-weight`.

:::note trap
Moving slots is work for a server that already has too much to do. So don't begin at 100%. Begin at 70%, in a quiet hour, and in small parts.
:::

## application: Ask in this order

1. Is it one key? Then don't touch the cluster. Change the program.
2. Is it one hash tag? Choose a finer one.
3. Are only some slots busy? Move these.
4. Is everything busy? Now add servers.

Splitting and copying make a program more complicated for ever. So do it only for the few keys that need it, and write down which ones they are.

## internals: One key, one slot

This part is for people who like to read code. You don't need it for the questions.

`keyHashSlot()` gives one number for one name, and there is no way around that. The counters for each slot are in `cluster_slot_stats.c`. They cost a little time for every command, so they are normally off.

## check: Check yourself

:::quiz
? One key gets half of all reads. You go from 4 to 8 primaries. What happens to the busiest server?
- [ ] It has half as much to do
- [x] It loses some other keys, but the busy one stays
- [ ] The busy key is shared between two servers
> One key is always in one slot, and on one primary.
? A counter gets 200,000 INCR in a second and is read once a minute. What fits best?
- [x] Split it into several counters, and add them up when you read
- [ ] Copy it to all servers
- [ ] Add replicas
> The problem is the changes. Copies and replicas make more changes, not fewer.
? The five busiest slots of a server are about equally busy. What helps?
- [ ] Nothing
- [x] Move some of them to another server
- [ ] A finer hash tag
> The work is in several slots, so it can be shared.
:::

## challenge: Will more servers help?

:::challenge more-servers

## next: Two people, one account

Your system can grow now, and it survives failures. But can two programs change the same number at the same moment without a mistake? [The next module](/learn/tx-multi) is about that.

## refs
- src: cluster.h keyHashSlot | One name, one slot
- src: cluster_slot_stats.c clusterSlotStatsCommand | The work of each slot
- src: redis.conf cluster-slot-stats-enabled | Normally off
- doc: https://redis.io/docs/latest/commands/cluster-slot-stats/ | CLUSTER SLOT-STATS
- doc: https://redis.io/docs/latest/commands/hotkeys/ | HOTKEYS
