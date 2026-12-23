import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { JourneyLab, RespLab, TerminalLab } from "@/labs/basics";
import { ClusterLab, EventLoopLab, ReplicationLab } from "@/labs/distributed";
import { EvictionLab, ExpirationLab } from "@/labs/memory-pressure";
import { AofLab, RdbLab } from "@/labs/persistence";
import { HashLab, ListLab, MemoryLab, SetLab, SkipListLab, StringLab } from "@/labs/structures";

const click = (name: string | RegExp, i = 0) => fireEvent.click(screen.getAllByRole("button", { name })[i]);
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label, { selector: "input,select" }), { target: { value } });
/** The figure above a caption in the stats row. */
const stat = (label: string) => screen.getAllByText(label).map((x) => x.parentElement?.querySelector("b")?.textContent).find((x) => x !== undefined && x !== null);
const text = () => document.body.textContent ?? "";
const command = (line: string) => {
  const box = screen.getByLabelText("Redis command");
  fireEvent.change(box, { target: { value: line } });
  fireEvent.submit(box.closest("form")!);
};

describe("terminal", () => {
  it("keeps state, history and a clock", () => {
    render(<TerminalLab />);
    command('SET user:1 "John" EX 60');
    command("GET user:1");
    const out = screen.getByRole("log");
    expect(out.textContent).toContain('"John"');
    expect(text()).toContain("user:1");
    const box = screen.getByLabelText<HTMLInputElement>("Redis command");
    fireEvent.keyDown(box, { key: "ArrowUp" });
    expect(box.value).toBe("GET user:1");
    fireEvent.keyDown(box, { key: "ArrowUp" });
    expect(box.value).toContain("SET user:1");
    fireEvent.keyDown(box, { key: "ArrowDown" });
    fireEvent.keyDown(box, { key: "ArrowDown" });
    expect(box.value).toBe("");
    // A half typed line comes back.
    fireEvent.change(box, { target: { value: "GET us" } });
    fireEvent.keyDown(box, { key: "ArrowUp" });
    expect(box.value).toBe("GET user:1");
    fireEvent.keyDown(box, { key: "ArrowDown" });
    expect(box.value).toBe("GET us");
    // Tab completes a single word, never the rest of the line, and Shift+Tab leaves the box.
    const tab = (value: string, shiftKey = false) => {
      fireEvent.change(box, { target: { value } });
      return fireEvent.keyDown(box, { key: "Tab", shiftKey });
    };
    expect(tab("getd user:1")).toBe(true);
    expect(box.value).toBe("getd user:1");
    expect(tab("getd", true)).toBe(true);
    expect(tab("getd")).toBe(false);
    expect(box.value).toBe("GETDEL ");
    click("Skip an hour");
    expect(text()).toContain("expired");
    command("GET user:1");
    expect(out.textContent).toContain("(nil)");
    expect(text()).toContain("lazy expiration");
    command("NOPE");
    expect(out.textContent).toContain("unknown command");
    command("clear");
    expect(out.textContent).toBe("");
    fireEvent.change(box, { target: { value: "zadd" } });
    expect(text()).toContain("ZADD key");
  });
  it("cuts a very long reply and says so", () => {
    render(<TerminalLab />);
    command(`RPUSH big ${Array.from({ length: 250 }, (_, i) => i).join(" ")}`);
    command("LRANGE big 0 -1");
    const out = screen.getByRole("log").textContent ?? "";
    expect(out).toContain('200) "199"');
    expect(out).not.toContain('201) "200"');
    expect(out).toContain("There are 50 more");
  });
  it("says what the sample data and the clock buttons did", () => {
    render(<TerminalLab />);
    click("Load sample data");
    click("Load sample data");
    expect(text()).toContain("Six keys are ready");
    command("LLEN jobs");
    expect(screen.getByRole("log").textContent).toContain("(integer) 3");
    click("Skip an hour");
    click("Skip 10 seconds");
    expect(text()).toContain("1 hour and 10 seconds ahead");
    command("TTL user:1");
    expect(screen.getByRole("log").textContent).toContain("(integer) -2");
  });
});

