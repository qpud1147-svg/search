exports.handler = async (event) => {
  const cors = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS'
  };

  if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers: cors, body: '' };
  if (event.httpMethod !== 'POST') return { statusCode: 405, headers: cors, body: 'Method Not Allowed' };

  const https = require('https');

  let clientId, clientSecret, keywords;
  try {
    const body = JSON.parse(event.body || '{}');
    clientId     = body.clientId     || '';
    clientSecret = body.clientSecret || '';
    keywords     = body.keywords     || '';
  } catch(e) {
    return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Invalid JSON body' }) };
  }

  if (!clientId || !clientSecret || !keywords) {
    return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Missing clientId, clientSecret, or keywords' }) };
  }

  function httpsGet(hostname, path, headers) {
    return new Promise((resolve, reject) => {
      const req = https.request({ hostname, path, method: 'GET', headers }, res => {
        const chunks = [];
        res.on('data', c => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf-8') }));
      });
      req.on('error', reject);
      req.setTimeout(8000, () => { req.destroy(); reject(new Error('Timeout')); });
      req.end();
    });
  }

  function httpsPost(hostname, path, headers, body) {
    return new Promise((resolve, reject) => {
      const bodyBuf = Buffer.from(body);
      const req = https.request({ hostname, path, method: 'POST', headers: { ...headers, 'Content-Length': bodyBuf.length } }, res => {
        const chunks = [];
        res.on('data', c => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf-8') }));
      });
      req.on('error', reject);
      req.setTimeout(8000, () => { req.destroy(); reject(new Error('Timeout')); });
      req.write(bodyBuf);
      req.end();
    });
  }

  try {
    // Step 1: Get Application OAuth token using client credentials
    const credentials = Buffer.from(clientId + ':' + clientSecret).toString('base64');
    const tokenRes = await httpsPost(
      'api.ebay.com',
      '/identity/v1/oauth2/token',
      {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Authorization': 'Basic ' + credentials
      },
      'grant_type=client_credentials&scope=https%3A%2F%2Fapi.ebay.com%2Foauth%2Fapi_scope'
    );

    const tokenData = JSON.parse(tokenRes.body);
    if (!tokenData.access_token) {
      return {
        statusCode: 401,
        headers: { ...cors, 'Content-Type': 'application/json' },
        body: JSON.stringify({ error: 'Failed to get eBay token', detail: tokenData.error_description || tokenRes.body })
      };
    }

    const accessToken = tokenData.access_token;

    // Step 2: Search active listings via Browse API
    const q = encodeURIComponent(keywords);
    const browseRes = await httpsGet(
      'api.ebay.com',
      `/buy/browse/v1/item_summary/search?q=${q}&limit=10&filter=conditions%3A%7BUSED%7D`,
      {
        'Authorization': 'Bearer ' + accessToken,
        'X-EBAY-C-MARKETPLACE-ID': 'EBAY_US',
        'Content-Type': 'application/json'
      }
    );

    const browseData = JSON.parse(browseRes.body);
    const titles = (browseData.itemSummaries || [])
      .map(item => item.title || '')
      .filter(t => t.length >= 10 && t.length <= 120);

    return {
      statusCode: 200,
      headers: { ...cors, 'Content-Type': 'application/json' },
      body: JSON.stringify({ titles, total: browseData.total || 0 })
    };

  } catch(err) {
    return {
      statusCode: 500,
      headers: { ...cors, 'Content-Type': 'application/json' },
      body: JSON.stringify({ error: err.message })
    };
  }
};
