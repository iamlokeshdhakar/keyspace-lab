# Putting the site online

The site runs on Vercel at the address in `src/site.ts`. This page says how to put a new version there, what to do once after that, and how to move to another address.

## A new version

1. Put the new files in the place of the old ones. If the project on Vercel is connected to a Git repository, replace the files there, commit them and push. `node_modules` and `.next` stay out of Git; `.gitignore` sees to that. If you use the command line, run `vercel --prod` in the folder with `package.json`.
2. Vercel installs and builds by itself. Leave the preset on Next.js and every other setting as it is.
3. Open the real address and look at the foot of the page, one lesson, `/robots.txt`, `/sitemap.xml` and `/llms.txt`.

Delete files that the new version no longer has. The simplest way is to empty the folder first, except for the hidden folder `.git`, and to unpack the zip into it.

## Visitor numbers

1. Open the project in the Vercel dashboard, then **Analytics**, and press **Enable**.
2. Deploy, or deploy again. The address of the counting script comes only with the next deployment after step 1.
3. Visit two pages. The numbers appear under **Analytics**. In the network list of the browser you can also see a request that ends in `/view`.

If no numbers come, look in the project settings under Environment Variables. The box "Enable access to System Environment Variables" has to be ticked. Some ad blockers also stop the counting for their users.

## Search engines

Do this once, after the new version is online.

1. Open [Google Search Console](https://search.google.com/search-console) and add the address as a **URL prefix**. The other kind, "Domain", needs a DNS entry, and an address that ends in `vercel.app` belongs to Vercel, so it doesn't work there.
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
| Titles in search results and browser tabs | `src/data/titles.ts`. The headings on the pages are shorter and stay as they are |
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

1. Add the new domain in Vercel, in the project settings under Domains, and let the old address lead to it.
2. Write the new address into `url` in `src/site.ts`. It stands nowhere else in the code. A wrong one stops the build.
3. Deploy, then add the new address in Search Console and hand in the sitemap there.

Copies of the site that Vercel makes for a preview carry the main address in their tags, so search engines treat them as copies.

## Reports about mistakes

`reports` in `src/site.ts` is empty, so there is no link for them. Write an email address or a page that starts with `https://` there, and the foot of every page gets the link "Report a mistake". The address is public, so expect some spam.
