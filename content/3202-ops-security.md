---
title: ACLs, TLS and network isolation
minutes: 14
summary: Redis is made for a network where you trust everybody. So you have to build walls around it. There are four of them. You learn what each one stops, how to write rules for one program, and how to turn off the standard user without locking everybody out.
versions: Rules for reading and writing, and a second set of rules, came with Redis 7.0. Since 8.12 a cluster node doesn't start while its second port is open for everybody.
objectives:
- Say what each wall stops, and what it doesn't stop
- Write and test the rules for one program
- Turn off the default user in the right order
concepts:
- ACL
- Protected mode
- Firewall
- TLS
- Pub/Sub
- Cluster bus
---
## problem: One password for everybody

The shop, a night job, two helpers from another company and a small web page with numbers all use the same Redis password. One day, somebody breaks into the web page.

What can this person do now? Everything. They can read all sessions and delete all orders.

## concept: Four walls

Think of a house with a jewel. There is a fence, a front door, a key for each room, and a curtain at the window. Each wall helps when another one fails.

| Wall | It stops | It doesn't stop |
|---|---|---|
| [[Firewall]] and `bind` | Computers that have no business here | Somebody who sits on an allowed computer |
| [[Protected mode]] | Other computers, while the standard user has no password | Anybody, once there is a password |
| [[ACL]] users | Commands and keys that a program doesn't need | Somebody who listens on the network and reads the password |
| [[TLS]] | Reading and changing data on its way | A real user who has too many rights |

:::note trap
Never open the port of Redis to the internet, not even with a password. Strangers can try passwords very quickly. The firewall should let only your own servers in.
:::

## example: A user for the shop

```redis
ACL SETUSER shop on >a-long-random-password ~shop:* +@all -@dangerous
```

Read it from left to right:

- `on` means that the user may log in, and `>` comes before the password.
- `~shop:*` are the keys. The user can only touch keys that begin with `shop:`.
- `+@all` allows all commands. `-@dangerous` takes a group away again, for example `FLUSHALL`, `KEYS`, `CONFIG` and `INFO`.

There is more, when you need it:

- `%R~config:*` allows only reading these keys.
- `&cart-events` allows a channel of [[Pub/Sub]]. A new user has none.
- `(%R~config:* +get)` is a second set of rules. Redis allows a command if one set allows all of it.

A new user can do nothing. For a user who exists, new rules are added to the old ones. To begin again, write `reset` first.

## visual: Rules for one service

:::lab operations acl

1. Look at "The first draft". It takes `FLUSHALL` away. How much of the rest is closed?
2. Press "Order matters". Why does `KEYS *` work, although the line has `-@dangerous`?
3. Press "By category". One line is still too much. Which one?
4. Add ` -scan` at the end. Then press "Second set of rules" and compare.

:::reveal What you should see
1. Only 1 of 7. If you allow everything and take away single commands, you always forget some.
2. Redis reads from left to right. `+@all` comes last and gives everything back.
3. `SCAN 0`. It is a command for reading, and it names no key. So Redis can't compare it with `~cart:*`, and the user sees the names of all keys.
4. Both are right: 5 of 5, and 7 of 7. The second one is better, because it lists only what the service needs.
:::

## application: Turn off the standard user

A client that gives no user name is the user `default`. In the beginning, it has no password and may do everything. Turn it off, but in this order. Otherwise you lock everybody out.

1. Make a user for yourself, with all rights:

```redis
ACL SETUSER admin on >another-long-password ~* &* +@all
```

2. Make a user for every program and for the replicas.
3. Change the programs and the replicas, so that they use their new names. A replica needs `masteruser` and `masterauth`.
4. Log in as `admin` in a second window, and check that it works. `CLIENT LIST` shows who still uses `default`.
5. Now turn it off:

```redis
ACL SETUSER default off resetpass
```

6. Save the users. With an `aclfile` use `ACL SAVE`, and without one `CONFIG REWRITE`. Otherwise they are gone after a restart.

