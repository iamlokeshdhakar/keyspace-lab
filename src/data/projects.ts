export interface Project {
  title: string;
  decision: string;
  href?: string;
}
export const PROJECTS: Project[] = [
  { title: "Rate limiter", decision: "Stop a user from sending too many requests, for example more than 10 a minute. You choose how to count, and what happens when Redis is down.", href: "/system-design/rate-limiter" },
  { title: "Short links", decision: "Turn long web addresses into short ones, and answer popular links from memory." },
  { title: "Leaderboard", decision: "Show the best players of a game, and each player's own place." },
  { title: "Login sessions", decision: "Remember who is logged in, and log people out after a while." },
  { title: "Job queue", decision: "Put slow jobs in a line, and don't lose one when a worker crashes." },
  { title: "Locks between servers", decision: "Make sure that only one server does a job at a time." },
  { title: "Live visitor counter", decision: "Count visits and visitors while they happen." },
  { title: "Who is online", decision: "Show which users are here now or were here a minute ago." },
  { title: "Notifications", decision: "Send messages to people who are online, and keep them for people who aren't." },
  { title: "Keeping a cache correct", decision: "Make sure that people don't see old data after a change." },
  { title: "A cache for very high traffic", decision: "Share the work between many Redis servers, even when everybody wants the same key." },
  { title: "Messages between services", decision: "Let several programs share a stream of messages, and handle each one." },
  { title: "Rate limiter for several countries", decision: "Keep one limit for a user when your servers are far apart." },
];
