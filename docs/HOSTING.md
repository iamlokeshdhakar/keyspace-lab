# Putting the site online

The site runs on Vercel at the address in `src/site.ts`. This page says how to put a new version there, what to do once after that, and how to move to another address.

## A new version

1. Put the new files in the place of the old ones. If the project on Vercel is connected to a Git repository, replace the files there, commit them and push. `node_modules` and `.next` stay out of Git; `.gitignore` sees to that. If you use the command line, run `vercel --prod` in the folder with `package.json`.
2. Vercel installs and builds by itself. Leave the preset on Next.js and every other setting as it is.
3. Open the real address. Before the opening it shows the countdown. After it, look at one lesson, `/robots.txt`, `/sitemap.xml` and `/llms.txt`.

Delete files that the new version no longer has. The simplest way is to empty the folder first, except for the hidden folder `.git`, and to unpack the zip into it.

## The countdown

Until the moment in `opens` in `src/site.ts`, every address of the public site shows a countdown. Then the site opens by itself, for everybody at once and without a new build. A page that was left open changes to the site too.

**How it works.** `src/proxy.ts` runs on the server before every page and asks the server's clock. Before the opening it sends the countdown instead of the page, so the clock and the time zone of a visitor don't matter. The page asks the server for its time and counts by that.

**To look at the site before the opening,** add `?look=` and the word from `src/look.ts` to any address, for example `/labs?look=...`. It holds in that browser until the opening, and `?look=off` ends it. This is not a password: everybody with the link gets in, and so does everybody who can read the code, for example in a public repository. The program files of the site, without the lessons, can be downloaded by somebody who knows their exact names. On your own computer the site is always open, and `/opening` shows the countdown.

**Search engines.**

| | Before | After |
|---|---|---|
| Home page | The countdown, may be listed | The home page |
| Every other page | The countdown, with "noindex" | The page, may be listed |
| `robots.txt` | Lets everybody in, names no sitemap | Names the sitemap |
| `sitemap.xml`, `llms.txt` | Not there (404) | There |

All of this changes by itself. Hand in the sitemap in Search Console only after the opening.

**To change or remove it.** Another date: change `opens`, build and deploy. No countdown: write `opens: ""`, build and deploy. After the opening the file `src/proxy.ts` still runs before every page and lets it through. To save that work, delete these when you deploy the next time: `src/proxy.ts`, `src/look.ts`, `src/app/opening/`, `src/components/Countdown.tsx`, `src/styles/opening.css` and `tests/opening.test.tsx`.

It was tried on a server on one computer, also across the moment itself. It was not tried on Vercel.

## Visitor numbers

1. Open the project in the Vercel dashboard, then **Analytics**, and press **Enable**.
2. Deploy, or deploy again. The address of the counting script comes only with the next deployment after step 1.
3. Visit two pages. The numbers appear under **Analytics**. In the network list of the browser you can also see a request that ends in `/view`.

If no numbers come, look in the project settings under Environment Variables. The box "Enable access to System Environment Variables" has to be ticked. Some ad blockers also stop the counting for their users.

## Search engines

Do this once, after the new version is online. Before the opening you can do steps 1 and 2. The rest has to wait until the site is open.

1. Open [Google Search Console](https://search.google.com/search-console). If your main domain is already there as a **Domain**, it covers every name under it, so this site too, and you can go to step 3. If not, add the full address with `https://` as a **URL prefix**.
2. Choose **HTML tag** as the proof. Google shows a line with `content="..."`. Copy only the part between the quotes into `google` in `src/site.ts`, deploy again, and then press **Verify**.
3. Under **Sitemaps**, hand in `sitemap.xml`.
4. Under **URL inspection**, ask for the home page and two or three lessons.
5. [Bing Webmaster Tools](https://www.bing.com/webmasters) can take over the site from Search Console. If you prefer its own proof, `bing` in `src/site.ts` holds that code.
6. Test one lesson in the [Rich Results Test](https://search.google.com/test/rich-results). It should find breadcrumbs and no errors.
7. Send the link of a lesson to yourself in a chat and look at its picture.
8. Look at Search Console again after some weeks. "Pages" says what is not in the index and why. "Performance" shows the words that people searched.

Nobody can promise a place in the results. A new address starts without links from other sites, and good links take time.

## What the site brings along

| What | Where it comes from |
|---|---|
| Titles in search results and browser tabs | `src/data/titles.ts`. The name of the site follows when both fit into 60 letters. The headings on the pages are shorter and stay as they are |
| Descriptions | The first sentences of each lesson's summary, and `src/lib/pages.ts` for the other pages |
| Pictures of shared links, 1200 by 630 | `src/lib/picture.tsx`. The build draws one for every page from its colour, drawing and heading |
| Addresses, share tags and the robots tag | `src/lib/meta.ts` |
| Facts for machines (JSON-LD) | `src/components/Facts.tsx`: the name of the site, the way to each page, what a lesson teaches |
| `robots.txt`, `sitemap.xml`, `llms.txt` | `src/app/robots.ts`, `src/app/sitemap.ts`, `src/lib/llms.ts` |
| Icons | `src/app/favicon.ico`, `src/app/icon.svg`, `src/app/apple-icon.png`, and two in `public/` for phones |
| Safety headers | `next.config.ts`. No other site can show this one in a frame. If you want that, for example on a portfolio, change `frame-ancestors` |

All pages read from one list, `src/lib/pages.ts`. A new lesson or lab gets into it by itself. A lab, a module and a page need a title in `src/data/titles.ts`, and a test says so when one is missing.

After `npm run build`, `npm run verify:site` checks every finished page: titles and descriptions that appear only once, the right address, the picture, the facts, the links and anchors, and that the sitemap and `llms.txt` list every page.

Left out on purpose:

- **"My progress" in search engines.** It is empty for everybody but its reader.
- **Dates in the sitemap.** Google uses them only if they are always right, and the site doesn't record when a page last changed.
- **Author, organization, rating, price.** Nobody has stated them. Add an author or a publisher in `Facts.tsx` only when there is a real one.
- **Google's course results.** They ask for a list of at least three courses. This is one.

`llms.txt` helps AI tools that look for it. Google says that its search doesn't use the file.

## Moving to another address

1. Add the new domain in Vercel, in the project settings under Domains. Keep the old one there too, or its links stop working.
2. In `src/site.ts`, write the new address into `url` and add the old name to the list `before`. The address stands nowhere else in the code. A wrong one stops the build.
3. Deploy. Every page under the old name now leads to the same page under the new one, for good (status 308). `src/lib/moved.ts` makes these rules. No setting in Vercel is needed. If you also set a redirect there, let it lead from the old name to the new one. The other way round would send visitors in a circle.
4. Add the new address in Search Console and hand in the sitemap there.

Progress is saved in the browser for each address, so it doesn't move along.

Copies of the site that Vercel makes for a preview carry the main address in their tags, so search engines treat them as copies.

## Reports about mistakes

`reports` in `src/site.ts` is empty, so there is no link for them. Write an email address or a page that starts with `https://` there, and the foot of every page gets the link "Report a mistake". The address is public, so expect some spam.
