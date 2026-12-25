---
title: Invalidation and consistency
minutes: 11
summary: After a change, the copy in the cache must go. It's better to delete it than to overwrite it. But even then, a slow reader can put the old value back. A version number prevents this, and a time to live makes sure that no mistake lasts long.
versions: SET with IFEQ came with Redis 8.4.
objectives:
- Say why deleting is better than overwriting
- Follow the steps that leave an old value in the cache
- Limit how long a mistake can last
concepts:
- Invalidation
- Race condition
- Cache-aside
- Stale read
- TTL
---
## problem: The old address

A customer moves to another city and changes the address. The database is right. The program has also deleted the copy in the cache. And still the page shows the old address, for an hour.

You read the code again and again. Every line looks right.

## concept: Delete, or write the new value?

To make a copy invalid is called [[invalidation]]. You can do it in two ways: delete the copy, or write the new value over it.

Writing sounds better, because the next reader finds it at once. But look what can happen with two changes at nearly the same time:

```text
B writes 1 into the database
C writes 2 into the database      <- the database says 2
C writes 2 into the cache
B writes 1 into the cache         <- the cache says 1
```

B was only a bit slow. Now the cache is wrong, and nobody notices it.

If both **delete** the copy, the order doesn't matter. After two deletes, nothing is there. So the rule is: **delete the copy, don't write it.** It costs one more read from the database.

## concept: The slow reader

Deleting helps against two writers. But there is also a slow *reader*:

1. Reader A finds nothing in the cache.
2. A reads the old price from the database. Then A is slow for a moment.
3. Writer B writes the new price into the database.
4. B deletes the copy. There is none, so this does nothing.
5. A wakes up and puts the old price into the cache.

It's like a colleague who copies the old menu in the kitchen and then answers the phone. In the meantime the menu changes. Then they write their old copy on the wall.

This is a [[race condition]]: the result depends on who is faster. It's rare. But with a million reads in an hour, it will happen.

## visual: Make it happen

You decide who does the next step. The price is 0 at the start, and writer B changes it to 1.

:::lab cache-strategy race

1. Press "Next step of A" twice, "Next step of B" twice, and "Next step of A" once. What does the cache say?
2. Look at the two numbers below. In how many of all possible orders does this happen?
3. Set "Does the DEL arrive?" to "It gets lost". How many are bad now?
4. Choose "Write it with a version". How many are bad now?
5. Choose "Two writers" and "Write the new price". Press B, C, C, B. What does the cache say?

:::reveal What you should see
1. 0, the old price. The database says 1.
2. In 1 of 10.
3. In 3 of 10. A lost message is worse than a slow reader.
4. In none of them.
5. 1, but the database says 2. With "Delete the copy", none of the 6 orders is bad.
:::

## example: A version number

Give each row in the database a number that grows with each change. Save this number next to the copy. And write into the cache only if your number is higher than the one that is there:

```lua
local there = tonumber(redis.call('HGET', KEYS[1], 'v') or '-1')
if tonumber(ARGV[2]) > there then
  redis.call('HSET', KEYS[1], 'price', ARGV[1], 'v', ARGV[2])
  redis.call('EXPIRE', KEYS[1], 300)
  return 1
end
return 0
```

[A script runs in one piece](/learn/lua-eval), so nobody comes between the question and the answer. Writers and readers both use it, and nobody deletes the copy any more. The slow reader comes with version 0. But version 1 is there already, so it's refused.

## application: Who tells the cache?

What if another program changes the database, or a colleague does it by hand? Then nobody deletes the copy.

Every database writes a list of its changes. A small extra program can read this list and delete the copies. This is called **change data capture**. It misses nothing. But it's one more program that must run, and it's always a little late.

| Your situation | Enough |
|---|---|
| One program changes the data | Delete the copy, and a time to live |
| An old value costs money or trust | A version number |
| Several programs change the same data | Change data capture |
| The value must be right, always | Read the database, not the cache |

The last line is important. A cache is right nearly always. It can never promise it.

## concept: The end is your safety net

Whatever you do, **give every copy a time to live**. A message can get lost, a program can crash, and somebody can make a mistake. Then this time decides how long the mistake lasts.

So don't ask "How long would I like to keep it?" Ask: **"How long may a wrong value be seen?"** For a price, that could be one minute. For the opening hours, a day.

## internals: One step or several?

This part is for people who like to read code. You don't need it for the questions.

Redis does each command in one piece, and each script, too (`evalGenericCommand()`). So the mistake isn't inside Redis. It happens between commands of different programs, while the database is in the middle.

For simple texts, there is something shorter than a script since Redis 8.4: `SET key new IFEQ old` writes only if the old value is still there. `setGenericCommand()` checks this in the same step.

## check: Check yourself

:::quiz
? Two programs change the same price at nearly the same time. Both write the new price into the cache. What can go wrong?
- [x] The cache keeps the first price, and the database the second
- [ ] Nothing, because the last one always wins in both places
- [ ] Redis refuses the second one
> Each place keeps what arrives last there. And the order can be different.
? You delete the copy after each change. How can an old value still be there?
- [ ] DEL needs a few seconds
- [x] A reader has read the old value before the change, and saves it after the DEL
- [ ] Redis changes the order of commands
> The reader was slow between reading and saving.
? What is the time to live good for here?
- [ ] It makes reading faster
- [x] It limits how long any mistake lasts
- [ ] It replaces deleting
> Everything else can fail. The end of the key still comes.
:::

## challenge: Old or right?

:::challenge race-outcomes

## next: When the cache is empty

A wrong copy is one danger. No copy at all is the other one. Next you'll build a cache that also survives this.

## refs
- src: eval.c evalGenericCommand | A script runs in one piece
- src: t_string.c setGenericCommand | SET with a condition
- src: db.c expireIfNeeded | The end of a key, as the last help
- doc: https://redis.io/docs/latest/develop/use-cases/cache-aside/ | Cache-aside
- doc: https://redis.io/docs/latest/develop/use-cases/prefetch-cache/ | Changes of the database into the cache
- doc: https://redis.io/docs/latest/commands/set/ | SET and its conditions
