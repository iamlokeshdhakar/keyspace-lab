## Start here

Terminal, Command line | A window in which you type commands for your computer, and read the answers. | On macOS the app is called Terminal, on Windows PowerShell.
Docker | A program that runs other programs in closed boxes, called containers. Each box already holds everything its program needs. | `docker run redis` starts Redis without a normal installation.
Container | A closed box that holds a program and everything the program needs. Docker can start it, stop it and delete it.
Setting | A value that you can change to make Redis work differently. | `maxmemory 100mb` tells Redis to use at most 100 MB for data.
Configuration file, redis.conf | A text file with the settings of a server. Redis reads it when it starts. | The line `port 6379` says where clients can connect.
Reply | The answer that Redis gives to one command. | The reply to `PING` is `PONG`.
Log | The messages that a program writes while it runs: when it started, what it did and what went wrong. | Redis writes `Ready to accept connections` to its log when it is ready.
nil | The answer that means "there is no value here". | `GET` on a name that nobody has used answers `(nil)`.

## Time

Median, p50 | The value in the middle when you sort all values. Half are smaller, half are bigger. | For waiting times of 1, 2 and 90 ms, the median is 2 ms.
Tail latency | How long the slowest few requests take. An average hides them. | 99 requests take 1 ms and one takes 500 ms.
CPU time | The time in which a processor really worked on something. Waiting doesn't count. | A command took 40 ms, but it used only 2 ms of CPU time.

## Inside a server

Processor core, Core, CPU | The part of a computer that does the calculating. Most computers have several cores, and each works on one thread at a time. | A laptop often has 8 cores.
I/O threads, I/O thread | Extra threads that read requests from the network and send replies. The main thread then has less to do. I/O means input and output. | `io-threads 4`
Query buffer | A piece of memory where Redis collects the bytes that a client sends, until a command is complete.
Output buffer | A piece of memory where the answers for a client wait until Redis sends them.
Command table | The list of all commands that a Redis server knows. It also says what each command needs and what it may do.
Arity | The number of parts that a command needs. The name of the command counts too. A minus sign means "or more". | `GET` has 2, because it needs its name and one key. `SET` has -3.
File event | A sign from the operating system that a connection is ready: a client has sent something, or there is room to send an answer. In Linux a connection is handled like a file. | A client sends `PING`, and Redis wakes up.
Time event | A job that Redis starts when a certain time has passed. | Redis runs its regular jobs 10 times a second.
Timer | A job that a program does again and again after a certain time. | Redis looks for expired keys about 10 times a second.
Head-of-line blocking | When the first in a line takes long, everybody behind has to wait, even for something quick. | One customer with a full cart at the only cash desk.
Blocking command | A command that lets its client wait until there is something to answer. Other clients can go on. | `BLPOP jobs 30` waits up to 30 seconds for a job.

## Network

Bulk string | A text in the protocol of Redis, sent with its length in front. | `John` is sent as `$4`, a line end, and then `John`.
RESP2 | The older version of the protocol of Redis. Every connection starts with it.
RESP3 | The newer version of the protocol of Redis. It has more kinds of answers, for example pairs of names and values. | A client asks for it with `HELLO 3`.
Localhost, Loopback, 127.0.0.1 | The name and address that a computer uses for itself. | A server that listens only on 127.0.0.1 can't be reached from other computers.
Connection | An open line between two programs, for example a client and a server. Both can send messages until one of them closes it. | `redis-cli` opens one connection and sends all your commands through it.
Connection pool | A group of open connections that a program keeps and uses again and again. A request borrows one and gives it back. | Ten connections can be enough for thousands of requests per second.
Host | A computer in a network, or its name or address. | In `redis-cli -h db.example.com`, the host is `db.example.com`.
Firewall | A filter that decides which computers may connect to which programs.
TLS | A way to encrypt a connection, so that nobody in between can read it. | The `https` in a web address means that the page comes over TLS.

## Keeping data safe

Protected mode | A safety setting that is on by default. While Redis has no password, it refuses clients from other computers.
ACL | The list of users of a Redis server, with a password and rights for each of them. | A user that may read data but not change it.
