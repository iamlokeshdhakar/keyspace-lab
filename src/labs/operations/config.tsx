"use client";
import { useState } from "react";
import { Btn, LabFrame, Stats } from "@/components/ui";
import { BROKEN, DIRECTIVES, EVENTS, MACHINE, play, remarks, survived, type Conf, type EventId } from "@/sims/opsconfig";

export function ConfigLab() {
  const [conf, setConf] = useState<Conf>(BROKEN);
  const [seen, setSeen] = useState<EventId[]>([]);
  const run = (e: EventId) => setSeen([e, ...seen.filter((x) => x !== e)]);
  const last = seen.length ? play(conf, seen[0]) : null;
  const tried = seen.map((id) => ({ id, name: EVENTS.find((e) => e.id === id)!.name, ...play(conf, id) }));
  const good = tried.filter((t) => t.ok).length;
  const done = seen.length === EVENTS.length && survived(conf) === EVENTS.length;
  const left = remarks(conf);
  return (
    <LabFrame id="operations" title="Ten lines, six bad days" onReset={() => (setConf(BROKEN), setSeen([]))}>
      <p style={{ margin: 0 }}>
        A shop keeps its orders and its sessions in one Redis. Only the sessions have an end. The machine has {MACHINE.ramGb} GB, a public address and a private one, 10.0.0.5. The application runs on 10.0.0.9. Somebody wrote this file in a hurry.
      </p>
      <div className="cols2">
        <div className="conf" role="group" aria-label="redis.conf">
          {DIRECTIVES.map((d) => (
            <label key={d.key} className={last?.because.includes(d.key) ? "on" : undefined}>
              <span>{d.key}</span>
              <select value={conf[d.key]} onChange={(e) => setConf({ ...conf, [d.key]: e.target.value })}>
                {d.options.map((o) => (
                  <option key={o} value={o}>
                    {o}
                    {o === d.fallback ? "  (default)" : ""}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
        <div className="panel">
          <h4>What happens when …</h4>
          <div className="stack">
          {EVENTS.map((e) => (
            <Btn key={e.id} onClick={() => run(e.id)} style={{ justifyContent: "flex-start" }}>
              {e.name}
            </Btn>
          ))}
          </div>
        </div>
      </div>
      <Stats items={[["Days tried", `${seen.length} of ${EVENTS.length}`], ["Went well, of those", good, seen.length > 0 && good < seen.length ? "bad" : undefined]]} />
      <div className="panel" aria-live="polite">
        <h4>With this file, newest first</h4>
        {tried.length === 0 && (
          <p className="muted small" style={{ margin: 0 }}>
            First say what you expect. Then press a day. When you change a line, all answers change with it.
          </p>
        )}
        <ul className="notes">
          {tried.map((t) => (
            <li key={t.id}>
              <strong>{t.name}:</strong> <span className={`verdict ${t.ok ? "ok" : "no"}`}>{t.ok ? "fine." : "trouble."}</span> {t.text} <span className="muted small">The lines that count here: {t.because.join(", ")}.</span>
            </li>
          ))}
        </ul>
      </div>
      {done && (
        <div className="panel">
          <p style={{ margin: 0 }} className="verdict ok">
            The server gets through all six days.
          </p>
          {left.length > 0 && (
            <ul className="notes" aria-label="What somebody could still say about it">
              {left.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </LabFrame>
  );
}
