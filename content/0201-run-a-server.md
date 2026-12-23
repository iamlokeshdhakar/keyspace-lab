---
title: Install and start Redis
minutes: 12
summary: You don't need to install anything for this course, because every page has a simulated Redis in it. If you want a real server on your own computer, this lesson shows each step for Windows, macOS and Linux. You also learn how to stop the server, and what to do when a step fails.
versions: This course follows Redis 8.12.2. An older server may answer some commands differently or not know them. The lessons say where that matters.
objectives:
- Choose a way to install Redis that fits your computer
- Start a Redis server, check that it answers and stop it again
- Find out what is wrong when a step fails
concepts:
- Server
- redis-cli
- Terminal
- Docker
- Container
- Port
---
## problem: Do you have to install Redis?

**Not for this course.** All exercises run in your browser. The [playground](/playground) is a simulated Redis, and you can use it without an installation and without an account. If you only want to learn now, you can go on to [your first ten commands](/learn/first-commands).

You need a real server when you want to use Redis from a program that you write. Then come back here.

:::note limit
The steps in this lesson come from the official Redis documentation of 22 December 2026. We compared each line, but we did not carry out the steps on a Windows computer, a Mac or a fresh Linux. The Redis page doesn't describe WSL, so check that part with Microsoft's instructions. If a step looks different on your computer, follow the official page. "Sources" at the top has the links.
:::

## concept: A server, a client and a window

There are two programs. The [[server]] is called `redis-server`. It keeps the data and waits for requests. The [[client]] is called `redis-cli`. You type commands into it, and it shows you the answers.

You start both in a [[terminal]]. That is a window for typed commands:

| Your computer | How to open the window |
|---|---|
| Windows | Press the Start button, type `PowerShell` and open it |
| macOS | Press Command and Space, type `Terminal` and press Enter |
| Linux | Look for an app called Terminal |

There are several ways to install Redis. Choose one:

| Your computer | A good way | Another way |
|---|---|---|
| Windows | Docker | WSL, which is Linux inside Windows |
| macOS | Homebrew | Docker |
| Ubuntu or Debian (Linux) | APT, the package tool of the system | Docker |

**Docker** is a program that runs other programs in closed boxes, and each box already holds everything its program needs. Such a box is called a [[container]].

## experiment: With Docker, on Windows, macOS and Linux

