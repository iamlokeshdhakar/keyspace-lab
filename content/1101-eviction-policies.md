---
title: "When memory is full: eviction"
minutes: 11
summary: You can tell Redis how much memory it may use. When it reaches this limit, there are two possibilities. Redis can refuse new data with an error, or it can delete old keys to make room. A setting decides which of the two happens, and which keys go first. Without this setting, Redis refuses new data.
versions: The two rules with lrm came with Redis 8.6, so older servers have eight rules and not ten.
objectives:
- Say what happens to a new key when the memory is full
- Read the name of a rule
- Predict which key goes under each rule
concepts:
- maxmemory
- Eviction
- Eviction policy
- TTL
- LRU
- LFU
- LRM
---
## problem: The cache that stopped accepting data

A cache ran well for weeks. Then, from one minute to the next, every `SET` failed with this error:

```text
(error) OOM command not allowed when used memory > 'maxmemory'.
```

`OOM` means "out of memory". Reading still worked. What had happened? The team had set the limit, with the setting [[maxmemory]]. But nobody had told Redis what to do at the limit. Without that, Redis deletes nothing and refuses new data.

## concept: Delete old keys, or refuse new ones

When Redis deletes a key to make room, this is called [[eviction]]. It is not the same as expiry:

- **Expiry:** the time of a key is over. You said in advance that it may go.
- **Eviction:** the memory is full. Redis deletes a key that you might still want.

The setting `maxmemory-policy` holds the rule. There are ten rules, and most of the names have two parts. An example is `volatile-lru`.

**The first part says which keys Redis may delete:**

| First part | Which keys |
|---|---|
| `allkeys-` | All keys |
| `volatile-` | Only keys that have a [[TTL]] |

**The second part says which of them goes first:**

| Second part | Short for | The key that goes first |
|---|---|---|
| `lru` | least recently used | The one that nobody has used for the longest time |
| `lfu` | least frequently used | The one that is used rarely |
| `lrm` | least recently modified | The one that nobody has written for the longest time. Reading doesn't count |
| `random` | | Any key |
| `ttl` | time to live | The one with the shortest time left. There is only `volatile-ttl` |

The tenth rule is `noeviction`. Redis deletes nothing and refuses every command that could need more memory. All other commands still work. This is the rule if you don't choose one.

## example: Three keys, one has to go

A news site has these three keys. The memory is full. Which one does Redis delete? (With only three keys, Redis can look at all of them.)

| Key | Last used | Last written | How often used | TTL |
|---|---|---|---|---|
| `front-page` | 1 minute ago | 3 hours ago | very often | 20 minutes left |
| `user:7` | 40 minutes ago | 40 minutes ago | sometimes | 60 minutes left |
| `report` | 5 minutes ago | 5 minutes ago | twice | none |

| Rule | What Redis deletes | Why |
|---|---|---|
| `allkeys-lru` | `user:7` | Nobody has used it for 40 minutes |
| `allkeys-lfu` | `report` | It was used only twice |
| `allkeys-lrm` | `front-page` | It was written 3 hours ago. That people read it doesn't count |
| `volatile-ttl` | `front-page` | It has the shortest time left |
| `volatile-lru` | `user:7` | `report` has no TTL, so it is safe. Of the other two, `user:7` was unused for longer |
| `noeviction` | nothing | New data is refused |

You choose the limit and the rule with `CONFIG SET`. Both work at once, without a restart:

```redis
CONFIG SET maxmemory 2gb
CONFIG SET maxmemory-policy allkeys-lfu
```

## experiment: Fill the memory and see which key goes

The server in this lab has room for 12 keys, and 8 are there already. Keys with a dashed border have a TTL.

:::lab eviction

1. Press "Add a key" four times. The memory is full now. Press it once more. Which key is gone, and why?
2. Change the rule to `noeviction`. The lab repeats your steps with the new rule. What is different?
3. Change the rule to `allkeys-random`. Is the same key gone as in step 1?

:::reveal What you should see
1. The key `a` is gone. It was the oldest, and nobody had used it since.
2. All old keys are still there, and the new key `m` was refused.
3. Probably not. With this rule, Redis takes any key, however new it is. With only 12 keys it can also be the same one by chance.
:::

## application: Which rule should you choose?

- **A cache:** `allkeys-lru` is a good start. `allkeys-lfu` is better if the same keys are popular for a long time. [A later lesson](/learn/eviction-lfu) compares the two.
- **A database, where nothing may disappear:** `noeviction`. Watch the memory, and set an alarm long before the limit.
- **All keys are used equally often:** `allkeys-random`. It needs the least work.
- **Data that is worth less when it gets old, for example prices:** `allkeys-lrm`.

## internals: When Redis checks the memory

This part is for people who like to read code. You don't need it for the questions.

- If there is a limit, `processCommand()` calls `performEvictions()` before each command. This function deletes keys until `used_memory` is below the limit.
- Then the command runs. It can bring the memory over the limit again, and the next command cleans up. So Redis can be a little above the limit for a short time.
- Redis sends each deletion to the replicas and to the append-only file, as `DEL` or `UNLINK`. So all copies lose the same keys.

## check: Check yourself

:::quiz
? The limit is reached, and nobody has chosen a rule. A client sends SET with a new key. What happens?
- [ ] Redis deletes the oldest key
- [x] The client gets an OOM error
- [ ] Redis stops
> The default is noeviction. Redis deletes nothing and refuses new data. Reading still works.
? What does the name `volatile-ttl` say?
- [x] Only keys with a TTL may go, and the one with the shortest time left goes first
- [ ] All keys may go, and the oldest goes first
- [ ] Every key gets a TTL
> The first part says which keys may go. The second part says which of them goes first.
? The rule is allkeys-lrm. A key was written a week ago and is read every second. Is it safe?
- [ ] Yes, because it is used all the time
- [x] No, because only writing counts for this rule
- [ ] Yes, because it is older than the others
> lrm deletes the key that nobody has written for the longest time.
:::

## challenge: Which key has to go?

:::challenge which-key-goes

## next: Keys that must stay

Some rules look only at keys with a TTL. The next lesson shows when this helps, when it goes wrong, and how to protect one single key.

## refs
- src: evict.c performEvictions | Deletes keys until there is room
- src: config.c maxmemory_policy_enum | The names of all ten rules
- src: server.c processCommand | Checks the memory before each command
- doc: https://redis.io/docs/latest/develop/reference/eviction/ | Eviction and all rules
- doc: https://redis.io/docs/latest/commands/config-set/ | CONFIG SET
