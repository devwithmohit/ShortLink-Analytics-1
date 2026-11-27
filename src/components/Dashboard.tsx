import React, { useState, useEffect } from 'react';
import { 
  Plus, Search, RefreshCw, Trash2, Key, RotateCw, Eye, EyeOff, 
  Lock, Calendar, Check, Copy, ToggleLeft, ToggleRight, BarChart3, 
  Trash, RotateCcw, Link2, ExternalLink, Globe, Smartphone, Monitor, Tablet,
  ChevronLeft, ChevronRight, X, Sparkles, TrendingUp
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { Url, ClickAnalytics, ApiKey, DashboardStats } from '../types';

interface DashboardProps {
  token: string;
  onLogout: () => void;
}

export default function Dashboard({ token, onLogout }: DashboardProps) {
  // Main state
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [urls, setUrls] = useState<Url[]>([]);
  const [apiKeys, setApiKeys] = useState<ApiKey[]>([]);
  
  // URL Creator State
  const [longUrl, setLongUrl] = useState('');
  const [customAlias, setCustomAlias] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [password, setPassword] = useState('');
  const [isUrlCreatorOpen, setIsUrlCreatorOpen] = useState(false);

  // Filters / Sorting state
  const [search, setSearch] = useState('');
  const [isEnabledFilter, setIsEnabledFilter] = useState<string>('all');
  const [isDeletedFilter, setIsDeletedFilter] = useState<string>('false');
  const [sortBy, setSortBy] = useState('createdAt');
  const [order, setOrder] = useState('desc');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalUrlsCount, setTotalUrlsCount] = useState(0);

  // API Key creation
  const [newKeyName, setNewKeyName] = useState('');

  // Modals & UI helpers
  const [selectedUrlAnalytics, setSelectedUrlAnalytics] = useState<any | null>(null);
  const [selectedUrlIdForAnalytics, setSelectedUrlIdForAnalytics] = useState<string | null>(null);
  const [loadingAnalytics, setLoadingAnalytics] = useState(false);
  
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [copiedUrlCode, setCopiedUrlCode] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Fetch initial stats, URL lists and keys
  const fetchDashboardData = async () => {
    setIsLoading(true);
    try {
      // 1. Fetch dashboard stats
      const statsRes = await fetch('/api/dashboard/stats', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (statsRes.ok) {
        const statsData = await statsRes.json();
        setStats(statsData);
      }

      // 2. Fetch API keys
      const keysRes = await fetch('/api/apikeys', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (keysRes.ok) {
        const keysData = await keysRes.json();
        setApiKeys(keysData);
      }

      // 3. Fetch URL list
      await fetchUrls();
    } catch (err) {
      console.error('Failed to load dashboard statistics', err);
    } finally {
      setIsLoading(false);
    }
  };

  const fetchUrls = async () => {
    try {
      let url = `/api/url?page=${page}&limit=5&sortBy=${sortBy}&order=${order}`;
      if (search) url += `&search=${encodeURIComponent(search)}`;
      if (isEnabledFilter !== 'all') url += `&isEnabled=${isEnabledFilter}`;
      if (isDeletedFilter !== 'all') url += `&isDeleted=${isDeletedFilter}`;

      const res = await fetch(url, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setUrls(data.urls);
        setTotalPages(data.totalPages);
        setTotalUrlsCount(data.total);
      }
    } catch (err) {
      console.error('Failed to fetch URLs', err);
    }
  };

  useEffect(() => {
    fetchDashboardData();
  }, []);

  // Re-fetch URL list when filter parameters shift
  useEffect(() => {
    fetchUrls();
  }, [page, search, isEnabledFilter, isDeletedFilter, sortBy, order]);

  // Handle URL creation
  const handleCreateUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!longUrl) return;

    try {
      setErrorMsg('');
      setSuccessMsg('');
      const res = await fetch('/api/url', {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          originalUrl: longUrl,
          customAlias: customAlias.trim() || undefined,
          expiresAt: expiresAt || undefined,
          password: password || undefined
        })
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || 'Failed to create short url');
      }

      setSuccessMsg('Shortlink created successfully!');
      setLongUrl('');
      setCustomAlias('');
      setExpiresAt('');
      setPassword('');
      setIsUrlCreatorOpen(false);
      
      // Refresh statistics and list
      fetchDashboardData();
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to create url.');
    }
  };

  // Toggle URL enablement
  const handleToggleEnabled = async (url: Url) => {
    try {
      const res = await fetch(`/api/url/${url.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ isEnabled: !url.isEnabled })
      });
      if (res.ok) {
        fetchDashboardData();
      }
    } catch (err) {
      console.error('Failed to toggle url status', err);
    }
  };

  // Soft delete URL
  const handleDeleteUrl = async (id: string) => {
    try {
      const res = await fetch(`/api/url/${id}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        fetchDashboardData();
      }
    } catch (err) {
      console.error('Failed to soft delete url', err);
    }
  };

  // Restore deleted URL
  const handleRestoreUrl = async (id: string) => {
    try {
      const res = await fetch(`/api/url/${id}/restore`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        fetchDashboardData();
      }
    } catch (err) {
      console.error('Failed to restore url', err);
    }
  };

  // Create API key
  const handleCreateApiKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newKeyName.trim()) return;

    try {
      const res = await fetch('/api/apikeys', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ name: newKeyName.trim() })
      });

      if (res.ok) {
        setNewKeyName('');
        fetchDashboardData();
      }
    } catch (err) {
      console.error('Failed to create API key', err);
    }
  };

  // Rotate API Key
  const handleRotateApiKey = async (id: string) => {
    try {
      const res = await fetch(`/api/apikeys/${id}/rotate`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        fetchDashboardData();
      }
    } catch (err) {
      console.error('Failed to rotate API key', err);
    }
  };

  // Revoke API Key
  const handleRevokeApiKey = async (id: string) => {
    try {
      const res = await fetch(`/api/apikeys/${id}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        fetchDashboardData();
      }
    } catch (err) {
      console.error('Failed to revoke API key', err);
    }
  };

  // Fetch URL Click Analytics Breakdown
  const fetchUrlAnalytics = async (urlId: string) => {
    setLoadingAnalytics(true);
    setSelectedUrlIdForAnalytics(urlId);
    try {
      const res = await fetch(`/api/analytics/${urlId}`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setSelectedUrlAnalytics(data);
      }
    } catch (err) {
      console.error('Failed to load url analytics', err);
    } finally {
      setLoadingAnalytics(false);
    }
  };

  // Utilities
  const copyToClipboard = (text: string, id: string, type: 'key' | 'url') => {
    navigator.clipboard.writeText(text);
    if (type === 'key') {
      setCopiedKey(id);
      setTimeout(() => setCopiedKey(null), 2000);
    } else {
      setCopiedUrlCode(id);
      setTimeout(() => setCopiedUrlCode(null), 2000);
    }
  };

  // Render static SVG charts for ultimate visual responsiveness and compatibility
  const renderClicksTimelineChart = (timeline: { date: string; clicks: number }[]) => {
    if (!timeline || timeline.length === 0) return null;
    const maxClicks = Math.max(...timeline.map(t => t.clicks), 1);
    
    return (
      <div className="space-y-2 mt-4">
        <div className="flex items-end justify-between gap-2 h-32 pt-4 border-b border-slate-800">
          {timeline.map((t, idx) => {
            const pct = (t.clicks / maxClicks) * 100;
            return (
              <div key={idx} className="flex-1 flex flex-col items-center group relative">
                {/* Tooltip */}
                <div className="absolute bottom-full mb-1 bg-slate-900 border border-slate-700 rounded text-[10px] px-1.5 py-0.5 text-slate-200 opacity-0 group-hover:opacity-100 transition-opacity duration-150 pointer-events-none font-mono whitespace-nowrap z-10">
                  {t.clicks} clicks
                </div>
                {/* Bar */}
                <div 
                  style={{ height: `${Math.max(pct, 4)}%` }} 
                  className="w-full bg-indigo-600 group-hover:bg-indigo-500 rounded-t transition-all duration-300"
                />
              </div>
            );
          })}
        </div>
        {/* X Axis labels */}
        <div className="flex justify-between text-[9px] font-mono text-slate-500">
          <span>{timeline[0]?.date}</span>
          <span>{timeline[Math.floor(timeline.length / 2)]?.date}</span>
          <span>{timeline[timeline.length - 1]?.date}</span>
        </div>
      </div>
    );
  };

  const renderDonutOrBarBreakdown = (items: { name: string; value: number }[]) => {
    if (!items || items.length === 0) return <p className="text-xs text-slate-500">No clicks recorded yet.</p>;
    const total = items.reduce((sum, item) => sum + item.value, 0);

    return (
      <div className="space-y-2">
        {items.slice(0, 4).map((item, idx) => {
          const pct = ((item.value / total) * 100).toFixed(1);
          return (
            <div key={idx} className="space-y-1">
              <div className="flex justify-between text-xs font-mono">
                <span className="text-slate-300 truncate max-w-[120px]">{item.name}</span>
                <span className="text-slate-400">{item.value} ({pct}%)</span>
              </div>
              <div className="h-1.5 bg-slate-950 rounded-full overflow-hidden border border-slate-900">
                <div 
                  style={{ width: `${pct}%` }} 
                  className={`h-full rounded-full ${
                    idx === 0 ? 'bg-indigo-500' :
                    idx === 1 ? 'bg-teal-500' :
                    idx === 2 ? 'bg-amber-500' : 'bg-slate-500'
                  }`}
                />
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div id="dashboard-container" className="max-w-6xl mx-auto px-4 py-8 space-y-12">
      
      {/* Header section */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-slate-900 pb-6">
        <div>
          <h1 className="text-2xl font-bold font-sans text-slate-100 flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-indigo-400" />
            <span>Developer Space</span>
          </h1>
          <p className="text-xs text-slate-400">Manage shortcodes, explore async click metrics, and integrate keys.</p>
        </div>
        <div className="flex items-center gap-3">
          <button 
            onClick={fetchDashboardData}
            className="p-2 rounded-lg bg-slate-900 border border-slate-800 text-slate-300 hover:text-white transition cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
          <button 
            onClick={() => setIsUrlCreatorOpen(true)}
            className="bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-xs px-4 py-2 rounded-lg transition-all flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>New Link</span>
          </button>
        </div>
      </div>

      {/* KPI Stats */}
      {stats && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="bg-slate-900/40 border border-slate-900 rounded-xl p-5 space-y-1">
            <span className="text-xs font-mono text-slate-500">Total Links</span>
            <div className="text-2xl font-semibold font-sans text-slate-200">{stats.totalUrls}</div>
          </div>
          <div className="bg-slate-900/40 border border-slate-900 rounded-xl p-5 space-y-1">
            <span className="text-xs font-mono text-indigo-400">Active Redirects</span>
            <div className="text-2xl font-semibold font-sans text-slate-200">{stats.activeUrls}</div>
          </div>
          <div className="bg-slate-900/40 border border-slate-900 rounded-xl p-5 space-y-1">
            <span className="text-xs font-mono text-slate-500">Expired Links</span>
            <div className="text-2xl font-semibold font-sans text-slate-200">{stats.expiredUrls}</div>
          </div>
          <div className="bg-slate-900/40 border border-slate-900 rounded-xl p-5 space-y-1">
            <span className="text-xs font-mono text-emerald-400">Accumulated Clicks</span>
            <div className="text-2xl font-semibold font-sans text-slate-200">{stats.totalClicks}</div>
          </div>
        </div>
      )}

      {/* Main Core Columns */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        
        {/* LEFT COLUMN: URL Management (Takes 2 cols) */}
        <div className="lg:col-span-2 space-y-6">
          <div className="bg-slate-900/20 border border-slate-900 rounded-xl p-6 space-y-6">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-slate-900 pb-4">
              <h2 className="text-base font-semibold text-slate-200 flex items-center gap-2">
                <Link2 className="w-4 h-4 text-indigo-400" />
                <span>Redirect Codes ({totalUrlsCount})</span>
              </h2>
              
              {/* Filter controls */}
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <select 
                  value={isEnabledFilter}
                  onChange={(e) => { setIsEnabledFilter(e.target.value); setPage(1); }}
                  className="bg-slate-950 border border-slate-850 rounded px-2 py-1 text-slate-300 focus:outline-none"
                >
                  <option value="all">All Status</option>
                  <option value="true">Enabled</option>
                  <option value="false">Disabled</option>
                </select>
                <select 
                  value={isDeletedFilter}
                  onChange={(e) => { setIsDeletedFilter(e.target.value); setPage(1); }}
                  className="bg-slate-950 border border-slate-850 rounded px-2 py-1 text-slate-300 focus:outline-none"
                >
                  <option value="false">Active Links</option>
                  <option value="true">Trash bin</option>
                  <option value="all">All Logs</option>
                </select>
              </div>
            </div>

            {/* URL Search bar */}
            <div className="relative">
              <Search className="absolute left-3 top-2.5 w-4 h-4 text-slate-500" />
              <input 
                type="text"
                placeholder="Search by destination url or shortcode..."
                value={search}
                onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                className="w-full bg-slate-950 border border-slate-900 rounded-xl pl-9 pr-4 py-2 text-xs text-slate-200 placeholder-slate-600 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              />
            </div>

            {/* URL List Table */}
            {urls.length === 0 ? (
              <div className="text-center py-12 border border-dashed border-slate-900 rounded-xl space-y-2">
                <Link2 className="w-8 h-8 text-slate-700 mx-auto" />
                <p className="text-xs text-slate-500">No redirect links found fitting this search scope.</p>
              </div>
            ) : (
              <div className="space-y-4">
                {urls.map((url) => {
                  const absoluteShort = `${window.location.protocol}//${window.location.host}/r/${url.shortCode}`;
                  return (
                    <div 
                      key={url.id} 
                      className={`p-4 rounded-xl border transition-all ${
                        url.isDeleted ? 'bg-red-950/5 border-red-950/20' : 
                        url.isEnabled ? 'bg-slate-950 border-slate-900 hover:border-slate-800' : 'bg-slate-950/40 border-slate-900 opacity-60'
                      }`}
                    >
                      <div className="flex flex-col sm:flex-row justify-between items-start gap-4">
                        <div className="space-y-1.5 flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono text-sm text-indigo-400 font-semibold truncate">
                              /{url.shortCode}
                            </span>
                            {url.customAlias && (
                              <span className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-[10px] text-slate-400 font-mono">
                                Alias: {url.customAlias}
                              </span>
                            )}
                            {url.passwordHash && (
                              <span className="p-0.5 rounded bg-amber-950/30 border border-amber-900/40 text-amber-500" title="Password Protected">
                                <Lock className="w-3 h-3" />
                              </span>
                            )}
                            {url.expiresAt && (
                              <span className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-[9px] text-slate-500 font-mono inline-flex items-center gap-1">
                                <Calendar className="w-2.5 h-2.5" />
                                <span>Expires: {new Date(url.expiresAt).toLocaleDateString()}</span>
                              </span>
                            )}
                          </div>

                          <div className="text-xs text-slate-400 truncate max-w-sm" title={url.originalUrl}>
                            {url.originalUrl}
                          </div>

                          <div className="text-[10px] font-mono text-slate-500 flex items-center gap-3">
                            <span>Created: {new Date(url.createdAt).toLocaleDateString()}</span>
                            <span>•</span>
                            <span className="text-indigo-400 font-bold">{url.clicksCount} clicks</span>
                          </div>
                        </div>

                        {/* Quick action tools */}
                        <div className="flex items-center gap-1.5 self-end sm:self-center">
                          <button
                            onClick={() => copyToClipboard(absoluteShort, url.id, 'url')}
                            className="p-1.5 rounded hover:bg-slate-900 border border-slate-900 hover:border-slate-800 text-slate-400 hover:text-white cursor-pointer"
                            title="Copy link"
                          >
                            {copiedUrlCode === url.id ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                          </button>
                          
                          <a
                            href={absoluteShort}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="p-1.5 rounded hover:bg-slate-900 border border-slate-900 hover:border-slate-800 text-slate-400 hover:text-white"
                            title="Test Link"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>

                          {!url.isDeleted ? (
                            <>
                              <button
                                onClick={() => fetchUrlAnalytics(url.id)}
                                className="p-1.5 rounded hover:bg-slate-900 border border-slate-900 hover:border-slate-800 text-indigo-400 hover:text-indigo-300 cursor-pointer"
                                title="View analytics breakdowns"
                              >
                                <BarChart3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => handleToggleEnabled(url)}
                                className="p-1.5 rounded hover:bg-slate-900 border border-slate-900 hover:border-slate-800 text-slate-400 hover:text-white cursor-pointer"
                                title={url.isEnabled ? 'Disable URL' : 'Enable URL'}
                              >
                                {url.isEnabled ? (
                                  <ToggleRight className="w-5 h-5 text-indigo-400" />
                                ) : (
                                  <ToggleLeft className="w-5 h-5 text-slate-600" />
                                )}
                              </button>
                              <button
                                onClick={() => handleDeleteUrl(url.id)}
                                className="p-1.5 rounded hover:bg-slate-900 border border-slate-900 hover:border-slate-800 text-red-500 hover:text-red-400 cursor-pointer"
                                title="Trash Link"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                onClick={() => handleRestoreUrl(url.id)}
                                className="p-1.5 rounded hover:bg-slate-900 border border-slate-900 hover:border-slate-800 text-emerald-400 hover:text-emerald-300 cursor-pointer"
                                title="Restore Link"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}

                {/* Pagination Controls */}
                {totalPages > 1 && (
                  <div className="flex justify-between items-center pt-2 border-t border-slate-900 text-xs">
                    <span className="text-slate-500">Page {page} of {totalPages}</span>
                    <div className="flex gap-2">
                      <button
                        disabled={page === 1}
                        onClick={() => setPage(page - 1)}
                        className="p-1 px-2 bg-slate-900 border border-slate-850 text-slate-300 rounded disabled:opacity-30 cursor-pointer"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                      </button>
                      <button
                        disabled={page === totalPages}
                        onClick={() => setPage(page + 1)}
                        className="p-1 px-2 bg-slate-900 border border-slate-850 text-slate-300 rounded disabled:opacity-30 cursor-pointer"
                      >
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* RIGHT COLUMN: API Keys and Recent Activity (Takes 1 col) */}
        <div className="space-y-6">
          
          {/* Developer API Keys Card */}
          <div className="bg-slate-900/40 border border-slate-900 rounded-xl p-6 space-y-4">
            <h2 className="text-base font-semibold text-slate-200 flex items-center gap-2 border-b border-slate-900 pb-3">
              <Key className="w-4 h-4 text-amber-400" />
              <span>Developer Credentials</span>
            </h2>

            {/* Keys list */}
            {apiKeys.length === 0 ? (
              <p className="text-xs text-slate-500 py-2">No API credentials generated yet.</p>
            ) : (
              <div className="space-y-3">
                {apiKeys.map((key) => (
                  <div key={key.id} className="p-3 bg-slate-950 rounded-lg border border-slate-900 space-y-2">
                    <div className="flex justify-between items-center">
                      <span className="text-xs font-semibold text-slate-300 truncate">{key.name}</span>
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => copyToClipboard(key.key, key.id, 'key')}
                          className="p-1 hover:bg-slate-900 rounded text-slate-400 hover:text-white cursor-pointer"
                          title="Copy API key"
                        >
                          {copiedKey === key.id ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                        </button>
                        <button
                          onClick={() => handleRotateApiKey(key.id)}
                          className="p-1 hover:bg-slate-900 rounded text-amber-500 hover:text-amber-400 cursor-pointer"
                          title="Rotate/Regenerate key"
                        >
                          <RotateCw className="w-3 h-3" />
                        </button>
                        <button
                          onClick={() => handleRevokeApiKey(key.id)}
                          className="p-1 hover:bg-slate-900 rounded text-red-500 hover:text-red-400 cursor-pointer"
                          title="Revoke key"
                        >
                          <Trash className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                    <div className="font-mono text-[10px] text-indigo-400 bg-slate-900/50 p-1 rounded border border-slate-850/60 truncate">
                      {key.key}
                    </div>
                    <div className="text-[9px] font-mono text-slate-500 flex justify-between">
                      <span>Used {key.usageCount} times</span>
                      <span>Created {new Date(key.createdAt).toLocaleDateString()}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Create API Key Form */}
            <form onSubmit={handleCreateApiKey} className="pt-2 border-t border-slate-900 flex gap-2">
              <input
                type="text"
                placeholder="Key Description (e.g. Prod Dev)..."
                value={newKeyName}
                onChange={(e) => setNewKeyName(e.target.value)}
                required
                className="flex-1 bg-slate-950 border border-slate-900 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 placeholder-slate-600 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              />
              <button
                type="submit"
                className="bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-xs px-3 rounded-lg transition cursor-pointer"
              >
                Create
              </button>
            </form>
          </div>

          {/* Recent Global Clicks Aggregates */}
          {stats && stats.recentClicks && (
            <div className="bg-slate-900/40 border border-slate-900 rounded-xl p-6 space-y-4">
              <h2 className="text-base font-semibold text-slate-200 flex items-center gap-2 border-b border-slate-900 pb-3">
                <TrendingUp className="w-4 h-4 text-emerald-400" />
                <span>Recent Global Clicks</span>
              </h2>

              {stats.recentClicks.length === 0 ? (
                <p className="text-xs text-slate-500">No clicks processed yet.</p>
              ) : (
                <div className="space-y-3 font-mono text-[10px] text-slate-400">
                  {stats.recentClicks.map((click) => (
                    <div key={click.id} className="p-2.5 bg-slate-950 rounded-lg border border-slate-900 space-y-1">
                      <div className="flex justify-between font-semibold">
                        <span className="text-indigo-400">/{click.shortCode}</span>
                        <span className="text-slate-500">{new Date(click.timestamp).toLocaleTimeString()}</span>
                      </div>
                      <div className="flex justify-between text-slate-500">
                        <span>{click.country}, {click.city}</span>
                        <span>{click.browser} ({click.device})</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* MODAL 1: NEW LINK CREATION */}
      <AnimatePresence>
        {isUrlCreatorOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            {/* Backdrop */}
            <div className="absolute inset-0 bg-slate-950/80 backdrop-blur-sm" onClick={() => setIsUrlCreatorOpen(false)} />
            
            {/* Form */}
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-slate-900 border border-slate-800 rounded-2xl p-6 w-full max-w-md relative z-10 space-y-4"
            >
              <div className="flex justify-between items-center border-b border-slate-800 pb-3">
                <h3 className="text-sm font-semibold text-slate-200">Create Secured Shortlink</h3>
                <button onClick={() => setIsUrlCreatorOpen(false)} className="text-slate-500 hover:text-slate-300">
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleCreateUrl} className="space-y-4">
                <div>
                  <label className="block text-xs font-mono text-slate-400 mb-1">Destination URL *</label>
                  <input
                    type="text"
                    required
                    placeholder="https://docs.google.com/spreadsheets/..."
                    value={longUrl}
                    onChange={(e) => setLongUrl(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-100 placeholder-slate-600 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-mono text-slate-400 mb-1">Custom Alias (Optional)</label>
                    <input
                      type="text"
                      placeholder="myalias"
                      value={customAlias}
                      onChange={(e) => setCustomAlias(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-slate-100 placeholder-slate-700 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-mono text-slate-400 mb-1">Expiration Date</label>
                    <input
                      type="date"
                      value={expiresAt}
                      onChange={(e) => setExpiresAt(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-slate-400 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-mono text-slate-400 mb-1">Password Protection (Optional)</label>
                  <input
                    type="password"
                    placeholder="Enter link lock password..."
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-100 placeholder-slate-600 focus:outline-none"
                  />
                </div>

                <button
                  type="submit"
                  className="w-full bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-xs rounded-xl py-2.5 transition cursor-pointer"
                >
                  Create Secured Shortlink
                </button>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* MODAL 2: LINK DETAILED ANALYTICS METRICS */}
      <AnimatePresence>
        {selectedUrlIdForAnalytics && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-slate-950/80 backdrop-blur-sm" onClick={() => setSelectedUrlIdForAnalytics(null)} />
            
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-slate-900 border border-slate-850 rounded-2xl p-6 w-full max-w-2xl relative z-10 max-h-[90vh] overflow-y-auto space-y-6 shadow-2xl"
            >
              <div className="flex justify-between items-center border-b border-slate-800 pb-3">
                <div>
                  <h3 className="text-sm font-semibold text-indigo-400 font-mono">
                    /{selectedUrlAnalytics?.url?.shortCode || 'Metrics'}
                  </h3>
                  <p className="text-[10px] text-slate-500 truncate max-w-xs">{selectedUrlAnalytics?.url?.originalUrl}</p>
                </div>
                <button onClick={() => setSelectedUrlIdForAnalytics(null)} className="text-slate-500 hover:text-slate-300 cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>

              {loadingAnalytics ? (
                <div className="text-center py-12 flex flex-col items-center gap-2">
                  <RefreshCw className="w-6 h-6 text-indigo-500 animate-spin" />
                  <span className="text-xs text-slate-500">Querying analytics logs...</span>
                </div>
              ) : selectedUrlAnalytics ? (
                <div className="space-y-6">
                  {/* Summary row */}
                  <div className="grid grid-cols-2 gap-4">
                    <div className="p-3 bg-slate-950 rounded-lg border border-slate-850 text-center space-y-1">
                      <span className="text-[10px] font-mono text-slate-500">Total Clicks</span>
                      <div className="text-xl font-bold text-slate-200">{selectedUrlAnalytics.totalClicks}</div>
                    </div>
                    <div className="p-3 bg-slate-950 rounded-lg border border-slate-850 text-center space-y-1">
                      <span className="text-[10px] font-mono text-slate-500">Unique Visitors</span>
                      <div className="text-xl font-bold text-slate-200">{selectedUrlAnalytics.uniqueVisitors}</div>
                    </div>
                  </div>

                  {/* Clicks timeline svg line chart */}
                  <div className="p-4 bg-slate-950 rounded-lg border border-slate-850">
                    <span className="text-xs font-semibold text-slate-300">Daily Click Distribution (Last 10 Days)</span>
                    {renderClicksTimelineChart(selectedUrlAnalytics.clickTimeline)}
                  </div>

                  {/* Geographic and Browser breakdown grids */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="p-4 bg-slate-950 rounded-lg border border-slate-850 space-y-3">
                      <span className="text-xs font-semibold text-slate-300 flex items-center gap-1">
                        <Globe className="w-3.5 h-3.5 text-indigo-400" />
                        <span>Top Countries</span>
                      </span>
                      {renderDonutOrBarBreakdown(selectedUrlAnalytics.breakdowns.country)}
                    </div>
                    <div className="p-4 bg-slate-950 rounded-lg border border-slate-850 space-y-3">
                      <span className="text-xs font-semibold text-slate-300 flex items-center gap-1">
                        <Monitor className="w-3.5 h-3.5 text-indigo-400" />
                        <span>Browsers & Agents</span>
                      </span>
                      {renderDonutOrBarBreakdown(selectedUrlAnalytics.breakdowns.browser)}
                    </div>
                  </div>

                  {/* Devices and Referrer breakdowns */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="p-4 bg-slate-950 rounded-lg border border-slate-850 space-y-3">
                      <span className="text-xs font-semibold text-slate-300 flex items-center gap-1">
                        <Smartphone className="w-3.5 h-3.5 text-indigo-400" />
                        <span>Device Distribution</span>
                      </span>
                      {renderDonutOrBarBreakdown(selectedUrlAnalytics.breakdowns.device)}
                    </div>
                    <div className="p-4 bg-slate-950 rounded-lg border border-slate-850 space-y-3">
                      <span className="text-xs font-semibold text-slate-300 flex items-center gap-1">
                        <ExternalLink className="w-3.5 h-3.5 text-indigo-400" />
                        <span>Traffic Referrers</span>
                      </span>
                      {renderDonutOrBarBreakdown(selectedUrlAnalytics.breakdowns.referrer)}
                    </div>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-red-400">Failed to load analytics payload.</p>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
