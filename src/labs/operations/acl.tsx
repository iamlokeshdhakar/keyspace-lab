"use client";
import { useState } from "react";
import { Area, Field, LabFrame, Stats } from "@/components/ui";
import { aclCheck, CART_MUST_NOT, CART_NEEDS, parseAcl, type AclUser } from "@/sims/aclrules";

const START = "on >s3cret ~* &* +@all -flushall";
const TRY: [string, string][] = [
  ["The first draft", START],
  ["By category", "on >s3cret ~cart:* %R~config:* &cart-events +@read +@write -@dangerous +publish"],
  ["Order matters", "on >s3cret ~cart:* -@dangerous +@all"],
  ["Second set of rules", "on >s3cret ~cart:* &cart-events +@hash +expire +publish (%R~config:* +get)"],
];
function Row({ user, line, want }: { user: AclUser; line: string; want: boolean }) {
  const v = aclCheck(user, line);
  return (
    <tr>
      <td className="mono">{line}</td>
      <td>{v.ok ? "allowed" : v.text}</td>
      <td className={v.ok === want ? "verdict ok" : "verdict no"}>{v.ok === want ? "right" : want ? "it needs this" : "too much"}</td>
    </tr>
  );
}
export function AclLab() {
  const [rules, setRules] = useState(START);
  const [own, setOwn] = useState("GET cart:7");
  const p = parseAcl(rules);
  const good = (list: string[], want: boolean) => (p.ok ? list.filter((l) => aclCheck(p.user, l).ok === want).length : 0);
  const needs = good(CART_NEEDS, true);
  const kept = good(CART_MUST_NOT, false);
  const mine = p.ok ? aclCheck(p.user, own) : null;
  const canLogIn = p.ok && p.user.on && (p.user.nopass || p.user.passwords.length > 0);
  return (
    <LabFrame id="operations" title="One user for the cart service" onReset={() => (setRules(START), setOwn("GET cart:7"))}>
      <p style={{ margin: 0 }}>
        The cart service keeps carts in hashes. It reads prices from <span className="mono">config:prices</span>, and it tells others about orders. Write rules that allow this and nothing else.
      </p>
      <Area label="ACL SETUSER cart ..." rows={3} style={{ minHeight: 84, whiteSpace: "pre-wrap" }} value={rules} onChange={(e) => setRules(e.target.value)} />
      <div className="presets">
        {TRY.map(([name, r]) => (
          <button key={name} type="button" onClick={() => setRules(r)}>
            {name}
          </button>
        ))}
      </div>
      {!p.ok ? (
        <p className="verdict no" style={{ margin: 0 }} aria-live="polite">
          ERR Error in ACL SETUSER modifier &apos;{p.rule}&apos;: {p.error}. Redis changes nothing at this user.
        </p>
      ) : (
        <>
          <Stats
            items={[
              ["Can log in", canLogIn ? (p.user.nopass ? "with any password" : "yes") : "no", canLogIn && !p.user.nopass ? "good" : "bad"],
              ["The service can do", `${needs} of ${CART_NEEDS.length}`, needs === CART_NEEDS.length ? "good" : "bad"],
              ["The rest is closed", `${kept} of ${CART_MUST_NOT.length}`, kept === CART_MUST_NOT.length ? "good" : "bad"],
            ]}
          />
          <div className="scroll" tabIndex={0} role="group" aria-label="Commands and what the rules say">
            <table>
              <thead>
                <tr>
                  <th>Command</th>
                  <th>Answer</th>
                  <th>For this service</th>
                </tr>
              </thead>
              <tbody>
                {CART_NEEDS.map((l) => (
                  <Row key={l} user={p.user} line={l} want />
                ))}
                {CART_MUST_NOT.map((l) => (
                  <Row key={l} user={p.user} line={l} want={false} />
                ))}
              </tbody>
            </table>
          </div>
          <div className="row end">
            <Field label="Try a command of your own" value={own} onChange={(e) => setOwn(e.target.value)} />
          </div>
          <p style={{ margin: 0 }} aria-live="polite">
            ACL DRYRUN cart {own}: <strong>{mine?.text}</strong>
          </p>
        </>
      )}
    </LabFrame>
  );
}
