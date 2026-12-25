import { f, own, type Part } from "../types.ts";
/** Copies, failover and Cluster. */
export const SERVERS: Part[] = [
  {
    id: "primary",
    name: "Primary",
    layer: "servers",
    line: "The server that takes the writes.",
    what: [
      f(
        "The server with the original of the data. Its replicas copy it. The documentation often calls it master.",
        "management/replication: It allows replica Redis instances to be exact copies of master instances",
      ),
    ],
    why: [own("If everybody could write everywhere, two copies could disagree. With one primary, there is one order of all changes.")],
    how: [
      f("It sends every change to its replicas, and doesn't wait for them.", "management/replication: the master does not wait every time for a command to be processed by the replicas"),
      f("If a client asks for it, the primary counts how many replicas already have a change.", "management/replication: it knows, if needed, what replica already processed what command"),
    ],
    inside: [
      f(
        "Its replicas are clients with a special sign. Their buffer is the shared replication buffer.",
        "replication.c feedReplicationBuffer: Append bytes into the global replication buffer",
      ),
    ],
    mind: [
      f("Because it doesn't wait, it is fast. But if it fails, its last changes may be lost.", "management/replication: acknowledged writes can still be lost during a failover"),
      f(
        "A primary without a snapshot or log mustn't restart by itself. It would come back empty, and the replicas would copy that.",
        "management/replication: a restarting master will start with an empty dataset",
      ),
    ],
    lessons: ["replication-basics", "replication-lag"],
    labs: ["replication"],
  },
  {
    id: "replica",
    name: "Replica",
    layer: "servers",
    line: "A server that repeats everything the primary does.",
    what: [
      f(
        "A full copy of another server. It connects by itself, and again after every interruption.",
        "management/replication: The replica will automatically reconnect to the master every time the link breaks",
      ),
    ],
    why: [f("A replica can answer reads, and it can take over if the primary fails.", "management/replication: for improving data safety and high availability")],
    how: [
      f("The command REPLICAOF makes a server a replica.", "commands/replicaof: change the replication settings of a replica on the fly"),
      f(
        "It runs the changes in the order in which they come. Once a second it reports how far it is.",
        "replication.c replicationSendAck: Send a REPLCONF ACK command to the master to inform it about the current processed offset",
      ),
      f("Normal clients can only read from it.", "management/replication: Read-only replicas will reject all write commands"),
    ],
    inside: [
      f(
        "Replicas can have replicas of their own. They get exactly the same bytes.",
        "management/replication: replicas can also be connected to other replicas in a cascading-like structure",
      ),
    ],
    mind: [
      f("Its data is always a little old. Usually by less than a millisecond, but nothing promises that.", "management/replication: Redis uses by default asynchronous replication"),
      f(
        "If the connection is broken, it goes on answering with old data, unless you change that.",
        "redis.conf: the replica will still reply to client requests, possibly with out of date data",
      ),
    ],
    settings: [
      ["replicaof", "The address of the primary.", "none"],
      ["replica-read-only", "Refuse writes from normal clients."],
      ["replica-serve-stale-data", "Go on answering without a primary."],
      ["replica-priority", "Which replica Sentinel prefers. 0 means never."],
    ],
    lessons: ["replication-basics", "scale-read-replicas"],
    labs: ["replication", "read-range"],
  },
  {
    id: "replid",
    name: "Replication ID and offset",
    layer: "servers",
    line: "Which history, and how far in it?",
    what: [
      f(
        "The ID is a long random name for the history of the data. The offset counts its bytes.",
        "management/replication: it is a large pseudo random string that marks a given history of the dataset",
      ),
    ],
    why: [
      f(
        "With both together, two servers know whether they have exactly the same data.",
        "management/replication: if two instances have the same replication ID and replication offset, they have exactly the same data",
      ),
    ],
    how: [
      f("The offset grows with every byte that is sent to the replicas.", "management/replication: takes an offset that increments for every byte of replication stream"),
      f(
        "If a replica becomes the primary, it takes a new ID. It keeps the old one as its second ID.",
        "management/replication: it sets its secondary ID to its main ID, remembering what was the offset when this ID switch happened",
      ),
    ],
    inside: [f("Both IDs and the offset stand in INFO replication. A snapshot has them, too.", "server.h: My current replication ID")],
    mind: [
      f(
        "Thanks to the second ID, the other replicas don't need a full copy after a failover.",
        "management/replication: replicas connecting to the newly promoted master don't have to perform a full sync",
      ),
    ],
    lessons: ["replication-psync", "replication-failover"],
    labs: ["replication"],
  },
  {
    id: "backlog",
    name: "Replication backlog",
    layer: "servers",
    line: "The last changes, kept for a replica that was away.",
    what: [
      f("A buffer in the primary with the newest part of all changes.", "redis.conf: The backlog is a buffer that accumulates replica data when replicas are disconnected for some time"),
    ],
    why: [f("After a short interruption, a replica needs only what it has missed, not all data.", "redis.conf: often a full resync is not needed, but a partial resync is enough")],
    how: [
      f("New changes come at the end. When it is full, the oldest part is given up.", "replication.c incrementalTrimReplicationBacklog: Go to use next replication buffer block node"),
      f("The backlog and all replicas read from the same blocks. So one copy is enough for all.", "redis.conf: since replica clients share the backlog buffers"),
    ],
    inside: [f("A small index helps to find an offset quickly.", "server.h replBacklog: The index of recorded blocks of replication")],
    mind: [
      own(
        "Calculate its size: changes per second, times the longest interruption you want to survive.",
        "redis.conf: The bigger the replication backlog, the longer the replica can endure the disconnect",
      ),
    ],
    settings: [
      ["repl-backlog-size", "How much of the history is kept."],
      ["repl-backlog-ttl", "Seconds without any replica until the memory is freed."],
    ],
    lessons: ["replication-psync", "src-replication"],
    labs: ["replication"],
  },
  {
    id: "psync",
    name: "Partial sync (PSYNC)",
    layer: "servers",
    line: '"I have everything up to here. Give me the rest."',
    what: [
      f(
        "The command with which a replica starts or goes on. It sends the ID and the offset it knows.",
        "management/replication: they use the PSYNC command to send their old master replication ID and the offsets they processed so far",
      ),
    ],
    why: [own("Copying all data again after each short interruption would keep the network and the disk busy for nothing.")],
    how: [
      f(
        "If the ID is known and the backlog reaches back far enough, the primary sends only the missing part.",
        "management/replication: the master can send just the incremental part needed",
      ),
      f("If not, a full sync follows.", "management/replication: then a full resynchronization happens"),
    ],
    inside: [f("The primary compares the ID with both of its own IDs.", "management/replication: the master will match their IDs and offsets both with the current ID and the secondary ID")],
    mind: [own("INFO stats counts how often it worked and how often not. Many full syncs mean that the backlog is too small.", "commands/info: sync_partial_err")],
    lessons: ["replication-psync", "src-replication"],
    labs: ["replication"],
  },
  {
    id: "fullsync",
    name: "Full sync",
    layer: "servers",
    line: "A snapshot, and then everything since then.",
    what: [
      f(
        "The primary makes a snapshot and sends it. The replica throws its old data away and loads the new one.",
        "management/replication: the replica will get a full copy of the dataset, from scratch",
      ),
    ],
    why: [own("A new replica has nothing yet. Somebody has to give it a starting point.")],
    how: [
      f(
        "A child process writes the snapshot. Usually it goes straight to the network, without a file.",
        "redis.conf: The Redis master creates a new process that directly writes the RDB file to replica sockets, without touching the disk at all",
      ),
      f(
        "Meanwhile the clients go on writing. These changes are collected and sent, too.",
        "management/replication: At the same time it starts to buffer all new write commands received from the clients",
      ),
    ],
    inside: [
      f(
        "Since Redis 8.0 the snapshot and the changes travel on two connections. The replica collects the changes, so the primary needs less memory.",
        "replication.c: During rdb channel replication, replica opens two connections",
        "redis.conf: The replica accumulates the replication stream data until the RDB file is fully loaded",
      ),
    ],
    mind: [
      f(
        "The primary waits five seconds before it starts. If more replicas come in this time, one snapshot serves them all.",
        "redis.conf: in the hope that multiple replicas will arrive and the transfer can be parallelized",
      ),
      f("While the replica loads, it can't answer normal commands.", "management/replication: The replica will block incoming connections during this brief window"),
    ],
    settings: [
      ["repl-diskless-sync", "Send the snapshot without a file."],
      ["repl-diskless-sync-delay", "Seconds to wait for more replicas."],
      ["replica-full-sync-buffer-limit", "How much the replica may collect. 0 takes the limit of the primary."],
    ],
    lessons: ["replication-fullsync"],
    labs: ["replication"],
  },
  {
    id: "wait",
    name: "Waiting for copies (WAIT)",
    layer: "servers",
    line: "Is my change on another server, too?",
    what: [
      f(
        "A command that waits until so many replicas have received your changes.",
        "commands/wait: blocks the current client until all the previous write commands are successfully transferred and acknowledged by at least the number of replicas you specify",
      ),
    ],
    why: [f("Normally an OK says nothing about the replicas.", "management/replication: Synchronous replication of certain data can be requested by the clients using the WAIT command")],
    how: [
      f(
        "Redis remembers how far the history was after your last change. It waits until enough replicas report that point.",
        "commands/wait: Redis remembers, for each client, the replication offset of the produced replication stream",
      ),
      f(
        "Another way: with min-replicas-to-write, the primary refuses writes if too few replicas are in touch.",
        "redis.conf: It is possible for a master to stop accepting writes if there are less than N replicas connected",
      ),
    ],
    inside: [
      f(
        "Before it waits, Redis asks all replicas to report at once.",
        "server.c beforeSleep: Send all the slaves an ACK request if at least one client blocked during the previous event loop iteration",
      ),
    ],
    mind: [f("It makes a loss much less likely, but not impossible. Redis stays a system that answers fast first.", "commands/wait: WAIT does not make Redis a strongly consistent store")],
    settings: [
      ["min-replicas-to-write", "How many replicas have to be in touch. 0 means the check is off."],
      ["min-replicas-max-lag", "Within how many seconds they must have reported."],
    ],
    lessons: ["replication-wait"],
    labs: ["replication", "durability"],
  },
  {
    id: "sentinel",
    name: "Sentinel",
    layer: "servers",
    line: "Watches the primary and changes it when needed.",
    what: [
      f(
        "A program of its own that watches your servers, tells you about problems and starts a failover.",
        "management/sentinel: Sentinel constantly checks if your master and replica instances are working as expected",
      ),
    ],
    why: [
      f(
        "Without it, somebody has to wake up at night and make a replica the new primary.",
        "management/sentinel: Redis Sentinel provides high availability for Redis when not using Redis Cluster",
      ),
    ],
    how: [
      f("You start at least three, on different computers.", "management/sentinel: You need at least three Sentinel instances for a robust deployment"),
      f(
        "Each one sends a PING to every server, once a second, and reads INFO every ten seconds.",
        "sentinel.c: #define SENTINEL_PING_PERIOD 1000",
        "management/sentinel: they'll refresh the list of replicas within the next 10 seconds",
      ),
      f(
        "They find each other over a channel on the servers they watch, every two seconds.",
        "management/sentinel: Every Sentinel publishes a message to every monitored master and replica Pub/Sub channel",
      ),
    ],
    inside: [
      f("It is the same program as Redis, with other commands. It holds none of your data.", "sentinel.c initSentinel: Perform the Sentinel mode initialization"),
      f("It writes what it has learned into its settings file.", "management/sentinel: this file will be used by the system in order to save the current state"),
    ],
    mind: [f("Two Sentinels aren't enough. If one is lost, the other has no majority.", "management/sentinel: Sentinels always need to talk with the majority in order to start a failover")],
    settings: [
      ["sentinel monitor", "Name and address of a primary, and the quorum.", "none, you have to set it"],
      ["sentinel down-after-milliseconds", "How long without an answer until a server counts as down.", "30000"],
    ],
    lessons: ["sentinel-basics"],
    labs: ["sentinel"],
  },
  {
    id: "quorum",
    name: "Is it down? (quorum)",
    layer: "servers",
    line: "One opinion isn't enough.",
    what: [
      f(
        "One Sentinel gets no answer and thinks that the server is down. That is only its own view. If enough others agree, it is a fact.",
        "management/sentinel: Redis Sentinel has two different concepts of being down",
      ),
    ],
    why: [own("Maybe only the cable of this one Sentinel is broken. Then a failover would do harm.")],
    how: [
      f(
        "After the time you have set without a valid answer, one Sentinel says: subjectively down.",
        "management/sentinel: it does not receive a valid reply to PING requests for the number of seconds specified in the configuration",
      ),
      f(
        "It asks the others. If the number of the quorum is reached, the primary is objectively down.",
        "management/sentinel: is reached when enough Sentinels (at least the number configured as the quorum parameter of the monitored master) have an SDOWN condition",
      ),
    ],
    inside: [f("Only a primary can be objectively down. For replicas and other Sentinels, one view is enough.", "management/sentinel: The ODOWN condition only applies to masters")],
    mind: [f("The quorum decides when the alarm starts. For the failover itself, a majority is always needed.", "management/sentinel: the quorum is only used to detect the failure")],
    lessons: ["sentinel-down"],
    labs: ["sentinel"],
  },
  {
    id: "leader",
    name: "Vote for a leader",
    layer: "servers",
    line: "Only one Sentinel does the failover.",
    what: [
      f(
        "The Sentinels choose one of them, which then has the right to change the primary.",
        "management/sentinel: one of the Sentinels need to be elected leader for the failover and be authorized to proceed",
      ),
    ],
    why: [own("If two of them chose different replicas at the same time, there would be two primaries.")],
    how: [
      f(
        "Each round has a number, the epoch. Every Sentinel has one vote in each round.",
        "sentinel.c sentinelVoteLeader: Vote for the sentinel with 'req_runid' or return the old vote if already voted for the specified",
      ),
      f("The winner needs the majority of all Sentinels.", "management/sentinel: This only happens with the vote of the majority of the Sentinel processes"),
    ],
    inside: [f("Sentinels that can't be reached still count. So the majority can't shrink by accident.", "management/sentinel: Sentinels never forget already seen Sentinels")],
    mind: [
      f("On the small side of a broken network, no failover ever starts.", "management/sentinel: Sentinel never performs a failover in the partition where a minority of Sentinels exist"),
    ],
    lessons: ["sentinel-failover", "sentinel-split-brain"],
    labs: ["sentinel"],
  },
  {
    id: "failover",
    name: "Failover",
    layer: "servers",
    line: "A replica becomes the new primary.",
    what: [
      f(
        "The leader picks a replica, makes it the primary, and tells the others to follow it.",
        "management/sentinel: Sentinel can start a failover process where a replica is promoted to master",
      ),
    ],
    why: [own("The service should go on without a human, within seconds.")],
    how: [
      f(
        "Replicas that were away for too long are left out. Then the priority counts, then the offset, then the ID.",
        "management/sentinel: The replicas are sorted by replica-priority as configured in the redis.conf file of the Redis instance",
      ),
      f(
        "The chosen one gets REPLICAOF NO ONE. The others get the address of the new primary.",
        "sentinel.c sentinelFailoverSendSlaveOfNoOne: Send SLAVEOF NO ONE command to turn the slave into a master",
      ),
      f("Programs ask a Sentinel for the address of the primary.", "management/sentinel: Sentinel exports an API to ask this question"),
    ],
    inside: [f("When the old primary comes back, it becomes a replica of the new one.", "management/sentinel: Masters failed over are reconfigured as replicas when they return available")],
    mind: [
      f("What the old primary had not yet sent is lost. It throws away what only it knows.", "management/sentinel: does not guarantee that acknowledged writes are retained during failures"),
    ],
    settings: [
      ["sentinel failover-timeout", "How long a try may take, in milliseconds.", "180000"],
      ["sentinel parallel-syncs", "How many replicas change to the new primary at the same time.", "1"],
    ],
    lessons: ["sentinel-failover", "sentinel-clients", "ops-upgrades"],
    labs: ["sentinel"],
  },
  {
    id: "cluster",
    name: "Redis Cluster",
    layer: "servers",
    line: "Many primaries share the keys.",
    what: [
      f(
        "Several servers that divide the keys among themselves. Each primary can have replicas.",
        "management/scaling: a way to run a Redis installation where data is automatically sharded across multiple Redis nodes",
      ),
    ],
    why: [
      f(
        "One server ends at the memory of one computer and the speed of one thread. A cluster has both several times.",
        "reference/cluster-spec: High performance and linear scalability up to 1000 nodes",
      ),
    ],
    how: [
      f("Every key belongs to one of 16,384 slots, and every slot to one primary.", "reference/cluster-spec: The cluster's key space is split into 16384 slots"),
      f("There is no middleman. Clients talk to the right server themselves.", "reference/cluster-spec: There are no proxies, asynchronous replication is used"),
      f(
        "If a primary fails, one of its replicas takes over. No Sentinel is needed.",
        "reference/cluster-spec: promote replica nodes to master when needed in order to continue to operate when a failure occurs",
      ),
    ],
    inside: [
      own(
        "At least three primaries. In real use each one has a replica, so six servers in all.",
        "management/scaling: the minimal cluster that works as expected must contain at least three master nodes",
      ),
    ],
    mind: [
      f("Commands with several keys only work if all of them are in the same slot.", "management/scaling: belong to the same hash slot"),
      f(
        "If a slot has no server, the whole cluster stops answering at the start. A setting changes that.",
        "redis.conf: By default Redis Cluster nodes stop accepting queries if they detect there is at least a hash slot uncovered",
      ),
    ],
    settings: [
      ["cluster-enabled", "Run as part of a cluster."],
      ["cluster-require-full-coverage", "Stop answering if a slot has no server."],
    ],
    lessons: ["cluster-start", "cluster-coverage", "cluster-limits"],
    labs: ["partition"],
  },
  {
    id: "node",
    name: "Cluster node",
    layer: "servers",
    line: "One Redis server inside a cluster.",
    what: [f("A normal Redis server that also knows the other nodes and the slots they have.", "reference/cluster-spec: Every node has a unique name in the cluster")],
    why: [own("Because every node knows the whole map, you can ask any of them, and none is more important than the others.")],
    how: [
      f(
        "For each command it calculates the slot of the key. If the slot isn't its own, it answers with an address.",
        "cluster.c getNodeByQuery: Return the pointer to the cluster node that is able to serve the command",
      ),
      f(
        "A replica in the cluster only answers reads if the client has sent READONLY.",
        "reference/cluster-spec: READONLY tells a Redis Cluster replica node that the client is ok reading possibly stale data",
      ),
    ],
    inside: [
      f(
        "Its name never changes, but its address may. It keeps what it knows in the file nodes.conf.",
        "reference/cluster-spec: a 160 bit pseudorandom string that is assigned the first time a node is created and remains the same for all the life",
      ),
    ],
    mind: [f("Each node needs two open ports: one for clients and one for the other nodes.", "management/scaling: Every Redis Cluster node requires two open TCP connections")],
    settings: [
      ["cluster-config-file", "The file where the node keeps what it knows."],
      ["cluster-port", "The port for the other nodes. 0 means the port for clients plus 10000."],
    ],
    lessons: ["cluster-start", "cluster-bus"],
    labs: ["partition", "gossip"],
  },
  {
    id: "slots",
    name: "Hash slots",
    layer: "servers",
    line: "16,384 boxes. Each key goes into one of them.",
    what: [f("The slot of a key is a number from 0 to 16,383, calculated from its name.", "reference/cluster-spec: HASH_SLOT = CRC16(key) mod 16384")],
    why: [own("Moving whole boxes between servers is easy. Nobody has to keep a list with the place of every key.")],
    how: [
      f("Redis takes the checksum CRC16 of the name and keeps 14 bits of it.", "reference/cluster-spec: 14 out of 16 CRC16 output bits are used"),
      f(
        "If a part of the name stands in curly brackets, only that part counts. So related keys can share a slot.",
        "reference/cluster-spec: only what is between the first occurrence of { and the following first occurrence of } is hashed",
      ),
    ],
    inside: [f("Each primary owns some slots. A map of 16,384 bits says which ones.", "reference/cluster-spec: A bitmap of the hash slots served by the sending node")],
    mind: [
      own("A slot is never divided. One very busy key, or one large key, stays on one server.", "reference/cluster-spec: a single hash slot will be served by a single node"),
      f("CLUSTER KEYSLOT shows the slot of a name.", "commands/cluster-keyslot: Returns an integer identifying the hash slot the specified key hashes to"),
    ],
    lessons: ["cluster-slots"],
    labs: ["partition"],
  },
  {
    id: "bus",
    name: "Cluster bus and gossip",
    layer: "servers",
    line: "The nodes talk to each other all the time.",
    what: [
      f(
        "Every node has a connection to every other node. They use a second port and a language of their own.",
        "reference/cluster-spec: all the cluster nodes are connected using a TCP bus and a binary protocol, called the Redis Cluster Bus",
      ),
    ],
    why: [own("There is no central server. So news has to travel from node to node.")],
    how: [
      f("Each node sends PINGs to a few others every second and gets PONGs back.", "reference/cluster-spec: Usually a node will ping a few random nodes every second"),
      f(
        "Each of these messages also tells what the sender knows about some other nodes. That is the gossip.",
        "reference/cluster-spec: a special gossip section that is specific to Ping and Pong packets",
      ),
    ],
    inside: [
      f(
        "The head of a message has the slots of the sender, its state and its epochs.",
        "reference/cluster-spec: Ping and pong packets contain a header that is common to all types of packets",
      ),
      f(
        "A message tells about a tenth of the nodes, and at least three.",
        "cluster_legacy.c clusterSendPing: How many gossip sections we want to add? 1/10 of the number of nodes and anyway at least 3",
      ),
      f(
        "The place of each field stays the same from version to version. So nodes of different versions understand each other.",
        "cluster_legacy.h clusterMsg: fields in this struct should remain at the same offset from release to release",
      ),
    ],
    mind: [
      f("With many nodes, this traffic grows. About 1,000 nodes is the suggested limit.", "reference/cluster-spec: the suggested max size of nodes is on the order of ~ 1000 nodes"),
      f("Pub/Sub messages also travel over the bus.", "reference/cluster-spec: The cluster bus is also used in order to propagate Pub/Sub messages across the cluster"),
    ],
    lessons: ["cluster-bus"],
    labs: ["gossip"],
  },
  {
    id: "failflag",
    name: "Failure detection",
    layer: "servers",
    line: "From a suspicion to a decision.",
    what: [
      f(
        "First a node only suspects that another is down. If most primaries think the same, it is marked as failed.",
        "reference/cluster-spec: PFAIL means Possible failure, and is a non-acknowledged failure type",
      ),
    ],
    why: [own("A single node can be wrong, because its own network may be broken.")],
    how: [
      f("Without an answer for 15 seconds, a node gets the sign PFAIL.", "reference/cluster-spec: when the node is not reachable for more than NODE_TIMEOUT time"),
      f("The gossip spreads this. If the majority of the primaries reports it, PFAIL becomes FAIL.", "reference/cluster-spec: The majority of masters signaled the PFAIL or FAIL condition"),
      f("FAIL is sent to all nodes at once.", "reference/cluster-spec: Send a FAIL message (as opposed to a FAIL condition within a heartbeat message) to all the reachable nodes"),
    ],
    inside: [
      f(
        "Each node keeps the reports of the others and forgets old ones.",
        "cluster_legacy.c markNodeAsFailingIfNeeded: We received enough failure reports from other master nodes via gossip",
      ),
    ],
    mind: [f("A shorter time finds failures earlier, but a short pause then looks like one, too.", "redis.conf: Most other internal time limits are a multiple of the node timeout")],
    settings: [["cluster-node-timeout", "Milliseconds without an answer until a node is suspected."]],
    lessons: ["cluster-failure-detection"],
    labs: ["gossip"],
  },
  {
    id: "election",
    name: "Election in the cluster",
    layer: "servers",
    line: "The primaries vote, a replica takes over.",
    what: [
      f(
        "If a primary has failed, its replicas ask the other primaries for their vote. The winner takes over the slots.",
        "reference/cluster-spec: Replica election and promotion is handled by replica nodes, with the help of master nodes that vote for the replica to promote",
      ),
    ],
    why: [own("The other primaries see best whether the failed one is really gone. And a majority can't exist twice.")],
    how: [
      f(
        "Each replica waits a moment first. The one with the newest data waits the shortest time.",
        "reference/cluster-spec: DELAY = 500 milliseconds + random delay between 0 and 500 milliseconds + REPLICA_RANK",
      ),
      f(
        "Each primary votes only once in a round.",
        "reference/cluster-spec: Once a master has voted for a given replica, replying positively with a FAILOVER_AUTH_ACK, it can no longer vote for another replica of the same master",
      ),
      f(
        "With the votes of a majority, the replica becomes primary and tells everybody.",
        "reference/cluster-spec: Once the replica receives ACKs from the majority of masters, it wins the election",
      ),
    ],
    inside: [f("If a primary is left without a replica, a spare one can move over from another primary.", "reference/cluster-spec: replicas migrate to orphaned masters")],
    mind: [
      f(
        "A replica whose data is too old doesn't even try.",
        "redis.conf: a replica will not perform the failover if, since the last interaction with the master, the time elapsed is greater than",
      ),
    ],
    settings: [
      ["cluster-replica-validity-factor", "How old the data of a replica may be. 0 means any age."],
      ["cluster-migration-barrier", "How many replicas must stay before a spare one moves."],
    ],
    lessons: ["cluster-election", "src-cluster"],
    labs: ["gossip"],
  },
  {
    id: "epoch",
    name: "Epochs",
    layer: "servers",
    line: "Numbers that say whose news is newer.",
    what: [
      f(
        "Counters that all nodes share. A higher number wins if two nodes claim the same slot.",
        "reference/cluster-spec: helps to resolve conflicts when different nodes claim divergent configurations",
      ),
    ],
    why: [own("The clocks of the servers can differ. A counter that only goes up shows the order without a clock.")],
    how: [
      f("Whoever sees a higher number takes it over.", "reference/cluster-spec: the currentEpoch is updated to the sender epoch"),
      f(
        "A replica that wins an election gets a new number. So its claim beats the one of the old primary.",
        "reference/cluster-spec: When a replica is authorized, a new unique configEpoch is created",
      ),
    ],
    inside: [
      f(
        "Both numbers are saved in the file nodes.conf, so that a restart can't turn them back.",
        "reference/cluster-spec: it is permanently stored in the nodes.conf file by all the nodes that receive this information",
      ),
    ],
    mind: [
      f(
        "If two primaries have the same number, one of them simply takes a higher one.",
        "cluster_legacy.c clusterHandleConfigEpochCollision: a configuration epoch that is equal to our configuration epoch",
      ),
    ],
    lessons: ["cluster-election", "cluster-bus"],
    labs: ["gossip"],
  },
  {
    id: "redirect",
    name: "MOVED and ASK",
    layer: "servers",
    line: '"Wrong server. Ask over there."',
    what: [f("Two answers that carry the address of the right server.", "reference/cluster-spec: clients may be redirected to other nodes using redirection errors -MOVED and -ASK")],
    why: [f("A node never passes a command on. It only says where to go.", "reference/cluster-spec: Since cluster nodes are not able to proxy requests")],
    how: [
      f("MOVED means: this slot lives over there now. Remember it.", "reference/cluster-spec: MOVED means that we think the hash slot is permanently served by a different node"),
      f("ASK means: only this one time. The slot is just moving. The client sends ASKING first.", "reference/cluster-spec: ASK means to send only the next query to the specified node"),
    ],
    inside: [f("If the keys of one command are in different slots, the answer is CROSSSLOT.", "cluster.c clusterRedirectClient: CROSSSLOT Keys in request don't hash to the same slot")],
    mind: [own("After a move there are many redirects for a short time. Then the clients have a new map, and it is quiet again.")],
    lessons: ["cluster-redirects", "cluster-ask", "src-cluster"],
    labs: ["partition"],
  },
  {
    id: "cclient",
    name: "Cluster client",
    layer: "servers",
    line: "A library that knows the map of slots.",
    what: [
      f(
        "A client library that knows which server has which slot. It sends each command straight there.",
        "reference/cluster-spec: clients directly addressing the right nodes without redirections, proxies or other single point of failure entities",
      ),
    ],
    why: [own("Without the map, most commands would first go to a wrong server. Each would take two trips.")],
    how: [
      f("At the start it asks one node for the map. After a MOVED, it asks again.", "reference/cluster-spec: At startup, to populate the initial slots configuration"),
      f("It calculates the slot in the same way as the server.", "reference/cluster-spec: The base algorithm used to map keys to hash slots"),
    ],
    inside: [own("The map with 16,384 places, and a pool of connections to each server.", "commands/cluster-shards: returns details about the shards of the cluster")],
    mind: [own("A pipeline is divided by server. The parts can run at the same time.")],
    lessons: ["cluster-redirects", "sentinel-clients"],
    labs: ["partition"],
  },
  {
    id: "asm",
    name: "Moving slots in one go",
    layer: "servers",
    line: "Whole slots change their server while clients go on.",
    what: [
      f(
        "Since Redis 8.4, a server can fetch whole slots from another one. Until the end, all their keys stay at the old place.",
        "commands/cluster-migration: provides atomic slot migration functionality for Redis Cluster",
      ),
    ],
    why: [
      own(
        "The older way moves key by key. During that time, commands with several keys can fail, and clients get ASK.",
        "commands/cluster-setslot: If none of the keys exist, Redis returns an ASK redirection",
      ),
    ],
    how: [
      f("The old server sends a snapshot of the slots, and after it all new changes.", "cluster_asm.c: SOURCE streams incremental changes via main channel"),
      f("When only a little is missing, it stops writes to these slots for a moment. Then the new server takes over.", "cluster_asm.c: SOURCE pauses writes when destination catches up"),
    ],
    inside: [
      f(
        "It works like replication, but only for some slots, with a child process and two connections.",
        "cluster_asm.c: SOURCE forks and sends slot snapshot (RESTORE commands) via RDB channel",
      ),
    ],
    mind: [f("Afterwards the old server deletes its keys in the background.", "cluster_asm.c: SOURCE trims migrated keys (background or active)")],
    settings: [
      ["cluster-slot-migration-handoff-max-lag-bytes", "How little must be missing before the pause begins."],
      ["cluster-slot-migration-write-pause-timeout", "How long writes may be stopped, in milliseconds."],
    ],
    lessons: ["cluster-slot-migration", "cluster-ask"],
    labs: ["slot-migration"],
  },
];
