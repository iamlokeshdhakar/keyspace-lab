---
title: Change the settings of a server
minutes: 14
summary: Redis works without any settings, because each one has a normal value. You can change them in a text file before the start, or with the command CONFIG SET while the server runs. A change with CONFIG SET is gone after a restart, unless you also write it to the file. Some settings decide who can reach your data, so this lesson shows how to keep strangers out.
versions: The answers in this lesson are from Redis 7.0.15. The messages and the normal values are the same in the source code of 8.12.2.
objectives:
- Read a setting, change it, and keep the change after a restart
- Say which value wins when a setting stands in several places
- Explain why a Redis server must not be open to everybody
concepts:
- Setting
- Configuration file
- maxmemory
- Protected mode
- ACL
- Firewall
---
## problem: The limit that came back

A server has 4 GB of memory, and Redis needs more and more of it. Somebody types `CONFIG SET maxmemory 2gb`, and everything is fine. A week later the computer restarts. Now Redis has no limit again, and nobody knows why.

The change was right, but it was made in only one of two places.

## concept: Three places for a setting

A [[setting]] can come from three places:

1. **From Redis itself.** Every setting has a normal value. For example, the normal [[port]] is 6379.
2. **From the settings file.** It is a text file, usually called `redis.conf`. Redis reads it once, when it starts.
3. **From the line that starts the server.** What you type behind `redis-server` counts more than the file.

So if the file says `port 6379`, this server still uses port 7000:

```bash
redis-server /path/to/redis.conf --port 7000
```

While the server runs, there is also the command `CONFIG SET`. It changes the value that Redis uses at this moment.

## example: A small settings file

```conf
# only this computer may connect
bind 127.0.0.1 -::1
port 6379
# save the data to disk from time to time
save 3600 1 300 100 60 10000
# use at most 100 MB for data
maxmemory 100mb
```

Each line has the name of a setting and then its value. A line that starts with `#` is a comment for people. A comment needs its own line.

The numbers after `save` are pairs. Each pair says after how many seconds, and after how many changes, Redis saves a [[snapshot]]:

| Pair | Redis saves when |
|---|---|
| `3600 1` | An hour has passed and at least 1 change was made |
| `300 100` | 5 minutes have passed and at least 100 changes were made |
| `60 10000` | 1 minute has passed and at least 10,000 changes were made |

These three pairs are also the normal value, so you get them without a file.

**What if you make a typing mistake?** Then Redis doesn't start. It shows the number of the line and the wrong text. For a file with the line `maxmemry 5` you see:

```text
*** FATAL CONFIG FILE ERROR (Redis 7.0.15) ***
Reading the configuration file, at line 1
>>> 'maxmemry 5'
Bad directive or wrong number of arguments
```

## application: Where is the file?

| You installed Redis with | The file |
|---|---|
| APT on Ubuntu or Debian | `/etc/redis/redis.conf` |
| Homebrew on a Mac | `redis.conf` in the folder that `echo $(brew --prefix)/etc` shows |
| Docker, as in this course | There is no file. Write the settings at the end of the line with `docker run` |

With Docker it looks like this:

```bash
docker run -d --name redis -p 127.0.0.1:6379:6379 redis:8.12 redis-server --maxmemory 100mb
```

Do you still have the container `redis` from the lesson about starting a server? Then its name is taken, and Docker says so. Delete the old one first with `docker stop redis` and `docker rm redis`. The data in it is gone then.

If you don't know which file a running server uses, type `INFO server` and look for the line `config_file`. If nothing stands behind it, the server started without a file.

## concept: Change a setting while Redis runs

Three commands are enough:

- `CONFIG GET maxmemory` shows the value. You can also ask for several with a star: `CONFIG GET maxmemory*`.
- `CONFIG SET maxmemory 200mb` changes the value at once, but only in memory. After a restart the old value is back.
- `CONFIG REWRITE` writes the current values into the settings file. So they are still there after a restart.

`CONFIG GET` answers in the smallest unit. For `maxmemory` that is [[bytes|Byte]], and `0` means that there is no limit. One `mb` is 1024 × 1024 bytes. So after you set `100mb`, the answer is `104857600`.

If the server started without a file, `CONFIG REWRITE` answers `ERR The server is running without a config file`. Then write the setting into the line that starts the server.

