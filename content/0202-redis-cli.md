---
title: "Talk to Redis: redis-cli and connections"
minutes: 14
summary: redis-cli is a small program that sends the commands you type to a Redis server and shows the answers. You tell it which server you mean with an address, a port and a password. If you can connect by hand, you can also find out quickly why a program can't.
versions: The answers in this lesson were recorded on a Redis 7.0.15 server. The messages are the same in the source code of 8.12.2.
objectives:
- Send a command to a server on your computer or somewhere else
- Read the most common messages about a failed connection, and know what to do
- Say what happens when a client connects
concepts:
- redis-cli
- Client
- Connection
- Host
- Port
- Client library
---
## problem: The website can't reach Redis

A website shows an error: it can't read from Redis. What is wrong? The server may be off. The program may use a wrong address. Or the password has changed.

You can find out in a few seconds with `redis-cli`. It connects like any other [[client]], but you type the commands yourself. If `redis-cli` gets an answer and the program doesn't, the problem is in the program.

If you started Redis with Docker, write `docker exec -it redis` in front of every `redis-cli` line in this lesson. Then you use the `redis-cli` inside the [[container]].

## concept: Two ways to use redis-cli

**You can open it and stay.** Type `redis-cli` in your [[terminal]]. The start of the line then shows which server you talk to:

```text
$ redis-cli
127.0.0.1:6379> PING
PONG
127.0.0.1:6379> exit
```

The `$` stands for your own terminal. Don't type it. `PING` is the smallest question you can ask. It changes nothing, and the answer `PONG` only says: I am here.

**You can also send one command and leave.** Write the command in the same line:

```text
$ redis-cli PING
PONG
```

This is useful in scripts, and when you only need one answer.

`redis-cli` helps you while you type. The arrow keys bring back earlier commands. The Tab key completes the name of a command. `HELP SET` explains the command `SET`.

## concept: Which server do you mean?

Without any details, `redis-cli` connects to your own computer, `127.0.0.1`, on [[port]] 6379. For another server, add options in front of the command:

| Option | What it means | Example |
|---|---|---|
| `-h` | The address or name of the computer (the [[host]]) | `-h db.example.com` |
| `-p` | The port | `-p 6380` |
| `--user` | The name of the user, if the server has several | `--user shop` |
| `--tls` | Encrypt the connection with [[TLS]] | `--tls` |
| `-u` | All of it in one address | `-u redis://shop@db.example.com:6380` |

So this line asks a server on another computer:

```bash
redis-cli -h db.example.com -p 6380 PING
```

Many programs take the same address in one piece. It is called a connection URL, and it begins with `redis://`. With TLS it begins with `rediss://`, with two letters s.

## example: A server with a password

Say the password is `secret`. If you don't give it, you can connect, but Redis refuses your commands:

```text
$ redis-cli PING
(error) NOAUTH Authentication required.
```

The option `-a secret` sends the password. But then the password stands in the list of your old commands, and other users of the computer may see it. `redis-cli` warns you about that. It is better to put it into the variable `REDISCLI_AUTH`, which `redis-cli` reads by itself. In the terminal of macOS and Linux:

```bash
read -s REDISCLI_AUTH
export REDISCLI_AUTH
redis-cli PING
```

After the first line, type the password and press Enter. You don't see the letters while you type. Now the last line answers `PONG`.

With Docker, `redis-cli` runs inside the container and doesn't see this variable. Give it along in the last line: `docker exec -it -e REDISCLI_AUTH redis redis-cli PING`.

## application: What the message tells you

Each message says how far your client came. Read the table from top to bottom: it follows the way of a connection.

| You see | How far did you come? | What to check |
|---|---|---|
| `Connection refused` | The computer answered, but no program listens on this port | Is the server running? Is the port right? |
| Nothing for a long time | Nobody answers. Often a [[firewall]] throws your messages away | The address, and the rules of the firewall |
| `DENIED Redis is running in protected mode` | Redis answered, but it has no password and refuses other computers | Set a password first |
| `NOAUTH Authentication required` | You are connected, and Redis waits for a password | Give the password |
| `WRONGPASS` | You are connected, but the user name or the password is wrong | The user name and the password |
| `LOADING` | Everything is right, but Redis is still reading its saved data | Wait a little |
| `PONG` | Everything works | Look for the problem in your program |

## internals: What happens when a client connects

1. The client asks the operating system for a [[TCP]] connection to the address and the port.
2. Redis accepts the connection. It creates a small record for this client, with memory for commands that arrive and for answers that wait.
3. Redis checks two limits: how many clients there are already, and whether this client may connect at all.
4. If there is a password, the client sends it.
5. From now on, the client sends commands through the same [[connection]], one after another. Redis answers in the same order.

