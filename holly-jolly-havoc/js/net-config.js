// Where the multiplayer relay (server/ folder, a Cloudflare Worker) lives.
// After `npx wrangler deploy`, paste the workers.dev URL it prints below.
const DEPLOYED = 'https://holly-jolly-havoc.YOUR-SUBDOMAIN.workers.dev';

const local = ['localhost', '127.0.0.1'].includes(location.hostname);
// ?server=http://host:port overrides both (handy for testing)
const override = new URLSearchParams(location.search).get('server');
export const SERVER_URL = override || (local ? 'http://127.0.0.1:8787' : DEPLOYED);
export const SERVER_CONFIGURED = !SERVER_URL.includes('YOUR-SUBDOMAIN');
