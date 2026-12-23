import type { Algo } from "@/sims/ratelimit";

/**
 * The Lua scripts the rate limiter project shows. `npm run verify:redis` runs each of them
 * against a real Redis server and checks how many requests it lets through.
 * ARGV: limit, window in ms, then a unique request id (log) or ms into the window (counter).
 */
export const SCRIPTS: Record<Algo, { keys: string; script: string }> = {
  fixed: {
    keys: "KEYS[1] = rl:{user:42}:<window number>",
    script: `-- count this request
local n = redis.call('INCR', KEYS[1])
-- the first request of a window: delete the counter when the window is over
if n == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[2])
end
-- above the limit: refuse
if n > tonumber(ARGV[1]) then return 0 end
return 1`,
  },
  log: {
    keys: "KEYS[1] = rl:{user:42}",
    script: `-- the time now, in milliseconds
local t = redis.call('TIME')
local now = t[1] * 1000 + math.floor(t[2] / 1000)
-- delete the requests that are too old
redis.call('ZREMRANGEBYSCORE', KEYS[1], 0, now - ARGV[2])
-- count what is left: refuse if the limit is reached
if redis.call('ZCARD', KEYS[1]) >= tonumber(ARGV[1]) then
  return 0
end
-- remember this request with its time
redis.call('ZADD', KEYS[1], now, ARGV[3])
redis.call('PEXPIRE', KEYS[1], ARGV[2])
return 1`,
  },
  counter: {
    keys: "KEYS[1] = rl:{user:42}:<this window>, KEYS[2] = rl:{user:42}:<the window before>",
    script: `-- read both counters; a counter that doesn't exist is 0
local cur = tonumber(redis.call('GET', KEYS[1]) or '0')
local prev = tonumber(redis.call('GET', KEYS[2]) or '0')
-- how much of the window before still counts, from 1 (all) to 0 (nothing)
local weight = 1 - ARGV[3] / ARGV[2]
-- estimate the requests, with this one: refuse if that is too many
if prev * weight + cur + 1 > tonumber(ARGV[1]) then
  return 0
end
-- count this request, and keep the counter for two windows
redis.call('INCR', KEYS[1])
redis.call('PEXPIRE', KEYS[1], ARGV[2] * 2)
return 1`,
  },
  bucket: {
    keys: "KEYS[1] = rl:{user:42}",
    script: `local limit, window = tonumber(ARGV[1]), tonumber(ARGV[2])
-- the time now, in milliseconds
local t = redis.call('TIME')
local now = t[1] * 1000 + math.floor(t[2] / 1000)
-- how many tokens were left, and when that was; a new bucket is full
local b = redis.call('HMGET', KEYS[1], 'tokens', 'at')
local tokens = tonumber(b[1] or limit)
local at = tonumber(b[2] or now)
-- add the tokens that came in since then, but never more than the bucket holds
tokens = math.min(limit, tokens + (now - at) * limit / window)
-- take one token, if there is a whole one
local ok = tokens >= 1
if ok then tokens = tokens - 1 end
-- save the tokens and the time
redis.call('HSET', KEYS[1], 'tokens', tokens, 'at', now)
redis.call('PEXPIRE', KEYS[1], window)
return ok and 1 or 0`,
  },
};
