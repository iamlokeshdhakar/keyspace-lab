"use client";
import { useState } from "react";
import { Btn, Field, LabFrame, Stats } from "@/components/ui";
import { hex, intact, rdbFile, type FileKey } from "@/sims/rdbfile";

const END = 1_893_456_000_000;
const START: FileKey[] = [
  { key: "city", value: "Pune", expireAt: null },
  { key: "visits", value: "1200", expireAt: null },
  { key: "offer", value: "lamp", expireAt: END },
];
const FACTS: [string, string][] = [["redis-ver", "8.12.2"], ["redis-bits", "64"], ["ctime", "1766400000"], ["used-mem", "963840"], ["aof-base", "0"]];

/** A small dump.rdb, byte by byte, and what one wrong byte does. */
export function RdbFileLab() {
  const [keys, setKeys] = useState(START);
  const [name, setName] = useState("colour");
  const [value, setValue] = useState("red");
  const [ends, setEnds] = useState(false);
  const [broken, setBroken] = useState(false);
  const parts = rdbFile(keys, { version: "0017", facts: FACTS });
  // One bit of the last value, so that the text is still there but wrong.
  const hit = parts.length - 3;
  const shown = parts.map((p, i) => (broken && i === hit ? { ...p, bytes: p.bytes.map((b, j) => (j === p.bytes.length - 1 ? b ^ 1 : b)) } : p));
  const all = shown.flatMap((p) => p.bytes);
  const ok = intact(all);
  const why = !name || !value ? "Type a name and a value first." : keys.some((k) => k.key === name) ? "There is already a key with this name." : keys.length >= 6 ? "The lab stops at 6 keys." : "";
  return (
    <LabFrame id="rdb" title="Inside the file dump.rdb" onReset={() => (setKeys(START), setName("colour"), setValue("red"), setEnds(false), setBroken(false))}>
      <form className="row end" onSubmit={(e) => (e.preventDefault(), !why && (setKeys([...keys, { key: name, value, expireAt: ends ? END : null }]), setBroken(false)))}>
        <Field label="Name of the key" size="w-m" value={name} maxLength={20} onChange={(e) => setName(e.target.value)} />
        <Field label="Value" size="w-m" value={value} maxLength={20} onChange={(e) => setValue(e.target.value)} />
        <label className="check">
          <input type="checkbox" checked={ends} onChange={(e) => setEnds(e.target.checked)} /> It ends on 1 January 2030
        </label>
        <Btn kind="primary" type="submit" disabled={!!why}>
          Add this key
        </Btn>
      </form>
      {why && <p className="small muted" style={{ margin: 0 }}>{why}</p>}
      <div className="scroll fits" tabIndex={0} role="group" aria-label="The parts of the file">
        <table>
          <thead>
            <tr>
              <th>Bytes in the file</th>
              <th>What they mean</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((p, i) => (
              <tr key={i}>
                <td className={`mono small hexes ${broken && i === hit ? "is-bad" : ""}`}>{hex(p.bytes)}</td>
                <td>{p.what}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Stats items={[["Size of the file", `${all.length} bytes`], ["Names and values", `${keys.reduce((n, k) => n + k.key.length + k.value.length, 0)} bytes`], ["Checksum", ok ? "fits" : "does not fit", ok ? "good" : "bad"]]} />
      <div className="row">
        <Btn kind={broken ? "" : "danger"} onClick={() => setBroken(!broken)}>
          {broken ? "Repair the byte" : "Damage one byte"}
        </Btn>
      </div>
      <p style={{ margin: 0 }} className={ok ? "" : "verdict no"} aria-live="polite">
        {ok ? "Redis calculates the checksum again when it loads the file. It fits, so the file is good." : "One byte of the last value has changed, as on a broken disk. Redis calculates another checksum than the one in the file. It reports an error and does not start with this file."}
      </p>
    </LabFrame>
  );
}