describe("protocol inspector", () => {
  it("shows both directions and both versions", () => {
    render(<RespLab />);
    expect(text()).toContain("$6 \\r\\n the next part has 6 bytesuser:1 \\r\\n part 2 of 3");
    type("Command", "HGETALL cart");
    expect(text()).toContain("*4");
    click("RESP3");
    expect(text()).toContain("%2");
    type("Command", 'GET "oops');
    expect(text()).toContain("Add the missing quote");
    type("Command", "  ");
    expect(text()).toContain("Type a command, for example");
    type("Command", "GET user:99");
    expect(text()).toContain("_ \\r\\n there is no value");
  });
});

describe("command journey", () => {
  it("walks all stages and stops an unknown command at lookup", () => {
    render(<JourneyLab />);
    for (let i = 0; i < 9; i++) click("Next step");
    expect(text()).toContain("your program gets: OK");
    click(/Command travels/);
    expect(text()).toContain("35 bytes on the way");
    click("SETT user:1 John");
    for (const step of [/6\. Check/, /7\. Run/]) {
      click(step);
      expect(text()).toContain("Redis skips this step");
    }
    click("SET user:1");
    click(/6\. Check/);
    expect(text()).toContain("number of parts: wrong");
    click(/7\. Run/);
    expect(text()).toContain("Redis skips this step");
    click("GET queue");
    expect(text()).toContain("(error) WRONGTYPE");
    for (const [line, says] of [["", "Type a command"], ['SET "x', "Add the missing quote"], ["PUBLISH a b", "doesn't have the command PUBLISH"]]) {
      type("Command", line);
      click("Follow this command");
      expect(text()).toContain(says);
      expect(text()).toContain("(error) WRONGTYPE");
    }
  });
});

describe("strings", () => {
  it("changes encoding and capacity", () => {
    render(<StringLab variant="encodings" />);
    const enc = () => stat("Encoding (how it is stored)");
    expect(enc()).toBe("int");
    click("A short text");
    expect(enc()).toBe("embstr");
    // The key "n" has 1 byte, and key plus value may have 41.
    click("40 letters");
    expect(enc()).toBe("embstr");
    click("41 letters");
    expect(enc()).toBe("raw");
    expect(stat("Blocks of memory")).toBe("2");
    click("A short text");
    type("Key name", "a-very-long-key-name-for-a-small-value");
    click("Save (SET)");
    expect(enc()).toBe("raw");
    click("Add it at the end (APPEND)");
    expect(Number(stat("Free room for more text")?.split(" ")[0])).toBeGreaterThan(0);
    type("Key name", "");
    expect(screen.getByRole("button", { name: "Save (SET)" })).toHaveProperty("disabled", true);
    expect(text()).toContain("Type a name for the key first");
  });
  it("counts and overflows like Redis", () => {
    render(<StringLab variant="counters" />);
    click("Add 1 (INCR)");
    expect(text()).toContain("(integer) 42");
    click("The largest whole number");
    click("Add 1 (INCR)");
    expect(text()).toContain("increment or decrement would overflow");
    click("A word");
    click("Add 1 (INCR)");
    expect(text()).toContain("not an integer");
  });
  it("draws only the ends of a long value", () => {
    render(<StringLab variant="sds" />);
    type("Value", "a".repeat(5000));
    click("Save (SET)");
    expect(document.querySelectorAll(".byte").length).toBeLessThan(250);
    expect(text()).toMatch(/[\d,]+ more bytes/);
  });
});

describe("lists", () => {
  it("splits into nodes and folds back", () => {
    render(<ListLab variant="quicklist" />);
    const enc = () => stat("Encoding (how it is stored)");
    for (let i = 0; i < 6; i++) click("Add at the back (RPUSH)");
    expect(enc()).toBe("quicklist");
    expect(Number(stat("Nodes"))).toBeGreaterThan(1);
    for (let i = 0; i < 8; i++) click("Take from the front (LPOP)");
    expect(enc()).toBe("listpack");
    click("Take from the front (LPOP)");
    expect(text()).toContain("Redis has deleted the key");
    expect(screen.getByRole("button", { name: "Take from the front (LPOP)" })).toHaveProperty("disabled", true);
    click("Add at the front (LPUSH)");
    expect(stat("Values in the list")).toBe("1");
  });
  it("draws only some nodes of a long list, and says so", () => {
    render(<ListLab variant="quicklist" />);
    for (let i = 0; i < 20; i++) click("Add six values at once");
    const nodes = Number(stat("Nodes"));
    expect(document.querySelectorAll(".qnode").length).toBe(12);
    expect(text()).toContain(`${nodes - 12} more nodes`);
  });
  it("packs small integers into two bytes", () => {
    render(<ListLab variant="listpack" />);
    expect(text()).toContain("2 bytes, number");
    click("Add at the back (RPUSH)");
    expect(text()).toContain("3 bytes, number");
    expect(text()).toContain("= 12 bytes");
  });
});

