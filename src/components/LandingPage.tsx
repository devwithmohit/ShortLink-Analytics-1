import React, { useState } from 'react';
import { Link, Sparkles, Copy, Check, ArrowRight, Shield, Zap, BarChart3, Key, LogIn } from 'lucide-react';
import { motion } from 'motion/react';

interface LandingPageProps {
  onNavigate: (tab: string) => void;
  isAuthenticated: boolean;
}

export default function LandingPage({ onNavigate, isAuthenticated }: LandingPageProps) {
  const [longUrl, setLongUrl] = useState('');
  const [customAlias, setCustomAlias] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [shortUrlResult, setShortUrlResult] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [copied, setCopied] = useState(false);

  const handleShorten = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!longUrl) return;

    setIsLoading(true);
    setErrorMsg('');
    setShortUrlResult('');

    try {
      const payload: any = { originalUrl: longUrl };
      if (customAlias.trim()) {
        payload.customAlias = customAlias.trim();
      }

      const token = localStorage.getItem('slk_token');
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }

      const res = await fetch('/api/url', {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || 'Something went wrong');
      }

      // Generate accurate URL to redirect
      const shortCode = data.shortCode || data.url?.shortCode;
      const host = window.location.host;
      const protocol = window.location.protocol;
      setShortUrlResult(shortCode ? `${protocol}//${host}/r/${shortCode}` : (data.shortUrl || ''));
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to shorten link.');
    } finally {
      setIsLoading(false);
    }
  };

  const copyToClipboard = () => {
    navigator.clipboard.writeText(shortUrlResult);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div id="landing-page-container" className="max-w-6xl mx-auto px-4 py-12 md:py-24">
      {/* Hero Header */}
      <div className="text-center space-y-6 max-w-3xl mx-auto mb-16">
        <motion.div
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6 }}
          className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-slate-900 border border-slate-800 text-slate-300 text-xs font-mono"
        >
          <Sparkles className="w-3 h-3 text-indigo-400" />
          <span>V1.0.0 Production Ready Platform</span>
        </motion.div>
        
        <motion.h1
          initial={{ opacity: 0, y: 15 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.1 }}
          className="text-4xl md:text-6xl font-bold tracking-tight bg-gradient-to-r from-slate-100 via-indigo-100 to-slate-400 bg-clip-text text-transparent font-sans"
        >
          ShortLink Analytics
        </motion.h1>
        
        <motion.p
          initial={{ opacity: 0, y: 15 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.2 }}
          className="text-lg md:text-xl text-slate-400 font-sans font-light leading-relaxed"
        >
          An enterprise-grade link shortener packing high-performance caching, asynchronous analytics pipelines, rate limiting, and developer API keys.
        </motion.p>
      </div>

      {/* Widget Card */}
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.5, delay: 0.3 }}
        className="max-w-2xl mx-auto bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-6 md:p-8 shadow-2xl shadow-indigo-500/5 mb-24"
      >
        <h2 className="text-lg font-medium text-slate-200 mb-4 flex items-center gap-2">
          <Link className="w-4 h-4 text-indigo-400" />
          <span>Shorten a URL instantly</span>
        </h2>

        <form onSubmit={handleShorten} className="space-y-4">
          <div className="relative">
            <input
              type="text"
              placeholder="Paste your long destination URL (e.g. https://google.com)..."
              value={longUrl}
              onChange={(e) => setLongUrl(e.target.value)}
              required
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-3.5 text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/50 focus:border-indigo-500 text-sm md:text-base font-sans"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-mono text-slate-500 mb-1">Custom Alias (Optional)</label>
              <input
                type="text"
                placeholder="my-custom-path"
                value={customAlias}
                onChange={(e) => setCustomAlias(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2 text-slate-100 placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-indigo-500/50 focus:border-indigo-500 text-sm font-sans"
              />
            </div>
            <div className="flex items-end">
              <button
                type="submit"
                disabled={isLoading}
                className="w-full bg-indigo-600 hover:bg-indigo-500 text-white font-medium rounded-xl py-2.5 px-4 transition-all duration-150 flex items-center justify-center gap-2 text-sm disabled:opacity-50 cursor-pointer"
              >
                {isLoading ? 'Processing...' : 'Generate Link'}
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </form>

        {errorMsg && (
          <div className="mt-4 p-3 rounded-lg bg-red-950/40 border border-red-900/50 text-red-400 text-xs font-mono">
            Error: {errorMsg}
          </div>
        )}

        {/* Shorten Result */}
        {shortUrlResult && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="mt-6 p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-3"
          >
            <div className="text-xs font-mono text-slate-400">Success! Your shortened URL:</div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={shortUrlResult}
                className="flex-1 bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 text-indigo-400 font-mono text-sm select-all focus:outline-none"
              />
              <button
                onClick={copyToClipboard}
                className="bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white p-2.5 rounded-lg transition-all duration-100 border border-slate-700/50 flex items-center gap-1.5 cursor-pointer text-xs"
              >
                {copied ? (
                  <>
                    <Check className="w-4 h-4 text-emerald-400" />
                    <span className="text-emerald-400">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4" />
                    <span>Copy</span>
                  </>
                )}
              </button>
            </div>
            
            <a
              href={shortUrlResult}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs text-indigo-400 hover:text-indigo-300 font-mono inline-flex items-center gap-1.5"
            >
              Test Redirect Route <ArrowRight className="w-3 h-3" />
            </a>

            {!isAuthenticated && (
              <div className="pt-2 border-t border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-3">
                <span className="text-xs text-slate-500">Want password locks, expiry times, and advanced analytics?</span>
                <button
                  onClick={() => onNavigate('auth')}
                  className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 hover:text-white text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>Register Free Account</span>
                </button>
              </div>
            )}
          </motion.div>
        )}
      </motion.div>

      {/* Feature Section Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 max-w-5xl mx-auto">
        <div className="bg-slate-900/30 rounded-xl border border-slate-900 p-6 space-y-4">
          <div className="w-10 h-10 rounded-lg bg-indigo-600/10 border border-indigo-500/20 flex items-center justify-center text-indigo-400">
            <Zap className="w-5 h-5" />
          </div>
          <h3 className="text-base font-semibold text-slate-200 font-sans">High-Speed Caching</h3>
          <p className="text-xs text-slate-400 leading-relaxed font-sans">
            Instantly resolves redirects with a Redis-simulated memory caching layer, avoiding costly database operations on frequent lookups.
          </p>
        </div>

        <div className="bg-slate-900/30 rounded-xl border border-slate-900 p-6 space-y-4">
          <div className="w-10 h-10 rounded-lg bg-emerald-600/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400">
            <BarChart3 className="w-5 h-5" />
          </div>
          <h3 className="text-base font-semibold text-slate-200 font-sans">Asynchronous Analytics</h3>
          <p className="text-xs text-slate-400 leading-relaxed font-sans">
            Redirect pipelines complete instantly. High-fidelity location, referrer, and user agent metrics are offloaded to asynchronous background queue workers.
          </p>
        </div>

        <div className="bg-slate-900/30 rounded-xl border border-slate-900 p-6 space-y-4">
          <div className="w-10 h-10 rounded-lg bg-amber-600/10 border border-amber-500/20 flex items-center justify-center text-amber-400">
            <Key className="w-5 h-5" />
          </div>
          <h3 className="text-base font-semibold text-slate-200 font-sans">Developer API Keys</h3>
          <p className="text-xs text-slate-400 leading-relaxed font-sans">
            Full key-rotation systems built-in. Provision live bearer tokens and execute custom HTTP client requests with dedicated rate limit envelopes.
          </p>
        </div>

        <div className="bg-slate-900/30 rounded-xl border border-slate-900 p-6 space-y-4">
          <div className="w-10 h-10 rounded-lg bg-teal-600/10 border border-teal-500/20 flex items-center justify-center text-teal-400">
            <Shield className="w-5 h-5" />
          </div>
          <h3 className="text-base font-semibold text-slate-200 font-sans">Secure Guards</h3>
          <p className="text-xs text-slate-400 leading-relaxed font-sans">
            Secure client requests against credential attacks with standard JWT sessions, password challenge links, and multi-tier rate limiting.
          </p>
        </div>
      </div>
    </div>
  );
}
