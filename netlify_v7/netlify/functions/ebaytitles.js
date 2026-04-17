exports.handler = async (event) => {
  const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS'
  };

  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 200, headers: corsHeaders, body: '' };
  }

  const query = event.queryStringParameters && event.queryStringParameters.q;
  if (!query) {
    return { statusCode: 400, headers: corsHeaders, body: JSON.stringify({ error: 'Missing query param ?q=' }) };
  }

  const https = require('https');

  function fetchTitles(urlPath) {
    return new Promise((resolve) => {
      const options = {
        hostname: 'www.ebay.com',
        path: urlPath,
        method: 'GET',
        headers: {
          'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          'Accept': 'text/html,application/xhtml+xml',
          'Accept-Language': 'en-US,en;q=0.9'
        }
      };

      const req = https.request(options, (res) => {
        // Follow redirects
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          resolve({ titles: [], redirected: true });
          return;
        }
        const chunks = [];
        res.on('data', chunk => chunks.push(chunk));
        res.on('end', () => {
          const html = Buffer.concat(chunks).toString('utf-8');

          // Extract titles from eBay search result HTML
          // Primary pattern: s-item__title span
          const titles = [];
          const seen = new Set();

          // Pattern 1: data-testid or class based title spans
          const patterns = [
            /class="s-item__title[^"]*"[^>]*><span[^>]*>([^<]{15,})<\/span>/g,
            /class="s-item__title[^"]*"[^>]*>([^<]{15,})</g,
            /"title":"([^"]{20,80})"/g
          ];

          for (const pattern of patterns) {
            let m;
            while ((m = pattern.exec(html)) !== null) {
              const t = m[1].trim()
                .replace(/&amp;/g, '&')
                .replace(/&quot;/g, '"')
                .replace(/&#39;/g, "'")
                .replace(/&lt;/g, '<')
                .replace(/&gt;/g, '>');
              // Filter out navigation/UI text
              if (
                t.length >= 20 &&
                t.length <= 120 &&
                !seen.has(t.toLowerCase()) &&
                !t.startsWith('Shop on eBay') &&
                !t.includes('Results for') &&
                !t.includes('Sponsored') &&
                !/^[\s\d]+$/.test(t)
              ) {
                seen.add(t.toLowerCase());
                titles.push(t);
              }
            }
            if (titles.length >= 5) break;
          }

          resolve({ titles: titles.slice(0, 10) });
        });
      });

      req.on('error', () => resolve({ titles: [] }));
      req.setTimeout(8000, () => { req.destroy(); resolve({ titles: [] }); });
      req.end();
    });
  }

  try {
    const encoded = encodeURIComponent(query);

    // Fetch active listings and sold listings in parallel
    const [activeResult, soldResult] = await Promise.all([
      fetchTitles(`/sch/i.html?_nkw=${encoded}&_sacat=6030`),
      fetchTitles(`/sch/i.html?_nkw=${encoded}&_sacat=6030&LH_Sold=1&LH_Complete=1`)
    ]);

    const allTitles = [...new Set([...soldResult.titles, ...activeResult.titles])].slice(0, 10);

    return {
      statusCode: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ titles: allTitles, query })
    };
  } catch (err) {
    return {
      statusCode: 500,
      headers: corsHeaders,
      body: JSON.stringify({ error: err.message, titles: [] })
    };
  }
};