describe("hashes", () => {
  it("converts at nine fields and stays converted", () => {
    render(<HashLab variant="threshold" />);
    const enc = () => stat("Encoding (how it is stored)");
    for (let i = 0; i < 5; i++) click("Save the field (HSET)");
    expect(stat("Fields")).toBe("8");
    expect(enc()).toBe("listpack");
    click("Save the field (HSET)");
    expect(enc()).toBe("hashtable");
    for (let i = 0; i < 8; i++) click("Delete the last field (HDEL)");
    expect(stat("Fields")).toBe("1");
    expect(enc()).toBe("hashtable");
  });
  it("rehashes from the ninth field", () => {
    render(<HashLab variant="rehash" />);
    const move = () => stat("Move to another table");
    expect(text()).toContain("Table: 8 buckets");
    expect(move()).toBe("not running");
    click("Save the field (HSET)");
    expect(text()).toContain("New table: 16 buckets");
    click("Read a field that isn't there");
    expect(text()).toContain("of the new table");
    for (let i = 0; i < 12; i++) click("Read the first field");
    expect(move()).toBe("not running");
    expect(text()).toContain("Table: 16 buckets");
  });
});

describe("sets", () => {
  it("walks through three encodings", () => {
    render(<SetLab variant="encodings" />);
    const enc = () => stat("Encoding (how it is stored)");
    click("Add 1 and 9");
    expect(text()).toContain("3 members × 2 = 14 bytes");
    click("Add 70000");
    expect(text()).toContain("4 members × 4 = 24 bytes");
    // The numbers stay wide when the big one leaves, as in intset.c.
    click("Remove (SREM)");
    expect(text()).toContain("3 members × 4 = 20 bytes");
    click("Add 70000");
    click("Add the word apple");
    expect(enc()).toBe("listpack");
    click("Remove (SREM)");
    expect(enc()).toBe("listpack");
    click("Add 130 words");
    expect(enc()).toBe("hashtable");
    type(/^Members/, " ");
    expect(screen.getByRole("button", { name: "Add (SADD)" })).toHaveProperty("disabled", true);
    expect(text()).toContain("Type one or more members first");
  });
  it("counts the work", () => {
    render(<SetLab variant="algebra" />);
    expect(stat("Checks made")).toBe("3");
    click("Swap A and B");
    expect(stat("Checks made")).toBe("3");
    click("Swap A and B");
    click("In any set (SUNION)");
    expect(stat("Members added or removed")).toBe("23");
    click("Only in A (SDIFF)");
    expect(stat("Members in the answer")).toBe("2");
    expect(stat("Checks made")).toBe("3");
    click("Swap A and B");
    expect(stat("Members in the answer")).toBe("19");
    expect(stat("Checks made")).toBe("20");
    click("One big set and two small ones");
    expect(text()).toContain("way 2");
    expect(stat("Members added or removed")).toBe("25");
    expect(stat("Members in the answer")).toBe("15");
  });
});

