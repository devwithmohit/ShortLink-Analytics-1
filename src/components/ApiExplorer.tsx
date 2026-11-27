import React, { useState } from 'react';
import { Play, Code, Check, Terminal, FileJson, Sparkles, Send, Key, Lock, ArrowRight, Shield, RefreshCw } from 'lucide-react';
import { motion } from 'motion/react';

interface ApiExplorerProps {
  token: string;
  apiKeys: any[];
}

interface EndpointDoc {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  path: string;
  tag: 'Auth' | 'URL' | 'API Keys' | 'Admin' | 'DevOps';
  summary: string;
  description: string;
  headers?: { name: string; required: boolean; desc: string; default?: string }[];
  bodySchema?: string;
  defaultBody?: any;
  responseSchema: string;
}

const endpoints: EndpointDoc[] = [
  {
    method: 'GET',
    path: '/health',
    tag: 'DevOps',
    summary: 'System health check',
    description: 'Returns uptime, database check, and operational heartbeat indicators.',
    responseSchema: `{ "status": "healthy", "uptime": 451.2, "timestamp": "2026-06-30T11:08:27.000Z" }`
  },
  {
    method: 'POST',
    path: '/api/auth/register',
    tag: 'Auth',
    summary: 'Create developer profile',
    description: 'Registers a new developer account, generating initial JWT authorization tokens.',
    defaultBody: { email: 'developer@slk.io', password: 'secure_password', name: 'Elite Dev' },
    bodySchema: `{\n  "email": "string (Required)",\n  "password": "string (Required, min 8 chars)",\n  "name": "string (Required)"\n}`,
    responseSchema: `{\n  "message": "User registered successfully",\n  "token": "eyJhbGciOiJIUzI1NiIsIn...",\n  "refreshToken": "eyJhbGciOiJIUzI1NiIsIn...",\n  "user": { "id": "user-88ab1", "email": "developer@slk.io", "name": "Elite Dev", "role": "user" }\n}`
  },
  {
    method: 'POST',
    path: '/api/auth/login',
    tag: 'Auth',
    summary: 'Authenticate credentials',
    description: 'Verifies user credentials and generates secure Bearer Access Tokens.',
    defaultBody: { email: 'demo@slk.io', password: 'password' },
    bodySchema: `{\n  "email": "string (Required)",\n  "password": "string (Required)"\n}`,
    responseSchema: `{\n  "message": "Login successful",\n  "token": "eyJhbGciOiJIUzI1NiIsIn...",\n  "refreshToken": "eyJhbGciOiJIUzI1NiIsIn...",\n  "user": { "id": "user-1", "email": "demo@slk.io", "name": "Demo User", "role": "user" }\n}`
  },
  {
    method: 'POST',
    path: '/api/url',
    tag: 'URL',
    summary: 'Shorten new destination',
    description: 'Generates a shortened redirect code for any given URL. Supports custom paths, expiry timers, and protection keys.',
    headers: [
      { name: 'Authorization', required: false, desc: 'Bearer Access Token (for user link ownership)' },
      { name: 'X-Api-Key', required: false, desc: 'Developer access key' }
    ],
    defaultBody: { originalUrl: 'https://news.ycombinator.com', customAlias: 'hn-top', expiresAt: '2026-12-31' },
    bodySchema: `{\n  "originalUrl": "string (Required, HTTP/HTTPS format)",\n  "customAlias": "string (Optional)",\n  "expiresAt": "string (Optional, ISO Date format)",\n  "password": "string (Optional, link password protection)"\n}`,
    responseSchema: `{\n  "message": "Short URL created successfully",\n  "url": {\n    "id": "url-99bb2",\n    "userId": "user-1",\n    "originalUrl": "https://news.ycombinator.com",\n    "shortCode": "hn-top",\n    "customAlias": "hn-top",\n    "isEnabled": true,\n    "isDeleted": false,\n    "clicksCount": 0,\n    "createdAt": "2026-06-30T11:08:27.000Z",\n    "updatedAt": "2026-06-30T11:08:27.000Z"\n  },\n  "shortUrl": "slk.io/hn-top"\n}`
  },
  {
    method: 'GET',
    path: '/api/url',
    tag: 'URL',
    summary: 'List own links',
    description: 'Queries paginated lists of links owned by the caller. Supports advanced searching, filtering, and sorting.',
    headers: [{ name: 'Authorization', required: true, desc: 'Bearer Access Token' }],
    responseSchema: `{\n  "urls": [\n    { "id": "url-1", "originalUrl": "https://google.com", "shortCode": "google", "clicksCount": 154 }\n  ],\n  "total": 1,\n  "page": 1,\n  "limit": 10,\n  "totalPages": 1\n}`
  },
  {
    method: 'GET',
    path: '/api/dashboard/stats',
    tag: 'URL',
    summary: 'Query user summary metrics',
    description: 'Fetches high-level metrics (Total Links, Clicks, Top URLs) for active accounts.',
    headers: [{ name: 'Authorization', required: true, desc: 'Bearer Access Token' }],
    responseSchema: `{\n  "totalUrls": 3,\n  "activeUrls": 3,\n  "expiredUrls": 0,\n  "totalClicks": 285,\n  "topUrls": [ ... ],\n  "recentClicks": [ ... ],\n  "clickActivityTimeline": [ ... ]\n}`
  }
];

