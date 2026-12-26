# Keyspace Lab

This code is private. The course is for everybody on the public site. This file is for the owner: it says how to start, change and publish the site.

A free course about Redis, a very fast database that keeps its data in memory. You read short lessons, press buttons in small experiments and solve exercises. Everything runs in your browser. There is no sign-up, and you don't have to install Redis.

What is inside: 181 lessons, 60 labs, 179 exercises, 13 projects, a list of all 555 Redis commands and a word list in plain English.

## Start it on your computer

You need one program: **Node.js**, version 20.9 or newer. Get it from [nodejs.org](https://nodejs.org) and choose the version marked "LTS". The first start also needs the internet.

### Windows

1. Click the zip file with the right mouse button and choose "Extract all". Don't start anything from inside the zip.
2. Open the new folder until you see the file `start-windows.bat`.
3. Double-click `start-windows.bat`. The first start takes a little longer, because it downloads what the site needs.
4. Your browser opens the site. If it doesn't, open the address that the black window shows, usually `http://localhost:3000`.

Windows may show a blue window that says it protected your PC, because the file comes from the internet. You can read the file first: it is a short text file. Then choose "More info" and "Run anyway", or use the commands below.

### macOS and Linux

1. Unpack the zip file.
2. Open a terminal and go into the folder. You can type `cd `, with a space at the end, and pull the folder into the window. Then press Enter.
3. Type `sh start-mac-linux.sh` and press Enter.
4. Your browser opens the site. If it doesn't, open the address that the terminal shows.

### Or type the commands yourself

In a terminal, inside the folder with the file `package.json`:

```bash
npm install
npm run open
```

To stop the site, press Ctrl and C in the terminal, or close the window.

## If something goes wrong

| You see | What to do |
|---|---|
| `node` or `npm` is not found | Install Node.js from [nodejs.org](https://nodejs.org), then open a new terminal window |
| "Could not read package.json" | You are in the wrong folder. Go into the folder that contains the file `package.json` |
| PowerShell says that running scripts is disabled | Use `start-windows.bat`, or open "Command Prompt" and type the commands there |
| The installation stops with a network error | Check the internet connection and type `npm install` again |
| Port 3000 is already used | Nothing to do: `npm run open` takes the next free number and shows you the address |
| Warnings about "peer dependencies" during the installation | You can ignore them |

## Put it on the internet

The site needs no database, no settings and no accounts. Every page is a finished file.

```bash
npm run build
npm start
```

Any host for Next.js can run it. The trademark rules of Redis Ltd. say how the name Redis may be used.

Its public address stands in `src/site.ts`, in the line `url`. Change it there if the site moves, and build again. The sitemap, the pictures of shared links and `llms.txt` are made from it.

Until the moment in the line `opens`, the public site shows a countdown and then opens by itself. On your own computer the site is always open.

`docs/HOSTING.md` has the steps for Vercel, the visitor numbers, Google Search Console and a move to another address.

## What the site stores

Your progress and your choice of light or dark are saved only in your browser. The site sets no cookies for its visitors and sends nothing that you type to a server.

On Vercel, the site counts page views and visitors with Vercel Web Analytics: the page, the time, the website somebody came from, the rough location, the system, the browser and the kind of device. There are no custom events, and everything after `?` or `#` in an address is cut off. On your own computer, or on a host that is not Vercel, nothing is loaded and nothing is counted. The code is `src/components/Visits.tsx`. To stop counting, take `<Visits />` out of `src/app/layout.tsx`.

Next.js, the tool that builds the site, sends anonymous numbers about the build from your computer. `npx next telemetry disable` turns that off.

## For developers

| Command | What it does |
|---|---|
| `npm run open` | Starts the site and opens the browser |
| `npm run dev` | The same without the browser, on port 3000 |
| `npm run build` | Checks the lessons and builds the site |
| `npm test` | Tests the simulated Redis, the labs, the pages, accessibility and the language rules |
| `npm run typecheck`, `npm run lint` | TypeScript and ESLint |
| `npm run verify:site` | Checks every finished page after a build: title, description, address, picture, links, sitemap and `llms.txt` |
| `npm run verify:redis`, `npm run verify:ext` | Compare the simulated Redis with a real `redis-server` on your computer (optional) |
| `npm run verify:architecture` | Search every quoted source of the architecture section in a checkout of the Redis documentation and source (optional) |

| Folder or file | What is in it |
|---|---|
| `content/` | The lessons and the word list, as text files |
| `src/engine/` | The simulated Redis: commands, memory sizes, replies |
| `src/sims/`, `src/labs/` | The models behind the labs, and the labs themselves |
| `src/screens/`, `src/app/` | The pages |
| `src/site.ts` | The name of the site and the addresses around it |
| `src/data/architecture/` | The components, connections, views and questions of the architecture section |
| `src/data/` | Lists of lessons, labs, exercises, projects and commands |
| `content/walkthroughs/` | Short pieces of the C source of Redis, with an explanation for each step |
| `docs/PLAIN-ENGLISH.md` | How to write for this site |
| `docs/AUTHORING.md` | How to add a lesson, a lab or an exercise |
| `docs/HOSTING.md` | How to put the site online, and what to do after that |
| `docs/DESIGN.md` | Colours, type and building blocks |
| `docs/ACCURACY.md` | The sources of each module, and what the labs leave out |
| `docs/AUDIT.md` | What changed in the rewrite in simple English |
| `docs/PLAN.md` | The plan for the whole course |

All 35 modules are ready. The 13 projects are ready too.

This is an independent learning project. Redis Ltd. did not make it and does not support it. Redis is a trademark of Redis Ltd.
