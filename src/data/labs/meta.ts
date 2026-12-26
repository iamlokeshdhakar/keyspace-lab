/** One lab. `mode` is shown on screen so nobody mistakes a model for a measurement. */
export interface LabMeta {
  id: string;
  title: string;
  blurb: string;
  module: number;
  mode: "Command simulator" | "Visual simulation" | "Exact calculation";
  /** Versions of the lab that are of another kind. */
  modes?: Record<string, LabMeta["mode"]>;
  /** What it is for, for somebody who has never seen it: "Shows why ...". */
  goal?: string;
  /** What to press first, and what to look at. One text, or one per version. */
  start?: string | Record<string, string>;
  /** What the lab leaves out, in one or two sentences. */
  limits: string;
  /** Versions of the lab, as [option, name]. The first is the default. */
  variants?: [string, string][];
}