export default function ApiExplorer({ token, apiKeys }: ApiExplorerProps) {
  const [selectedEndpoint, setSelectedEndpoint] = useState<EndpointDoc>(endpoints[0]);
  const [requestHeaders, setRequestHeaders] = useState<{ [key: string]: string }>({
    'Content-Type': 'application/json'
  });
  const [requestBody, setRequestBody] = useState<string>(
    selectedEndpoint.defaultBody ? JSON.stringify(selectedEndpoint.defaultBody, null, 2) : ''
  );
  const [customKey, setCustomKey] = useState('');
  
  // Sandbox execution responses
  const [responseStatus, setResponseStatus] = useState<number | null>(null);
  const [responseHeaders, setResponseHeaders] = useState<any | null>(null);
  const [responsePayload, setResponsePayload] = useState<any | null>(null);
  const [execTime, setExecTime] = useState<number | null>(null);
  const [isExecuting, setIsExecuting] = useState(false);

  // Toggle active endpoint schema description
  const handleSelectEndpoint = (ep: EndpointDoc) => {
    setSelectedEndpoint(ep);
    setRequestBody(ep.defaultBody ? JSON.stringify(ep.defaultBody, null, 2) : '');
    setResponseStatus(null);
    setResponseHeaders(null);
    setResponsePayload(null);
    setExecTime(null);
  };

  // Execute endpoint sandbox client request
  const handleExecuteRequest = async () => {
    setIsExecuting(true);
    setResponseStatus(null);
    setResponsePayload(null);
    setExecTime(null);

    const start = Date.now();
    const headers: { [key: string]: string } = {
      'Content-Type': 'application/json'
    };

    // Apply tokens
    if (selectedEndpoint.headers?.some(h => h.name === 'Authorization')) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    if (selectedEndpoint.headers?.some(h => h.name === 'X-Api-Key')) {
      const activeKey = customKey || (apiKeys[0] ? apiKeys[0].key : '');
      if (activeKey) {
        headers['X-Api-Key'] = activeKey;
      }
    }

    try {
      const fetchOptions: RequestInit = {
        method: selectedEndpoint.method,
        headers
      };

      if (['POST', 'PUT'].includes(selectedEndpoint.method) && requestBody.trim()) {
        fetchOptions.body = requestBody;
      }

      const response = await fetch(selectedEndpoint.path, fetchOptions);
      const latency = Date.now() - start;

      setResponseStatus(response.status);
      setExecTime(latency);

      // Read response headers
      const resHeaders: { [key: string]: string } = {};
      response.headers.forEach((val, key) => {
        resHeaders[key] = val;
      });
      setResponseHeaders(resHeaders);

      const data = await response.json().catch(() => null);
      setResponsePayload(data || { status: response.statusText });
    } catch (err: any) {
      setResponseStatus(500);
      setResponsePayload({ error: 'Client Connection Failure', message: err.message || 'Failed to complete server loop.' });
    } finally {
      setIsExecuting(false);
    }
  };

  return (
    <div id="api-explorer-container" className="max-w-6xl mx-auto px-4 py-8 space-y-8">
      
      {/* Header */}
      <div className="border-b border-slate-900 pb-6">
        <h1 className="text-2xl font-bold font-sans text-slate-100 flex items-center gap-2">
          <Code className="w-5 h-5 text-indigo-400" />
          <span>Interactive OpenAPI Suite</span>
        </h1>
        <p className="text-xs text-slate-400">Sandbox playground documenting endpoints, formats, and response profiles.</p>
      </div>

      {/* Main Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        
        {/* LEFT COLUMN: Endpoint List selector (Takes 4 cols) */}
        <div className="lg:col-span-4 space-y-4">
          <div className="bg-slate-900/20 border border-slate-900 rounded-xl p-5 space-y-4">
            <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider font-mono">Endpoints API Matrix</span>
            
            <div className="space-y-2">
              {endpoints.map((ep, idx) => {
                const isActive = selectedEndpoint.path === ep.path && selectedEndpoint.method === ep.method;
                const methodColor = 
                  ep.method === 'GET' ? 'bg-emerald-950 text-emerald-400 border-emerald-900/50' :
                  ep.method === 'POST' ? 'bg-indigo-950 text-indigo-400 border-indigo-900/50' :
                  ep.method === 'PUT' ? 'bg-amber-950 text-amber-400 border-amber-900/50' : 'bg-red-950 text-red-400 border-red-900/50';

                return (
                  <button
                    key={idx}
                    onClick={() => handleSelectEndpoint(ep)}
                    className={`w-full p-3 rounded-lg border text-left flex items-start gap-3 transition cursor-pointer ${
                      isActive ? 'bg-slate-950 border-slate-700' : 'bg-slate-950/40 border-slate-900 hover:border-slate-800'
                    }`}
                  >
                    <span className={`px-2 py-0.5 rounded text-[9px] font-bold border font-mono ${methodColor}`}>
                      {ep.method}
                    </span>
                    <div className="space-y-0.5 min-w-0">
                      <div className="text-xs font-semibold text-slate-200 truncate font-mono">{ep.path}</div>
                      <div className="text-[10px] text-slate-400 line-clamp-1">{ep.summary}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: Interactive Sandbox client & docs (Takes 8 cols) */}
        <div className="lg:col-span-8 space-y-6">
          
          {/* Docs Description Card */}
          <div className="bg-slate-900/40 border border-slate-900 rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-3">
              <span className={`px-2.5 py-0.5 rounded text-[10px] font-bold border font-mono ${
                selectedEndpoint.method === 'GET' ? 'bg-emerald-950 text-emerald-400 border-emerald-900/50' :
                selectedEndpoint.method === 'POST' ? 'bg-indigo-950 text-indigo-400 border-indigo-900/50' :
                'bg-amber-950 text-amber-400 border-amber-900'
              }`}>
                {selectedEndpoint.method}
              </span>
              <h2 className="text-base font-semibold font-mono text-slate-200">{selectedEndpoint.path}</h2>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed font-sans">{selectedEndpoint.description}</p>

            {/* Headers specification */}
            {selectedEndpoint.headers && selectedEndpoint.headers.length > 0 && (
              <div className="space-y-2 pt-2">
                <span className="text-[10px] font-mono text-slate-500 uppercase tracking-wider block">Required HTTP Headers</span>
                <div className="space-y-2">
                  {selectedEndpoint.headers.map((h, i) => (
                    <div key={i} className="p-2.5 bg-slate-950 rounded border border-slate-900 flex justify-between items-center text-[10px] font-mono">
                      <div>
                        <span className="text-slate-300 font-semibold">{h.name}</span>
                        <span className="text-slate-500 ml-2">({h.required ? 'Required' : 'Optional'})</span>
                      </div>
                      <span className="text-slate-400">{h.desc}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Request Body Schema */}
            {selectedEndpoint.bodySchema && (
              <div className="space-y-1.5">
                <span className="text-[10px] font-mono text-slate-500 uppercase tracking-wider block">Payload Schema (application/json)</span>
                <pre className="p-3 bg-slate-950 border border-slate-900 rounded-lg text-[10.5px] text-slate-400 font-mono overflow-x-auto leading-relaxed">
                  {selectedEndpoint.bodySchema}
                </pre>
              </div>
            )}
          </div>

          {/* Sandbox Playground Console */}
          <div className="bg-slate-900/30 border border-slate-900 rounded-xl overflow-hidden">
            <div className="bg-slate-900 border-b border-slate-850 px-4 py-3 flex items-center justify-between">
              <span className="text-xs text-slate-300 font-mono flex items-center gap-1.5">
                <Terminal className="w-4 h-4 text-indigo-400" />
                <span>API Playground Client</span>
              </span>
              <button
                onClick={handleExecuteRequest}
                disabled={isExecuting}
                className="bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-xs px-3.5 py-1 rounded flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Send className="w-3 h-3" />
                <span>{isExecuting ? 'Requesting...' : 'Send Call'}</span>
              </button>
            </div>

            <div className="p-5 space-y-4">
              
              {/* Target Auth configurations depending on scope */}
              {selectedEndpoint.headers?.some(h => h.name === 'X-Api-Key') && (
                <div className="p-3.5 bg-slate-950 border border-slate-900 rounded-lg flex flex-col gap-2">
                  <span className="text-[10px] font-mono text-amber-500 flex items-center gap-1">
                    <Shield className="w-3.5 h-3.5" />
                    <span>Requires API Key Authorization</span>
                  </span>
                  <input
                    type="text"
                    placeholder="Enter Custom API Key (Leaves empty to use your primary active key)..."
                    value={customKey}
                    onChange={(e) => setCustomKey(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-800 rounded px-3 py-1.5 text-xs text-slate-200 placeholder-slate-600 focus:outline-none"
                  />
                </div>
              )}

              {/* Editable request body */}
              {selectedEndpoint.bodySchema && (
                <div className="space-y-1">
                  <span className="text-[10px] font-mono text-slate-500">Edit JSON Request Payload</span>
                  <textarea
                    rows={4}
                    value={requestBody}
                    onChange={(e) => setRequestBody(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-900 rounded-lg p-3 text-xs text-indigo-300 font-mono focus:outline-none"
                  />
                </div>
              )}

              {/* Execution outputs details */}
              {(responseStatus !== null || isExecuting) && (
                <div className="space-y-3 pt-2 border-t border-slate-900">
                  <div className="flex justify-between items-center text-xs font-mono">
                    <span className="text-slate-500">Response Console</span>
                    {responseStatus !== null && (
                      <div className="flex gap-4">
                        <span className={responseStatus < 300 ? 'text-emerald-400 font-bold' : 'text-red-400'}>
                          Status: {responseStatus}
                        </span>
                        <span className="text-slate-400">Latency: {execTime}ms</span>
                      </div>
                    )}
                  </div>

                  {/* Render Response JSON payload */}
                  {isExecuting ? (
                    <div className="bg-slate-950 border border-slate-900 rounded-lg p-6 flex flex-col items-center justify-center gap-2 text-xs text-slate-500 font-mono">
                      <RefreshCw className="w-5 h-5 text-indigo-500 animate-spin" />
                      <span>Transmitting HTTP request packet...</span>
                    </div>
                  ) : (
                    responsePayload && (
                      <pre className="p-4 bg-slate-950 border border-slate-900 rounded-lg text-xs font-mono text-slate-300 overflow-x-auto leading-relaxed max-h-60 overflow-y-auto">
                        {JSON.stringify(responsePayload, null, 2)}
                      </pre>
                    )
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

      </div>
    </div>
  );
}
