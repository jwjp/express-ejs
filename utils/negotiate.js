// Pick JSON only when the client prefers it over HTML.
// Browsers send text/html plus a low-priority */*, which must still render pages.
const wantsJson = (req) => req.accepts(['json', 'html']) === 'json';

export { wantsJson };
