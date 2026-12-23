---
title: "Look up and check: may this command run?"
minutes: 14
summary: Before a command runs, Redis looks up its name and then asks a list of questions. Is the number of parts right? Has the client logged in? Is there enough memory? The first "no" ends the command with an error. If you know the order of the questions, the error tells you exactly how far you came.
versions: The order of the checks was read in the source code of 8.12.2 and tried on a Redis 7.0.15 server. The text of the NOPERM error is a little different in 7.0.
objectives:
- Read an entry of the command table
- Put the most important checks in order
- Say what an error tells you about the checks before it
concepts:
- Command table
- Arity
- ACL
- maxmemory
- Replica
- Protected mode
---
## problem: The same command, five different answers

You send `SET name Ana` to five servers. One answers `OK`. The others answer `NOAUTH`, `OOM`, `READONLY` and `LOADING`.

The command is the same and it is correct. So the difference isn't in your command. It is in the situation of the server and of your connection. Redis checks that situation again before each command.

## concept: The table of commands

At the start Redis builds a table of all its commands, the [[command table]]. Each entry describes one command:

| | `SET` | `GET` | `DEL` |
|---|---|---|---|
| How many parts it needs | at least 3 | exactly 2 | at least 2 |
| Can it change data? | yes (`write`) | no (`readonly`) | yes (`write`) |
| May it need more memory? | yes (`denyoom`) | no | no |
| Which function does the work? | `setCommand` | `getCommand` | `delCommand` |

The number of parts includes the name itself. Redis calls this number the [[arity]].

The name works with small and capital letters. `get`, `GET` and `gEt` are the same command. Keys are different: `Name` and `name` are two different keys.

If a name isn't in the table, the command ends here with `ERR unknown command`.

## example: Ask a server about a command

You can read an entry yourself:

```bash
redis-cli COMMAND INFO set
```

The answer is long. It begins like this:

```text
1)  1) "set"
    2) (integer) -3
    3) 1) write
       2) denyoom
```

- `-3` is the arity. A minus sign means "at least": `SET` needs 3 parts or more. For `GET` you see `2`, and that means exactly 2.
- `write` means that the command can change data.
- `denyoom` means that Redis refuses the command when the memory is full. OOM stands for "out of memory".

So Redis needs no special rule for each command. The checks simply look at these words.

## concept: The questions, in order

Think of the entrance of a concert. First they look whether you have a ticket at all, then whether it is for today, and then whether there is still room. The first "no" ends it, and nobody asks the other questions.

Redis asks in this order:

1. **Name.** Do I know this command?
2. **Number of parts.** Is something missing, or is there too much?
3. **Login.** Has this client sent the password, if there is one?
4. **Rights.** May this user do that? The rules for users are called [[ACL]].
5. **Memory.** Is the limit [[maxmemory]] reached, and could this command need more?
6. **Replica.** Is this server a [[replica]], and could this command change data?
7. **Loading.** Has the server finished loading its data?

A real server has a few more questions. In a [[cluster]], for example, it asks between 4 and 5 whether the key belongs to this server. The list has the ones that you meet most.

If all answers are fine, the command runs.

## visual: Try the checks

:::lab checks

1. Tick "The memory is full". Press `SET name Ana`, then `GET name`, then `DEL name`. Which one does Redis refuse?
2. Now also tick "The server is a replica" and press `SET name Ana` again. Which error do you see now?
3. Remove both ticks and tick "The client hasn't logged in". Press `PING`, then `AUTH secret`, then `SETT name Ana`.
4. Remove the tick and tick "The user may only read". Does `PING` work?

:::reveal What you should see
1. Only `SET`. It may need more memory. `DEL` is allowed, because deleting makes room.
2. `READONLY`. Normally a replica doesn't check its own memory limit. It leaves that to its primary. So the next "no" comes from the check "Replica".
3. `PING` gets `NOAUTH`. `AUTH` is allowed, because otherwise nobody could log in. `SETT` gets `ERR unknown command`, because Redis checks the name before the login.
4. No. `PING` doesn't belong to the group of commands that read data. So this user needs a separate right for it.
:::

## application: What an error says about the rest

Because the order is fixed, an error tells you two things: what is wrong, and which questions already had a good answer.

| You see | So this is already fine | What to do |
|---|---|---|
| `ERR unknown command` | You reached a server | Check the spelling, or the version of the server |
| `ERR wrong number of arguments` | The name | Look up how to write the command |
| `NOAUTH` | Name and number of parts | Send the password with `AUTH` |
| `NOPERM` | You are logged in | Use another user, or let an administrator change the rights |
| `OOM` | Login and rights | Make room, or raise `maxmemory` |
| `READONLY` | Login and rights | Send the change to the [[primary]] |
| `LOADING` | Login and rights | Wait a moment and try again |

In all these cases the command did **not** run. Your data is the same as before.

One more error surprises many people. If Redis can't save a snapshot, it refuses commands that change data with an error that starts with `MISCONF`. The usual reason is a full disk. Redis does this so that you notice the problem. This check stands between "Memory" and "Replica".

## performance: The checks are cheap

You may think that all these questions make Redis slow. They don't. Looking up the name is one step in a [[hash table]], and most of the other questions compare a single number.

One check can take longer: "Memory". When `maxmemory` is reached and a rule for [[eviction]] is set, Redis deletes keys at this point to make room. This happens **before** your command runs. So a full server can be slower, although each command is short. [The lesson about eviction](/learn/eviction-policies) explains the rules.

## internals: One function with all the questions

- The entries come from files in the folder `src/commands/`, one for each command. When Redis is built, a script turns them into a table in C.
- `lookupCommand()` finds the entry. For a command with a second word, such as `CONFIG GET`, it then looks for that word too.
- `processCommand()` in `server.c` asks the questions, from top to bottom. Each "no" calls `rejectCommand()`, which writes the error into the output buffer, and then the function ends.
- At its end it calls `call()`, or it puts the command into the waiting line of a transaction, if the client has sent `MULTI`.

If you ever wonder which of two errors comes first, read `processCommand()`. Its order is the answer.

## check: Check yourself

:::quiz
? COMMAND INFO shows the number 2 for a command. What does that mean?
- [ ] It needs two details after the name
- [x] It needs exactly two parts, and the name is one of them
- [ ] It needs two parts or more
> The name counts too. "Or more" would be shown with a minus sign.
? The memory is full and nothing may be deleted automatically. Which command still works?
- [ ] SET
- [x] DEL
- [ ] No command at all
> DEL doesn't have the word denyoom in its entry. Reading works too.
? A client that hasn't logged in sends SET with too few parts. Which error does it get?
- [ ] NOAUTH
- [x] ERR wrong number of arguments
- [ ] Both errors
> The number of parts is checked before the login. And there is always only one error.
:::

## challenge: Which check says no?

:::challenge first-refusal

## next: The command runs

The command has passed all checks. The next lesson shows what happens while it runs, and how the answer gets back to the client.

## refs
- src: server.c lookupCommand | Finds the entry in the table
- src: server.c populateCommandTable | Builds the table at the start
- src: server.c processCommand | All checks, in order
- src: server.c rejectCommand | Writes the error
- doc: https://redis.io/docs/latest/commands/command-info/ | COMMAND INFO
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/security/acl/ | Users and their rights