**1. Install Docker.** The [Docker page of Redis](https://redis.io/docs/latest/operate/oss_and_stack/install/install-stack/docker/) links to the installer for each system. On Windows and macOS, start the app Docker Desktop and wait until it says that Docker is running. 

**2. Start Redis.** Type this line in your terminal window and press Enter:

```bash
docker run -d --name redis -p 127.0.0.1:6379:6379 redis:8.12
```

The first time, Docker says that it can't find the image on your computer, and downloads it. An image is the template from which Docker makes a container. At the end you see one long line of letters and digits. That is the number of your new container. Redis is running now, and you can type the next line.

| Part of the line | What it means |
|---|---|
| `docker run` | Make a new container and start it |
| `-d` | Let it run in the background |
| `--name redis` | Call the container `redis` |
| `-p 127.0.0.1:6379:6379` | Programs on this computer can reach Redis on [[port]] 6379 |
| `redis:8.12` | Use Redis, version 8.12 |

**3. Talk to it.** Type this in the same window:

```bash
docker exec -it redis redis-cli
```

It starts `redis-cli` inside the container. You now see `127.0.0.1:6379>`. Type a command behind it:

```text
127.0.0.1:6379> PING
PONG
```

`PONG` means that the client reached the server and got an answer. Type `exit` to leave `redis-cli`. The server goes on running.

**4. Stop it, and start it again.** Type these in the same window:

```bash
docker stop redis
docker start redis
```

Docker answers each line with the name `redis`. To delete the container, stop it first and then type `docker rm redis`. After that you begin again with step 2, without your old data.

:::note
On Linux you may have to write `sudo` in front of every `docker` command. It runs the command with the rights of the administrator.
:::

## experiment: On macOS with Homebrew

Homebrew is a tool that installs programs on a Mac. If you don't have it, follow the steps on [brew.sh](https://brew.sh/) first.

Type these lines in the Terminal app, one after another:

```bash
brew install redis
brew services start redis
redis-cli PING
```

The first line installs Redis. The second line starts it in the background, and Homebrew says that it has started `redis`. The third line answers `PONG`.

From now on, Redis also starts when you log in to your Mac. This stops it, and it then stays off:

```bash
brew services stop redis
```

## experiment: On Ubuntu or Debian

Type these lines in the terminal, one after another. `sudo` asks for your password.

```bash
sudo apt-get install lsb-release curl gpg
curl -fsSL https://packages.redis.io/keys/deb | sudo gpg --dearmor --yes -o /usr/share/keyrings/redis-archive-keyring.gpg
sudo chmod 644 /usr/share/keyrings/redis-archive-keyring.gpg
gpg --show-keys /usr/share/keyrings/redis-archive-keyring.gpg
```

The first line installs three small tools. The next two lines save the key with which Redis signs its packages. With this key, your computer can check that a package really comes from Redis. The last line shows the key. Look for the following 40 letters and digits. If they are not there, stop here:

```text
7D18B3118601AE8E7164060C1DAFBC586C45B649
```

Now tell your system where the packages are, and install Redis:

```bash
echo "deb [signed-by=/usr/share/keyrings/redis-archive-keyring.gpg] https://packages.redis.io/deb $(lsb_release -cs) main" | sudo tee /etc/apt/sources.list.d/redis.list
sudo apt-get update
sudo apt-get install redis
redis-cli PING
```

Redis normally starts by itself after the installation, and again each time the computer starts. So the last line answers `PONG`. These lines stop and start the server:

```bash
sudo systemctl stop redis-server
sudo systemctl start redis-server
```

:::note trap
Many older pages use the key from `packages.redis.io/gpg`. Don't use it. The Redis documentation says that this key is no longer safe. The packages have had a new key since 16 December 2026.
:::

Ubuntu and Debian also have a Redis package of their own. It can be much older. For Rocky Linux and AlmaLinux there is a [page with the steps for RPM](https://redis.io/docs/latest/operate/oss_and_stack/install/install-stack/rpm/).

## experiment: On Windows without Docker

Redis has no installer for Windows. But Windows can run a complete Linux inside it. This is called WSL (Windows Subsystem for Linux).

1. Open PowerShell as administrator: click it with the right mouse button and choose "Run as administrator".
2. Type `wsl --install` and press Enter. It installs Ubuntu. Restart the computer when Windows asks for it.
3. Open the app Ubuntu from the Start menu, and choose a user name and a password.
4. Type the lines from "On Ubuntu or Debian" in this lesson. Type them in the Ubuntu window, not in PowerShell.

If `redis-cli PING` can't connect, the server isn't running yet. Then type `redis-server --daemonize yes` in the Ubuntu window. It starts Redis in the background. A server that you started this way stops with `redis-cli SHUTDOWN`.

The Redis documentation also names Memurai, a version for Windows from a partner company.

## example: If something goes wrong

| You see | What it means | What to do |
|---|---|---|
| `Could not connect to Redis at 127.0.0.1:6379: Connection refused` | No server is running on this computer | Start it with the line from your section |
| `Address already in use`, or a message that the port is already used | Something else already uses port 6379, probably another Redis | Stop the other one first |
| `command not found`, or "is not recognized" | Your computer doesn't know this program | Check that the installation finished, and open a new terminal window |
| Docker says that the name `/redis` is already in use | You already have this container | Type `docker start redis` |

To see which version is running, type `INFO server` in `redis-cli` and look for `redis_version`.

## application: Which way is right for you?

- **You only want to learn.** Take the simulated Redis on this site, or Docker. Docker keeps Redis apart from your other programs.
- **You write a program on this computer.** Every way in this lesson works. Your program finds Redis at the address `127.0.0.1`, port 6379. [The next lesson](/learn/redis-cli) shows how to connect.
- **You prepare a server for real users.** Use the packages for Linux or a container, and write down which version you installed. Then read [how to change the settings](/learn/server-settings) before anybody else can reach the server.

You can also rent a Redis server from a company. Then you install nothing, and you get an address, a user name and a password.

## check: Check yourself

:::quiz
? redis-cli says "Could not connect to Redis at 127.0.0.1:6379: Connection refused". What is the most likely reason?
- [ ] You typed a wrong password
- [x] The Redis server isn't running on this computer
- [ ] Redis is full
> The client works, but nobody answers at that address. Start the server and try again.
? In the Docker line you write `-p 6379:6379` and not `-p 127.0.0.1:6379:6379`. What can change?
- [x] Other computers in your network may reach your Redis
- [ ] Redis starts in a newer version
- [ ] Nobody can reach Redis any more
> The address 127.0.0.1 means "this computer". Without it, Docker opens the port for other computers too.
? You typed `docker rm redis` and then the line with `docker run` again. What is in the new Redis?
- [ ] All your old keys
- [ ] Only the keys that had no end time
- [x] Nothing, it begins empty
> `docker rm` deletes the container, and `docker run` makes a new one. To go on with the old data, use `docker stop` and `docker start`.
:::

## challenge: Help four people

:::challenge install-help

## next: Talk to your server

You know how to start a real Redis server and stop it again. In the next lesson you use `redis-cli` to talk to it, on your own computer or somewhere else.

## refs
- src: server.c main | Everything that happens at the start
- doc: https://redis.io/docs/latest/operate/oss_and_stack/install/install-stack/ | All ways to install Redis
- doc: https://redis.io/docs/latest/operate/oss_and_stack/install/install-stack/docker/ | Redis with Docker
- doc: https://redis.io/docs/latest/operate/oss_and_stack/install/install-stack/homebrew/ | Redis on macOS
- doc: https://redis.io/docs/latest/operate/oss_and_stack/install/install-stack/apt/ | Redis on Ubuntu and Debian, and the new key
- doc: https://redis.io/docs/latest/operate/oss_and_stack/install/install-stack/windows/ | Redis on Windows
