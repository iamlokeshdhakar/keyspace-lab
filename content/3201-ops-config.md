---
title: Configuration and dangerous commands
minutes: 12
summary: A running Redis has two sets of settings. One is in the file and one is in memory. You learn how they come apart, which settings you should decide yourself, and how to keep dangerous commands away from people who don't need them.
versions: CONFIG SET can change several settings in one command since Redis 7.0.
objectives:
- Change a setting so that it is still there after a restart
- Choose the settings that matter most
- Know which commands can harm a server
concepts:
- Setting
- Configuration file
- maxmemory
- Eviction policy
- Localhost
- ACL
---
## problem: The repair that disappeared

On a Friday night, the memory is full. Somebody types `CONFIG SET maxmemory 12gb`, and all is well.

In March, the computer restarts after an update. The memory is full again, at the old limit of 8 GB. Nobody remembers the command from Friday.

## concept: The recipe and the pot

A cook has a recipe on paper and a soup in the pot. If you add salt to the pot, the paper doesn't change. Tomorrow's soup has too little salt again.

The paper is the [[configuration file]] `redis.conf`. The pot is the running server.

| What you do | Changes the server now | Changes the file |
|---|---|---|
| `CONFIG SET` | Yes | No |
| `CONFIG REWRITE` | No | Yes |
| Change the file yourself | Only at the next start | Yes |

So a change that should stay needs both: `CONFIG SET` for now, and the file for tomorrow.

## example: Three small surprises

We tried this with a real server. Its file said `maxmemory 8gb`, and the last line was `include common.conf`. In that second file stood `maxmemory 4gb`.

```text
> CONFIG GET maxmemory
4294967296
> CONFIG SET maxmemory 10gb
OK
> CONFIG REWRITE
OK
```

1. **The last line counts.** Redis reads the file from top to bottom. The included file came last, so the limit was 4 GB and not 8.
2. **REWRITE changes only the main file.** It wrote `maxmemory 10gb` there. After the restart the limit was 4 GB again, because the included file still came last. So put `include` lines at the top.
3. **All or nothing.** `CONFIG SET maxmemory 11gb maxmemory-policy nonsense` gave an error, and the limit stayed at 10 GB, too.

If you start Redis without a file, `CONFIG REWRITE` fails: `The server is running without a config file`.

## visual: Ten lines, six bad days

:::lab operations config

1. Press "The application connects", and then "A stranger on the internet tries". Which lines count here?
2. Change `bind` to `10.0.0.5 127.0.0.1`. What happens to the stranger now?
3. Press "The data grows to 14 GB". Then set `maxmemory` to `15gb` and `appendonly` to `yes`. Why is there still trouble?
4. Press the other three days. Change the lines until all six days go well.

:::reveal What you should see
1. Both get in. The server listens everywhere (`bind`), protected mode is off, and there is no password.
2. The stranger can't connect any more. Redis doesn't listen on the public address.
3. 14 GB of data and 3 GB of copies during a save are more than the 16 GB of the machine. The limit must leave room.
4. One good answer: `aclfile` set, `protected-mode yes`, `maxmemory 12gb` with `volatile-lru`, `appendonly yes`, and a backlog of `256mb`. Also turn on `save` and `stop-writes-on-bgsave-error`, and set `enable-protected-configs no`.
:::

## application: The settings that you should decide

Most settings are fine as they are. Decide these yourself:

- **`bind`:** the addresses on which Redis listens. After the installation it is only [[localhost]]. Add the private address that your application uses, never a public one.
- **`maxmemory`:** at most 60 to 75% of the machine. The rest is for copies during a save and for connections.
- **`maxmemory-policy`:** `noeviction` for data that you need, `allkeys-lru` or `allkeys-lfu` for a pure cache.
- **`appendonly yes`:** for everything that you can't build again. On a running server that has data, turn it on with `CONFIG SET appendonly yes`, and then change the file. If you only change the file and restart, Redis looks for the log, finds none, and starts empty.
- **`repl-backlog-size`:** how much you write in a second, multiplied by the seconds that a replica may be away.

**Two settings of Linux.** The Redis documentation recommends `vm.overcommit_memory = 1`. Without it, a save can fail although there is enough memory. It also recommends to turn off "transparent huge pages", because they make a save slower and bigger.

**Keep the file in version control**, but without the passwords. Then you always know who changed what, and why.

## application: Dangerous commands

| Command | What it does |
|---|---|
| `FLUSHALL`, `FLUSHDB` | Deletes everything |
| `KEYS *` | Stops all other clients while it looks at every key |
| `MONITOR` | Shows every command of every client, also the private ones |
| `CONFIG SET`, `SHUTDOWN`, `REPLICAOF` | Change or stop the server |

Your shop needs none of them. So don't give them to the shop. The best tool for that is an [[ACL]] user, and the next lesson shows how it works.

Old guides recommend `rename-command FLUSHALL ""`. Don't use it any more. It changes the command for everybody, also for your tools. And the log and the replicas can get into trouble with a renamed command.

Some doors are closed from the beginning, for all users. `DEBUG` and `MODULE LOAD` don't work, and nobody can change `dir` or `dbfilename` while the server runs. Who controls these two can make Redis write a file in any place. Leave them closed.

:::note trap
Some settings need a restart, for example `io-threads`, `databases` and `aclfile`. `CONFIG SET` answers `can't set immutable config`.
:::

## internals: Where this is in the source code

This part is for people who like to read code. You don't need it for the questions.

- `configSetCommand()` in `config.c` first sets all new values. Then it calls the functions that make them work. If one step fails, it puts the old values back.
- `rewriteConfig()` reads the old file and changes lines where they are. So your comments stay. New settings come at the end, after the line `# Generated by CONFIG REWRITE`.
- `loadServerConfigFromString()` reads the file. An `include` line reads the other file at exactly this place.

## check: Check yourself

:::quiz
? You type CONFIG SET maxmemory 12gb. What happens after the next restart?
- [ ] The limit is 12 GB
- [x] The limit is the one from the file
- [ ] There is no limit
> CONFIG SET changes only the running server. Change the file, too.
? A file says maxmemory 8gb in line 5 and maxmemory 4gb in line 90. Which one counts?
- [ ] 8 GB, because it comes first
- [ ] Redis refuses to start
- [x] 4 GB, because it comes last
> Redis reads from top to bottom, and a later line replaces an earlier one.
? Your server has data and no append-only file. You write appendonly yes into the file and restart. What do you get?
- [ ] The data, and a new log
- [x] An empty server
- [ ] An error
> With this setting, Redis loads only the log. There is none yet. Turn it on with CONFIG SET first.
:::

## challenge: After the restart

:::challenge after-restart

## next: Who may do what?

You have seen which commands are dangerous. The next lesson shows how each program gets only the commands that it needs.

## refs
- src: config.c configSetCommand | All or nothing
- src: config.c rewriteConfig | Changes lines and keeps comments
- src: redis.conf include | Where to put an include
- src: redis.conf enable-protected-configs | dir and dbfilename
- src: redis.conf rename-command | Why you should not use it
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/config/ | The settings file
- doc: https://redis.io/docs/latest/commands/config-rewrite/ | CONFIG REWRITE
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/admin/ | Advice for running Redis