A few settings can't change while the server runs. One is `databases`. `CONFIG SET databases 4` answers with an error that ends with `can't set immutable config`. Immutable means "can't be changed". Change it in the file and restart.

## experiment: Try it

This is the simulated Redis again. It started without a settings file, like the server in Docker. Your changes stay on this page.

:::lab terminal settings

1. Type `CONFIG GET maxmemory`. Is there a limit?
2. Type `CONFIG SET maxmemory 1mb`, then `CONFIG GET maxmemory` again. Calculate the number before you look.
3. Type `CONFIG GET maxmemory*`. What does Redis do when the memory is full?
4. Type `CONFIG SET maxmemory lots`. Has the value changed?
5. Type `CONFIG REWRITE`. Would your limit still be there after a restart?

:::reveal What you should see
1. No. The answer is `0`.
2. `1048576`, which is 1024 × 1024.
3. The setting `maxmemory-policy` has the value `noeviction`. So Redis deletes nothing by itself and refuses new data. [A later lesson](/learn/eviction-policies) shows the other choices.
4. No. Redis answers `argument must be a memory value` and keeps the old limit.
5. No. There is no file, so Redis can't write the change anywhere.
:::

## application: Keep strangers out

Redis was made for networks in which all computers can be trusted. Anybody who can connect to an open server without a password can read all your data and delete it.

Two normal settings protect you:

- The `redis.conf` that comes with Redis lets only programs on the same computer connect. That is the line `bind 127.0.0.1 -::1`. Both addresses mean "this computer": the first in the old form of internet addresses, the second in the new one.
- **Protected mode** is on. While there is no password, Redis refuses clients from other computers.

Some people turn both off to get rid of an error message. Then their server is open. With Docker, the part `127.0.0.1:` behind `-p` has the same purpose. Without it, other computers in your network may reach your Redis without a password.

If other computers have to connect, do these three things:

- Set a password, or make users with their own rights. Redis calls this list of users the [[ACL]].
- Use a [[firewall]], so that only the computers that need Redis can reach it.
- Use [[TLS]] if the connection goes through a network that isn't yours.

## internals: How Redis reads its settings

- `initServerConfig()` gives every setting its normal value.
- `loadServerConfig()` reads the file. Then it adds the options from the start line at the end, as if they were more lines of the file. The last value wins, so the options count more.
- `configSetCommand()` runs `CONFIG SET`. You can change several settings in one command. If one of them fails, Redis takes all of them back.
- `rewriteConfig()` keeps your comments and the order of your lines. It writes the new text into a second file first and then puts that file in place of the old one. So a crash in the middle can't leave half a file.

## check: Check yourself

:::quiz
? You type CONFIG SET maxmemory 2gb. A week later the server restarts, and the limit is gone. Why?
- [ ] maxmemory can't be changed while Redis runs
- [x] CONFIG SET changes the value only in memory. CONFIG REWRITE would have written it to the file
- [ ] Redis removes all limits when it restarts
> After a restart, Redis reads its settings from the file again. The new value was never written there.
? The file says `port 6379`. You start the server with `redis-server redis.conf --port 7000`. Which port does it use?
- [ ] 6379, because the file is read first
- [x] 7000, because the start line counts more than the file
- [ ] Both ports
> Redis reads the options from the start line after the file, and the last value wins.
? You delete the `bind` line, turn protected mode off and set no password. Who can read your data?
- [x] Everybody who can reach the port over the network
- [ ] Only programs on the same computer
- [ ] Nobody, because Redis asks for a password then
> Nothing is left that stops other clients. Only a firewall in front of the server could still help.
:::

## challenge: Set a memory limit

:::challenge set-a-limit

## next: From start to stop

You can change a setting now, and later, and make sure that it stays. In the next lesson you see what a server does when it starts, and what happens to your data when it stops.

## refs
- src: server.c initServerConfig | The normal values
- src: config.c loadServerConfig | Reads the settings file and the options
- src: config.c configSetCommand | CONFIG SET
- src: config.c rewriteConfig | CONFIG REWRITE
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/config/ | The settings file
- doc: https://redis.io/docs/latest/commands/config-get/ | CONFIG GET
- doc: https://redis.io/docs/latest/commands/config-set/ | CONFIG SET
- doc: https://redis.io/docs/latest/commands/config-rewrite/ | CONFIG REWRITE
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/security/ | How to protect a server
