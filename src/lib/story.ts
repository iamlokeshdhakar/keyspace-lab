import type { ExecResult } from "@/engine/redis";
import { encodeCommand, encodeReply } from "@/engine/reply";

/** What happens when a command reaches the server, told for one command that has just run. */
export interface Part {
  title: string;
  text: string;
}
const utf8 = (s: string) => new TextEncoder().encode(s).length;
const details = (n: number) => (n === 0 ? "no details" : n === 1 ? "1 detail" : `${n} details`);

/** What Redis did with the data. The ten first commands get a sentence of their own. */
function work({ argv, reply, spec }: ExecResult): string {
  const n = reply.t === "int" ? Number(reply.v) : 0;
  const has = (word: string) => argv.slice(3).some((x) => x.toUpperCase() === word);
  switch (argv[0]!.toUpperCase()) {
    case "PING":
      return "PING doesn't look at your data. It only shows that the server is there and has time to answer.";
    case "SET": {
      if (reply.t !== "status") break;
      const time = has("EX") || has("PX") || has("EXAT") || has("PXAT") ? "Then it saved the moment when the key ends." : has("KEEPTTL") ? "It kept the end time of the key." : "An older end time would be gone now too.";
      return `Redis went to the main table and put the value under the key. An older value would be replaced. ${time}`;
    }
    case "GET":
      return reply.t === "nil" ? "Redis looked for the key in the main table. There is no such key, or its time is over." : "Redis found the key in the main table, checked that its time isn't over, and read the value.";
    case "DEL":
      return n ? `Redis took ${n === 1 ? "1 key" : `${n} keys`} out of the main table and freed the memory of the data.` : "Redis looked for the key and found nothing, so there was nothing to delete.";
    case "EXISTS":
      return `Redis looked for each name in the main table and counted what it found: ${n}. It didn't read the values.`;
    case "EXPIRE":
      return n ? "Redis calculated the moment when the key ends, and saved that moment beside the key. It didn't start a countdown." : "Redis set no end time. Either there is no such key, or the word behind the seconds forbids it.";
    case "TTL":
      return n === -2 ? "Redis didn't find the key. It answers -2 for that." : n === -1 ? "Redis found the key, but no end time beside it. It answers -1 for that." : "Redis took the saved end time and subtracted the time that it is now.";
    case "TYPE":
      return "Redis found out what kind of value the key has. The kind is stored beside the value, so Redis didn't have to read the value itself.";
    case "INFO":
      return "Redis collected numbers that it keeps about itself, such as its version and how many commands it has run. It didn't go through your keys.";
    case "DBSIZE":
      return "Redis always knows how many keys the main table has. So it didn't have to count them.";
  }
  return `${spec?.summary ?? ""}.`;
}

export function story(r: ExecResult): Part[] {
  const name = r.argv[0]?.toUpperCase() ?? "";
  const refused = r.reply.t === "error";
  const sent = utf8(encodeCommand(r.argv));
  const back = utf8(encodeReply(r.reply, 2));
  const parts: Part[] = [{ title: "It arrives", text: `${sent} bytes came in: the command ${name} with ${details(r.argv.length - 1)}. Redis cut the message into its parts.` }];
  if (!r.spec) parts.push({ title: "Redis checks it", text: `Redis looked for ${name} in its list of commands and didn't find it.` });
  else if (refused && /wrong number of arguments/.test(String(r.reply.t === "error" && r.reply.v))) parts.push({ title: "Redis checks it", text: `Redis knows ${name}, but the number of details is wrong. So it didn't run the command.` });
  else {
    parts.push({ title: "Redis checks it", text: `Redis found ${name} in its list of commands. The number of details is right.` });
    parts.push({ title: "Redis runs it", text: refused ? "Redis began to run the command, found a problem and stopped. Nothing changed." : work(r) });
  }
  parts.push({ title: "The answer goes back", text: `${back.toLocaleString("en-US")} bytes went back to you: ${refused ? "an error message" : "the answer"}.` });
  return parts;
}
