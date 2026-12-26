// Refuses to publish the library unless the live address asks for a login first.
const url = process.env.SITE_URL;
const fail = (m) => { console.error(`::error::${m}`); process.exit(1); };
if (!url) fail('SITE_URL is not set.');
let res;
try { res = await fetch(url, { redirect: 'manual' }); }
catch (e) { fail(`Could not reach ${url}: ${e.message}`); }
let host = '';
try { host = new URL(res.headers.get('location') ?? '', url).hostname; } catch {}
const loginPage = res.status >= 300 && res.status < 400 && host.endsWith('.cloudflareaccess.com');
if (!loginPage) fail(`${url} did not ask for a login (status ${res.status}). Nothing was published. Turn on Cloudflare Access for "All traffic", then run this again.`);
console.log('The site asks for a login. Safe to publish.');