describe("skip list", () => {
  it("adds, searches, moves and removes", () => {
    render(<SkipListLab />);
    type("Levels", "4");
    click("Add");
    expect(text()).toContain("Added ivy with 4 levels");
    type("Member to find or change", "ivy");
    click("Search");
    expect(text()).toContain("Found ivy after");
    expect(stat("Comparisons in a simple list with one level")).toBe("6");
    click("Step back");
    click("Step forward");
    click("Score +5");
    expect(text()).toContain("Redis only changed the number");
    click("Score +150");
    expect(text()).toContain("took it out of the list and put it back in");
    click("Remove");
    expect(text()).toContain("Removed ivy");
  });
  it("says what to type instead of adding a member without a score", () => {
    render(<SkipListLab />);
    const add = () => screen.getByRole<HTMLButtonElement>("button", { name: "Add" });
    for (const wrong of ["", "0x10", "ten"]) {
      type("Score", wrong);
      expect(add().disabled).toBe(true);
      expect(text()).toContain("Type a number for the score");
    }
    type("Score", "0");
    expect(add().disabled).toBe(false);
    type("New member", "fay");
    expect(text()).toContain("fay is already in the list");
    type("New member", " ");
    expect(text()).toContain("Type a name for the new member");
  });
  it("adds the jumps up to the rank", () => {
    render(<SkipListLab variant="ranks" />);
    click("Search");
    const m = /add up to ([\d + ]+) = (\d+), so fay is number (\d+)\. ZRANK counts from 0, so its answer is (\d+)/.exec(text())!;
    expect(m[1].split(" + ").reduce((a, b) => a + Number(b), 0)).toBe(Number(m[2]));
    expect(Number(m[3])).toBe(6);
    expect(Number(m[4])).toBe(5);
    expect(text()).toContain("8 - 2 = 6");
  });
  it("shows which side answers", () => {
    render(<SkipListLab variant="dual" />);
    click("Read the score (ZSCORE)");
    expect(text()).toContain("Redis did not search the skip list");
    expect(text()).toContain("in order of score (not used)");
    click("Find the position (ZRANK)");
    expect(text()).toContain("(integer) 3");
    click("First three players (ZRANGE)");
    expect(text()).toContain("players by name (not used)");
    click("Add 60 points (ZINCRBY)");
    expect(text()).toContain("270");
  });
});

describe("memory", () => {
  it("lists the blocks and compares keys with a hash", () => {
    render(<MemoryLab />);
    expect(stat("Blocks of memory")).toBe("1");
    expect(stat("Memory in total")).toBe("72 B");
    click("Save a value of 100 bytes");
    expect(stat("Blocks of memory")).toBe("2");
    click("Save 10 facts as 10 keys");
    const many = Number(stat("Bytes in these blocks")?.split(" ")[0]);
    click("Save 10 facts as one hash");
    expect(Number(stat("Bytes in these blocks")?.split(" ")[0])).toBeLessThan(many / 3);
  });
  it("asks for a key name", () => {
    render(<MemoryLab />);
    type("Key name", "");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Save (SET)" }).disabled).toBe(true);
    expect(text()).toContain("Type a name for the key first");
  });
  it("leaves gaps after deletes here and there, not after neighbours", () => {
    render(<MemoryLab variant="pages" />);
    click("Delete blocks here and there");
    expect(Number(stat("Memory in use ÷ data"))).toBeGreaterThan(1.7);
    expect(text()).toContain("This is bad");
    const held = stat("Pages in use");
    click("Add 48 blocks");
    expect(stat("Pages in use")).toBe(held);
    click("Reset");
    click("Delete neighbouring blocks");
    expect(Number(stat("Memory in use ÷ data"))).toBeCloseTo(1, 1);
    expect(text()).toContain("10 pages became empty");
  });
});

describe("eviction", () => {
  it("evicts, replays under another policy, and refuses under volatile-lru", () => {
    render(<EvictionLab />);
    for (let i = 0; i < 6; i++) click("Add a key");
    expect(stat("Keys deleted to make room")).toBe("2");
    type("Rule (maxmemory-policy)", "noeviction");
    expect(stat("New keys refused")).toBe("2");
    type("Rule (maxmemory-policy)", "volatile-ttl");
    expect(stat("Keys deleted to make room")).toBe("2");
    for (let i = 0; i < 4; i++) click("Add a key");
    expect(text()).toContain("It behaves like noeviction");
    fireEvent.click(document.querySelector("button.kcard")!);
    expect(Number(stat("Reads that found the key"))).toBe(1);
    click("Press a key to write it");
    fireEvent.click(document.querySelector("button.kcard")!);
    expect(text()).toMatch(/Wrote [a-z]\./);
  });
  it("lets protected keys grow to 1.25 times the limit, then refuses", () => {
    render(<EvictionLab />);
    for (let i = 0; i < 4; i++) click("Add a key");
    for (let i = 0; i < 4; i++) {
      click("Protect every key (BLESS)");
      click("Add a key");
    }
    expect(stat("Keys in memory (the limit is 12)")).toBe("15");
    expect(stat("New keys refused")).toBe("1");
    expect(stat("Keys deleted to make room")).toBe("0");
    expect(text()).toContain("1.25 times the limit");
  });
  it("removes a key when its TTL is over", () => {
    render(<EvictionLab />);
    for (let i = 0; i < 5; i++) click("Wait a minute");
    expect(text()).toContain("The TTL of a is over");
    expect(stat("Keys in memory (the limit is 12)")).toBe("7");
    expect(stat("Keys deleted to make room")).toBe("0");
  });
  it("compares sample sizes", () => {
    render(<EvictionLab variant="sampling" />);
    expect(screen.getAllByRole("img")).toHaveLength(3);
    const place = () => screen.getAllByRole("img").map((x) => Number(/number (\d+)/.exec(x.getAttribute("aria-label")!)![1]));
    expect(place()).toEqual([95, 23, 15]);
    const before = text();
    click("Use other page views");
    expect(text()).not.toBe(before);
    expect(place()).toEqual(place().slice().sort((a, b) => b - a));
  });
});

