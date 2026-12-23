'use strict';

const http = require('node:http');
const net = require('node:net');

function readBody(req) {
  return new Promise((resolve) => {
    let data = '';
    req.setEncoding('utf8');
    req.on('data', (chunk) => { data += chunk; });
    req.on('end', () => {
      if (!data) {
        resolve(null);
        return;
      }
      try {
        resolve(JSON.parse(data));
      } catch (_error) {
        resolve({ __raw: data });
      }
    });
    req.on('error', () => resolve(null));
  });
}

async function startFakeOllama(handler) {
  const requests = [];
  const server = http.createServer(async (req, res) => {
    const body = await readBody(req);
    const record = { method: req.method, url: req.url, body };
    requests.push(record);
    try {
      await handler(req, res, body, record, requests);
    } catch (_error) {
      if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/json' });
      if (!res.writableEnded) res.end(JSON.stringify({ error: 'test handler failed' }));
    }
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });

  const port = server.address().port;
  return {
    port,
    requests,
    close: () =>
      new Promise((resolve) => {
        if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
        server.close(() => resolve());
      })
  };
}

function getUnusedPort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      server.close(() => resolve(port));
    });
  });
}

function sendJson(res, value, status, extraHeaders) {
  res.writeHead(
    status || 200,
    Object.assign({ 'Content-Type': 'application/json' }, extraHeaders || {})
  );
  res.end(JSON.stringify(value));
}

module.exports = {
  startFakeOllama,
  getUnusedPort,
  sendJson
};
