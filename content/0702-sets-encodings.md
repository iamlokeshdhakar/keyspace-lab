---
title: Three ways to store a set
minutes: 12
summary: Redis has three forms for a set. A small set of whole numbers is a sorted row of numbers, which needs very little memory. A small set with words is one packed block. Everything else is a hash table. One wrong member can push a set into a form that needs ten times as much memory.
versions: Before Redis 7.2 there were only two forms, intset and hash table. So one word in a small set was enough to make it a hash table. Since Redis 8.12 a member can have its own TTL. Such a set is stored as listpackex or as a hash table.
objectives:
- Say which form a set has when you know its members
- Explain why one wrong member can cost a lot of memory
- Bring a set back to its small form
concepts:
- Set
- Member
- Encoding
- Intset
- Listpack
- Hash table
---
## problem: Words and numbers

A blog uses two kinds of sets:

- `tags:post9` holds the six tags of an article, for example `redis` and `memory`.
- `followers:ana` holds the user numbers of the 300 people who follow Ana.

```redis
SADD tags:post9 redis memory
SADD followers:ana 1042 1077 1290
```

A [[hash table]] could store both sets, and it finds every member quickly. You know it from the lessons about hashes. But it needs a lot of extra memory for each member. For small sets there are better forms. And the best form for words is not the best form for numbers.

## concept: The three forms

| Form | When Redis uses it | How Redis finds a member |
|---|---|---|
| **intset** | All members are whole numbers, and there are at most 512 of them | It searches a sorted row |
| **listpack** | At most 128 members, and none is longer than 64 bytes | It compares one after the other |
| **hashtable** | Everything else | It calculates the place |

These limits are the normal settings. Redis tries the first form first. You can see the form with `OBJECT ENCODING followers:ana`.

- The **intset** is only for numbers. Its name comes from "integer set", and an integer is a whole number. The next lesson opens one.
- The **[[listpack]]** is the same packed block as in small lists and small hashes. A set stores only the members in it, one after the other.
- The **hash table** is the same as in big hashes. But there are no values here, only names. It also grows in small steps, as you saw in [[rehash]].

**When a member is added**, Redis checks whether the set still fits its form. If not, it moves all members to another form. When you remove members, Redis doesn't move them back.

## experiment: Try all three forms

The set `ids` starts with one member: `5`.

:::lab set encodings

1. Press "Add 1 and 9". In which order are the members now?
2. Press "Add the word apple". What is the encoding now?
3. The field still contains `apple`. Press "Remove (SREM)". Does the set change back?
4. Press "Build it again (SUNIONSTORE ids ids)". What is the encoding now?
5. Press "Add 130 words". What happens to the encoding and to the memory?

:::reveal What you should see
1. They are sorted: 1, 5, 9. That is how an intset works.
2. It is a listpack. A word can't be in an intset.
3. No. The set holds only numbers again, but it stays a listpack.
4. It is an intset again. The section after this lab explains why.
5. The set has more than 128 members, so it is a hash table. The memory grows from less than 100 bytes to several thousand.
:::

## example: Back to the small form

`SUNIONSTORE ids ids` looks strange. It puts together all members of the set `ids` and saves the result as `ids`. So the members stay the same.

But the result is a **new** set. Redis starts it in the smallest form and changes the form only if a member doesn't fit. So a set that holds only a few numbers becomes an intset again.

```redis
SADD ids 5 1 9 apple
SREM ids apple
OBJECT ENCODING ids
SUNIONSTORE ids ids
OBJECT ENCODING ids
```

The first `OBJECT ENCODING` answers `"listpack"`, and the second one answers `"intset"`.

This is one command, so no other client ever sees an empty set. But take care of two things. For a very big set, Redis needs a long time for it, and all others wait. And if the key has a [[TTL]], it is gone afterwards, because the key is new.

## performance: One word can be expensive

A set holds 300 user numbers as an intset. The whole key needs about 660 bytes. Now a mistake in a program adds the member `x`.

A listpack may hold only 128 members. So the set becomes a hash table at once. It now needs about 7,700 bytes: more than ten times as much.

| 300 numbers | Memory |
|---|---|
| Only numbers (intset) | about 660 bytes |
| And one word (hashtable) | about 7,700 bytes |

So check your data before you use `SADD`. If a set should hold only numbers, let your program refuse everything else.

You can also raise the limits, for example with `CONFIG SET set-max-listpack-entries 256`. It saves memory, but then Redis has to compare more members one by one. Measure with your own data before you do that.

## application: Keep user numbers as plain numbers

Save `42` and not `user:42` as a member. With the word `user:` in front, every member is a text, and Redis can't use an intset. You don't need the word. The name of the key, such as `followers:ana`, already says what is in the set.

## internals: Where Redis chooses the form

This part is for people who like to read code. You don't need it for the questions.

- `setTypeCreate()` chooses the form of a new set. It looks at the first member and at the number of members in the command.
- `setTypeAddAux()` adds a member. If the member doesn't fit, it changes the form first. An intset becomes a listpack if the set is small enough, and otherwise a hash table.
- `sunionDiffGenericCommand()` does the work of `SUNIONSTORE`. When it saves the result, it always starts with an empty intset.

## check: Check yourself

:::quiz
? A set holds 300 whole numbers. You add the member x. The settings are normal. Which form does the set have now?
- [ ] listpack
- [x] hashtable
- [ ] intset, and x is stored somewhere else
> A word can't be in an intset. A listpack may have at most 128 members, and this set has 301. So only the hash table is left.
? A set of 300 whole numbers also held the word x for a moment, and so it became a hash table. You have removed x. Which form does the set have now?
- [ ] intset, because it fits again
- [x] hashtable
- [ ] listpack
> Redis doesn't change the form back when you remove members. A command that builds the set again, such as SUNIONSTORE, does.
? A set holds the tags red, green and blue. Which form does it have?
- [ ] intset
- [x] listpack
- [ ] hashtable
> The members are words, so it can't be an intset. The set is small and the words are short, so one packed block is enough.
:::

## challenge: Clean up a set

:::challenge back-to-intset

## next: The smallest form

You know the three forms and when Redis changes them. The next lesson opens the smallest one, the intset. It shows how Redis finds one of 512 numbers with at most ten looks.

## refs
- src: t_set.c setTypeCreate | Chooses the first form
- src: t_set.c setTypeAddAux | Adds a member and changes the form if needed
- src: t_set.c sunionDiffGenericCommand | SUNIONSTORE
- src: redis.conf set-max-intset-entries | The limit of 512 numbers
- src: redis.conf set-max-listpack-entries | The limit of 128 members
- doc: https://redis.io/docs/latest/develop/data-types/sets/ | Sets
- doc: https://redis.io/docs/latest/commands/object-encoding/ | OBJECT ENCODING
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/optimization/memory-optimization/ | How to save memory
