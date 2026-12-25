import { f, own, type Part } from "../types.ts";
/** How commands get in and answers get out. */
export const ACCESS: Part[] = [
  {
    id: "client", name: "Client program", layer: "access", line: "Your application, with a library that speaks the language of Redis.",
    what: [f("Any program that opens a connection to Redis is a client. Commands go out, and replies come back.", "protocol-spec: Clients send commands to a Redis server as an array of bulk strings")],
    why: [own("Redis is a separate program. Your application can't look into its memory, so it has to ask over a connection.")],
    how: [
      f("Usually a client sends a command and reads the answer before it sends the next one.", "protocol-spec: the Redis protocol is a simple request-response protocol"),
      f("With pipelining it sends many commands at once and reads all answers later.", "protocol-spec: Pipelining enables clients to send multiple commands at once and wait for replies later"),
    ],
    inside: [own("A client library usually keeps a pool of open connections. It turns function calls into commands, and replies into values of your language.", "develop/clients/pools-and-muxing: Managing connections in your own code can be tricky, so the Redis client libraries give you some help")],
    mind: [
      f("The time on the network often counts more than the time in Redis. Each question and answer costs one round trip.", "pipelining: This time is called RTT (Round Trip Time)"),
      f("A pipeline also saves system calls: one read brings in many commands.", "pipelining: many commands are usually read with a single read() system call"),
    ],
    lessons: ["net-connections", "net-pipelining"], labs: ["turn"],
  },
  {
    id: "listener", name: "Listening socket", layer: "access", line: "The door: it waits on port 6379 for new connections.",
    what: [f("Redis listens on a TCP port, and on a Unix socket if you want one.", "develop/reference/clients: Redis accepts clients connections on the configured TCP port and on the Unix socket if enabled")],
    why: [own("Before a client can send anything, somebody has to accept the connection.")],
    how: [
      f("A new connection is set so that reading from it never makes Redis wait.", "develop/reference/clients: The client socket is put in the non-blocking state since Redis uses multiplexing and non-blocking I/O"),
      f("Then Redis checks whether the limit for clients is reached. If it is, the new client gets an error and the connection is closed.", "develop/reference/clients: because the maximum number of clients has been reached, it tries to send an error to the client in order to make it aware"),
      f("The check comes before Redis creates anything for the client.", "networking.c acceptCommonHandler: Admission control will happen before a client is created"),
    ],
    inside: [
      f("The same code can serve plain TCP, a Unix socket and TLS, because each kind of connection brings its own functions.", "connection.h ConnectionType: ae & accept & listen & error & address handler"),
      f("TLS can protect connections from clients, from replicas and between cluster nodes.", "management/security: Redis has optional support for TLS on all communication channels"),
    ],
    mind: [f("Protected mode keeps strangers out: a server with the default settings and no password answers only on the same computer.", "management/security: Redis enters a special mode called protected mode when it is executed with the default configuration")],
    settings: [["port", "The port for clients."], ["maxclients", "How many clients may be connected at the same time."], ["tcp-backlog", "How many new connections may wait in the operating system."], ["protected-mode", "Refuse other computers while there is no password and no fixed address."]],
    lessons: ["client-connections", "problem-connections", "src-init"], labs: ["buffers"],
  },
  {
    id: "conn", name: "Client record", layer: "access", line: "What Redis remembers about one connection.",
    what: [f("For each connection Redis keeps a record with its state: the database, the user, the buffers and more.", "server.h client: Client incremental unique ID", "client-list: The CLIENT LIST command returns information and statistics about the client connections server")],
    why: [own("A command can arrive in pieces, and an answer can leave in pieces. Something has to remember how far each client has come.")],
    how: [
      f("Redis creates the record when it accepts the connection, and asks to be told when data arrives.", "develop/reference/clients: A readable file event is created so that Redis is able to collect the client queries as soon as new data is available to read on the socket"),
      f("Commands from inside Redis need such a record, too. A Lua script therefore uses a client without a connection.", "networking.c createClient: When commands are executed in other contexts (for instance a Lua script) we need a non connected client"),
    ],
    inside: [
      f("It holds the text that has arrived, the current command, and the answer that still has to go out.", "server.h client: buffer we use to accumulate client queries"),
      f("CLIENT LIST shows one line for each record.", "develop/reference/clients: CLIENT LIST is used in order to obtain a list of connected clients and their state"),
    ],
    mind: [
      f("Quiet connections stay open for ever, unless you set a timeout.", "develop/reference/clients: the connection will remain open forever"),
      f("Redis looks at quiet clients little by little, not all at once.", "develop/reference/clients: the check is performed incrementally from time to time"),
    ],
    settings: [["timeout", "Close a normal client after this many seconds without a command. 0 means never."], ["tcp-keepalive", "Seconds between two signs of life on a quiet connection."]],
    lessons: ["client-connections", "net-connections"], labs: ["buffers"],
  },
  {
    id: "querybuf", name: "Query buffer", layer: "access", line: "The bytes from a client, before they are commands.",
    what: [f("A place in memory where the bytes of a client are collected until a command is complete.", "develop/reference/clients: the buffer we use to accumulate commands from the client")],
    why: [own("The network delivers bytes, not commands. One read can bring half a command or a hundred of them.")],
    how: [
      f("When the socket has data, Redis reads as much as it can at once.", "networking.c readQueryFromClient: Read as much as possible from the socket to save read(2) system calls"),
      f("All commands that are complete in the buffer run one after another.", "develop/reference/clients: all the queries contained in the current buffers are processed sequentially"),
      f("Redis reads up to 16 commands ahead. So it can bring their keys closer to the processor before they run.", "redis.conf: Defines how many commands in each client pipeline to decode and prefetch"),
    ],
    inside: [f("Clients usually share one buffer and give it back. A client gets a buffer of its own only while it needs one.", "networking.c readQueryFromClient: Assign the reusable query buffer to the client and mark it as in use")],
    mind: [f("The limit is 1 GB. It only protects the server from a broken client.", "develop/reference/clients: reaches 1 GB, and is actually only an extreme limit to avoid a server crash"), f("Before a client has logged in, its limit is only 1 MB.", "networking.c readQueryFromClient: For unauthenticated clients, the query buffer cannot exceed 1MB at most")],
    settings: [["client-query-buffer-limit", "The most bytes that may wait for one client."], ["lookahead", "How many commands of a pipeline Redis reads ahead."]],
    lessons: ["receive-and-read", "net-buffers"], labs: ["journey", "buffers"],
  },
  {
    id: "resp", name: "RESP parser", layer: "access", line: "Turns bytes into a command and its arguments.",
    what: [f("RESP is the language between Redis and its clients. The parser reads it and finds the parts of a command.", "protocol-spec: Redis clients use a protocol called Redis Serialization Protocol (RESP)")],
    why: [f("RESP is simple to write, fast to read, and people can read it, too.", "protocol-spec: RESP is a compromise among the following considerations")],
    how: [
      f("Each text comes with its length in front. So Redis never has to search for its end.", "protocol-spec: RESP is binary-safe and uses prefixed length to transfer bulk data"),
      f("If the first byte isn't a star, Redis reads the line as words with spaces between them.", "protocol-spec: Redis detects this condition and parses your command inline"),
    ],
    inside: [
      f("There are two versions. A connection starts with RESP2, and HELLO 3 switches it to RESP3.", "protocol-spec: By default, the connection starts in RESP2 mode"),
      f("RESP3 adds types such as maps and pushed messages, which need no question first.", "protocol-spec: They are an exception to the protocol's request-response model and provide a generic push mode for connections"),
    ],
    mind: [f("The protocol is easy to read for people and still about as fast as a binary one.", "protocol-spec: its implementation can exhibit performance similar to that of a binary protocol")],
    settings: [["proto-max-bulk-len", "The longest single text that a command may carry."]],
    lessons: ["resp-wire-format", "receive-and-read"], labs: ["resp"],
  },
  {
    id: "iothreads", name: "I/O threads", layer: "access", line: "Helpers that read, parse and write. They never run a command.",
    what: [f("Optional threads that take over the work on the network, so that the main thread has more time for commands.", "redis.conf: but also use threads for reads and protocol parsing")],
    why: [f("With many clients, moving bytes can cost more time than running the commands.", "redis.conf: Using I/O threads it is possible to easily speedup several times Redis without resorting to pipelining nor sharding of the instance")],
    how: [
      f("Each new client goes to the helper that has the fewest clients.", "iothread.c assignClientToIOThread: it assigns the client to the IO thread with the fewest clients"),
      f("A helper reads and parses. Then it hands the client over, because the command itself runs on the main thread.", "networking.c processInputBuffer: If we are in the context of an I/O thread, we can't really execute the command here"),
      f("Some clients stay with the main thread, for example those that listen to Pub/Sub or wait in a blocking command.", "iothread.c isClientMustHandledByMainThread: Pubsub, monitor, blocked, tracking clients, main thread may directly write them a reply"),
    ],
    inside: [f("Every helper has an event loop of its own. It exchanges clients with the main thread by a small signal.", "iothread.c IOThreadMain: The main thread and IO thread will communicate through event notifier")],
    mind: [
      f("They are switched off at the start. Redis suggests them for computers with at least four cores, and only if the processor is busy.", "redis.conf: we suggest enabling it only in machines that have at least 4 or more cores, leaving at least one spare core"),
      own("A slow command stays slow. It still runs alone on the main thread, and everybody waits."),
    ],
    settings: [["io-threads", "How many threads work on the network, the main thread included. 1 means no helpers."]],
    lessons: ["loop-io-threads", "loop-head-of-line"], labs: ["turn"],
  },
  {
    id: "acl", name: "Users and rights (ACL)", layer: "access", line: "Who may run which command on which key.",
    what: [f("A list of users. Each has passwords, allowed commands, allowed keys and allowed channels.", "security/acl: allows certain connections to be limited in terms of the commands that can be executed and the keys that can be accessed")],
    why: [f("A program that only reads shouldn't be able to delete. A mistake then does less harm.", "security/acl: trusted clients have just the minimum access level to the database")],
    how: [
      f("A new connection is the user called default, until it logs in as somebody else.", "security/acl: new connections are automatically authenticated with the default user"),
      f("Redis checks the rights before each command. If something isn't allowed, the command doesn't run.", "server.c processCommand: Check if the user can run this command according to the current ACLs"),
    ],
    inside: [f("Rules name commands or whole groups of them, and patterns for keys and channels.", "security/acl: Add all the commands in such category to be called by the user")],
    mind: [f("At the start, the default user needs no password and may do everything.", "security/acl: to access every possible key"), f("Users can stand in the settings file or in a file of their own.", "redis.conf: Using an external ACL file")],
    settings: [["aclfile", "A separate file with the users.", "none"], ["requirepass", "A password for the default user.", "none"]],
    lessons: ["check-a-command", "ops-security"], labs: ["checks"],
  },
  {
    id: "reply", name: "Reply buffer", layer: "access", line: "Answers that wait to be sent.",
    what: [f("Each client has a buffer for its answers, because an answer can be larger than what the network takes at once.", "develop/reference/clients: Redis needs to handle a variable-length output buffer for every client")],
    why: [f("A client can be slower than Redis. Then answers pile up here.", "develop/reference/clients: Both conditions will cause the client output buffer to grow and consume more and more memory")],
    how: [
      f("The command only puts its answer into the buffer. Redis sends it a moment later, before it waits for new events.", "networking.c handleClientsWithPendingWrites: This function is called just before entering the event loop, in the hope we can just write the replies to the client output buffer"),
      f("Redis sends at most 64 KB to one client in one go. Then the others get their turn.", "networking.c writeToClient: it's a good idea to serve other clients as well, even if a very large request comes"),
      f("If something is left, Redis asks to be told when the socket has room again.", "networking.c handleClientsWithPendingWrites: we need to install the writable handler"),
    ],
    inside: [f("Small answers fit into a fixed block of 16 KB. Larger ones go into a list of blocks.", "server.h PROTO_REPLY_CHUNK_BYTES: (16*1024) /* 16k output buffer"), f("CLIENT LIST shows its size for each client.", "client-list: output buffer memory usage")],
    mind: [
      f("There are limits for three kinds of clients. If a client goes over its limit, Redis closes the connection.", "develop/reference/clients: When the limit is reached the client connection is closed and the event logged in the Redis log file"),
      f("Normal clients have no limit at the start, because they usually ask before they get anything.", "develop/reference/clients: Normal clients have a default limit of 0, that means, no limit at all"),
    ],
    settings: [["client-output-buffer-limit", "The hard limit, the soft limit and its seconds, for each kind of client.", "normal 0 0 0, replica 256mb 64mb 60, pubsub 32mb 8mb 60"]],
    lessons: ["run-and-reply", "net-buffers", "net-large-replies"], labs: ["buffers", "journey"],
  },
];
