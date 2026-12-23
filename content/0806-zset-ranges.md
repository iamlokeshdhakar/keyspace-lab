---
title: Reading a part of the list, page by page
minutes: 12
summary: ZRANGE reads a part of a sorted set, by place or by score. When you show a long list page by page, continue from the last score that you saw, and not from the last place. Places change while people read. A score that you remember doesn't.
versions: ZRANGE knows BYSCORE, REV and LIMIT since Redis 6.2. Older servers have ZRANGEBYSCORE and ZREVRANGE for the same work. These commands still exist.
objectives:
- Read every part of a ZRANGE command with BYSCORE
- Read a long list page by page without showing somebody twice
- Keep the answers small
concepts:
- Sorted set
- Score
- Range
- Tie
- Main thread
---
## problem: The same player on two pages

A game shows its list of high scores in pages. You read page 1. While you read, other players win points. You press "next page", and there is a player again who was already on page 1. Somebody else is missing completely.

Nothing is wrong with the data. The question was wrong. How do you ask for "the next page" of a list that changes all the time?

## concept: By place or by score

`ZRANGE` can read a part of the list in two ways.

**By place.** `ZRANGE board 0 9 REV WITHSCORES` reads the places 0 to 9, counted from the highest score. That is the top ten.

**By score.** With the word `BYSCORE`, the two numbers are scores and not places. `ZRANGE board 100 200 BYSCORE` reads everybody who has 100 to 200 points.

If no player is there, the answer is empty. That is not an error.

## example: A longer command, part by part

This command reads the three best players who have less than 4820 points:

```redis
ZRANGE board (4820 -inf BYSCORE REV LIMIT 0 3 WITHSCORES
```

| Part | Meaning |
|---|---|
| `board` | The key |
| `(4820` | Begin below 4820. The bracket before the number means "not 4820 itself". There is no closing bracket |
| `-inf` | Go down to the lowest score there is. It is short for "minus infinity" |
| `BYSCORE` | The two values above are scores, not places |
| `REV` | From high to low. That is why the higher value comes first |
| `LIMIT 0 3` | Skip 0 players, then send at most 3 |
| `WITHSCORES` | Also send the scores |

## visual: Turn a page while the list changes

The lab has eight players and shows three on each page.

:::lab read-range

1. Press "Page 1", and then "Page 2 by place". Who is on the two pages?
2. Press "Page 1" again. Now press "zed arrives with 5000 points". Then press "Page 2 by place". Who is on page 2 now?
3. Press "Page 2 by score". Who is on it?
4. Press "4100 to 4700 points". Then choose "Highest score first (REV)". Why is the answer empty?

:::reveal What you should see
1. ana, bo and chen are on page 1. dev, eli and fay are on page 2.
2. chen, dev and eli. `zed` stands before them, so everybody moved down one place. You have already seen chen on page 1.
3. dev, eli and fay, as it should be. This question begins below the last score of page 1, which was 4820. It doesn't matter who arrived above.
4. With `REV` you have to write the higher number first: 4700, and then 4100.
:::

## application: Two rules for pages

**Remember the last score, not the page number.** Your program keeps the score of the last player on the page. For the next page it asks for the players below this score.

**Watch out for equal scores.** What if several players have exactly 4820 points, and only some of them were on page 1? This is called a [[tie]]. Then `(4820` would skip the others. In that case, ask again from `4820` without the bracket, and let your program leave out the names that it has already shown.

Reading by place is still right for the first page, and for questions like "the top ten".

## performance: Ask for a small part

Finding the first member of a range is quick, also in a very long list. After that, every member costs time, because Redis has to read it and send it. On our test server with a million members:

| Members in the answer | Time |
|---|---|
| 10, from the middle | 0.005 ms |
| 100,000 | 48 ms |
| All 1,000,000 | 452 ms |

`ZRANGE board 0 -1` reads the whole list. Don't do that with a long list. While the [[main thread]] builds the answer, all other clients wait.

## internals: How Redis reads a range

This part is for people who like to read code. You don't need it for the questions.

- `genericZrangebyrankCommand()` reads by place, and `genericZrangebyscoreCommand()` reads by score. Both find the first member and then go from neighbour to neighbour.
- `ZRANGE ... REV` finds the first member that it needs and then goes backwards.
- `LIMIT 100000 10` was slow in Redis 7.0, because Redis went over the 100,000 skipped members one by one. Redis 7.4 uses the spans of the skip list to jump there. The B+ tree of Redis 8.12 can do the same with its numbers of members.

## check: Check yourself

:::quiz
? What does the bracket in `(300` mean?
- [ ] The number is a place and not a score
- [x] Without 300 itself
- [ ] About 300
> `300` includes the players with exactly 300 points. `(300` leaves them out.
? You read page 2 of a list. Why is it safer to continue from the last score than from the last place?
- [ ] Scores are always whole numbers
- [x] New players change the places of others, but the last score that you saw stays the same number
- [ ] Reading by score doesn't use the main thread
> If somebody arrives above, all places below move by one. Then a player from page 1 appears again on page 2.
? A page needs the ten best players out of a million. What should your program ask for?
- [ ] All players, and then keep only the first ten
- [x] ZRANGE board 0 9 REV
- [ ] ZRANGE board 0 9
> Redis then reads and sends only ten players. Without REV you get the ten players with the lowest scores.
:::

## challenge: Neighbours in the list

:::challenge rank-neighbours

## next: A new structure for the same list

You can now read any part of a sorted list. So far, large lists were kept in a skip list. Redis 8.12 has replaced it. The next lesson shows the new structure, and what is better about it.

## refs
- src: t_zset.c genericZrangebyrankCommand | ZRANGE by place
- src: t_zset.c genericZrangebyscoreCommand | ZRANGE by score
- src: t_zset.c zslNthInRange | LIMIT with a large number to skip
- doc: https://redis.io/docs/latest/commands/zrange/ | ZRANGE with all its options
- doc: https://redis.io/docs/latest/commands/zrangebyscore/ | ZRANGEBYSCORE, the older command