The normal limit is 10,000 clients at the same time (`maxclients`). The next one gets the error `max number of clients reached`. Redis doesn't close a connection only because the client is quiet, unless you change the setting `timeout`.

`INFO clients` shows how many clients are connected. You always see at least 1, because your own `redis-cli` counts too.

## experiment: Look around on your own server

You need a real server for this part. If you didn't install one, read the answers here and go on. The simulated Redis in [the next lesson](/learn/first-commands) also knows `PING`, `INFO` and `DBSIZE`.

1. Type `redis-cli`, then `PING`.
2. Type `INFO server`. Look for the lines `redis_version`, `tcp_port` and `uptime_in_seconds`.
3. Type `INFO clients`. Then open a second terminal window, start `redis-cli` there too, and type `INFO clients` again in the first window.
4. Type `DBSIZE`.
5. Type `exit`. Then type `redis-cli -p 6399 PING`.

:::reveal What you should see
1. `PONG`.
2. The version of your server, the port 6379, and how many seconds it has been running.
3. The number behind `connected_clients` goes up by one.
4. `(integer) 0` on a new server. It has no keys yet.
5. `Could not connect to Redis at 127.0.0.1:6399: Connection refused`. Nothing listens on that port, unless you started something there.
:::

## example: Connect from a program

Your program doesn't use `redis-cli`. It uses a [[client library]]. The steps are the same: connect, send commands, read answers. This is JavaScript, with the library `redis` for Node.js:

```js
import { createClient } from "redis";

const client = createClient({ url: "redis://127.0.0.1:6379" });
client.on("error", (e) => console.log("Redis:", e.message));
await client.connect();

await client.set("city", "Pune");
console.log(await client.get("city")); // Pune
```

And this is Python, with the library `redis`:

```python
import redis

r = redis.Redis(host="127.0.0.1", port=6379, decode_responses=True)
r.set("city", "Pune")
print(r.get("city"))  # Pune
```

Without `decode_responses=True`, Python gives you bytes and not text.

## performance: Connect once, not for every command

To open a connection, client and server first send messages back and forth. With TLS or a password there are more of them. Only then does the first command run. A program that opens a new connection for every command does all this work again and again.

So open the connection when your program starts, and keep it open. A busy web server often keeps several open connections and shares them between its requests. This is called a connection pool, and most client libraries have one.

Be careful with one command: `MONITOR` shows every command that every client sends. It is good for learning on your own computer. On a busy server it makes Redis much slower.

## check: Check yourself

:::quiz
? redis-cli answers "NOAUTH Authentication required". What do you know now?
- [ ] The server is off
- [x] The server is running, and it wants a password
- [ ] The password that you gave is wrong
> You reached Redis, so the address and the port are right. For a wrong password, the message begins with WRONGPASS.
? You type `redis-cli` without any options. Where does it connect to?
- [x] To port 6379 on your own computer
- [ ] To the server that you used last time
- [ ] To every Redis server in the network
> 127.0.0.1 and port 6379 are the normal values. Use -h and -p for anything else.
? A program opens a new connection for each GET and closes it after that. What is the problem?
- [ ] Redis loses the data when a connection closes
- [ ] GET works only once in each connection
- [x] Every GET waits until the connection is ready, and that takes extra time
> The data stays. But the messages that open a connection can take longer than the command itself.
:::

## challenge: Where is the problem?

:::challenge connection-messages

## next: Your first ten commands

You can reach a Redis server and check whether it answers. In the next lesson you learn ten commands, and you can try them all in the simulated Redis on the page.

## refs
- src: networking.c acceptCommonHandler | Accepts a new client and checks the limit
- src: networking.c clientAcceptHandler | Protected mode
- src: networking.c createClient | The record that Redis keeps for each client
- src: redis-cli.c cliConnect | How redis-cli connects
- src: server.c pingCommand | PING
- doc: https://redis.io/docs/latest/develop/tools/cli/ | redis-cli
- doc: https://redis.io/docs/latest/commands/ping/ | PING
- doc: https://redis.io/docs/latest/commands/auth/ | AUTH
- doc: https://redis.io/docs/latest/develop/reference/clients/ | How Redis handles its clients
- doc: https://redis.io/docs/latest/develop/clients/nodejs/ | Connect with Node.js
- doc: https://redis.io/docs/latest/develop/clients/redis-py/ | Connect with Python
