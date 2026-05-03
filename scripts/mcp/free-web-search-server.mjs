#!/usr/bin/env node

const encoder = new TextEncoder();
let inputBuffer = Buffer.alloc(0);
let outputMode = null;

process.stdin.on('data', (chunk) => {
  inputBuffer = Buffer.concat([inputBuffer, chunk]);
  processMessages();
});

process.stdin.on('error', (error) => {
  console.error(error);
});

function processMessages() {
  while (true) {
    const lineEnd = findJsonLineEnd(inputBuffer);
    if (lineEnd !== null) {
      const line = inputBuffer.subarray(0, lineEnd).toString('utf8').replace(/\r$/, '');
      inputBuffer = inputBuffer.subarray(lineEnd + 1);
      outputMode ??= 'json-line';
      if (line.trim()) {
        void handleRawMessage(line);
      }
      continue;
    }

    const headerEnd = findHeaderEnd(inputBuffer);
    if (!headerEnd) {
      return;
    }

    const header = inputBuffer.subarray(0, headerEnd.index).toString('utf8');
    const contentLength = parseContentLength(header);

    if (!Number.isSafeInteger(contentLength) || contentLength < 0) {
      inputBuffer = inputBuffer.subarray(headerEnd.index + headerEnd.separatorLength);
      continue;
    }

    const messageStart = headerEnd.index + headerEnd.separatorLength;
    const messageEnd = messageStart + contentLength;

    if (inputBuffer.length < messageEnd) {
      return;
    }

    const body = inputBuffer.subarray(messageStart, messageEnd).toString('utf8');
    inputBuffer = inputBuffer.subarray(messageEnd);

    outputMode ??= 'content-length';
    void handleRawMessage(body);
  }
}

function findJsonLineEnd(buffer) {
  const firstNonWhitespace = buffer.findIndex((byte) => byte !== 32 && byte !== 9 && byte !== 10 && byte !== 13);
  if (firstNonWhitespace === -1) {
    return null;
  }

  if (buffer[firstNonWhitespace] !== 123) {
    return null;
  }

  const lineEnd = buffer.indexOf('\n', firstNonWhitespace);
  return lineEnd === -1 ? null : lineEnd;
}

function findHeaderEnd(buffer) {
  const crlf = buffer.indexOf('\r\n\r\n');
  const lf = buffer.indexOf('\n\n');

  if (crlf === -1 && lf === -1) {
    return null;
  }

  if (crlf !== -1 && (lf === -1 || crlf < lf)) {
    return { index: crlf, separatorLength: 4 };
  }

  return { index: lf, separatorLength: 2 };
}

function parseContentLength(header) {
  for (const line of header.split(/\r?\n/)) {
    const match = /^content-length\s*:\s*(\d+)\s*$/i.exec(line);
    if (match) {
      return Number(match[1]);
    }
  }

  return null;
}

async function handleRawMessage(body) {
  let request;

  try {
    request = JSON.parse(body);
  } catch (error) {
    sendError(null, -32700, 'Parse error', { message: error.message });
    return;
  }

  if (!Object.hasOwn(request, 'id')) {
    return;
  }

  try {
    switch (request.method) {
      case 'initialize':
        sendResult(request.id, {
          protocolVersion: request.params?.protocolVersion ?? '2024-11-05',
          capabilities: {
            tools: {},
          },
          serverInfo: {
            name: 'free-web-search',
            version: '0.1.0',
          },
        });
        break;

      case 'tools/list':
        sendResult(request.id, {
          tools: [
            {
              name: 'search',
              description: 'Search the web using DuckDuckGo HTML results.',
              inputSchema: {
                type: 'object',
                properties: {
                  query: {
                    type: 'string',
                    description: 'Search query.',
                  },
                  maxResults: {
                    type: 'number',
                    description: 'Maximum number of results to return.',
                    minimum: 1,
                    maximum: 10,
                  },
                },
                required: ['query'],
              },
            },
          ],
        });
        break;

      case 'tools/call':
        await handleToolCall(request);
        break;

      default:
        sendError(request.id, -32601, 'Method not found');
        break;
    }
  } catch (error) {
    sendError(request.id, -32603, 'Internal error', { message: error.message });
  }
}

