/**
 * The word for looking at the whole site before the opening: add ?look= and this word to any address of the site.
 * It holds in that browser until the opening, and ?look=off ends it. Without it, the server sends only the countdown.
 *
 * It is no password. Everybody with the link gets in, and so does everybody who can read this file, for example in a public repository.
 * Only src/proxy.ts may use this file, because everything else can end up in the scripts that every visitor downloads.
 */
export const WORD = "early-0f6682e9d0";
