import React, { useState, useEffect } from 'react';
import { 
  Link2, LogIn, LogOut, Code, ShieldAlert, Sparkles, 
  HelpCircle, User, RefreshCw, Lock, AlertCircle, ArrowRight
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

// Components
import LandingPage from './components/LandingPage';
import AuthPage from './components/AuthPage';
import Dashboard from './components/Dashboard';
import AdminPanel from './components/AdminPanel';
import ApiExplorer from './components/ApiExplorer';

export default function App() {
  const [tab, setTab] = useState('home'); // home | auth | dashboard | admin | api-docs
  const [token, setToken] = useState<string | null>(localStorage.getItem('slk_token'));
  const [user, setUser] = useState<{ id: string; email: string; name: string; role: 'user' | 'admin' } | null>(null);
  const [isLoadingProfile, setIsLoadingProfile] = useState(false);

  // Password Unlock Flow State
  const [unlockShortcode, setUnlockShortcode] = useState<string | null>(null);
  const [unlockPassword, setUnlockPassword] = useState('');
  const [unlockLoading, setUnlockLoading] = useState(false);
  const [unlockError, setUnlockError] = useState('');

  // Shortlink not found flag
  const [notFoundShortcode, setNotFoundShortcode] = useState<string | null>(null);

  // Check URL parameters for Unlock challenge or NotFound notices on mount
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const unlock = params.get('unlock');
    const notfound = params.get('notfound');

    if (unlock) {
      setUnlockShortcode(unlock);
    }
    if (notfound) {
      setNotFoundShortcode(notfound);
      // Clean query parameter silently
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  }, []);

  // Fetch logged in profile
  const fetchProfile = async (authToken: string) => {
    setIsLoadingProfile(true);
    try {
      const res = await fetch('/api/user/profile', {
        headers: { 'Authorization': `Bearer ${authToken}` }
      });
      if (res.ok) {
        const profile = await res.json();
        setUser(profile);
        // If logged in, by default send to dashboard if on auth tab
        if (tab === 'auth' || tab === 'home') {
          setTab('dashboard');
        }
      } else {
        // Token expired
        handleLogout();
      }
    } catch {
      handleLogout();
    } finally {
      setIsLoadingProfile(false);
    }
  };

  useEffect(() => {
    if (token) {
      fetchProfile(token);
    }
  }, [token]);

  const handleAuthSuccess = (newToken: string, activeUser: any) => {
    setToken(newToken);
    setUser(activeUser);
  };

  const handleLogout = async () => {
    const currentToken = token || localStorage.getItem('slk_token');
    try {
      if (currentToken) {
        await fetch('/api/auth/logout', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${currentToken}`
          }
        });
      }
    } catch (err) {
      console.error('Logout error:', err);
    } finally {
      localStorage.removeItem('slk_token');
      localStorage.removeItem('slk_refresh');
      setToken(null);
      setUser(null);
      setTab('home');
    }
  };

  // Handle password unlock form submission
  const handleUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!unlockPassword) return;

    setUnlockLoading(true);
    setUnlockError('');

    try {
      const res = await fetch('/api/url/unlock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ shortCode: unlockShortcode, password: unlockPassword })
      });
      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.message || 'Incorrect password.');
      }

      // Success: redirect user to original location!
      window.location.href = data.destination || data.originalUrl;
    } catch (err: any) {
      setUnlockError(err.message || 'Invalid URL password.');
    } finally {
      setUnlockLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans selection:bg-indigo-500/30 selection:text-indigo-200">
      
      {/* Navigation bar */}
      <nav id="app-navigation" className="bg-slate-950 border-b border-slate-900 sticky top-0 z-40">
        <div className="max-w-6xl mx-auto px-4 py-4 flex items-center justify-between">
          {/* Logo */}
          <button 
            onClick={() => setTab('home')} 
            className="flex items-center gap-2 hover:opacity-90 transition cursor-pointer"
          >
            <div className="w-8 h-8 rounded-lg bg-indigo-600 flex items-center justify-center font-bold text-white shadow-lg shadow-indigo-600/20">
              SL
            </div>
            <div className="text-left">
              <span className="font-bold text-sm tracking-tight text-slate-100 font-sans">ShortLink</span>
              <span className="text-[10px] font-mono text-indigo-400 block -mt-1">Analytics</span>
            </div>
          </button>

          {/* Navigation Links */}
          <div className="flex items-center gap-1 md:gap-3 text-xs md:text-sm">
            <button 
              onClick={() => setTab('home')}
              className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                tab === 'home' ? 'text-white bg-slate-900 border border-slate-800' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Home
            </button>

            {user && (
              <button 
                onClick={() => setTab('dashboard')}
                className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                  tab === 'dashboard' ? 'text-white bg-slate-900 border border-slate-800' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Dashboard
              </button>
            )}

            <button 
              onClick={() => setTab('api-docs')}
              className={`px-3 py-1.5 rounded-lg transition cursor-pointer flex items-center gap-1.5 ${
                tab === 'api-docs' ? 'text-white bg-slate-900 border border-slate-800' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Code className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">API Specs</span>
            </button>

            {user?.role === 'admin' && (
              <button 
                onClick={() => setTab('admin')}
                className={`px-3 py-1.5 rounded-lg transition cursor-pointer flex items-center gap-1.5 ${
                  tab === 'admin' ? 'text-indigo-400 bg-slate-900 border border-slate-850' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <ShieldAlert className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Admin Matrix</span>
              </button>
            )}

            {isLoadingProfile ? (
              <div className="px-3 py-1.5"><RefreshCw className="w-4 h-4 animate-spin text-indigo-500" /></div>
            ) : user ? (
              <div className="flex items-center gap-2 border-l border-slate-900 pl-4">
                <span className="hidden md:inline text-xs text-slate-400 font-mono">{user.email}</span>
                <button 
                  onClick={handleLogout}
                  className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-850 border border-slate-800 text-slate-300 hover:text-white transition cursor-pointer flex items-center gap-1.5"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Logout</span>
                </button>
              </div>
            ) : (
              <button 
                onClick={() => setTab('auth')}
                className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white transition cursor-pointer flex items-center gap-1.5"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>Sign In</span>
              </button>
            )}
          </div>
        </div>
      </nav>

      {/* Main Content Render */}
      <main className="flex-1">
        {/* URL NotFound Warning Alert banner */}
        {notFoundShortcode && (
          <div className="max-w-4xl mx-auto mt-6 px-4">
            <div className="p-4 rounded-xl bg-amber-950/40 border border-amber-900/50 text-amber-300 flex items-start gap-3 text-xs md:text-sm font-sans shadow-lg">
              <AlertCircle className="w-5 h-5 text-amber-500 flex-shrink-0" />
              <div>
                <span className="font-semibold text-slate-200 block">Link resolution failure</span>
                The shortcode <span className="font-mono text-amber-400 font-semibold">/{notFoundShortcode}</span> does not exist, has expired, or was soft-deleted by its manager. Create a new link below!
              </div>
            </div>
          </div>
        )}

        <AnimatePresence mode="wait">
          {tab === 'home' && (
            <motion.div key="home" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              <LandingPage onNavigate={setTab} isAuthenticated={!!user} />
            </motion.div>
          )}

          {tab === 'auth' && (
            <motion.div key="auth" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              <AuthPage onAuthSuccess={handleAuthSuccess} onNavigate={setTab} />
            </motion.div>
          )}

          {tab === 'dashboard' && token && (
            <motion.div key="dashboard" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              <Dashboard token={token} onLogout={handleLogout} />
            </motion.div>
          )}

          {tab === 'admin' && token && user?.role === 'admin' && (
            <motion.div key="admin" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              <AdminPanel token={token} />
            </motion.div>
          )}

          {tab === 'api-docs' && (
            <motion.div key="api-docs" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              <ApiExplorer token={token || ''} apiKeys={[]} />
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      {/* Footer */}
      <footer className="bg-slate-950 border-t border-slate-900 py-6 mt-16 text-center text-xs text-slate-500 font-mono">
        <p>© 2026 ShortLink Analytics Corp. All systems operational. Port 3000 Ingress SSL.</p>
      </footer>

      {/* OVERLAY: PASSWORD PROTECTED LINK CHALLENGE */}
      <AnimatePresence>
        {unlockShortcode && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-slate-950/95" />
            
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-slate-900 border border-slate-800 rounded-2xl p-8 w-full max-w-md relative z-10 text-center space-y-6 shadow-2xl"
            >
              <div className="w-12 h-12 rounded-full bg-amber-600/10 border border-amber-500/20 flex items-center justify-center text-amber-400 mx-auto">
                <Lock className="w-6 h-6" />
              </div>

              <div className="space-y-1.5">
                <h3 className="text-lg font-bold text-slate-100 font-sans">Password Protected Link</h3>
                <p className="text-xs text-slate-400 leading-relaxed font-sans">
                  The redirect link to <span className="font-mono text-indigo-400">/{unlockShortcode}</span> is secured. Enter the key passphrase to continue.
                </p>
              </div>

              {unlockError && (
                <div className="p-3 rounded-lg bg-red-950/40 border border-red-900/50 text-red-400 text-xs font-mono">
                  {unlockError}
                </div>
              )}

              <form onSubmit={handleUnlockSubmit} className="space-y-4">
                <input
                  type="password"
                  required
                  placeholder="Enter link password..."
                  value={unlockPassword}
                  onChange={(e) => setUnlockPassword(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-3 text-slate-100 placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-indigo-500/50 text-sm text-center font-mono"
                />

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setUnlockShortcode(null)}
                    className="flex-1 bg-slate-800 hover:bg-slate-750 text-slate-300 font-medium text-xs py-2.5 rounded-lg cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={unlockLoading}
                    className="flex-1 bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-xs py-2.5 rounded-lg flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    {unlockLoading ? 'Decrypting...' : 'Unlock Link'}
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

    </div>
  );
}
