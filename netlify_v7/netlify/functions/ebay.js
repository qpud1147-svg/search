exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') {
    return {
      statusCode: 200,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': '*',
        'Access-Control-Allow-Methods': 'POST, OPTIONS'
      },
      body: ''
    };
  }

  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: 'Method Not Allowed' };
  }

  const https = require('https');
  const headers = event.headers;

  const body = event.isBase64Encoded
    ? Buffer.from(event.body, 'base64')
    : Buffer.from(event.body || '', 'utf-8');

  const contentType = headers['content-type'] || 'text/xml';
  const callName = headers['x-ebay-api-call-name'] || '';

  // Finding API calls use svcs.ebay.com with operation name in the path
  const isFinding = ['findItemsAdvanced', 'findCompletedItems', 'findItemsByKeywords'].includes(callName);
  const appId = headers['x-ebay-api-app-name'] || '';

  const hostname = isFinding ? 'svcs.ebay.com' : 'api.ebay.com';

  // Finding API: parse keywords from XML body, send as URL params (REST mode)
  let findingPath = '';
  if (isFinding) {
    const bodyStr = body.toString('utf-8');
    const kwMatch = bodyStr.match(/<keywords>([^<]+)<\/keywords>/);
    const keywords = kwMatch ? encodeURIComponent(kwMatch[1]) : '';
    const soldMatch = bodyStr.includes('<n>SoldItemsOnly</n>');
    let path2 = `/services/search/FindingService/v1?OPERATION-NAME=${callName}&SERVICE-VERSION=1.13.0&SECURITY-APPNAME=${appId}&RESPONSE-DATA-FORMAT=XML&keywords=${keywords}&paginationInput.entriesPerPage=8&pageNumber=1`;
    if (soldMatch) path2 += '&itemFilter.name=SoldItemsOnly&itemFilter.value=true';
    findingPath = path2;
  }

  const path = isFinding ? findingPath : '/ws/api.dll';

  const reqHeaders = isFinding
    ? {
        'Content-Type': 'text/xml'
      }
    : {
        'X-EBAY-API-CALL-NAME': callName,
        'X-EBAY-API-APP-NAME': appId,
        'X-EBAY-API-DEV-NAME': headers['x-ebay-api-dev-name'] || '',
        'X-EBAY-API-CERT-NAME': headers['x-ebay-api-cert-name'] || '',
        'X-EBAY-API-SITEID': headers['x-ebay-api-siteid'] || '0',
        'X-EBAY-API-COMPATIBILITY-LEVEL': '967',
        'Content-Type': contentType,
        'Content-Length': body.length
      };

  return new Promise((resolve) => {
    const options = { hostname, path, method: isFinding ? 'GET' : 'POST', headers: reqHeaders };

    const req = https.request(options, (res) => {
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => {
        const data = Buffer.concat(chunks).toString('utf-8');
        resolve({
          statusCode: 200,
          headers: {
            'Content-Type': 'text/xml',
            'Access-Control-Allow-Origin': '*'
          },
          body: data
        });
      });
    });

    req.on('error', (e) => {
      resolve({
        statusCode: 500,
        headers: { 'Access-Control-Allow-Origin': '*' },
        body: `<error>${e.message}</error>`
      });
    });

    if (!isFinding) req.write(body);
    req.end();
  });
};
