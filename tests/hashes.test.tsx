/** Module 6: from a name to a bucket, many counters in few hashes, shared names, and a TTL for one field. */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MiniRedis } from "@/engine/redis";
import { BucketLab, tableOf } from "@/labs/foundations/bucket";
import { PackLab } from "@/labs/foundations/pack";
import { HashLab } from "@/labs/structures";
import { pack, place } from "@/sims/pack";

const text = () => document.body.textContent ?? "";
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const stat = (label: string) => screen.getAllByText(label).map((x) => x.parentElement?.querySelector("b")?.textContent).find(Boolean);
const steps = () => [...document.querySelectorAll(".divide b")].map((x) => x.textContent);

describe("many counters", () => {
  // used_memory before and after on redis-server 7.0.15, a million counters with the value 1.
  it("needs as much for small hashes as a real server", () => {
    expect(Math.abs(pack(1_000_000, 500, 512).bytes / 5_264_384 - 1)).toBeLessThan(0.02);
    expect(Math.abs(pack(1_000_000, 100, 512).bytes / 5_275_760 - 1)).toBeLessThan(0.07);
  });
  it("agrees with the simulator for one hash", () => {
    for (const [per, limit] of [[100, 512], [500, 512], [1000, 512], [1000, 1000]] as const) {
      const r = new MiniRedis({ now: () => 0, config: { "hash-max-listpack-entries": String(limit) } });
      for (let i = 0; i < per; i++) r.call(["HSET", "clicks:0", String(i), "1"]);
      const kv = r.db.get("clicks:0");
      const p = pack(per, per, limit);
      expect(kv?.value.enc).toBe(p.form);
      // Chains depend on the hash function. Their number in the calculation is an average.
      expect(Math.abs((r.usedMemory() - p.bytes) / p.bytes)).toBeLessThan(0.03);
      expect(kv && r.keyMemory(kv)).toBeGreaterThan(0);
    }
  });
  it("finds the place of a counter", () => {
    expect(place(1234, 500)).toEqual({ hash: 2, field: 234 });
    expect(place(1733, 500)).toEqual({ hash: 3, field: 233 });
  });
  it("works as the lesson says", () => {
    render(<PackLab />);
    expect(stat("Memory in total")).toBe("43.94 MB");
    press("500 in one hash");
    expect(stat("Encoding (how it is stored)")).toBe("listpack (one block)");
    expect(stat("Memory in total")).toBe("4.97 MB");
    type("Number of a product", "777");
    expect(text()).toContain("HINCRBY clicks:1 277 1");
    press("1,000 in one hash");
    expect(stat("Encoding (how it is stored)")).toBe("hashtable");
    press("1,000");
    expect(stat("Memory in total")).toBe("4.93 MB");
    expect(stat("Names to compare for the last field")).toBe("1,000");
    type("Number of a product", "2000000");
    expect(text()).toContain("Type a whole number from 0 to 999,999");
  });
});

describe("from a name to a bucket", () => {
  it("puts every field into the table", () => {
    for (const f of [8, 64]) for (const b of [8, 16, 64]) expect(tableOf(f, b).ht[0].flat()).toHaveLength(f);
  });
  it("works as the lesson says", () => {
    render(<BucketLab />);
    expect(steps().slice(1)).toEqual(["1", "1"]);
    press("shop");
    expect(steps().slice(1)).toEqual(["0", "2"]);
    press("sofa");
    expect(text()).toContain("so there is no field with this name");
    press("64 fields");
    expect(stat("Longest chain")).toBe("14");
    expect(stat("Load factor (fields for each bucket)")).toBe("8");
    press("64 buckets");
    expect(stat("Longest chain")).toBe("5");
  });
});

describe("a small hash", () => {
  it("counts and deletes one field", () => {
    render(<HashLab variant="threshold" />);
    press("Add 1 to the field (HINCRBY)");
    expect(stat("Fields")).toBe("4");
    type("Field", "city");
    press("Delete this field (HDEL)");
    expect(stat("Fields")).toBe("3");
    press("Add 1 to the field (HINCRBY)");
    type("Field", "name");
    press("Add 1 to the field (HINCRBY)");
    expect(text()).toContain("hash value is not an integer");
  });
});

describe("compact hashes", () => {
  const normal = () => Number(stat("Normal hash, bytes for each user"));
  const compact = () => Number(stat("Compact hash, bytes for each user (about)"));
  const users = (n: number) => fireEvent.change(screen.getByRole("slider"), { target: { value: String(n) } });
  it("works as the lesson says", () => {
    render(<HashLab variant="compact" />);
    users(1);
    expect([normal(), compact()]).toEqual([192, 320]);
    users(2);
    expect(compact()).toBeGreaterThan(normal());
    users(3);
    expect(compact()).toBeLessThan(normal());
    users(200);
    expect([normal(), compact()]).toEqual([192, 97]);
    press("Names of two letters");
    expect(stat("Memory saved")).toBe("25%");
    press("Long names");
    press("One more field for user:0");
    expect(stat("Lists of names (templates)")).toBe("2");
    press("One more field for all users");
    expect(stat("Lists of names (templates)")).toBe("1");
    press("A value of 65 letters for user:0");
    expect(text()).toContain("user:0 as a compact hash: template-array");
    press("A TTL for one field of user:0");
    expect(text()).toContain("user:0 as a compact hash: listpackex");
  });
});

describe("a TTL for one field", () => {
  const give = () => press("Give it a time (HEXPIRE)");
  const inMemory = () => stat("Fields in memory (HLEN)");
  const read = () => stat("Fields that a reader gets (HGETALL)");
  it("works as the lesson says", () => {
    render(<HashLab variant="field-ttl" />);
    give();
    expect(stat("Encoding (how it is stored)")).toBe("listpackex");
    expect(document.querySelector(".ttl-row span")?.textContent).toBe("code");
    press("20 seconds pass");
    expect([inMemory(), read()]).toEqual(["3", "2"]);
    press("Read the field (HGET)");
    expect([inMemory(), read()]).toEqual(["2", "2"]);
    press("Reset");
    give();
    press("Save a new value (HSET)");
    expect(text()).not.toContain("s left");
    press("Reset");
    press("On");
    give();
    press("20 seconds pass");
    expect(inMemory()).toBe("2");
    expect(text()).toContain("The background cleaning deleted: code.");
  });
  it("keeps the time when the hash becomes a table", () => {
    render(<HashLab variant="field-ttl" />);
    give();
    press("Add another field");
    press("Add another field");
    expect(stat("Encoding (how it is stored)")).toBe("hashtable");
    expect(text()).toContain("10 s left");
    press("Remove the time (HPERSIST)");
    expect(text()).not.toContain("s left");
  });
});
