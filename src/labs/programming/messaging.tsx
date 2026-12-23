"use client";
import { PubsubBench, ShardedBench } from "./messaging-pubsub";
import { StreamBench } from "./messaging-streams";

export function MessagingLab({ variant = "" }: { variant?: string }) {
  if (variant === "groups" || variant === "keep" || variant === "recovery") return <StreamBench key={variant} mode={variant} />;
  return variant === "sharded" ? <ShardedBench /> : <PubsubBench />;
}
