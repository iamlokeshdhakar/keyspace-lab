"use client";
import { AclLab } from "./acl";
import { AlertsLab } from "./alerts";
import { ConfigLab } from "./config";
import { UpgradeLab } from "./upgrade";

/** Four views of one lab: the settings file, the ACL rules, the alarms and an upgrade. */
export function OperationsLab({ variant = "" }: { variant?: string }) {
  if (variant === "acl") return <AclLab />;
  if (variant === "alerts") return <AlertsLab />;
  if (variant === "upgrade") return <UpgradeLab />;
  return <ConfigLab />;
}
