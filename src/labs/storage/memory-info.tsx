"use client";
import { useState } from "react";
import { Btn, LabFrame, Seg, Stats } from "@/components/ui";
import { DIAGNOSES, doctor, memInfo, SCENARIOS, type Diagnosis } from "@/sims/memdoctor";

const GB = 1024 ** 3;
const size = (b: number) => (Math.abs(b) >= GB ? `${(b / GB).toFixed(2)} GB` : `${Math.round(b / 1024 ** 2).toLocaleString("en-US")} MB`);

/** The numbers of six servers, a guess by the reader, and what MEMORY DOCTOR would check. */
export function MemoryInfoLab() {
  const [id, setId] = useState(SCENARIOS[0].id);
  const [guess, setGuess] = useState<Diagnosis | null>(null);
  const [open, setOpen] = useState(false);
  const sc = SCENARIOS.find((x) => x.id === id)!;
  const m = memInfo(sc);
  const checks = doctor(sc);
  const fired = checks.filter((c) => c.fired).length;
  const pick = (x: string) => (setId(x), setGuess(null), setOpen(false));
  const right = guess === sc.diagnosis;
  const rows: [string, string, string][] = [
    ["used_memory", size(m.used_memory), "what Redis has asked for"],
    ["used_memory_peak", size(m.used_memory_peak), "the highest used_memory ever"],
    ["used_memory_rss", size(m.used_memory_rss), "what the process really has"],
    ["mem_fragmentation_ratio", m.mem_fragmentation_ratio.toFixed(2), "RSS ÷ used_memory"],
    ["allocator_frag_ratio", m.allocator_frag_ratio.toFixed(2), `gaps between the data: ${size(m.allocator_frag_bytes)}`],
    ["mem_clients_normal", size(m.mem_clients_normal), `for ${sc.clients.toLocaleString("en-US")} connected clients`],
    ["mem_clients_slaves", size(m.mem_clients_slaves), "changes that wait for replicas"],
  ];
  return (
    <LabFrame id="memory" title="What is wrong with this server?" onReset={() => pick(SCENARIOS[0].id)}>
      <Seg named label="Choose a server" value={id} options={SCENARIOS.map((x) => [x.id, x.name] as const)} onChange={pick} />
      <p style={{ margin: 0 }}>{sc.story}</p>
      <div className="scroll fits" tabIndex={0} role="group" aria-label="Lines of INFO memory">
        <table>
          <thead>
            <tr>
              <th>Line in INFO memory</th>
              <th>Value</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([k, v, why]) => (
              <tr key={k}>
                <td>
                  <span className="mono">{k}</span>
                  <br />
                  <span className="small muted">{why}</span>
                </td>
                <td className="nowrap">{v}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Seg named label="What do you think?" value={guess ?? ("" as Diagnosis)} options={DIAGNOSES} onChange={setGuess} />
      <p style={{ margin: 0 }} className={guess ? `verdict ${right ? "ok" : "no"}` : "muted"} aria-live="polite">
        {!guess ? "Read the numbers, then choose an answer." : right ? `Right. ${sc.why}` : "No, look at the numbers again. Which one is not as you would expect?"}
      </p>
      <Btn onClick={() => setOpen(!open)} aria-expanded={open}>
        {open ? "Hide MEMORY DOCTOR" : "Ask MEMORY DOCTOR"}
      </Btn>
      {open && (
        <>
          <Stats items={[["Problems that the doctor reports", fired || "none", fired ? "bad" : undefined]]} />
          <div className="scroll" tabIndex={0} role="group" aria-label="The checks of MEMORY DOCTOR">
            <table>
              <thead>
                <tr>
                  <th>What it checks</th>
                  <th>It reports this if</th>
                  <th>Here</th>
                  <th>Reported?</th>
                </tr>
              </thead>
              <tbody>
                {checks.map((c) => (
                  <tr key={c.id}>
                    <td>{c.label}</td>
                    <td>{c.rule}</td>
                    <td>{c.value}</td>
                    <td className={c.fired ? "is-bad" : ""}>{c.fired ? "yes" : "no"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </LabFrame>
  );
}