describe("expiration", () => {
  it("separates lazy from active", () => {
    render(<ExpirationLab />);
    fireEvent.click(screen.getByLabelText("Background cleaning"));
    type("How long the keys live (TTL)", "all 10 s");
    for (let i = 0; i < 11; i++) click("1 second later");
    expect(stat("Expired, but still in memory")).toBe("80");
    click(/^k7:/);
    expect(stat("Deleted by a read")).toBe("1");
    fireEvent.click(screen.getByLabelText("Background cleaning"));
    click("0.1 seconds later");
    expect(stat("Expired, but still in memory")).toBe("0");
    expect(stat("Deleted by the cleaning")).toBe("79");
  });
  it("plays on its own clock and pauses", () => {
    vi.useFakeTimers();
    render(<ExpirationLab />);
    click("Play");
    act(() => void vi.advanceTimersByTime(2000));
    expect(stat("Clock")).toBe("2.0 s");
    click("Pause");
    act(() => void vi.advanceTimersByTime(2000));
    expect(stat("Clock")).toBe("2.0 s");
    vi.useRealTimers();
  });
  it("flattens the wave with jitter, and the chart fits on a phone", () => {
    const { container } = render(<ExpirationLab variant="jitter" />);
    expect(stat("Most keys that expire in one second")).toBe("1,000");
    type(/jitter/, "40");
    expect(parseInt(stat("Most keys that expire in one second")!)).toBeLessThan(100);
    type(/^TTL/, "120");
    expect(container.querySelectorAll(".wave i").length).toBeLessThanOrEqual(60);
  });
});

describe("persistence", () => {
  it("saves, copies pages, crashes and recovers", () => {
    render(<RdbLab />);
    click("Save a snapshot (BGSAVE)");
    click(/Change k1,/);
    click(/Change k2,/);
    expect(stat("Pages copied by Linux in this save")).toBe("1 of 4");
    for (let i = 0; i < 4; i++) click("Child saves the next page");
    expect(stat("In the file dump.rdb")).toBe("16 keys");
    expect(stat("Changes since the last save")).toBe("2");
    click("Crash the server");
    click("Start the server again");
    expect(text()).toContain("Lost, or back to an older value: k1, k2.");
  });
  it("makes ten changes and finishes a save in one go", () => {
    render(<RdbLab variant="gap" />);
    expect(stat("Changes since the last save")).toBe("16");
    click("Save a snapshot (BGSAVE)");
    click("Finish the save");
    expect(stat("Keys that a crash would lose or set back")).toBe("0");
    click("Make 10 changes");
    expect(stat("Changes since the last save")).toBe("10");
    expect(stat("Keys that a crash would lose or set back")).toBe("10");
  });
  it("tells a kill from a power cut", () => {
    render(<AofLab />);
    click("Add 1 (INCR hits)");
    click("Let 0.1 s pass");
    click("Kill the Redis process");
    expect(text()).toContain("No confirmed change was lost.");
    click("Start Redis again");
    click("Add 1 (INCR hits)");
    click("Let 0.1 s pass");
    click("Cut the power");
    expect(text()).toContain("1 confirmed change lost");
    click("Start Redis again");
    expect(text()).toContain("hits was 2 before the crash and is 1 now.");
    click("Reset");
    click(/^always/);
    click("Add 1 (INCR hits)");
    click("Let 0.1 s pass");
    click("Cut the power");
    expect(text()).toContain("No confirmed change was lost.");
  });
  it("rewrites into a base file", () => {
    render(<AofLab variant="rewrite" />);
    expect(stat("Files that Redis needs now")).toBe("base.1 + incr.1");
    click("Add 1, twenty times");
    click("Let 0.1 s pass");
    click("Start a rewrite (BGREWRITEAOF)");
    click("Add 1 (INCR hits)");
    expect(stat("Files that Redis needs now")).toBe("base.1 + incr.1 + incr.2");
    click("Let 1 s pass");
    click("Let 1 s pass");
    expect(stat("Files that Redis needs now")).toBe("base.2 + incr.2");
    expect(text()).toContain("hits=20");
    expect(stat("Value of hits in memory")).toBe("21");
  });
});