:::note trap
Don't forget `resetpass`. We tried `ACL SETUSER default off` alone on a real server. After that, every other computer got `DENIED Redis is running in protected mode`, also with a correct name and password. The user was off, but it still counted as a user without a password. The error message suggests to turn protected mode off. Don't do that. Use `resetpass`.
:::

**Test before you trust.** `ACL DRYRUN shop FLUSHALL` tells you what would happen, without doing it. `ACL LOG` shows the last commands that Redis refused, and who sent them.

## application: The doors at the back

- **Replicas:** the user for a replica needs only `+psync +replconf +ping`.
- **Sentinel:** it needs its own user as well. The documentation has the complete line.
- **The second port of a cluster:** the [[cluster bus]] is 10,000 above the normal port and knows no passwords. Who reaches it can join your cluster. The best protection is `tls-cluster yes`. Since Redis 8.12, a cluster node without it doesn't start. Write `cluster-bus-port-protected-mode no` only if a firewall really closes this port.
- **The process:** never run Redis as `root`. Give it a user of its own that can write only in the Redis folder.
- **The settings file and the backups:** both hold secrets. Other users of the computer should not be able to read them.

## application: Turn on TLS

```text
port 0
tls-port 6379
tls-cert-file /etc/redis/redis.crt
tls-key-file /etc/redis/redis.key
tls-ca-cert-file /etc/redis/ca.crt
```

`port 0` closes the port without TLS. If you forget this line, both are open.

Clients need a certificate, too. We tried it: without one, the server closes the connection. A replica needs `tls-replication yes`, and a cluster `tls-cluster yes`. Without these lines they don't use TLS among each other.

## performance: What does it cost?

- **ACL:** almost nothing. Redis looks at one bit for the command and compares the key with some patterns.
- **TLS:** time of the processor, for every byte. [I/O threads](/learn/loop-io-threads) can help. Every new connection first needs some extra messages, so keep your connections open.

## internals: Where this is in the source code

This part is for people who like to read code. You don't need it for the questions.

- `ACLSetSelector()` in `acl.c` reads one rule, for example `~shop:*` or `-@dangerous`.
- `ACLCheckAllUserCommandPerm()` tries one set of rules after the other. One of them must allow the command, all its keys and all its channels.
- `clientAcceptHandler()` in `networking.c` checks protected mode. It asks only whether the user `default` needs no password. It doesn't ask whether this user is on. This is the reason for the trap above.

## check: Check yourself

:::quiz
? A user has the rules `~cart:* +@read`. What does `KEYS *` give?
- [ ] An error
- [ ] The names that begin with cart:
- [x] The names of all keys
> KEYS is a command for reading, and it names no key. So there is nothing to compare with `cart:*`.
? You want to turn off the default user. What do you do first?
- [ ] Turn protected mode off
- [x] Make an admin user, and check that you can log in
- [ ] Delete all other users
> Without another user, you lock yourself out.
? The user app has the keys `~old:*`. You type `ACL SETUSER app ~new:*`. Which keys can it reach?
- [ ] Only `new:*`
- [x] Both `old:*` and `new:*`
- [ ] None, until the restart
> New rules are added. Write resetkeys before the new pattern to remove the old one.
:::

## challenge: Read the rules

:::challenge acl-reading

## next: Is it well?

The doors are closed. Now you want to know what happens inside, without waking somebody up for nothing.

## refs
- src: acl.c ACLSetSelector | Reads one rule
- src: acl.c ACLCheckAllUserCommandPerm | One set must allow everything
- src: networking.c clientAcceptHandler | Protected mode
- src: redis.conf cluster-bus-port-protected-mode | The second port of a cluster
- src: redis.conf tls-port | The TLS settings begin here
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/security/ | Security
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/security/acl/ | ACL, with the rules for replicas and Sentinel
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/security/encryption/ | TLS
- doc: https://redis.io/docs/latest/commands/acl-dryrun/ | ACL DRYRUN
