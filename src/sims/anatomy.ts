/** The parts of a running server, and which of them take part in common events. */
export type PartId = "clients" | "main" | "keyspace" | "io" | "bio" | "child" | "files" | "replicas";
export interface Part {
  id: PartId;
  name: string;
  role: string;
  text: string;
}
export const PARTS: Part[] = [
  { id: "clients", name: "Clients", role: "client", text: "The programs that send commands. They connect over the network, normally to port 6379. Redis keeps a small area of memory for each of them, where commands and answers wait." },
  { id: "main", name: "Main thread", role: "server", text: "The one worker that runs every command, one after another. It also does small jobs at fixed times. All changes to the data happen here." },
  { id: "keyspace", name: "Keyspace", role: "memory", text: "All your data: a table that leads from the name of a key to its value, and a second table with the keys that have an end time. All of it is in memory." },
  { id: "replicas", name: "Replicas", role: "replica", text: "Other Redis servers. They get every change and make it in their own copy of the data." },
  { id: "io", name: "I/O threads", role: "network", text: "Off by default. If you turn them on, they read commands from the network and send the answers. The commands themselves still run on the main thread." },
  { id: "bio", name: "Background threads", role: "network", text: "Three helpers for slow jobs: putting the append-only file on the disk, closing files, and freeing the memory of very big values." },
  { id: "child", name: "Child process", role: "persist", text: "A copy of the Redis process, made to save the data to a file. It sees the data exactly as it was when the copy was made. When the file is finished, the child process ends." },
  { id: "files", name: "Files", role: "persist", text: "The saved data: the snapshot dump.rdb and the append-only file. Redis writes them while it runs and reads them only when it starts." },
];
export interface Hop {
  from: PartId;
  to: PartId;
  text: string;
  /** Where to look in the source. */
  fn: string;
  /** Other clients wait while this happens. */
  blocks: boolean;
}
export interface ServerEvent {
  id: string;
  name: string;
  hops: Hop[];
  moral: string;
}
const h = (from: PartId, to: PartId, fn: string, blocks: boolean, text: string): Hop => ({ from, to, fn, blocks, text });
export const EVENTS: ServerEvent[] = [
  {
    id: "get",
    name: "A client reads",
    hops: [
      h("clients", "main", "readQueryFromClient", true, "The command GET user:1 arrives over the network. The main thread reads it."),
      h("main", "keyspace", "lookupKeyRead", true, "It looks for the key user:1 in the table. It also checks that the key's time is not over."),
      h("main", "clients", "handleClientsWithPendingWrites", true, "It sends the value back to the client."),
    ],
    moral: "Three steps, one worker, and no disk. That is why reading is so quick.",
  },
  {
    id: "set",
    name: "A client writes",
    hops: [
      h("clients", "main", "readQueryFromClient", true, "The command SET user:1 John arrives. The main thread reads it."),
      h("main", "keyspace", "setGenericCommand", true, "The key now has the new value. The change is done, but only in memory."),
      h("main", "files", "flushAppendOnlyFile", true, "This happens only if the append-only file is turned on. Redis gives the change to the operating system, which will write it to the file."),
      h("main", "replicas", "replicationFeedSlaves", true, "The replicas get the change too. Redis doesn't wait until they have it."),
      h("main", "clients", "handleClientsWithPendingWrites", true, "The client gets the answer OK."),
      h("bio", "files", "bioCreateFsyncJob", false, "With the usual setting, a background thread makes sure about once a second that the file is really on the disk."),
    ],
    moral: "The client gets OK before the change is safe on the disk and on the replicas. A crash in this short time can lose it.",
  },
  {
    id: "save",
    name: "A snapshot is saved",
    hops: [
      h("clients", "main", "bgsaveCommand", true, "A client sends the command BGSAVE. Redis can also start this by itself at set times."),
      h("main", "child", "redisFork", true, "The main thread asks the operating system for a copy of the Redis process. Everybody waits for a moment. The more data there is, the longer it takes."),
      h("child", "files", "rdbSave", false, "The child process writes all the data to a file. The main thread goes on answering commands. When the file is complete, it gets the name dump.rdb."),
      h("child", "main", "backgroundSaveDoneHandler", true, "The child process ends. The main thread notes whether it worked."),
    ],
    moral: "The slow part happens in another process. You pay with a short pause at the start and some extra memory.",
  },
  {
    id: "unlink",
    name: "A very big key is deleted",
    hops: [
      h("clients", "main", "unlinkCommand", true, "The command UNLINK feed:1 arrives. The key holds a set with a million members."),
      h("main", "keyspace", "dbAsyncDelete", true, "The main thread removes the name from the table. From now on the key doesn't exist."),
      h("main", "clients", "handleClientsWithPendingWrites", true, "The client gets its answer."),
      h("bio", "keyspace", "lazyfreeFreeObject", false, "A background thread frees the memory of the million members."),
    ],
    moral: "Removing a name is quick. Freeing a million members is slow. With DEL, the main thread normally does both.",
  },
  {
    id: "expire",
    name: "The time of a key is over",
    hops: [
      h("main", "keyspace", "activeExpireCycle", true, "No client asked for this. Several times a second the main thread checks some of the keys that have an end time, and deletes those whose time is over."),
      h("main", "files", "propagateDeletion", true, "If the append-only file is on, the deletion is written there, like every other change."),
      h("main", "replicas", "propagateDeletion", true, "The replicas are told to delete the key too. They don't decide this by themselves."),
    ],
    moral: "The main thread also has jobs of its own. It does them in small pieces between the commands.",
  },
  {
    id: "replica",
    name: "A new replica connects",
    hops: [
      h("replicas", "main", "syncCommand", true, "A new server connects and asks for all the data."),
      h("main", "child", "startBgsaveForReplication", true, "The main thread starts a child process, as it does for a snapshot."),
      h("child", "replicas", "rdbSaveToSlavesSockets", false, "The child process sends all the data to the new server over the network."),
      h("main", "replicas", "replicationFeedSlaves", true, "Then come the changes that were made in the meantime. From now on the replica gets every new change."),
    ],
    moral: "A replica first gets all the data once, and then every change.",
  },
  {
    id: "start",
    name: "The server starts",
    hops: [
      h("main", "keyspace", "initServer", true, "Redis prepares empty databases and opens its network port."),
      h("files", "main", "loadDataFromDisk", true, "Redis reads the saved data from the disk. A client that asks too early gets the error LOADING."),
      h("main", "keyspace", "aeMain", true, "All keys are back in memory. Now the main thread starts to answer clients."),
    ],
    moral: "This is the only time that Redis reads its data from the disk.",
  },
];
export const eventById = (id: string) => EVENTS.find((e) => e.id === id) ?? EVENTS[0];
