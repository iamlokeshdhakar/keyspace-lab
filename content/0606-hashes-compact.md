---
title: "Compact hashes: field names stored once"
minutes: 12
summary: Often thousands of hashes have the same field names. A normal hash stores these names again in every key. Redis 8.10 can store one shared list of names, and then each key holds only its values. You have to turn this on. It saves memory only when many keys have the same names.
versions: New in Redis 8.10, and off at the start. Everything here comes from the source code and the docs. It was not tried on a real server.
objectives:
- Say what is shared and what stays in each key
- Decide whether your data gets smaller with it
- Turn it on, and check that it works
concepts:
- Template
- Hash
- Field
- Listpack
- Encoding
---
## problem: The same words a million times

You keep a million users as small hashes:

```redis
HSET user:1 first_name Ana email_address ana@example.com subscription_plan pro
HSET user:2 first_name Ben email_address ben@example.com subscription_plan free
```

The values are different. But the words `first_name`, `email_address` and `subscription_plan` are in every hash. In a small hash like this, the names can need more memory than the values.

A table in a database writes the names of its columns only once, at the top. Can Redis do that too?

## concept: One list of names for all

Yes, since Redis 8.10. It stores the list of field names once, outside of the keys. This list is called a **template**. A key with the same field names holds the number of the template, and then only its values.

```text
template 0:   first_name | email_address | subscription_plan
user:1:       0 | Ana | ana@example.com | pro
user:2:       0 | Ben | ben@example.com | free
```

Such a hash is called a **compact hash**. Your program doesn't notice the difference. `HGET`, `HSET` and `HGETALL` work as before. Only the order of the fields in `HGETALL` can change.

With `OBJECT ENCODING` you see one of two forms:

| Encoding | What the key holds |
|---|---|
| `template-listpack` | One packed block: the number of the template, then the values |
| `template-array` | One address for each value. Redis uses this form when a value is longer than 64 bytes, or when there are more than 512 fields |

These two limits are the settings that you know from small hashes.

## visual: When does it save memory?

:::lab hash compact

1. Move "Users with the same fields" to 1. Which form needs more memory?
2. Move it slowly to the right. From how many users on do you save memory?
3. Go to 200. How much do you save? Then choose "Names of two letters". Why is it less?
4. Choose "Long names" again and press "One more field for user:0". How many templates are there now?
5. Press "A TTL for one field of user:0" and look at `user:0`. What happened to its names?

:::reveal What you should see
1. The compact hash: about 320 bytes and not 192. One user alone has to pay for the whole template.
2. From 3 users on.
3. About half: 97 bytes and not 192. With names of two letters it is only a quarter, because there is less to share.
4. Two. `user:0` has a different list of names now, so it needs a template of its own.
5. It has its own copy again. Compact hashes have no place for the end time of a field.
:::

## example: Turn it on

There are two ways. The first one needs no change in your program:

```redis
CONFIG SET hash-min-template-entries 3
```

The number says how many fields a hash must have, at least. `0` is the normal value and means off. Redis doesn't change all hashes at once. Each hash changes with the next write to it.

The second way is for loading many hashes at once. You send the names one time, and then only values:

```redis
HIMPORT PREPARE people first_name email_address subscription_plan
HIMPORT SET user:1 people Ana ana@example.com pro
HIMPORT SET user:2 people Ben ben@example.com free
```

`people` is a name for this list. It belongs to the connection: another connection doesn't know it. (The terminal of this site knows the setting, but not `HIMPORT`.)

## example: Is it worth it for you?

A template needs about 80 bytes, and then an address and a text for each name. All keys that use it share this cost.

**Good:** a million users with the same ten fields. A template of a few hundred bytes, divided by a million, is almost nothing.

**Bad:** shopping carts with product numbers as field names. Almost every cart has other products, so almost every cart needs its own template. This needs more memory than before.

**Also bad:** hashes whose fields come and go. A template never changes, because other keys use it. So for each new field Redis has to find or create another template. This makes writes slower.

## performance: Check the result

`INFO memory` shows two numbers:

- `hash_templates`: how many templates there are
- `hash_template_keys`: how many keys use one

Many keys for each template are good, for example 50,000 keys and 3 templates. If you see 50,000 keys and 40,000 templates, turn the setting off.

:::note trap
Turning the setting off doesn't change the hashes that are already compact. They stay compact as long as the key exists. Only a field with a TTL turns such a hash back into a normal one. You can also delete the key and save it again.
:::

## internals: How Redis finds a template

This part is for people who like to read code. You don't need it for the questions.

- `hashTypeTryConvertToTemplate()` runs after a write. It sorts the names, short names first, and looks whether a template with exactly these names is already there. So it doesn't matter in which order you sent the fields.
- `hashTemplateFieldIndex()` finds a field with a [[binary search]] in the sorted names. The position of the name is also the position of the value.
- When the last key leaves a template, Redis deletes it.

## check: Check yourself

:::quiz
? A million users share one template. You run `HSET user:7 beta 1`, and nobody else has the field `beta`. What happens?
- [ ] All users get an empty field `beta`
- [x] `user:7` gets another template, which only it uses
- [ ] Redis answers with an error, because the names don't fit
> A template never changes, because other keys use it. Your command works as always, but this one key now has the cost of its own template.
? You set `hash-min-template-entries` to 3 on a running server. What happens to the hashes that are already there?
- [ ] Redis changes all of them at once, and the clients wait
- [x] Each one changes with the next write to it
- [ ] Nothing, until you start the server again
> Redis checks this after a write. A hash that is only read stays as it is.
? For which data does this save the least?
- [ ] A million sensors with the same eight fields
- [ ] 50,000 sessions with four long field names
- [x] Shopping carts with product numbers as field names
> Almost no two carts have the same names. So there is nothing to share.
:::

## challenge: Make them share

:::challenge hash-shared-names

## next: A clock for one field

Compact hashes have no place for the end time of a field. The last lesson of this module is about the hashes that have one: single fields that disappear after some time.

## refs
- src: t_hash.c hashTypeTryConvertToTemplate | When a hash becomes compact
- src: t_hash.c hashTemplateFieldIndex | Finds a field in the shared names
- src: server.h hashTemplate | The template
- src: redis.conf hash-min-template-entries | Off at the start
- doc: https://redis.io/docs/latest/develop/data-types/hashes/ | Hashes, with a part about compact hashes
- doc: https://redis.io/docs/latest/commands/himport-prepare/ | HIMPORT PREPARE
- doc: https://redis.io/docs/latest/commands/himport-set/ | HIMPORT SET