describe("event loop", () => {
  it("shows the damage of a slow command", () => {
    render(<EventLoopLab variant="slow" />);
    const label = "99 of 100 requests took at most (p99)";
    const p99 = stat(label);
    click("Keep these numbers to compare");
    type(/One slow command/, "5");
    expect(stat(label)).not.toBe(p99);
    expect(stat("The slowest request took")).toMatch(/^5\.\d+ ms$/);
    expect(text()).toContain(`Kept before: p50 211 µs, p99 ${p99}`);
  });
  it("frees the main thread with I/O threads", () => {
    render(<EventLoopLab variant="threads" />);
    const rate = () => Number(stat("Requests per second in this model")?.replace(/,/g, ""));
    const one = rate();
    type(/io-threads/, "4");
    expect(rate()).toBeGreaterThan(one * 1.3);
  });
});

describe("replication", () => {
  it("resyncs partially, then fully", () => {
    render(<ReplicationLab />);
    click("Disconnect node-b");
    click("Make 3 changes");
    click("Reconnect node-b");
    expect(text()).toContain("+CONTINUE");
    for (let i = 0; i < 4; i++) click("Next step (0.1 s)");
    click("Disconnect node-b");
    for (let i = 0; i < 4; i++) click("Make 3 changes");
    click("Reconnect node-b");
    expect(text()).toContain("+FULLRESYNC");
  });
  it("loses writes on failover", () => {
    render(<ReplicationLab variant="failover" />);
    for (const r of screen.getAllByLabelText(/Delay to/, { selector: "input" })) fireEvent.change(r, { target: { value: "5" } });
    click("Make 4 changes");
    click("Crash the primary");
    expect(text()).toContain("4 confirmed changes (120 bytes) never reached");
    click("Bring node-a back as a replica");
    expect(text()).toContain("+FULLRESYNC");
  });
});

describe("cluster", () => {
  it("adds a node, rebalances and corrects the client", () => {
    render(<ClusterLab variant="slots" />);
    for (let i = 0; i < 12; i++) click("Save it (SET)");
    click("Add a server");
    click("Share the slots equally");
    expect(stat("The client's slot table")).toBe("out of date");
    expect(text()).toContain("4,096 of 16,384 slots moved to another server. 3 of 12 keys moved with them.");
    for (const b of within(document.querySelector(".lab")!).getAllByRole("button", { name: /^Read user/ })) fireEvent.click(b);
    expect(stat("The client's slot table")).toBe("up to date");
  });
  it("saves ten keys that are not there yet", () => {
    render(<ClusterLab variant="slots" />);
    click("Save 10 keys");
    click("Save 10 keys");
    expect(stat("Keys saved")).toBe("20");
  });
  it("migrates a slot with ASK, then MOVED", () => {
    render(<ClusterLab variant="migrate" />);
    const said = () => document.querySelectorAll(".panel .log")[0].textContent;
    click("Save it (SET)");
    click("Save it (SET)");
    click("Start the move");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Finish the move" }).disabled).toBe(true);
    click("Move one key");
    click("Read {m}:1");
    expect(said()).toMatch(/Client to C: GET \{m\}:1.*ASK 15627 A.*Client to A: ASKING.*Client to A: GET \{m\}:1A answers: "v"/);
    click("Read {m}:2");
    expect(said()).not.toContain("ASK");
    click("Move one key");
    click("Finish the move");
    click("Read {m}:1");
    expect(said()).toContain("(error) MOVED 15627 A");
  });
  it("loses coverage when a primary and its replica stop", () => {
    render(<ClusterLab variant="stop" />);
    click("Stop A");
    expect(stat("Cluster state")).toBe("ok");
    click("Stop A1");
    expect(stat("Cluster state")).toBe("fail");
    fireEvent.click(screen.getByLabelText(/cluster-require-full-coverage/));
    expect(stat("Cluster state")).toBe("ok");
  });
});