async function handleToolCall(request) {
  const params = request.params ?? {};
  const toolName = params.name;
  const args = params.arguments ?? {};

  if (toolName !== 'search') {
    sendError(request.id, -32602, `Unknown tool: ${toolName}`);
    return;
  }

  const query = typeof args.query === 'string' ? args.query.trim() : '';
  const maxResults = clampInteger(args.maxResults, 5, 1, 10);

  if (!query) {
    sendError(request.id, -32602, 'Missing required argument: query');
    return;
  }

  const results = await searchDuckDuckGo(query, maxResults);

  sendResult(request.id, {
    content: [
      {
        type: 'text',
        text: JSON.stringify({
          query,
          results,
        }),
      },
    ],
  });
}

function clampInteger(value, fallback, min, max) {
  if (!Number.isFinite(value)) {
    return fallback;
  }

  return Math.min(max, Math.max(min, Math.trunc(value)));
}

async function searchDuckDuckGo(query, maxResults) {
  const url = new URL('https://duckduckgo.com/html/');
  url.searchParams.set('q', query);

  const response = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; LilkaMcpSearch/0.1)',
      // biome-ignore lint/style/useNamingConvention: HTTP header names keep their wire casing.
      Accept: 'text/html,application/xhtml+xml',
    },
  });

  if (!response.ok) {
    throw new Error(`DuckDuckGo request failed with HTTP ${response.status}`);
  }

  const html = await response.text();
  return parseDuckDuckGoResults(html, maxResults);
}

function parseDuckDuckGoResults(html, maxResults) {
  const blocks = html.match(/<div[^>]+class="[^"]*\bresult\b[^"]*"[\s\S]*?(?=<div[^>]+class="[^"]*\bresult\b|<\/body>)/gi) ?? [];
  const results = [];

  for (const block of blocks) {
    const titleLinkMatch = /<a[^>]+class="[^"]*\bresult__a\b[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i.exec(block);
    const snippetMatch =
      /<a[^>]+class="[^"]*\bresult__snippet\b[^"]*"[^>]*>([\s\S]*?)<\/a>|<div[^>]+class="[^"]*\bresult__snippet\b[^"]*"[^>]*>([\s\S]*?)<\/div>/i.exec(block);

    if (!titleLinkMatch) {
      continue;
    }

    const title = cleanHtmlText(titleLinkMatch[2]);
    const resultUrl = normalizeDuckDuckGoUrl(decodeHtmlAttribute(titleLinkMatch[1]));
    const snippet = cleanHtmlText(snippetMatch?.[1] ?? snippetMatch?.[2] ?? '');

    if (!title || !resultUrl) {
      continue;
    }

    results.push({
      title,
      url: resultUrl,
      snippet,
    });

    if (results.length >= maxResults) {
      break;
    }
  }

  return results;
}

function normalizeDuckDuckGoUrl(rawUrl) {
  try {
    const absoluteUrl = rawUrl.startsWith('//') ? new URL(`https:${rawUrl}`) : new URL(rawUrl, 'https://duckduckgo.com');

    const redirectedUrl = absoluteUrl.searchParams.get('uddg');
    return redirectedUrl ? decodeURIComponent(redirectedUrl) : absoluteUrl.toString();
  } catch {
    return rawUrl;
  }
}

function cleanHtmlText(value) {
  return decodeHtmlEntities(
    value
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
  );
}

function decodeHtmlAttribute(value) {
  return decodeHtmlEntities(value.replace(/\s+/g, ' ').trim());
}

function decodeHtmlEntities(value) {
  return value
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(Number.parseInt(code, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ');
}

function sendResult(id, result) {
  sendMessage({
    jsonrpc: '2.0',
    id,
    result,
  });
}

function sendError(id, code, message, data) {
  sendMessage({
    jsonrpc: '2.0',
    id,
    error: {
      code,
      message,
      ...(data === undefined ? {} : { data }),
    },
  });
}

function sendMessage(message) {
  const body = JSON.stringify(message);
  if (outputMode !== 'content-length') {
    process.stdout.write(`${body}\n`);
    return;
  }

  const bodyBytes = encoder.encode(body).byteLength;
  process.stdout.write(`Content-Length: ${bodyBytes}\r\n\r\n${body}`);
}
